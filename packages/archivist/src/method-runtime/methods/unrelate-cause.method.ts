import { MethodDefinition } from '../method-runtime.types';

/** State quintessential root UID (#693). Occurrence (193671) is a subtype of State, so dispatch reaches this method for occurrence entities via the supertype walk. */
const STATE_UID = 790123;

/**
 * unrelateCause — inverse of `relateCause`. Takes a factUid (available from
 * pull / query results) and deprecates the 1922 `has as cause` relation fact.
 *
 * Follows the `disconnect` pattern — no multi-entity cleanup, just deprecate
 * the single fact.
 */
export const unrelateCauseMethod: MethodDefinition = {
  name: 'unrelateCause',
  kindUid: STATE_UID,
  params: [
    { name: 'factUid', type: 'number', required: true, description: 'UID of the 1922 `has as cause` fact to remove' },
  ],
  description: 'Remove a causal relation by deprecating the 1922 fact',
  definition: `deprecate: $factUid`,
};
