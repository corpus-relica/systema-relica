import { MethodDefinition } from '../method-runtime.types';

/** STATE kind UID — temporal anchoring is state-level; occurrence inherits via supertype walk. */
const STATE_UID = 790123;

const PERIOD_IN_TIME_UID = 2064;

/**
 * setOccurrenceBegin — open a new period on an existing occurrence or state.
 *
 * Delegates to openPeriod (which interns the begin point via findOrCreatePoint)
 * and wires the 4872 (occurred during period) link. Produces 6 facts when the
 * begin point is new (5 from openPeriod chain + 1 direct 4872); fewer when
 * the point already exists (interned).
 *
 * Registered on State (790123). Occurrence (193671) inherits via the
 * supertype walk — same pattern as causal methods (#693).
 */
export const setOccurrenceBeginMethod: MethodDefinition = {
  name: 'setOccurrenceBegin',
  kindUid: STATE_UID,
  params: [
    { name: 'atMs', type: 'number', required: true, description: 'Begin timestamp in ms epoch' },
  ],
  description: 'Open a new period on an occurrence or state via canonical openPeriod',
  returns: [{ key: 'period', description: 'The created begin-period entity' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $periodInTimeKind = ${PERIOD_IN_TIME_UID}
let $period = invoke: openPeriod($periodInTimeKind, beginMs=$atMs)
$entityRef > 4872 > $period
return $period
`.trim(),
};
