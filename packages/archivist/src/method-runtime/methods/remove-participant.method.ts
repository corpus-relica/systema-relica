import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/** Has-participant relation UID (5644, a subtype of involvement) */
const HAS_PARTICIPANT_REL = 5644;

/**
 * removeParticipant — hardcoded-rel wrapper over `removeInvolvement` (rel 5644).
 *
 * Signature changed from (factUid) → (participantUid) at #691 so the wrapper
 * can delegate to `removeInvolvement` — the generic method queries for the
 * matching fact rather than taking its UID directly.
 */
export const removeParticipantMethod: MethodDefinition = {
  name: 'removeParticipant',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'participantUid', type: 'number', required: true, description: 'UID of the participant entity to remove from this occurrence' },
  ],
  description: 'Remove a participant (involvement rel 5644) from this occurrence — wrapper over removeInvolvement',
  definition: `
let $entityRef = $entityUid.$entityName
let $relUid = ${HAS_PARTICIPANT_REL}
invoke: removeInvolvement($entityRef, objectUid=$participantUid, involvementRelUid=$relUid)
`.trim(),
};
