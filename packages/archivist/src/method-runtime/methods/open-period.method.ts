import { MethodDefinition } from '../method-runtime.types';

const PERIOD_IN_TIME_UID = 2064;
const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;

/**
 * openPeriod — create a new period entity and wire its begin point.
 *
 * Creates a period classified as period-in-time (2064), interns the begin
 * point via findOrCreatePoint (same instant = same point entity), and wires
 * the 1384 (begins at) relation. Returns the new period UID.
 *
 * Registered on period-in-time (2064). State/occurrence methods reach this
 * via invoke: from their own DSL bodies.
 */
export const openPeriodMethod: MethodDefinition = {
  name: 'openPeriod',
  kindUid: PERIOD_IN_TIME_UID,
  params: [
    { name: 'beginMs', type: 'number', required: true, description: 'Begin timestamp in ms epoch' },
  ],
  description: 'Create a period entity with an interned begin point',
  returns: [{ key: 'period', description: 'The created period entity' }],
  definition: `
let $periodInTimeKind = ${PERIOD_IN_TIME_UID}
let $pointInTimeKind = ${POINT_IN_TIME_UID}
let $timeUnitUid = ${TIME_IN_MILLISECONDS_UID}
let $timeUnitName = str(time in milliseconds)
let $periodName = str(period·$beginMs)
let $period = invoke: create($periodInTimeKind, name=$periodName)
let $beginPoint = invoke: findOrCreatePoint($pointInTimeKind, valueMs=$beginMs, unitUid=$timeUnitUid, unitName=$timeUnitName)
$period > 1384 > $beginPoint
return $period
`.trim(),
};
