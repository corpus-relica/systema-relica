import { clientAddressOf } from "./client-address";

describe("clientAddressOf", () => {
  it("reads X-Real-IP only when the direct peer is loopback", () => {
    expect(clientAddressOf("127.0.0.1", "203.0.113.9")).toBe("203.0.113.9");
    expect(clientAddressOf("::ffff:127.0.0.1", "203.0.113.9")).toBe(
      "203.0.113.9",
    );
    expect(clientAddressOf("::1", "2001:db8::7")).toBe("2001:db8::7");
    expect(clientAddressOf("198.51.100.4", "203.0.113.9")).toBe("198.51.100.4");
    expect(clientAddressOf("::ffff:198.51.100.4", "203.0.113.9")).toBe(
      "198.51.100.4",
    );
  });

  it("uses the peer's own address when X-Real-IP is missing or not an address", () => {
    expect(clientAddressOf("127.0.0.1", undefined)).toBe("127.0.0.1");
    expect(clientAddressOf("127.0.0.1", "203.0.113.9, 10.0.0.1")).toBe(
      "127.0.0.1",
    );
    expect(clientAddressOf("127.0.0.1", ["203.0.113.9"])).toBe("127.0.0.1");
    expect(clientAddressOf(undefined, "203.0.113.9")).toBe("unknown");
  });
});
