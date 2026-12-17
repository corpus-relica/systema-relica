import "@testing-library/jest-dom";
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FactActions, LibraryEditActions } from "@relica/websocket-contracts";

jest.mock("../../../socket", () => ({
  portalWs: {
    whenAuthenticated: jest.fn(async () => undefined),
    sendRequest: jest.fn(),
  },
}));
const auth = { isAdmin: true };
jest.mock("../../../context/RootStoreContext", () => ({
  useStores: () => ({ authStore: auth }),
}));
// The kind picker is fact-search-ui; a button stands in for picking a kind.
jest.mock("../../../pages/Modelling/session/EntityPickerModal", () => ({
  EntityPickerModal: ({ open, onPick }: any) =>
    open ? (
      <button onClick={() => onPick({ uid: "730000", name: "anything" })}>
        pick anything
      </button>
    ) : null,
}));

import { portalWs } from "../../../socket";
import { LibraryEditButton } from "../shared/LibraryEditButton";
import { editOf, offersLibraryEdits } from "../shared/libraryEdit";

const send = portalWs.sendRequest as jest.Mock;

let definitiveCollection = "1049";
let previewAnswer: any;

function renderButton(nature: "kind" | "individual" = "kind") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <LibraryEditButton
        uid="730044"
        name="physical object"
        nature={nature}
        parents={[{ uid: "730067", name: "individual object" }]}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  auth.isAdmin = true;
  definitiveCollection = "1049";
  previewAnswer = (payload: any) => ({
    edit: payload.edit,
    collection: null,
    wouldCreate: [],
    wouldDelete: [],
    renamed: { from: "physical object", to: payload.edit.name, facts: 103 },
    reasons: [],
    key: "key-1",
  });
  send.mockReset();
  send.mockImplementation(async (action: string, payload: any) => {
    if (action === FactActions.GET_DEFINITIVE) {
      return [
        {
          fact_uid: "1001541",
          collection_uid: definitiveCollection,
          collection_name: "facts about concepts",
        },
      ];
    }
    if (action === LibraryEditActions.PREVIEW_EDIT)
      return previewAnswer(payload);
    if (action === LibraryEditActions.COMMIT_EDIT) {
      return { outcome: "written", created: [], deleted: [] };
    }
    throw new Error(`unexpected ${action}`);
  });
});

describe("library edits on the panel (#1340)", () => {
  it("offers them to admins on library things only", () => {
    expect(offersLibraryEdits(true, "1049")).toBe(true);
    // A collection UID stored as a number is no UID (#33): never offered.
    expect(offersLibraryEdits(true, 1049 as never)).toBe(false);
    expect(offersLibraryEdits(false, "1049")).toBe(false);
    expect(offersLibraryEdits(true, "1000000000")).toBe(false);
    expect(offersLibraryEdits(true, null)).toBe(false);
  });

  it("builds an edit only once the draft names everything", () => {
    const draft = {
      kind: "move" as const,
      name: "",
      fromUid: "1",
      toUid: null,
      definition: "  ",
    };
    expect(editOf("5", draft)).toBeNull();
    expect(editOf("5", { ...draft, toUid: "2" })).toEqual({
      kind: "move",
      uid: "5",
      fromUid: "1",
      toUid: "2",
    });
    expect(editOf("5", { ...draft, kind: "rename", name: "  x " })).toEqual({
      kind: "rename",
      uid: "5",
      name: "x",
    });
    expect(editOf("5", { ...draft, kind: "reclassify", toUid: "2" })).toEqual({
      kind: "reclassify",
      uid: "5",
      fromKindUid: "1",
      newKindUid: "2",
    });
  });

  it("shows nothing to a non-admin or outside the library", async () => {
    auth.isAdmin = false;
    const { unmount } = renderButton();
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(screen.queryByTestId("library-edit-button")).toBeNull();
    unmount();

    auth.isAdmin = true;
    definitiveCollection = "1000000000";
    renderButton();
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("library-edit-button")).toBeNull();
  });

  it("renames after a preview, committing with its key", async () => {
    renderButton();
    fireEvent.click(await screen.findByTestId("library-edit-button"));
    fireEvent.click(screen.getByText("Rename…"));
    fireEvent.change(screen.getByLabelText("New name"), {
      target: { value: "physical thing" },
    });

    expect(
      await screen.findByText(
        "103 facts will read “physical thing” instead of “physical object”.",
        undefined,
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
    const commit = screen.getByText("Change the library");
    await waitFor(() => expect(commit).toBeEnabled());
    fireEvent.click(commit);

    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(LibraryEditActions.COMMIT_EDIT, {
        edit: { kind: "rename", uid: "730044", name: "physical thing" },
        key: "key-1",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Change the library")).toBeNull(),
    );
  });

  it("keeps the commit shut while the preview refuses", async () => {
    previewAnswer = (payload: any) => ({
      edit: payload.edit,
      collection: { uid: "1049", name: "facts about concepts" },
      wouldCreate: [],
      wouldDelete: [],
      reasons: ["changeSupertype: that would make a cycle"],
    });
    renderButton();
    fireEvent.click(await screen.findByTestId("library-edit-button"));
    fireEvent.click(screen.getByText("Move under another supertype…"));
    fireEvent.click(screen.getByText("Pick the new supertype…"));
    fireEvent.click(screen.getByText("pick anything"));

    expect(
      await screen.findByText(
        "changeSupertype: that would make a cycle",
        undefined,
        {
          timeout: 3000,
        },
      ),
    ).toBeInTheDocument();
    expect(send).toHaveBeenCalledWith(LibraryEditActions.PREVIEW_EDIT, {
      edit: { kind: "move", uid: "730044", fromUid: "730067", toUid: "730000" },
    });
    expect(screen.getByText("Change the library")).toBeDisabled();
  });
});
