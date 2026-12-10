import type { Uid } from "@relica/types";
// What the graph shows for a fact's thing or relation when the fact carries no
// name for it (#1371): the words Viewfinder's FactPanel uses. A name that is
// there, even an empty one, is shown as it is.
export const entityLabel = (uid: Uid, name?: string | null): string =>
  name ?? `Entity ${uid}`;

export const relationLabel = (uid: Uid, name?: string | null): string =>
  name ?? `Relation ${uid}`;
