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
