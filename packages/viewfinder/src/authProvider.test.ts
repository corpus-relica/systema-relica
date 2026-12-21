jest.mock("./utils/portalUrl", () => ({ PORTAL_URL: "http://portal.test" }));
jest.mock("./stores/RootStore", () => ({
  __esModule: true,
  default: {
    authStore: { setAuthenticated: jest.fn(), setTokens: jest.fn() },
  },
}));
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
