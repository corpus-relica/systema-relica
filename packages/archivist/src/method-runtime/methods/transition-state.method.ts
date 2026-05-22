import { MethodDefinition } from '../method-runtime.types';

/** STATE kind UID */
const STATE_UID = 790123;

/** Well-known relation UIDs */
const IS_CHANGED_INTO_REL = 1199;
const IS_CAUSE_OF_END_OF_REL = 4672;
const IS_CAUSE_OF_BEGIN_OF_REL = 4671;

/**
 * transitionState — wire the three-fact state-transition bundle from this
 * state to a successor state, caused by an occurrence.
 *
 * IMPORTANT: $toStateUid must be the UID of an EXISTING State entity — not a
 * State-kind UID. This method only wires structural facts; it does not create
 * the target state. To transition to a freshly created state, call enterState
 * first and pass its returnMap.state as $toStateUid:
 *
 *   const { returnMap } = await invokeMethod(poUid, 'enterState', {
 *     stateKindUid: closedKindUid,
 *   });
 *   await invokeMethod(fromStateUid, 'transitionState', {
 *     toStateUid: returnMap.state,
 *     viaOccurrenceUid,
 *     atMs,
 *   });
 *
 * Produces 3 structural facts always:
 *   1. $fromState > 1199 > $toState       (is changed into / succeeded by)
 *   2. $viaOccurrence > 4672 > $fromState (is cause of end of)
 *   3. $viaOccurrence > 4671 > $toState   (is cause of begin of)
 *
 * Optional atMs: if provided, additionally invokes setOccurrenceEnd on the
 * fromState and setOccurrenceBegin on the toState with the same timestamp,
 * so the periods align at the transition moment. Adds 12 more facts
 * (6 from each helper invocation) when exercised.
 *
 * Registered on State (790123). No `return` — write-only.
 */
export const transitionStateMethod: MethodDefinition = {
  name: 'transitionState',
  kindUid: STATE_UID,
  params: [
    { name: 'toStateUid', type: 'number', required: true, description: 'UID of the successor state entity' },
    { name: 'viaOccurrenceUid', type: 'number', required: true, description: 'UID of the occurrence causing the transition' },
    { name: 'atMs', type: 'number', required: false, description: 'Transition timestamp in ms epoch (shared as end of fromState and begin of toState)' },
  ],
  description: 'Wire a state transition: fromState 1199 toState + viaOccurrence 4672 fromState + viaOccurrence 4671 toState (+ optional periods)',
  definition: `
let $fromStateRef = $entityUid.$entityName
let $toStateRef = $toStateUid.$toStateName
let $viaOccRef = $viaOccurrenceUid.$viaOccurrenceName
$fromStateRef > ${IS_CHANGED_INTO_REL} > $toStateRef
$viaOccRef > ${IS_CAUSE_OF_END_OF_REL} > $fromStateRef
$viaOccRef > ${IS_CAUSE_OF_BEGIN_OF_REL} > $toStateRef
if: $atMs exists
  invoke: setOccurrenceEnd($fromStateRef, atMs=$atMs)
  invoke: setOccurrenceBegin($toStateRef, atMs=$atMs)
`.trim(),
};
