import { of } from "rxjs";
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
