import { isIP } from "net";

export const CLIENT_ADDRESS_HEADER = "x-client-address";

const UNKNOWN_ADDRESS = "unknown";
const MAPPED_IPV4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

export function normaliseAddress(address: unknown): string {
  if (typeof address !== "string") return UNKNOWN_ADDRESS;
  const trimmed = address.trim();
  const mapped = MAPPED_IPV4.exec(trimmed);
  const plain = mapped ? mapped[1] : trimmed;
  return isIP(plain) ? plain : UNKNOWN_ADDRESS;
}

export function isLoopbackAddress(address: unknown): boolean {
  const plain = normaliseAddress(address);
  return plain === "::1" || /^127\./.test(plain);
}

export function clientAddressOf(peer: unknown, forwarded: unknown): string {
  if (!isLoopbackAddress(peer)) return normaliseAddress(peer);
  const stated = normaliseAddress(forwarded);
  return stated === UNKNOWN_ADDRESS ? normaliseAddress(peer) : stated;
}
