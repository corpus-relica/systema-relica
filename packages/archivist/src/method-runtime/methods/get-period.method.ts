import { MethodDefinition } from '../method-runtime.types';

const OCCURRENCE_UID = 193671;

/**
 * getPeriod — multi-hop traversal fetching the period entity anchored to this
 * occurrence, plus its endpoints and scale values.
 *
 * Relations walked:
 *   4872 (happens during) — occurrence → period
 *   1384 (begins at)      — period → start point
 *   1281 (terminates at)  — period → end point
 *   5025 (has scale value)— point → value
 *
 * Uses the interpreter's query-result fan-out (#694): each downstream
 * query binding takes its lh from the prior binding's result set. If the
 * occurrence has no period the first query returns empty and all downstream
 * queries short-circuit to empty — graceful empty-bag return.
 *
 * Returns: $periods, $startPoints, $startValues, $endPoints, $endValues
 * Consumer (frontend or pull layer) resolves each ref.
 */
export const getPeriodMethod: MethodDefinition = {
  name: 'getPeriod',
  kindUid: OCCURRENCE_UID,
  params: [],
  description:
    'Get the period entity and its endpoints + values for this occurrence (multi-hop)',
  returns: [
    { key: 'periods', description: 'Period entities linked via 4872' },
    { key: 'startPoints', description: 'Begin point entities linked via 1384' },
    { key: 'startValues', description: 'Scale values of begin points via 5025' },
    { key: 'endPoints', description: 'End point entities linked via 1281' },
    { key: 'endValues', description: 'Scale values of end points via 5025' },
  ],
  definition: `
let $occ = $entityUid.$entityName
let $periods = query: $occ > 4872 > *
let $startPoints = query: $periods > 1384 > *
let $startValues = query: $startPoints > 5025 > *
let $endPoints = query: $periods > 1281 > *
let $endValues = query: $endPoints > 5025 > *
return $periods, $startPoints, $startValues, $endPoints, $endValues
`.trim(),
};
