import {
  DEBUG_RESET_PATH,
  DEBUG_SECRET_HEADER,
  postDebugReset,
} from "../debugReset";

function fakeHttp(answer: unknown) {
  return { post: jest.fn().mockResolvedValue({ data: answer }) };
}

describe("postDebugReset", () => {
  it("sends the typed secret as x-debug-secret", async () => {
    const http = fakeHttp({ success: true });

    const result = await postDebugReset(http as any, "typed-secret");

    expect(http.post).toHaveBeenCalledWith(
      DEBUG_RESET_PATH,
      {},
      { headers: { [DEBUG_SECRET_HEADER]: "typed-secret" } },
    );
    expect(DEBUG_SECRET_HEADER).toBe("x-debug-secret");
    expect(DEBUG_RESET_PATH).toBe("/api/prism/debug/reset-system");
    expect(result).toEqual({ success: true });
  });

  it("sends no secret header when none is typed", async () => {
    const http = fakeHttp({ success: false, error: "Invalid debug secret" });

    const result = await postDebugReset(http as any, "");

    expect(http.post).toHaveBeenCalledWith(DEBUG_RESET_PATH, {}, undefined);
    expect(result).toEqual({ success: false, error: "Invalid debug secret" });
  });
});
