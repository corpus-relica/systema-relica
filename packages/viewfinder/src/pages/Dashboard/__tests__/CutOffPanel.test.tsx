import "@testing-library/jest-dom";
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReconcileActions } from "@relica/websocket-contracts";

jest.mock("../../../socket", () => ({
  portalWs: {
    whenAuthenticated: jest.fn(async () => undefined),
    sendRequest: jest.fn(),
  },
}));
// The kind picker is fact-search-ui; a button stands in for picking a kind.
jest.mock("../../Modelling/session/EntityPickerModal", () => ({
  EntityPickerModal: ({ open, onPick }: any) =>
    open ? (
      <button onClick={() => onPick({ uid: 730044, name: "physical object" })}>
        pick physical object
      </button>
    ) : null,
}));

import { portalWs } from "../../../socket";
import CutOffPanel from "../CutOffPanel";
import { cutOffCounts } from "../format";

const at = new Date().toISOString();
const deadEnd = {
  shape: "dead-end",
  uid: 9001,
  name: "Nowhere",
  members: [],
  below: { kinds: 2, values: 1, individuals: 1 },
  hiddenBelow: 1,
  sample: [{ uid: 9002, name: "Collected", class: "kind" }],
  collection: { uid: 11, name: "benson's Facts" },
  canAttach: true,
  why: null,
};
const library = {
  ...deadEnd,
  uid: 9100,
  name: "automobile",
  hiddenBelow: 0,
  collection: { uid: 1049, name: "library" },
  canAttach: false,
  why: "Only an admin can attach it: the links to it are in a collection you can't write to.",
};
const list = {
  breaks: [deadEnd, library],
  total: 2,
  hidden: 1,
  computedAt: at,
  ms: 900,
};
const preview = {
  fact: {
    lh_object_uid: 9001,
    lh_object_name: "Nowhere",
    rel_type_uid: 1146,
    rel_type_name: "is a specialization of",
    rh_object_uid: 730044,
    rh_object_name: "physical object",
    collection_uid: 11,
    collection_name: "benson's Facts",
    partial_definition: "",
    full_definition: "",
  },
  fixes: { kinds: 3, values: 1, individuals: 1 },
  hiddenFixes: 1,
  category: "physical object",
  reasons: [] as string[],
};

const send = portalWs.sendRequest as jest.Mock;

function renderPanel(suspected: boolean) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CutOffPanel suspected={suspected} now={new Date()} />
    </QueryClientProvider>,
  );
}

const calls = (action: string) =>
  send.mock.calls.filter(([sent]) => sent === action);

describe("things cut off from anything, on the dashboard (#1397)", () => {
  beforeEach(() => {
    send.mockReset();
    send.mockImplementation(async (action: string) => {
      if (action === ReconcileActions.LIST_CUT_OFF) return list;
      if (action === ReconcileActions.PREVIEW_ATTACH) return preview;
      if (action === ReconcileActions.ATTACH)
        return {
          outcome: "attached",
          factUid: 1,
          fact: preview.fact,
          fixes: preview.fixes,
          hiddenFixes: 1,
        };
      throw new Error(`unexpected ${action}`);
    });
  });

  it("asks nothing on a healthy dashboard until someone opens the panel", async () => {
    renderPanel(false);
    expect(send).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("Nowhere")).toBeInTheDocument();
    expect(calls(ReconcileActions.LIST_CUT_OFF)).toHaveLength(1);
    expect(
      screen.getByText(
        /Below it: 2 kinds, 1 value and 1 individual, and 1 you can't see/,
      ),
    ).toBeInTheDocument();
  });

  it("lists by itself when the rootless-kinds card says something is cut off", async () => {
    renderPanel(true);
    expect(await screen.findByText("automobile")).toBeInTheDocument();
    // Attach only where the viewer may write; elsewhere, why not.
    const row = screen.getByTestId("cut-off-9100");
    expect(row).toHaveTextContent("Only an admin can attach it");
    expect(row.querySelector("button")).toBeNull();
    expect(
      screen.getByText("1 more in collections you can't see."),
    ).toBeInTheDocument();
  });

  it("picks a kind, shows the preview, and attaches with the definition", async () => {
    renderPanel(true);
    fireEvent.click(await screen.findByRole("button", { name: "Attach…" }));
    fireEvent.click(
      screen.getByRole("button", { name: "pick physical object" }),
    );

    expect(
      await screen.findByText(
        /It will reach “anything” as a physical object, with 3 kinds, 1 value and 1 individual, and 1 you can't see/,
      ),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Definition (optional)"), {
      target: { value: "that is collected" },
    });
    expect(
      screen.getByText(
        "Full definition: is a physical object that is collected",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Attach" }));
    await waitFor(() =>
      expect(calls(ReconcileActions.ATTACH)).toEqual([
        [
          ReconcileActions.ATTACH,
          {
            breakUid: 9001,
            targetUid: 730044,
            definition: "that is collected",
          },
        ],
      ]),
    );
    // The dialog closes and the list is asked again.
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(calls(ReconcileActions.LIST_CUT_OFF).length).toBeGreaterThan(1),
    );
  });

  it("keeps Attach shut while the preview refuses, saying why", async () => {
    send.mockImplementation(async (action: string) =>
      action === ReconcileActions.LIST_CUT_OFF
        ? list
        : {
            ...preview,
            reasons: [
              '"physical object" is below "Nowhere": that would make a loop.',
            ],
          },
    );
    renderPanel(true);
    fireEvent.click(await screen.findByRole("button", { name: "Attach…" }));
    fireEvent.click(
      screen.getByRole("button", { name: "pick physical object" }),
    );

    expect(
      await screen.findByText(/that would make a loop/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Attach" })).toBeDisabled();
  });
});

describe("cut-off counts in words (#1397)", () => {
  it("names only what there is", () => {
    expect(cutOffCounts({ kinds: 1, values: 0, individuals: 0 })).toBe(
      "1 kind",
    );
    expect(cutOffCounts({ kinds: 0, values: 2, individuals: 3 }, 0)).toBe(
      "2 values and 3 individuals",
    );
    expect(cutOffCounts({ kinds: 0, values: 0, individuals: 0 }, 4)).toBe(
      "4 you can't see",
    );
    expect(cutOffCounts({ kinds: 0, values: 0, individuals: 0 })).toBe(
      "nothing",
    );
  });
});
