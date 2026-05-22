import { MethodDefinition } from '../method-runtime.types';

/** State quintessential root UID (#693). Occurrence (193671) is a subtype of State, so dispatch reaches this method for occurrence entities via the supertype walk. */
const STATE_UID = 790123;

/**
 * relateCause — link this entity (state or occurrence) to its cause.
 *
 * Creates the generic `has as cause` (1922) fact from Gellish §7.5.2:
 *   $effect > 1922 > $cause
 *
 * Complements `transitionState`, which wires the transition-specific
 * 4671 / 4672 subtypes; `relateCause` is the base-relation primitive
 * for causal links that don't fit the transition shape.
 */
export const relateCauseMethod: MethodDefinition = {
  name: 'relateCause',
  kindUid: STATE_UID,
  params: [
    { name: 'causeUid', type: 'number', required: true, description: 'UID of the entity that caused this state/occurrence' },
  ],
  description: 'Link this state or occurrence to its cause via the generic 1922 `has as cause` relation',
  returns: [{ key: 'f', description: 'The created causal fact' }],
  definition: `
let $effectRef = $entityUid.$entityName
let $causeRef = $causeUid.$causeName
let $f = $effectRef > 1922 > $causeRef
return $f
`.trim(),
};
