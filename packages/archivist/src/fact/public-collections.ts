import type { Uid } from "@relica/types";
import { byFactUid } from "../graph/uid-order";
import type { RunQuery } from "./grounding";

export const MEMBERSHIP_REL: Uid = "1227";

export const publicGroupQuery = `
  SELECT lh_object_uid AS uid FROM facts
   WHERE lh_object_name = 'public fact collections'
     AND rel_type_uid = '1225' AND rh_object_uid = '1330'
     AND collection_uid IS NULL
   ORDER BY ${byFactUid()}
   LIMIT 1
`;

export const publicCollectionsQuery = `
  SELECT DISTINCT lh_object_uid AS uid FROM facts
   WHERE rel_type_uid = '${MEMBERSHIP_REL}'
     AND collection_uid IS NULL
     AND rh_object_uid = (${publicGroupQuery})
   ORDER BY uid
`;

/**
 * Answers the collections whose facts a caller sees: the ones they list, and
 * every public one, which everyone sees whatever their list says.
 */
export async function seenBy(
  run: RunQuery,
  visible: readonly Uid[],
): Promise<Uid[]> {
  const rows = await run(publicCollectionsQuery, []);
  return [...new Set([...visible, ...rows.map((row) => row.uid as Uid)])];
}
