import {
  clientAddressOf,
  isLoopbackAddress,
  normaliseAddress,
} from "./client-address";

describe("clientAddressOf", () => {
  it("trusts the forwarded address only from a loopback caller", () => {
    expect(clientAddressOf("127.0.0.1", "203.0.113.9")).toBe("203.0.113.9");
    expect(clientAddressOf("::ffff:127.0.0.1", "2001:db8::7")).toBe(
      "2001:db8::7",
    );
    expect(clientAddressOf("::1", "203.0.113.9")).toBe("203.0.113.9");
    expect(clientAddressOf("198.51.100.4", "203.0.113.9")).toBe("198.51.100.4");
    expect(clientAddressOf("::ffff:198.51.100.4", "203.0.113.9")).toBe(
      "198.51.100.4",
    );
  });

  it("falls back to the caller's own address when the forwarded one is missing or not an address", () => {
    expect(clientAddressOf("127.0.0.1", undefined)).toBe("127.0.0.1");
    expect(clientAddressOf("127.0.0.1", "admin\nSign-in succeeded")).toBe(
      "127.0.0.1",
    );
    expect(clientAddressOf("127.0.0.1", ["203.0.113.9", "10.0.0.1"])).toBe(
      "127.0.0.1",
    );
    expect(clientAddressOf(undefined, "203.0.113.9")).toBe("unknown");
  });
});

describe("isLoopbackAddress", () => {
  it("accepts the loopback addresses and nothing else", () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("::1")).toBe(true);
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("10.0.0.1")).toBe(false);
    expect(isLoopbackAddress("127.0.0.1.evil")).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);
  });
});

describe("normaliseAddress", () => {
  it("strips the IPv4-mapped prefix and reads anything else that is not an address as unknown", () => {
    expect(normaliseAddress("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(normaliseAddress(" 203.0.113.9 ")).toBe("203.0.113.9");
    expect(normaliseAddress("not an address")).toBe("unknown");
  });
});
