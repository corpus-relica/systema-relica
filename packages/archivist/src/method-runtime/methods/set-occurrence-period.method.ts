import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/** Well-known UIDs */
const PERIOD_IN_TIME_UID = 2064;
const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;

/**
 * setOccurrencePeriod — wire a full period-in-time chain onto an existing
 * occurrence entity.
 *
 * Produces 10 facts (identical signature to the period block in createEvent):
 *   1. Period entity classified as period-in-time (via `invoke: create`)
 *   2. Start point classified as point-in-time (via `invoke: create`)
 *   3. Start value qualified as time-unit
 *   4. Start point has scale-value = start value
 *   5. End point classified as point-in-time (via `invoke: create`)
 *   6. End value qualified as time-unit
 *   7. End point has scale-value = end value
 *   8. Period begins at start point
 *   9. Period ends at end point
 *  10. Occurrence occurred during period
 */
export const setOccurrencePeriodMethod: MethodDefinition = {
  name: 'setOccurrencePeriod',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'beginMs', type: 'number', required: true, description: 'Start timestamp in ms epoch' },
    { name: 'endMs', type: 'number', required: true, description: 'End timestamp in ms epoch' },
    { name: 'timeUnit', type: 'number', required: false, description: 'Time unit UID (defaults to milliseconds)' },
  ],
  description: 'Wire a period-in-time chain onto an existing occurrence',
  definition: `
let $entityRef = $entityUid.$entityName
let $periodInTimeKind = ${PERIOD_IN_TIME_UID}
let $pointInTimeKind = ${POINT_IN_TIME_UID}
let $timeUnit = ${TIME_IN_MILLISECONDS_UID}
let $periodName = str($entityName - period in time)
let $period = invoke: create($periodInTimeKind, name=$periodName)
let $startPointName = str($entityName - start point)
let $startPoint = invoke: create($pointInTimeKind, name=$startPointName)
let $startValue = new($beginMs)
$startValue > 1726 > $timeUnit
$startPoint > 5025 > $startValue
let $endPointName = str($entityName - end point)
let $endPoint = invoke: create($pointInTimeKind, name=$endPointName)
let $endValue = new($endMs)
$endValue > 1726 > $timeUnit
$endPoint > 5025 > $endValue
$period > 1384 > $startPoint
$period > 1281 > $endPoint
$entityRef > 4872 > $period
return $period
`.trim(),
};
