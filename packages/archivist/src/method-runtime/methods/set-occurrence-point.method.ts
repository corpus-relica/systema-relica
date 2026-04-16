import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/** Well-known UIDs */
const PERIOD_IN_TIME_UID = 2064;
const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;

/**
 * setOccurrencePoint — wire a degenerate point-anchor onto an existing
 * occurrence. Models an instantaneous occurrence as a period of zero duration
 * where begin and end collapse to the same point.
 *
 * Produces 7 facts:
 *   1. Period entity classified as period-in-time (via `invoke: create`)
 *   2. Point entity classified as point-in-time (via `invoke: create`)
 *   3. Value qualified as time-unit
 *   4. Point has scale-value = value
 *   5. Period begins at point
 *   6. Period ends at same point (degenerate)
 *   7. Occurrence occurred during period
 */
export const setOccurrencePointMethod: MethodDefinition = {
  name: 'setOccurrencePoint',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'atMs', type: 'number', required: true, description: 'Point timestamp in ms epoch' },
    { name: 'timeUnit', type: 'number', required: false, description: 'Time unit UID (defaults to milliseconds)' },
  ],
  description: 'Wire a degenerate point-anchor onto an existing occurrence',
  definition: `
let $entityRef = $entityUid.$entityName
let $periodInTimeKind = ${PERIOD_IN_TIME_UID}
let $pointInTimeKind = ${POINT_IN_TIME_UID}
let $timeUnit = ${TIME_IN_MILLISECONDS_UID}
let $periodName = str($entityName - period in time)
let $period = invoke: create($periodInTimeKind, name=$periodName)
let $pointName = str($entityName - point in time)
let $point = invoke: create($pointInTimeKind, name=$pointName)
let $value = new($atMs)
$value > 1726 > $timeUnit
$point > 5025 > $value
$period > 1384 > $point
$period > 1281 > $point
$entityRef > 4872 > $period
return $period
`.trim(),
};
