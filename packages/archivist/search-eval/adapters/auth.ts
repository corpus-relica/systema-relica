/**
 * Signing in as benson, the test account, for the search eval (#960). On dev
 * benson is user 36 with collection 1000006985; another install (a fresh
 * Gellish 2020 one, #23) names its own with SEARCH_EVAL_USER_ID and
 * SEARCH_EVAL_COLLECTION. The token comes from SEARCH_EVAL_TOKEN or is minted
 * on Shutter's loopback-only route; it is never printed or written. Portal
 * works out benson's collections from the token itself.
 */
import { isUid } from "@relica/types";
import { AdapterError, Fetch } from "./adapter";

function evalUserId(): number {
  const raw = process.env.SEARCH_EVAL_USER_ID;
  if (!raw) return 36;
  if (!/^[1-9][0-9]*$/.test(raw))
    throw new Error(`SEARCH_EVAL_USER_ID must be a user id, got "${raw}"`);
  return Number(raw);
}

function evalCollection(): string {
  const raw = process.env.SEARCH_EVAL_COLLECTION;
  if (!raw) return "1000006985";
  if (!isUid(raw))
    throw new Error(
      `SEARCH_EVAL_COLLECTION must be a collection UID, got "${raw}"`,
    );
  return raw;
}

/** The eval account as the environment names it, read when called. */
export function evalAccount() {
  return {
    userId: evalUserId(),
    username: "benson",
    email: "benson@example.invalid",
    defaultCollectionId: evalCollection(),
  };
}

export const BENSON = evalAccount();

export async function bensonToken(
  fetchFn: Fetch,
  shutterUrl = process.env.SHUTTER_URL || "http://127.0.0.1:3004",
): Promise<string> {
  if (process.env.SEARCH_EVAL_TOKEN) return process.env.SEARCH_EVAL_TOKEN;
  const response = await fetchFn(`${shutterUrl}/auth/mint-scoped-token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sub: String(BENSON.userId),
      userId: BENSON.userId,
      username: BENSON.username,
      email: BENSON.email,
      admin: false,
      defaultCollectionId: BENSON.defaultCollectionId,
      visibleCollections: [],
    }),
  });
  if (!response.ok)
    throw new AdapterError(
      `Shutter refused to mint benson's token (HTTP ${response.status}); is it running, and is this the box it runs on?`,
    );
  const token = ((await response.json()) as { access_token?: unknown })
    ?.access_token;
  if (typeof token !== "string" || token === "")
    throw new AdapterError("Shutter's answer carried no access_token");
  return token;
}
