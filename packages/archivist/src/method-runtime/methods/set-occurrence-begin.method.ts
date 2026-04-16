import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/** Well-known UIDs */
const PERIOD_IN_TIME_UID = 2064;
const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;

/**
 * setOccurrenceBegin — wire a single-endpoint begin-anchor onto an existing
 * occurrence or state. Creates a new open-ended period with only the begin
 * point bound (no end point yet — semantically valid in Gellish for an
 * ongoing state or occurrence).
 *
 * Each call creates its OWN period entity (lazy single-endpoint semantics).
 * If the occurrence already has a period, this adds a second `4872` fact.
 * Downstream read logic must aggregate across multiple periods if needed.
 *
 * Produces 6 facts:
 *   1. Period entity classified as period-in-time (via `invoke: create`)
 *   2. Point entity classified as point-in-time (via `invoke: create`)
 *   3. Value qualified as time-unit (1726)
 *   4. Point has scale-value = value (5025)
 *   5. Period begins at point (1384)
 *   6. Occurrence occurred during period (4872)
 *
 * Registered on BOTH Occurrence (193671) and State (790123) so that
 * State-rooted methods can dispatch-reach this helper via invoke:.
 */
export const setOccurrenceBeginMethod: MethodDefinition = {
  name: 'setOccurrenceBegin',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'atMs', type: 'number', required: true, description: 'Begin timestamp in ms epoch' },
    { name: 'timeUnit', type: 'number', required: false, description: 'Time unit UID (defaults to milliseconds)' },
  ],
  description: 'Wire a single-endpoint begin-anchor (open-ended period) onto an occurrence or state',
  definition: `
let $entityRef = $entityUid.$entityName
let $periodInTimeKind = ${PERIOD_IN_TIME_UID}
let $pointInTimeKind = ${POINT_IN_TIME_UID}
let $timeUnit = ${TIME_IN_MILLISECONDS_UID}
let $periodName = str($entityName - begin period)
let $period = invoke: create($periodInTimeKind, name=$periodName)
let $pointName = str($entityName - begin point)
let $point = invoke: create($pointInTimeKind, name=$pointName)
let $value = new($atMs)
$value > 1726 > $timeUnit
$point > 5025 > $value
$period > 1384 > $point
$entityRef > 4872 > $period
return $period
`.trim(),
};
