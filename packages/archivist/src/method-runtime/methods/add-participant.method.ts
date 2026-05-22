import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/** Has-participant relation UID (5644, a subtype of involvement) */
const HAS_PARTICIPANT_REL = 5644;

/**
 * addParticipant — hardcoded-rel wrapper over `addInvolvement` (rel 5644, has participant).
 *
 * Named convenience for the most common involvement subtype. Delegates to the
 * generic `addInvolvement` method via `invoke:` so there's a single source of
 * truth for involvement-fact creation logic.
 */
export const addParticipantMethod: MethodDefinition = {
  name: 'addParticipant',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'participantUid', type: 'number', required: true, description: 'UID of the participant entity' },
  ],
  description: 'Add a participant (involvement rel 5644) to this occurrence — wrapper over addInvolvement',
  returns: [{ key: 'f', description: 'The created involvement fact' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $relUid = ${HAS_PARTICIPANT_REL}
let $f = invoke: addInvolvement($entityRef, objectUid=$participantUid, involvementRelUid=$relUid)
return $f
`.trim(),
};
