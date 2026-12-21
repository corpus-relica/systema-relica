import { signInFailureOf } from "./signInFailure";

describe("signInFailureOf", () => {
  it("says how long to wait after a 429", () => {
    expect(signInFailureOf(429, { retryAfterSeconds: 60 })).toEqual({
      status: 429,
      message: "Too many sign-in attempts. Try again in 1 minute.",
    });
    expect(signInFailureOf(429, { retryAfterSeconds: 61 }).message).toBe(
      "Too many sign-in attempts. Try again in 2 minutes.",
    );
    expect(signInFailureOf(429, { retryAfterSeconds: 900 }).message).toBe(
      "Too many sign-in attempts. Try again in 15 minutes.",
    );
    expect(signInFailureOf(429, { retryAfterSeconds: 12.2 }).message).toBe(
      "Too many sign-in attempts. Try again in 13 seconds.",
    );
    expect(signInFailureOf(429, { retryAfterSeconds: 1 }).message).toBe(
      "Too many sign-in attempts. Try again in 1 second.",
    );
  });

  it("says one minute when a 429 states no usable wait", () => {
    for (const body of [null, undefined, {}, { retryAfterSeconds: "soon" }]) {
      expect(signInFailureOf(429, body).message).toBe(
        "Too many sign-in attempts. Try again in 1 minute.",
      );
    }
  });

  it("keeps the wrong-password message for other statuses", () => {
    for (const status of [400, 401, 403, 500, 502]) {
      expect(signInFailureOf(status, { retryAfterSeconds: 60 })).toEqual({
        status: 401,
        message: "Invalid username or password",
      });
    }
  });
});
