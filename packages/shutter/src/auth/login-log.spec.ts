import {
  sanitiseForLog,
  signInFailedLine,
  signInRefusedLine,
  signInSucceededLine,
} from "./login-log";

describe("sanitiseForLog", () => {
  it("removes control characters and newlines and cuts long usernames", () => {
    expect(sanitiseForLog("a\u2028b\u0000c\u001b[31m")).toBe('"a?b?c?[31m"');
    expect(sanitiseForLog('al"ice')).toBe('"al\\"ice"');
    expect(sanitiseForLog("x".repeat(500))).toBe(`"${"x".repeat(64)}"`);
    expect(sanitiseForLog({ $ne: "" })).toBe('""');
  });
});

describe("sign-in log lines", () => {
  const attempt = { username: "alice", address: "203.0.113.9" };

  it("carry the username and address and take no password", () => {
    expect(signInFailedLine(attempt)).toBe(
      'Sign-in failed: username="alice" address="203.0.113.9"',
    );
    expect(signInSucceededLine(attempt)).toBe(
      'Sign-in succeeded: username="alice" address="203.0.113.9"',
    );
    expect(signInRefusedLine(attempt, 60)).toBe(
      'Sign-in refused, too many failed attempts: username="alice" address="203.0.113.9" retryAfterSeconds=60',
    );
    expect(signInFailedLine.length).toBe(1);
    expect(signInSucceededLine.length).toBe(1);
    expect(signInRefusedLine.length).toBe(2);
  });

  it("keep an injected line break inside the quoted username", () => {
    const line = signInFailedLine({
      username: 'x" address="1.2.3.4"\nSign-in succeeded: username="admin',
      address: "203.0.113.9",
    });

    expect(line.split("\n")).toHaveLength(1);
    expect(line.endsWith('address="203.0.113.9"')).toBe(true);
  });
});
