import { isNumberUid, writtenTextOf, type Uid } from "@relica/types";
import { INFORMATION_UID } from "../../bootstrapping";
import { CacheService } from "../../cache/cache.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { byFactUid } from "../../graph/uid-order";

/**
 * What a thing that isn't a kind dispatches by, or why it can't. `value` is
 * set for a piece of information stored as a value (no 1225), which the
 * resolver hydrates with its own spec (#1360).
 */
export type IndividualDispatch =
  | { kindUid: Uid; chain: Uid[]; value?: true }
  | { refusal: string };

/**
 * The kind a thing that isn't a kind dispatches by, and the chain its
 * methods (side "individual", 2069 wirings) are looked up on:
 * - an individual by its classification (1225), the lowest fact UID when it
 *   has several, along that kind's lineage;
 * - a value (1726 and no 1225) only when it is a piece of information
 *   (#1186: information is stored as values, the Gellish way, #1121): it
 *   dispatches like an individual of its information kind (its lowest fact
 *   UID 1726 kind under information), along its own lineage without itself,
 *   which holds every kind it is a value of;
 * - any other value (a colour, a unit) takes no methods, and is refused
 *   naming what it is a value of;
 * - a number (a `#` UID, #28) is such a value by its shape, refused with
 *   nothing looked up: a new number has no fact yet.
 * Unscoped, like the rest of dispatch: the method's own reads and writes are
 * scoped.
 */
export async function individualDispatchOf(
  graphService: GraphServicePg,
  cacheService: CacheService,
  uid: Uid,
): Promise<IndividualDispatch> {
  if (isNumberUid(uid)) {
    return {
      refusal: `Entity "${writtenTextOf(uid)}" (${uid}) is a number, so it takes no methods: of the values, only pieces of information do`,
    };
  }
  const classified = await graphService.execQuery<{ rh_object_uid: Uid }>(
    `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1225' ORDER BY ${byFactUid()} LIMIT 1`,
    [uid],
  );
  if (classified?.length) {
    const kindUid = classified[0].rh_object_uid;
    return { kindUid, chain: await cacheService.lineageOf(kindUid) };
  }

  const qualified =
    (await graphService.execQuery<{
      lh_object_name: string;
      rh_object_uid: Uid;
      rh_object_name: string;
    }>(
      `SELECT lh_object_name, rh_object_uid, rh_object_name FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1726' ORDER BY ${byFactUid()}`,
      [uid],
    )) ?? [];
  if (qualified.length === 0) {
    return {
      refusal: `Entity ${uid} has no classification fact — cannot determine kind for method dispatch`,
    };
  }

  const lineage = await cacheService.lineageOf(uid);
  if (lineage.includes(INFORMATION_UID)) {
    for (const row of qualified) {
      const kindUid = row.rh_object_uid;
      if ((await cacheService.lineageOf(kindUid)).includes(INFORMATION_UID)) {
        return {
          kindUid,
          chain: lineage.filter((u) => u !== uid),
          value: true,
        };
      }
    }
  }

  const [first] = qualified;
  const named = (name: string, of: Uid) =>
    name ? `"${name}" (${of})` : `${of}`;
  return {
    refusal: `Entity ${named(first.lh_object_name, uid)} is a value of ${named(first.rh_object_name, first.rh_object_uid)}, so it takes no methods: of the values, only pieces of information do`,
  };
}
