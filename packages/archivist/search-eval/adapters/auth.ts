/**
 * Signing in as benson, the test account (user 36, collection 1000006985),
 * for the search eval (#960). The token comes from SEARCH_EVAL_TOKEN or is
 * minted on Shutter's loopback-only route; it is never printed or written.
 * Portal works out benson's collections from the token itself.
 */
import { AdapterError, Fetch } from "./adapter";

export const BENSON = {
  userId: 36,
  username: "benson",
  email: "benson@example.invalid",
  defaultCollectionId: "1000006985",
};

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
