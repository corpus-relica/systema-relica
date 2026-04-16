import { MethodDefinition } from '../method-runtime.types';

/** STATE kind UID */
const STATE_UID = 790123;

/** Well-known relation UIDs */
const IS_CAUSE_OF_END_OF_REL = 4672;

/**
 * exitState — terminate this state without a successor. Used when a physical
 * object is decommissioned, destroyed, or falls out of tracking.
 *
 * Both params are optional and INDEPENDENT (thanks to DSL v2d `if:`):
 * - atMs: if provided, invokes setOccurrenceEnd to create an end-period
 * - viaOccurrenceUid: if provided, wires a cause-of-end (4672) fact
 *
 * Each optional is gated by its own `if:` block, so all four combinations
 * are valid:
 *   exitState()                           → 0 facts (state just continues)
 *   exitState(atMs)                       → 6 facts (end-period chain)
 *   exitState(viaOccurrenceUid)           → 1 fact (4672 only)
 *   exitState(atMs, viaOccurrenceUid)     → 7 facts (both)
 *
 * The optional ref binding `let $viaOccRef = $viaOccurrenceUid.$viaOccurrenceName?`
 * uses the `?` suffix so it gracefully skips when viaOccurrenceUid is absent;
 * the second `if:` then ensures the fact only gets wired when the param is present.
 *
 * Registered on State (790123). No `return` — write-only.
 */
export const exitStateMethod: MethodDefinition = {
  name: 'exitState',
  kindUid: STATE_UID,
  params: [
    { name: 'atMs', type: 'number', required: false, description: 'Termination timestamp in ms epoch' },
    { name: 'viaOccurrenceUid', type: 'number', required: false, description: 'UID of the occurrence causing the termination' },
  ],
  description: 'Terminate this state; optionally set end-time and/or wire cause-of-end (4672)',
  definition: `
let $selfRef = $entityUid.$entityName
let $viaOccRef = $viaOccurrenceUid.$viaOccurrenceName?
if: $atMs exists
  invoke: setOccurrenceEnd($selfRef, atMs=$atMs)
if: $viaOccurrenceUid exists
  $viaOccRef > ${IS_CAUSE_OF_END_OF_REL} > $selfRef
`.trim(),
};
