import { HttpException } from "@nestjs/common";
import { of, throwError } from "rxjs";
import { ShutterRestClientService } from "./shutter-rest-client.service";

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
    // Shutter (#29) refuses a numeric collection_uid with a 400.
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
    // a number in the answer is no UID: dropped, never converted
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
