import type { Uid } from "@relica/types";
import { byFactUid } from "../graph/uid-order";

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
