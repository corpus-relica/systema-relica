import { isIP } from "net";

export const CLIENT_ADDRESS_HEADER = "X-Client-Address";

const UNKNOWN_ADDRESS = "unknown";
const MAPPED_IPV4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

function plainAddress(address: unknown): string {
  if (typeof address !== "string") return UNKNOWN_ADDRESS;
  const trimmed = address.trim();
  const mapped = MAPPED_IPV4.exec(trimmed);
  const plain = mapped ? mapped[1] : trimmed;
  return isIP(plain) ? plain : UNKNOWN_ADDRESS;
}

function isLoopback(address: string): boolean {
  return address === "::1" || /^127\./.test(address);
}

export function clientAddressOf(
  socketAddress: unknown,
  xRealIp: unknown,
): string {
  const peer = plainAddress(socketAddress);
  if (!isLoopback(peer)) return peer;
  const forwarded = plainAddress(xRealIp);
  return forwarded === UNKNOWN_ADDRESS ? peer : forwarded;
}
