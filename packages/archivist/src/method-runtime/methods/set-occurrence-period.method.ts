import { MethodDefinition } from '../method-runtime.types';

/** STATE kind UID — temporal anchoring is state-level; occurrence inherits via supertype walk. */
const STATE_UID = 790123;

const PERIOD_IN_TIME_UID = 2064;

/**
 * setOccurrencePeriod — wire a fully-bounded period onto an occurrence or state.
 *
 * Composes openPeriod (begin point + 1384) + closePeriod (end point + 1281)
 * and wires 4872. Produces 10 facts when both points are new; fewer when
 * endpoints share existing point entities (interned via findOrCreatePoint).
 */
export const setOccurrencePeriodMethod: MethodDefinition = {
  name: 'setOccurrencePeriod',
  kindUid: STATE_UID,
  params: [
    { name: 'beginMs', type: 'number', required: true, description: 'Start timestamp in ms epoch' },
    { name: 'endMs', type: 'number', required: true, description: 'End timestamp in ms epoch' },
  ],
  description: 'Wire a fully-bounded period onto an occurrence or state via openPeriod + closePeriod',
  returns: [{ key: 'period', description: 'The created period entity' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $periodInTimeKind = ${PERIOD_IN_TIME_UID}
let $period = invoke: openPeriod($periodInTimeKind, beginMs=$beginMs)
invoke: closePeriod($period, endMs=$endMs)
$entityRef > 4872 > $period
return $period
`.trim(),
};
