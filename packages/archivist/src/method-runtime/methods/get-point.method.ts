import { MethodDefinition } from '../method-runtime.types';

const OCCURRENCE_UID = 193671;

/**
 * getPoint — multi-hop traversal fetching the point-in-time entity anchored
 * to this occurrence and its scale value.
 *
 * Relations walked:
 *   4800 (location in time) — occurrence → point-in-time (direct anchor)
 *   5025 (has scale value)  — point → value
 *
 * Uses the interpreter's query-result fan-out (#694). Returns an empty bag
 * when the occurrence is period-anchored (writes via 4872) or has no
 * temporal anchor at all.
 *
 * Matches the refactored setOccurrencePoint model where a point-in-time
 * occurrence links directly to a point-in-time (550023) via 4800, rather
 * than through a degenerate period.
 *
 * Returns: $points, $values
 */
export const getPointMethod: MethodDefinition = {
  name: 'getPoint',
  kindUid: OCCURRENCE_UID,
  params: [],
  description:
    'Get the point-in-time entity and its scale value for a point-anchored occurrence (multi-hop)',
  returns: [
    { key: 'points', description: 'Point-in-time entities linked via 4800' },
    { key: 'values', description: 'Scale values of points via 5025' },
  ],
  definition: `
let $occ = $entityUid.$entityName
let $points = query: $occ > 4800 > *
let $values = query: $points > 5025 > *
return $points, $values
`.trim(),
};
