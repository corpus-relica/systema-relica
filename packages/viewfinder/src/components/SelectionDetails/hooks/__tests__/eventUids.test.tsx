/* eslint-env jest */
import React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EntityEvents, FactEvents } from "@relica/websocket-contracts";
import { useEntityRenameSubscription } from "../useEntityRename";
import { useFactUpdatedSubscription } from "../useFactReExpress";
import { portalWs } from "../../../../socket";

const factDataStore = { renameEntity: jest.fn(), reExpressFact: jest.fn() };

jest.mock("../../../../socket", () => ({
  portalWs: { on: jest.fn(), off: jest.fn() },
}));
jest.mock("../../../../context/RootStoreContext", () => ({
  useStores: () => ({ factDataStore }),
}));

// #33: Portal's events carry UIDs as text. The subscriptions used to check
// `typeof uid === "number"`, so they ignored every rename and every fact
// edit without an error.

const on = portalWs.on as jest.Mock;

const handlerFor = (event: string, hook: () => void) => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  renderHook(hook, { wrapper });
  const call = on.mock.calls.find(([name]) => name === event);
  if (!call) throw new Error(`nothing listens to ${event}`);
  return call[1];
};

beforeEach(() => {
  on.mockReset();
  factDataStore.renameEntity.mockReset();
  factDataStore.reExpressFact.mockReset();
});

describe("entity:renamed", () => {
  it.each(["1000000081", "#34E-1"])("renames %s in the graph", (uid) => {
    const handler = handlerFor(
      EntityEvents.RENAMED,
      useEntityRenameSubscription,
    );
    handler({ entity_uid: uid, new_name: "three point four" });
    expect(factDataStore.renameEntity).toHaveBeenCalledWith(
      uid,
      "three point four",
    );
  });

  it("ignores a UID that isn't text", () => {
    const handler = handlerFor(
      EntityEvents.RENAMED,
      useEntityRenameSubscription,
    );
    handler({ entity_uid: 1000000081, new_name: "x" });
    expect(factDataStore.renameEntity).not.toHaveBeenCalled();
  });
});

describe("fact:updated", () => {
  it("re-expresses a fact whose UIDs are text", () => {
    const handler = handlerFor(FactEvents.UPDATED, useFactUpdatedSubscription);
    const fact = {
      fact_uid: "2000000001",
      lh_object_uid: "#34E-1",
      rel_type_uid: "1726",
      rh_object_uid: "928233",
    };
    handler(fact);
    expect(factDataStore.reExpressFact).toHaveBeenCalledWith(fact);
  });

  it("ignores a fact UID that isn't text", () => {
    const handler = handlerFor(FactEvents.UPDATED, useFactUpdatedSubscription);
    handler({ fact_uid: 2000000001 });
    expect(factDataStore.reExpressFact).not.toHaveBeenCalled();
  });
});
