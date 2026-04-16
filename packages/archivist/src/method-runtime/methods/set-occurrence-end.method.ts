import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/** Well-known UIDs */
const PERIOD_IN_TIME_UID = 2064;
const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;

/**
 * setOccurrenceEnd — wire a single-endpoint end-anchor onto an existing
 * occurrence or state. Creates a new period with only the end point bound.
 *
 * Each call creates its OWN period entity (lazy single-endpoint semantics).
 * Used by `transitionState` (end of fromState) and `exitState`. A fully
 * transitioned state has TWO `4872` facts: one begin-only period (from
 * enterStateAt) and one end-only period (from transitionState/exitState).
 *
 * Produces 6 facts:
 *   1. Period entity classified as period-in-time (via `invoke: create`)
 *   2. Point entity classified as point-in-time (via `invoke: create`)
 *   3. Value qualified as time-unit (1726)
 *   4. Point has scale-value = value (5025)
 *   5. Period terminates at point (1281)
 *   6. Occurrence occurred during period (4872)
 *
 * Registered on BOTH Occurrence (193671) and State (790123).
 */
export const setOccurrenceEndMethod: MethodDefinition = {
  name: 'setOccurrenceEnd',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'atMs', type: 'number', required: true, description: 'End timestamp in ms epoch' },
    { name: 'timeUnit', type: 'number', required: false, description: 'Time unit UID (defaults to milliseconds)' },
  ],
  description: 'Wire a single-endpoint end-anchor onto an occurrence or state',
  definition: `
let $entityRef = $entityUid.$entityName
let $periodInTimeKind = ${PERIOD_IN_TIME_UID}
let $pointInTimeKind = ${POINT_IN_TIME_UID}
let $timeUnit = ${TIME_IN_MILLISECONDS_UID}
let $periodName = str($entityName - end period)
let $period = invoke: create($periodInTimeKind, name=$periodName)
let $pointName = str($entityName - end point)
let $point = invoke: create($pointInTimeKind, name=$pointName)
let $value = new($atMs)
$value > 1726 > $timeUnit
$point > 5025 > $value
$period > 1281 > $point
$entityRef > 4872 > $period
return $period
`.trim(),
};
