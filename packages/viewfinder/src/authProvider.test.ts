jest.mock("./utils/portalUrl", () => ({ PORTAL_URL: "http://portal.test" }));
jest.mock("./stores/RootStore", () => ({
  __esModule: true,
  default: {
    authStore: {
      setAuthenticated: jest.fn(),
      setTokens: jest.fn(),
      clearAuth: jest.fn(),
    },
    clearSessionState: jest.fn(),
  },
}));
jest.mock("./socket", () => ({ portalWs: { close: jest.fn() } }));
jest.mock("react-admin", () => ({
  HttpError: class HttpError extends Error {
    constructor(
      message: string,
      readonly status: number,
      readonly body: unknown,
    ) {
      super(message);
    }
  },
}));

import { authProvider } from "./authProvider";
import rootStore from "./stores/RootStore";
import { portalWs } from "./socket";

function portalAnswers(status: number, body: unknown) {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

const CREDENTIALS = { username: "alice", password: "a password" };

describe("authProvider.login", () => {
  afterEach(() => jest.clearAllMocks());

  it("throws the too-many-attempts message on a 429", async () => {
    const fetchMock = portalAnswers(429, {
      success: false,
      message: "Too many sign-in attempts. Try again in 240 seconds.",
      retryAfterSeconds: 240,
    });

    const error = await authProvider.login(CREDENTIALS).catch((e) => e);

    expect(fetchMock).toHaveBeenCalledWith(
      "http://portal.test/auth/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(CREDENTIALS),
      }),
    );
    expect(error.message).toBe(
      "Too many sign-in attempts. Try again in 4 minutes.",
    );
    expect(error.status).toBe(429);
    expect(rootStore.authStore.setTokens).not.toHaveBeenCalled();
  });

  it("throws the wrong-password message on a 401", async () => {
    portalAnswers(401, { message: "Invalid credentials" });

    const error = await authProvider.login(CREDENTIALS).catch((e) => e);

    expect(error.message).toBe("Invalid username or password");
    expect(error.status).toBe(401);
  });

  it("stores the tokens on a successful sign-in", async () => {
    portalAnswers(201, {
      access_token: "access",
      refresh_token: "refresh",
      expires_in: 900,
      user: { id: 7, username: "alice" },
    });

    await authProvider.login(CREDENTIALS);

    expect(rootStore.authStore.setTokens).toHaveBeenCalledWith(
      "access",
      "refresh",
      900,
    );
  });
});

describe("authProvider.logout", () => {
  beforeEach(() => {
    localStorage.setItem("access_token", "access");
    localStorage.setItem("refresh_token", "refresh");
  });
  afterEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it("closes the socket, revokes the session on the server and clears the local session", async () => {
    const fetchMock = portalAnswers(201, { success: true });

    await authProvider.logout({});

    expect(portalWs.close).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("http://portal.test/auth/logout", {
      method: "POST",
      headers: {
        Authorization: "Bearer access",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: "refresh" }),
    });
    expect(rootStore.clearSessionState).toHaveBeenCalledTimes(1);
    expect(rootStore.authStore.clearAuth).toHaveBeenCalledTimes(1);
  });

  it("still revokes on the server and clears the local session when closing the socket throws", async () => {
    (portalWs.close as jest.Mock).mockImplementation(() => {
      throw new Error("socket already gone");
    });
    const fetchMock = portalAnswers(201, { success: true });

    await expect(authProvider.logout({})).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(
      "http://portal.test/auth/logout",
      expect.objectContaining({ method: "POST" }),
    );
    expect(rootStore.clearSessionState).toHaveBeenCalledTimes(1);
    expect(rootStore.authStore.clearAuth).toHaveBeenCalledTimes(1);
  });

  it("still clears the local session when the server can't be reached", async () => {
    globalThis.fetch = jest
      .fn()
      .mockRejectedValue(new Error("network down")) as unknown as typeof fetch;

    await expect(authProvider.logout({})).resolves.toBeUndefined();

    expect(rootStore.clearSessionState).toHaveBeenCalledTimes(1);
    expect(rootStore.authStore.clearAuth).toHaveBeenCalledTimes(1);
  });
});
