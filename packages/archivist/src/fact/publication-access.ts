import type { Uid } from "@relica/types";
import type { DeleteScope } from "@relica/websocket-contracts";
import type { RunQuery } from "./grounding";
import { MEMBERSHIP_REL, publicGroupQuery } from "./public-collections";

export const PUBLICATION_NOT_GLOBAL_MESSAGE =
  "A collection is made public by a global fact: write its membership of the public collections without a collection";

export class PublicationRefusedError extends Error {
  constructor() {
    super(PUBLICATION_NOT_GLOBAL_MESSAGE);
    this.name = "PublicationRefusedError";
  }
}

export interface PublicationFact {
  lh_object_uid?: unknown;
  rel_type_uid?: unknown;
  rh_object_uid?: unknown;
  collection_uid?: unknown;
}

export type PublicationVerdict = "allowed" | "denied" | "not-global";

const isMembership = (fact: PublicationFact) =>
  String(fact?.rel_type_uid) === MEMBERSHIP_REL;

/**
 * Answers whether the caller may write this fact: anything but a membership of
 * the public collections passes; that one needs an admin who can see the
 * collection it names, and a global fact. A null `scope` always passes.
 */
export function judgePublication(
  fact: PublicationFact,
  publicGroup: Uid | null,
  scope: DeleteScope | null,
): PublicationVerdict {
  if (scope === null || publicGroup === null) return "allowed";
  if (!isMembership(fact) || String(fact.rh_object_uid) !== publicGroup) {
    return "allowed";
  }
  const seen = scope.visibleCollections.includes(String(fact.lh_object_uid));
  if (!scope.isAdmin || !seen) return "denied";
  return fact.collection_uid == null ? "allowed" : "not-global";
}

/**
 * Throws unless the caller may make every collection these facts would publish
 * public: the error of `denied` when they may not publish it,
 * PublicationRefusedError when the fact isn't global.
 */
export async function assertPublicationAllowed(
  run: RunQuery,
  facts: PublicationFact[],
  scope: DeleteScope | null,
  denied: () => Error,
): Promise<void> {
  if (scope === null) return;
  const memberships = facts.filter(isMembership);
  if (memberships.length === 0) return;
  const [group] = (await run(publicGroupQuery, [])) as { uid: Uid }[];
  for (const fact of memberships) {
    const verdict = judgePublication(fact, group?.uid ?? null, scope);
    if (verdict === "denied") throw denied();
    if (verdict === "not-global") throw new PublicationRefusedError();
  }
}
