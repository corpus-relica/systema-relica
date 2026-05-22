import { MethodDefinition } from '../method-runtime.types';

const ANYTHING_UID = 730000;

const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;

/**
 * findOrCreatePoint — intern a point-in-time entity by canonical name.
 *
 * One entity per distinct (value, unit) pair. Uses `findOrNew` to look up
 * by canonical name `"<valueMs>·<unitUid>"` under classification 550023.
 * If found, returns the existing entity with zero new facts.
 * If not found, creates the entity and wires structural facts:
 *   1. Classification fact: point → 1225 → point-in-time kind
 *   2. Qualification fact: value → 1726 → time unit
 *   3. Scale-value fact: point → 5025 → value
 *
 * Registered on ANYTHING_UID (730000) because point-in-time is aspect-rooted;
 * the lineage walk from a point entity needs to reach this method via the
 * supertype chain through ANYTHING.
 */
export const findOrCreatePointMethod: MethodDefinition = {
  name: 'findOrCreatePoint',
  kindUid: ANYTHING_UID,
  params: [
    { name: 'valueMs', type: 'number', required: true, description: 'Timestamp value (ms epoch or raw numeric)' },
    { name: 'unitUid', type: 'number', required: true, description: `Time unit UID (e.g. ${TIME_IN_MILLISECONDS_UID} for milliseconds)` },
  ],
  description: 'Intern a point-in-time entity: one entity per distinct (value, unit) pair',
  returns: [{ key: 'point', description: 'The interned point-in-time entity' }],
  definition: `
let $pointInTimeKind = ${POINT_IN_TIME_UID}
let $timeUnit = $unitUid.$unitName
let $point = findOrNew($valueMs·$unitUid, 1225, $pointInTimeKind)
let $value = new($valueMs)
let $existingValue = query: $point > 5025 > *
if: $existingValue not_exists
  $point > 1225 > $pointInTimeKind
  $value > 1726 > $timeUnit
  $point > 5025 > $value
return $point
`.trim(),
};
