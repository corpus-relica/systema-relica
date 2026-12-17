/* eslint-env jest */
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FactActions } from "@relica/websocket-contracts";
import type { Fact } from "@relica/types";
import { useFactValidation } from "../useFactDetails";
import { portalWs } from "../../../../socket";

jest.mock("../../../../socket", () => ({
  portalWs: { sendRequest: jest.fn() },
}));
jest.mock("../../../../RLCBaseClient", () => ({
  getAllRelatedFacts: jest.fn(),
}));

// #1366: the panel shows Archivist's verdict, asked over Portal's socket.

const send = portalWs.sendRequest as jest.Mock;

const fact: Fact = {
  fact_uid: "2000000001",
  lh_object_uid: "1000000001",
  rel_type_uid: "1225",
  rh_object_uid: "730044",
};

const validationOf = async (f: Fact | null) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useFactValidation(f), { wrapper });
  if (f) await waitFor(() => expect(result.current.isSuccess).toBe(true));
  return result.current;
};

beforeEach(() => send.mockReset());

it("sends the fact to fact:validate", async () => {
  send.mockResolvedValue({ valid: true });
  await validationOf(fact);
  expect(send).toHaveBeenCalledWith(FactActions.VALIDATE, fact);
});

it("shows a valid fact as valid", async () => {
  send.mockResolvedValue({ valid: true });
  expect((await validationOf(fact)).data).toEqual({
    valid: true,
    message: "Valid",
  });
});

it("shows an invalid fact as invalid, with Archivist's reason", async () => {
  send.mockResolvedValue({ valid: false, message: "role1 can't be played" });
  expect((await validationOf(fact)).data).toEqual({
    valid: false,
    message: "role1 can't be played",
  });
});

it("doesn't read a missing verdict as valid", async () => {
  send.mockResolvedValue({});
  expect((await validationOf(fact)).data).toEqual({
    valid: false,
    message: "No verdict",
  });
});

it("shows a failed request as an error", async () => {
  send.mockRejectedValue(new Error("Not authenticated"));
  expect((await validationOf(fact)).data).toEqual({
    valid: false,
    message: "Validation error: Not authenticated",
  });
});

it("asks nothing without a fact", async () => {
  const validation = await validationOf(null);
  expect(validation.data).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});
