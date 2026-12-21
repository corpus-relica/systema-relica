import { jwtSecretOrExit } from "./jwt-secret";

export const jwtConstants = {
  secret: jwtSecretOrExit(process.env),
};

/**
 * Parse a duration string like '15m', '1h', '7d' into seconds.
 */
function parseDurationToSeconds(duration: string): number {
  const match = duration.match(/^(\d+)([smhd])$/);
  if (!match) return 900; // fallback: 15 minutes
  const value = parseInt(match[1], 10);
  switch (match[2]) {
    case "s":
      return value;
    case "m":
      return value * 60;
    case "h":
      return value * 3600;
    case "d":
      return value * 86400;
    default:
      return 900;
  }
}

const accessTTL = process.env.ACCESS_TOKEN_TTL || "15m";
const refreshTTL = process.env.REFRESH_TOKEN_TTL || "1h";

export const tokenConfig = {
  accessTokenExpiresIn: accessTTL,
  accessTokenExpiresInSeconds: parseDurationToSeconds(accessTTL),
  refreshTokenExpiresIn: refreshTTL,
  refreshTokenExpiresInSeconds: parseDurationToSeconds(refreshTTL),
};
