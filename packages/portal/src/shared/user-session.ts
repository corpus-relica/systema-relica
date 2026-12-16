import { ForbiddenException } from "@nestjs/common";
import { AuthenticatedRequest } from "./middleware/auth.middleware";

export const USER_SESSION_REQUIRED_MESSAGE =
  "Sign in with your username and password for this: a guest session or an API token can't use it";

const isSignedInUser = (userId: unknown): boolean =>
  /^[1-9]\d*$/.test(String(userId ?? ""));

const isSessionJwt = (credential: unknown): credential is string =>
  typeof credential === "string" &&
  !credential.startsWith("srt_") &&
  credential.split(".").length === 3;

/**
 * The JWT of a signed-in user's own session, to forward to Shutter.
 * Throws 403 for a guest session or one signed in with an API token.
 */
export function userSessionJwt(user: AuthenticatedRequest["user"]): string {
  if (!isSignedInUser(user?.userId) || !isSessionJwt(user?.jwt)) {
    throw new ForbiddenException(USER_SESSION_REQUIRED_MESSAGE);
  }
  return user.jwt;
}
