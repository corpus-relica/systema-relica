import { MethodDefinition } from '../method-runtime.types';

const PERIOD_IN_TIME_UID = 2064;
const POINT_IN_TIME_UID = 550023;
const TIME_IN_MILLISECONDS_UID = 1000000023;

/**
 * closePeriod — wire an end point onto an existing open period.
 *
 * Dispatches on self (the period entity). Interns the end point via
 * findOrCreatePoint, wires 1281 (terminates at). Returns self.
 *
 * Guards against double-close: if the period already has a 1281 fact,
 * the method returns guardSkipped: true with zero new facts. Callers
 * MUST treat guardSkipped as an error — double-close is a programming
 * error that should surface immediately.
 *
 * Registered on period-in-time (2064).
 */
export const closePeriodMethod: MethodDefinition = {
  name: 'closePeriod',
  kindUid: PERIOD_IN_TIME_UID,
  params: [
    { name: 'endMs', type: 'number', required: true, description: 'End timestamp in ms epoch' },
  ],
  description: 'Wire an interned end point onto an existing open period (strict: errors on double-close)',
  returns: [{ key: 'periodRef', description: 'The closed period entity' }],
  definition: `
let $periodRef = $entityUid.$entityName
let $pointInTimeKind = ${POINT_IN_TIME_UID}
let $timeUnitUid = ${TIME_IN_MILLISECONDS_UID}
let $timeUnitName = str(time in milliseconds)
let $existingEnd = query: $periodRef > 1281 > *
guard: $existingEnd not_exists
let $endPoint = invoke: findOrCreatePoint($pointInTimeKind, valueMs=$endMs, unitUid=$timeUnitUid, unitName=$timeUnitName)
$periodRef > 1281 > $endPoint
return $periodRef
`.trim(),
};
