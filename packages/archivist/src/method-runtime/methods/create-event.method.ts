import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/** Well-known UIDs */
const PERIOD_IN_TIME_UID = 2064;
const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;

/**
 * createEvent — create an occurrence with optional participants and time period.
 *
 * Creates:
 *   1. Classification fact: new event → 1225 → kindUid
 *   2. Involvement facts: event → 5644 → each participant (via for_each)
 *   3. (If startTime provided) Full period chain:
 *      - Period entity → 1225 → 2064 (period in time)
 *      - Start point → 1225 → 550023 (point in time)
 *      - Start value → 1726 → time unit (qualification)
 *      - Start point → 5025 → start value (scale-value)
 *      - End point → 1225 → 550023
 *      - End value → 1726 → time unit
 *      - End point → 5025 → end value
 *      - Period → 1384 → start point
 *      - Period → 1281 → end point
 *      - Event → 4872 → period
 */
export const createEventMethod: MethodDefinition = {
  name: 'createEvent',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'name', type: 'string', required: true, description: 'Name of the event' },
    { name: 'kindUid', type: 'number', required: true, description: 'UID of the occurrence kind (e.g., meeting)' },
    { name: 'participants', type: 'number', required: false, description: 'Array of participant entity UIDs' },
    { name: 'startTime', type: 'string', required: false, description: 'Start timestamp as ms epoch string' },
    { name: 'endTime', type: 'string', required: false, description: 'End timestamp as ms epoch string' },
  ],
  description: 'Create an occurrence with optional participants and time period',
  definition: `
let $kind = $kindUid.$kindName
let $periodInTime = ${PERIOD_IN_TIME_UID}
let $pointInTime = ${POINT_IN_TIME_UID}
let $timeUnit = ${TIME_IN_MILLISECONDS_UID}
let $event = new($name)
$event > 1225 > $kind
for_each $p in $participants:
  $event > 5644 > $p
guard: $startTime exists
let $period = new($name - period in time)
$period > 1225 > $periodInTime
let $startPoint = new($name - start point)
$startPoint > 1225 > $pointInTime
let $startValue = new($startTime)
$startValue > 1726 > $timeUnit
$startPoint > 5025 > $startValue
let $endPoint = new($name - end point)
$endPoint > 1225 > $pointInTime
let $endValue = new($endTime)
$endValue > 1726 > $timeUnit
$endPoint > 5025 > $endValue
$period > 1384 > $startPoint
$period > 1281 > $endPoint
$event > 4872 > $period
return $event
`.trim(),
};
