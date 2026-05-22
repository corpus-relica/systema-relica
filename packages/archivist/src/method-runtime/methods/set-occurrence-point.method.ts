import { MethodDefinition } from '../method-runtime.types';

/** STATE kind UID — temporal anchoring is state-level; occurrence inherits via supertype walk. */
const STATE_UID = 790123;

/** Well-known UIDs */
const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;
const LOCATION_IN_TIME_REL = 4800;

/**
 * setOccurrencePoint — anchor an occurrence at a single point in time.
 *
 * Models a point-in-time occurrence by linking the occurrence directly to a
 * point-in-time entity via `location in time` (4800). Replaces the earlier
 * degenerate-period approach (#690): point-in-time (550023) is a distinct
 * temporal concept under Gellish's time taxonomy (Fig 3), sibling to
 * period-in-time, not a special case of it.
 *
 * Produces 4 facts:
 *   1. Point-in-time entity classified as point-in-time (via `invoke: create`)
 *   2. Value qualified as time-unit (1726)
 *   3. Point has scale-value = value (5025)
 *   4. Occurrence located in time at the point (4800)
 */
export const setOccurrencePointMethod: MethodDefinition = {
  name: 'setOccurrencePoint',
  kindUid: STATE_UID,
  params: [
    { name: 'atMs', type: 'number', required: true, description: 'Point timestamp in ms epoch' },
    { name: 'timeUnit', type: 'number', required: false, description: 'Time unit UID (defaults to milliseconds)' },
  ],
  description: 'Anchor this occurrence at a single point in time via 4800 location-in-time',
  returns: [{ key: 'point', description: 'The created point-in-time entity' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $pointInTimeKind = ${POINT_IN_TIME_UID}
let $timeUnit = ${TIME_IN_MILLISECONDS_UID}
let $pointName = str($entityName - point in time)
let $point = invoke: create($pointInTimeKind, name=$pointName)
let $value = new($atMs)
$value > 1726 > $timeUnit
$point > 5025 > $value
$entityRef > ${LOCATION_IN_TIME_REL} > $point
return $point
`.trim(),
};
