import { LoginThrottle, normaliseUsername } from "./login-throttle";

const MINUTE = 60_000;

function throttleAt(start = 0, options = {}) {
  const clock = { now: start };
  const throttle = new LoginThrottle({ now: () => clock.now, ...options });
  return { clock, throttle };
}

function fail(throttle: LoginThrottle, username: string, times: number) {
  return Array.from({ length: times }, () => throttle.begin(username));
}

describe("LoginThrottle", () => {
  it("refuses the sixth attempt for one username after five failures", () => {
    const { throttle } = throttleAt();

    const firstFive = fail(throttle, "alice", 5);
    const sixth = throttle.begin("alice");

    expect(firstFive).toEqual(Array(5).fill({ allowed: true }));
    expect(sixth).toEqual({ allowed: false, retryAfterMs: MINUTE });
    expect(throttle.begin("bob")).toEqual({ allowed: true });
    expect(throttle.begin(" ALICE ")).toEqual({
      allowed: false,
      retryAfterMs: MINUTE,
    });
  });

  it("doubles the wait with each further failure up to the 15 minute cap", () => {
    const { clock, throttle } = throttleAt();
    fail(throttle, "alice", 5);
    const waits: number[] = [];

    for (let round = 0; round < 7; round++) {
      const refused = throttle.begin("alice") as {
        allowed: false;
        retryAfterMs: number;
      };
      expect(refused.allowed).toBe(false);
      waits.push(refused.retryAfterMs / MINUTE);
      clock.now += refused.retryAfterMs;
      expect(throttle.begin("alice")).toEqual({ allowed: true });
    }

    expect(waits).toEqual([1, 2, 4, 8, 15, 15, 15]);
  });

  it("allows an attempt once the wait has passed and does not count refused attempts", () => {
    const { clock, throttle } = throttleAt();
    fail(throttle, "alice", 5);

    const refusals = fail(throttle, "alice", 50);
    clock.now += MINUTE - 1;
    const justBefore = throttle.begin("alice");
    clock.now += 1;
    const afterTheWait = throttle.begin("alice");
    const next = throttle.begin("alice");

    expect(refusals.every((verdict) => !verdict.allowed)).toBe(true);
    expect(justBefore).toEqual({ allowed: false, retryAfterMs: 1 });
    expect(afterTheWait).toEqual({ allowed: true });
    expect(next).toEqual({ allowed: false, retryAfterMs: 2 * MINUTE });
  });

  it("clears the username count on a success", () => {
    const { clock, throttle } = throttleAt();
    fail(throttle, "alice", 5);
    clock.now += MINUTE;

    expect(throttle.begin("alice")).toEqual({ allowed: true });
    throttle.recordSuccess("Alice");

    expect(fail(throttle, "alice", 5)).toEqual(
      Array(5).fill({ allowed: true }),
    );
    expect(throttle.begin("alice")).toEqual({
      allowed: false,
      retryAfterMs: MINUTE,
    });
  });

  it("forgets failures once 15 minutes have passed since the first one", () => {
    const { clock, throttle } = throttleAt();
    fail(throttle, "alice", 4);

    clock.now += 15 * MINUTE;

    expect(fail(throttle, "alice", 5)).toEqual(
      Array(5).fill({ allowed: true }),
    );
    expect(throttle.begin("alice").allowed).toBe(false);
  });

  it("does not lock for one failure every 14 minutes", () => {
    const { clock, throttle } = throttleAt();

    const verdicts = Array.from({ length: 20 }, () => {
      const verdict = throttle.begin("alice");
      clock.now += 14 * MINUTE;
      return verdict;
    });

    expect(verdicts).toEqual(Array(20).fill({ allowed: true }));
  });

  it("keeps a locked entry past the window until its wait is over", () => {
    const { clock, throttle } = throttleAt();
    fail(throttle, "alice", 4);
    clock.now += 14 * MINUTE + 30_000;
    throttle.begin("alice");

    clock.now += 45_000;
    const pastTheWindow = throttle.begin("alice");
    clock.now += 15_000;
    const afterTheWait = throttle.begin("alice");
    const next = throttle.begin("alice");

    expect(pastTheWindow).toEqual({ allowed: false, retryAfterMs: 15_000 });
    expect(afterTheWait).toEqual({ allowed: true });
    expect(next).toEqual({ allowed: false, retryAfterMs: 2 * MINUTE });
  });

  it("counts an attempt when it begins so the sixth concurrent one is refused", () => {
    const { throttle } = throttleAt();

    const begun = fail(throttle, "alice", 10);

    expect(begun.filter((verdict) => verdict.allowed)).toHaveLength(5);
    expect(begun.slice(5)).toEqual(
      Array(5).fill({ allowed: false, retryAfterMs: MINUTE }),
    );
  });

  it("keeps its map within the entry cap under a flood of distinct usernames", () => {
    const { throttle } = throttleAt(0, { maxEntries: 100 });
    fail(throttle, "alice", 5);

    for (let i = 0; i < 1000; i++) throttle.begin(`flood-${i}`);

    expect(throttle.size).toBe(100);
    expect(throttle.begin("alice").allowed).toBe(false);
  });
});

describe("normaliseUsername", () => {
  it("folds case, width and surrounding space, cuts long names and reads a non-string as empty", () => {
    expect(normaliseUsername("  Ａlice ")).toBe("alice");
    expect(normaliseUsername("a".repeat(300))).toHaveLength(256);
    expect(normaliseUsername({ $ne: "" })).toBe("");
  });
});
