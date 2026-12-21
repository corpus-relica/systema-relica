import { HttpException } from "@nestjs/common";
import { of, throwError } from "rxjs";
import { Logger } from "@nestjs/common";
import {
  ShutterRestClientService,
  SignInLimitedError,
} from "./shutter-rest-client.service";

describe("ShutterRestClientService.validateApiToken", () => {
  it("carries the token holder's username for author stamping (#1102)", async () => {
    const http = {
      post: jest.fn(() =>
        of({
          data: { valid: true, user_id: 7, token_id: 3, username: "hugo" },
        }),
      ),
    };
    const client = new ShutterRestClientService(
      { get: (_key: string, fallback: unknown) => fallback } as any,
      http as any,
    );

    const result = await client.validateToken("srt_abc");

    expect(result.user).toMatchObject({ userId: 7, username: "hugo" });
  });
});

describe("ShutterRestClientService collection owners (#32)", () => {
  const client = (http: unknown) =>
    new ShutterRestClientService(
      { get: (_key: string, fallback: unknown) => fallback } as any,
      http as any,
    );

  it("sends the collection UID as text and answers the owned UIDs as text", async () => {
    const http = {
      post: jest.fn(() =>
        of({ data: { owned_collection_ids: ["10", "22", 33] } }),
      ),
    };

    const owned = await client(http).addCollectionOwner(36, "22");

    expect(http.post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/internal\/collection-owners$/),
      { user_id: 36, collection_uid: "22" },
    );
    expect(owned).toEqual(["10", "22"]);
  });

  it("encodes the collection UID in the DELETE path", async () => {
    const http = {
      delete: jest.fn(() => of({ data: { owned_collection_ids: ["10"] } })),
    };

    await client(http).removeCollectionOwner(36, "#34E-1");

    expect(http.delete).toHaveBeenCalledWith(
      expect.stringMatching(
        /\/api\/internal\/collection-owners\/36\/%2334E-1$/,
      ),
    );
  });
});

describe("ShutterRestClientService API tokens and user settings (#6)", () => {
  const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIzNiJ9.c2lnbmF0dXJl";
  const calls: {
    name: string;
    verb: "get" | "post" | "put" | "delete";
    url: RegExp;
    call: (client: ShutterRestClientService) => Promise<unknown>;
  }[] = [
    {
      name: "createApiToken",
      verb: "post",
      url: /\/api\/tokens\/create$/,
      call: (c) => c.createApiToken(JWT, "mcp"),
    },
    {
      name: "listApiTokens",
      verb: "get",
      url: /\/api\/tokens$/,
      call: (c) => c.listApiTokens(JWT),
    },
    {
      name: "revokeApiToken",
      verb: "delete",
      url: /\/api\/tokens\/5$/,
      call: (c) => c.revokeApiToken(JWT, 5),
    },
    {
      name: "userSettingsOf",
      verb: "get",
      url: /\/api\/user-settings$/,
      call: (c) => c.userSettingsOf(JWT),
    },
    {
      name: "putUserSettings",
      verb: "put",
      url: /\/api\/user-settings$/,
      call: (c) => c.putUserSettings(JWT, { default_collection_id: "44" }),
    },
  ];

  const clientWith = (respond: jest.Mock) =>
    new ShutterRestClientService(
      { get: (_key: string, fallback: unknown) => fallback } as never,
      { get: respond, post: respond, put: respond, delete: respond } as never,
    );

  it("sends the caller's JWT and keeps Shutter's status", async () => {
    for (const { name, url, call } of calls) {
      const answered = jest.fn(() => of({ data: { from: name } }));
      expect([name, await call(clientWith(answered))]).toEqual([
        name,
        { from: name },
      ]);
      const args = answered.mock.calls[0] as unknown[];
      expect([name, args[0]]).toEqual([name, expect.stringMatching(url)]);
      expect([name, args[args.length - 1]]).toEqual([
        name,
        { headers: { Authorization: `Bearer ${JWT}` } },
      ]);

      const refused = jest.fn(() =>
        throwError(() => ({
          response: { status: 403, data: { message: `no ${name}` } },
        })),
      );
      const refusal = (await call(clientWith(refused)).catch(
        (e) => e,
      )) as HttpException;
      expect([name, refusal.getStatus(), refusal.getResponse()]).toEqual([
        name,
        403,
        { message: `no ${name}` },
      ]);
    }
  });
});

describe("ShutterRestClientService.authenticate", () => {
  const client = (http: unknown) =>
    new ShutterRestClientService(
      { get: (_key: string, fallback: unknown) => fallback } as any,
      http as any,
    );
  const refusal = (status: number, data: unknown, headers = {}) =>
    throwError(() => ({
      response: { status, data, headers },
      config: { data: '{"username":"alice","password":"hunter2-secret"}' },
    }));

  afterEach(() => jest.restoreAllMocks());

  it("sends the client address to Shutter", async () => {
    const http = { post: jest.fn(() => of({ data: { access_token: "t" } })) };

    const answer = await client(http).authenticate(
      "alice",
      "a password",
      "203.0.113.9",
    );

    expect(answer).toEqual({ access_token: "t" });
    expect(http.post).toHaveBeenCalledWith(
      "http://localhost:3004/api/login",
      { username: "alice", password: "a password" },
      { headers: { "X-Client-Address": "203.0.113.9" } },
    );
  });

  it("turns a 429 into SignInLimitedError with the wait", async () => {
    const http = {
      post: jest.fn(() =>
        refusal(429, {
          statusCode: 429,
          message: "Too many sign-in attempts. Try again in 120 seconds.",
          retryAfterSeconds: 120,
        }),
      ),
    };

    const error = await client(http)
      .authenticate("alice", "hunter2-secret", "203.0.113.9")
      .catch((e) => e);

    expect(error).toBeInstanceOf(SignInLimitedError);
    expect(error.retryAfterSeconds).toBe(120);
    expect(error.message).toBe(
      "Too many sign-in attempts. Try again in 120 seconds.",
    );
  });

  it("reads the wait from Retry-After when the body has none, else one minute", async () => {
    const fromHeader = await client({
      post: jest.fn(() => refusal(429, {}, { "retry-after": "240" })),
    })
      .authenticate("alice", "x")
      .catch((e) => e);
    const fromNothing = await client({
      post: jest.fn(() => refusal(429, undefined)),
    })
      .authenticate("alice", "x")
      .catch((e) => e);

    expect(fromHeader.retryAfterSeconds).toBe(240);
    expect(fromNothing.retryAfterSeconds).toBe(60);
  });

  it("keeps a wrong password a plain failure and logs no credentials", async () => {
    const warn = jest
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => {});
    const error = jest
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => {});
    const http = { post: jest.fn(() => refusal(401, {})) };

    const failure = await client(http)
      .authenticate("alice", "hunter2-secret")
      .catch((e) => e);

    expect(failure).not.toBeInstanceOf(SignInLimitedError);
    expect(failure.message).toBe("Authentication failed");
    expect(warn.mock.calls).toEqual([["Shutter refused a sign-in: 401"]]);
    expect(JSON.stringify([warn.mock.calls, error.mock.calls])).not.toContain(
      "hunter2-secret",
    );
  });
});
