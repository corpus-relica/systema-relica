import type { Uid } from "@relica/types";
// What a list or copy of facts shows for a thing or relation when the fact
// carries no name for it (#1371): the words FactPanel uses. A name that is
// there, even an empty one, is shown as it is. 3d-graph-ui labels its nodes
// and edges the same way (its own `factLabels.ts`).
export const entityLabel = (uid: Uid, name?: string | null): string =>
  name ?? `Entity ${uid}`;

export const relationLabel = (uid: Uid, name?: string | null): string =>
  name ?? `Relation ${uid}`;
