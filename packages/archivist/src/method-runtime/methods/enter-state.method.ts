import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/** Well-known UIDs */
const IS_IN_STATE_REL = 5448;

/**
 * enterState — create a new state entity, classify it, and link this
 * physical object to it via `is in state` (5448). No begin time.
 *
 * Produces 2 facts:
 *   1. Classification of the new state (via `invoke: create`)
 *   2. `$po > 5448 > $state` (PO is in state)
 *
 * Fact direction: `PO (lh, adopter of state [5450]) > 5448 > state (rh, adopted state [5451])`.
 * Verified against existing DB data.
 */
export const enterStateMethod: MethodDefinition = {
  name: 'enterState',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'stateKindUid', type: 'number', required: true, description: 'UID of the state kind (must be a subtype of State 790123)' },
  ],
  description: 'Create a new state entity and link this physical object to it via is-in-state (5448)',
  returns: [{ key: 'state', description: 'The created state entity' }],
  definition: `
let $poRef = $entityUid.$entityName
let $stateKindRef = $stateKindUid.$stateKindName
let $stateName = str($entityName - state)
let $state = invoke: create($stateKindRef, name=$stateName)
$poRef > ${IS_IN_STATE_REL} > $state
return $state
`.trim(),
};

/**
 * enterStateAt — create a new state entity AND set its begin time in one call.
 * Thin wrapper over `enterState` + `setOccurrenceBegin`. Both params required;
 * callers that don't have a begin time should use `enterState` directly.
 *
 * Produces 8 facts total (2 from enterState + 6 from setOccurrenceBegin).
 */
export const enterStateAtMethod: MethodDefinition = {
  name: 'enterStateAt',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'stateKindUid', type: 'number', required: true, description: 'UID of the state kind (must be a subtype of State 790123)' },
    { name: 'beginAtMs', type: 'number', required: true, description: 'Begin timestamp in ms epoch' },
  ],
  description: 'Create a new state entity, link via is-in-state (5448), and set its begin time',
  returns: [{ key: 'state', description: 'The created state entity' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $state = invoke: enterState($entityRef, stateKindUid=$stateKindUid)
invoke: setOccurrenceBegin($state, atMs=$beginAtMs)
return $state
`.trim(),
};
