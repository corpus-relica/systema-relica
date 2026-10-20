/* eslint-env jest */
import React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PortalSystemEvents } from "@relica/websocket-contracts";
import { useUpdatedFactsSubscription } from "../useUpdatedFacts";
import { portalWs } from "../../../../socket";

const factDataStore = { updateFacts: jest.fn() };

jest.mock("../../../../socket", () => ({
  portalWs: { on: jest.fn(), off: jest.fn() },
}));
jest.mock("../../../../context/RootStoreContext", () => ({
  useStores: () => ({ factDataStore }),
}));

// #1377: every open session of an environment applies the facts Aperture
// updated, and its name-bearing panels re-fetch.

const on = portalWs.on as jest.Mock;
const off = portalWs.off as jest.Mock;

const subscribe = () => {
  const client = new QueryClient();
  const invalidate = jest.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { unmount } = renderHook(() => useUpdatedFactsSubscription(), {
    wrapper,
  });
  const [event, handler] = on.mock.calls[on.mock.calls.length - 1];
  return { event, handler, invalidate, unmount };
};

beforeEach(() => {
  on.mockReset();
  off.mockReset();
  factDataStore.updateFacts.mockReset();
});

it("listens to system:updatedFacts", () => {
  expect(subscribe().event).toBe(PortalSystemEvents.UPDATED_FACTS);
});

it("replaces the facts in the store and refreshes the name-bearing panels", () => {
  const { handler, invalidate } = subscribe();
  const facts = [
    {
      fact_uid: 11,
      lh_object_uid: 1,
      lh_object_name: "Richard Jones",
      rel_type_uid: 1225,
      rh_object_uid: 2,
    },
  ];

  handler({ facts, userId: "42", environmentId: "env-a" });

  expect(factDataStore.updateFacts).toHaveBeenCalledWith(facts);
  expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
    ["factDetails"],
    ["entityDetails"],
    ["entityDetailsBatch"],
    ["entityModels"],
    ["kindModel"],
    ["entityType"],
  ]);
});

it("does nothing for an event with no facts", () => {
  const { handler, invalidate } = subscribe();

  handler({ environmentId: "env-a" });

  expect(factDataStore.updateFacts).not.toHaveBeenCalled();
  expect(invalidate).not.toHaveBeenCalled();
});

it("stops listening when unmounted", () => {
  const { handler, unmount } = subscribe();

  unmount();

  expect(off).toHaveBeenCalledWith(PortalSystemEvents.UPDATED_FACTS, handler);
});
