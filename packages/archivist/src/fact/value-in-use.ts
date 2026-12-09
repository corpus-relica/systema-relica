import { DeleteScope } from "@relica/websocket-contracts";
import { DeleteDeniedError } from "./delete-access";
import { byFactUid } from "../graph/uid-order";

/**
 * A value's link to the kind it qualifies (`value > 1726 > kind`, "teal is a
 * qualification of colour") can't be deleted while another fact mentions the
 * value (#1122): "Zephyr's car-colour is qualified as teal" would point at a
 * teal that is no longer a colour. The value's links to other kinds don't
 * count, since it stays a value of those.
 *
 * The uses are enumerated unscoped, and a use the caller can't see turns the
 * refusal into the usual opaque denial (#898: validate globally, deny
 * opaquely).
 */

export const QUALIFICATION_UID = 1726;

export class ValueInUseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValueInUseError";
  }
}

export interface ValueUse {
  fact_uid: number | string;
  collection_uid: number | string | null;
  lh_object_name: string | null;
  rel_type_name: string | null;
  rh_object_name: string | null;
}

/**
 * The facts that mention the value (`$1`) on either side or as a unit,
 * besides the facts being deleted (`$2`) and the value's own 1726 links.
 * Unscoped and internal only.
 */
export const valueUsesQuery = `
  SELECT fact_uid, collection_uid, lh_object_name, rel_type_name, rh_object_name
  FROM facts
  WHERE (lh_object_uid = $1 OR rh_object_uid = $1 OR uom_uid = $1)
    AND fact_uid <> ALL($2::text[])
    AND NOT (lh_object_uid = $1 AND rel_type_uid = '${QUALIFICATION_UID}')
  ORDER BY ${byFactUid()}
`;

export const isQualification = (fact: { rel_type_uid: unknown }) =>
  Number(fact.rel_type_uid) === QUALIFICATION_UID;

const isVisible = (
  collectionUid: unknown,
  scope: DeleteScope | null,
): boolean => {
  if (scope === null) return true;
  // pg returns bigint columns as strings; 0/NULL is global, readable by all.
  const collection = Number(collectionUid ?? 0);
  return !collection || scope.visibleCollections.includes(collection);
};

const describe = (use: ValueUse) =>
  `${use.lh_object_name ?? "?"} ${use.rel_type_name ?? "?"} ${
    use.rh_object_name ?? "?"
  } (fact ${use.fact_uid})`;

const SHOWN = 3;

/**
 * Refuse deleting `value`'s link while `uses` remain: one message naming the
 * uses, or the opaque denial if any is hidden from the caller.
 */
export function assertValueUnused(
  valueName: string,
  uses: ValueUse[],
  scope: DeleteScope | null,
): void {
  if (!uses.length) return;
  if (uses.some((use) => !isVisible(use.collection_uid, scope))) {
    throw new DeleteDeniedError();
  }

  const listed = uses.slice(0, SHOWN).map(describe);
  const more = uses.length - listed.length;
  const which =
    uses.length === 1
      ? `another fact, so it can't be deleted: ${listed[0]}. Remove that fact first.`
      : `${uses.length} other facts, so it can't be deleted: ${listed.join("; ")}${
          more ? `; and ${more} more` : ""
        }. Remove those first.`;
  throw new ValueInUseError(`"${valueName}" is still used by ${which}`);
}
