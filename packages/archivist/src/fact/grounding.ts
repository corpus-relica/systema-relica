/**
 * A thing can't lose its last defining fact while other facts still mention
 * it (#810): deleting "gizmo is a specialization of device" when that is
 * gizmo's only supertype would leave gizmo undefined, and since every write
 * checks that a thing is defined, nothing could repair it. A defining fact is
 * a 1146 (specialization), 1225 (classification) or 1726 (qualification), or
 * a subtype of one, with the thing on the left.
 *
 * The thing may go entirely: a delete that also removes every other fact
 * about it is allowed (removing a method deletes its classification with its
 * wiring). Defining facts and mentions are counted across all collections,
 * since being defined is a property of the thing; the refusal names only the
 * thing, which the caller can see on the fact they are deleting, so nothing
 * hidden is revealed.
 */

export const DEFINING_RELATIONS = [1146, 1225, 1726];

export class LastDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LastDefinitionError";
  }
}

/**
 * For the thing `$1`: whether a defining fact ($2 = the defining relations
 * with their subtypes) and whether any fact at all, on either side or as a
 * unit, remains besides the facts being deleted ($3). Unscoped and internal
 * only.
 */
export const staysDefinedQuery = `
  SELECT
    EXISTS (
      SELECT 1 FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = ANY($2::bigint[])
        AND fact_uid <> ALL($3::bigint[])
    ) AS defined,
    EXISTS (
      SELECT 1 FROM facts
      WHERE (lh_object_uid = $1 OR rh_object_uid = $1 OR uom_uid = $1)
        AND fact_uid <> ALL($3::bigint[])
    ) AS mentioned
`;

export interface StaysDefined {
  defined: boolean;
  mentioned: boolean;
}

/** Refuse when the thing would be left undefined but still mentioned. */
export function assertStaysDefined(
  thingName: string,
  state: StaysDefined,
): void {
  if (state.defined || !state.mentioned) return;
  throw new LastDefinitionError(
    `"${thingName}" would be left without a supertype or classification. ` +
      `Add its new one first, or delete the whole thing.`,
  );
}

/**
 * The defining relations with every subtype, from the taxonomy cache
 * (`allDescendantsOf` excludes the root itself).
 */
export async function definingRelations(cache: {
  allDescendantsOf(uid: number): Promise<number[]>;
}): Promise<number[]> {
  const cones = await Promise.all(
    DEFINING_RELATIONS.map(async (uid) => [
      uid,
      ...(await cache.allDescendantsOf(uid)).map(Number),
    ]),
  );
  return [...new Set(cones.flat())];
}
