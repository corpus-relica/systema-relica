import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/**
 * removeParticipant — remove a participation relation from an occurrence.
 *
 * Inverse of `addParticipant`. Takes a factUid (available from Pull results)
 * and deprecates (deletes) the fact.
 */
export const removeParticipantMethod: MethodDefinition = {
  name: 'removeParticipant',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'factUid', type: 'number', required: true, description: 'UID of the participation fact to remove' },
  ],
  description: 'Remove a participation relation by deprecating the fact',
  definition: `deprecate: $factUid`,
};
