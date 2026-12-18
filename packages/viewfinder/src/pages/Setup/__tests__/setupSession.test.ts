import { getGuestToken } from "../../../PortalClient";
import { initializeWebSocket, portalWs } from "../../../socket";
import { withFreshGuestToken } from "../setupSession";

jest.mock("../../../PortalClient", () => ({ getGuestToken: jest.fn() }));
jest.mock("../../../socket", () => ({
  portalWs: { isConnected: jest.fn(), reauthenticate: jest.fn() },
  initializeWebSocket: jest.fn(),
}));
jest.mock("../../../utils/ErrorHandler", () => ({
  withRetry: (operation: () => Promise<unknown>) => operation(),
}));

const guestToken = getGuestToken as jest.MockedFunction<typeof getGuestToken>;
const isConnected = portalWs.isConnected as jest.Mock;
const reauthenticate = portalWs.reauthenticate as jest.Mock;
const startSocket = initializeWebSocket as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
  localStorage.clear();
  isConnected.mockReturnValue(false);
  startSocket.mockResolvedValue(undefined);
  reauthenticate.mockResolvedValue(undefined);
});

it("stores a new guest token and only then makes the call, even when an expired token is stored", async () => {
  localStorage.setItem("access_token", "expired");
  guestToken.mockResolvedValue({ access_token: "fresh" });
  const seen: (string | null)[] = [];

  const result = await withFreshGuestToken(async () => {
    seen.push(localStorage.getItem("access_token"));
    return "created";
  });

  expect(result).toBe("created");
  expect(seen).toEqual(["fresh"]);
});

it("gets a token on every call, not only the first", async () => {
  guestToken
    .mockResolvedValueOnce({ access_token: "first" })
    .mockResolvedValueOnce({ access_token: "second" });
  const seen: (string | null)[] = [];
  const call = async () => {
    seen.push(localStorage.getItem("access_token"));
  };

  await withFreshGuestToken(call);
  await withFreshGuestToken(call);

  expect(guestToken).toHaveBeenCalledTimes(2);
  expect(seen).toEqual(["first", "second"]);
});

it("does not make the call when no token can be had", async () => {
  guestToken.mockRejectedValue(new Error("guest endpoint down"));
  const call = jest.fn();

  await expect(withFreshGuestToken(call)).rejects.toThrow(
    "guest endpoint down",
  );
  expect(call).not.toHaveBeenCalled();
});

it("starts the socket with the new token when none is connected", async () => {
  guestToken.mockResolvedValue({ access_token: "fresh" });

  await withFreshGuestToken(async () => undefined);

  expect(startSocket).toHaveBeenCalledWith("fresh");
  expect(reauthenticate).not.toHaveBeenCalled();
});

it("re-authenticates a connected socket instead of opening another", async () => {
  guestToken.mockResolvedValue({ access_token: "fresh" });
  isConnected.mockReturnValue(true);

  await withFreshGuestToken(async () => undefined);

  expect(reauthenticate).toHaveBeenCalledWith("fresh");
  expect(startSocket).not.toHaveBeenCalled();
});

it("makes the call without waiting for a connected socket to re-authenticate", async () => {
  guestToken.mockResolvedValue({ access_token: "fresh" });
  isConnected.mockReturnValue(true);
  reauthenticate.mockReturnValue(new Promise(() => undefined));
  const call = jest.fn().mockResolvedValue("created");

  await expect(withFreshGuestToken(call)).resolves.toBe("created");
  expect(call).toHaveBeenCalledTimes(1);
});

it("swallows a failed re-authentication of the socket", async () => {
  guestToken.mockResolvedValue({ access_token: "fresh" });
  isConnected.mockReturnValue(true);
  reauthenticate.mockRejectedValue(new Error("re-authentication timed out"));
  const call = jest.fn().mockResolvedValue("created");

  await expect(withFreshGuestToken(call)).resolves.toBe("created");
  expect(call).toHaveBeenCalledTimes(1);
});
