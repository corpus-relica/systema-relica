import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/**
 * addParticipant — create an involvement relation between an occurrence and a participant.
 *
 * Creates:
 *   1. Fact: entity (occurrence) → 5644 → participant
 */
export const addParticipantMethod: MethodDefinition = {
  name: 'addParticipant',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'participantUid', type: 'number', required: true, description: 'UID of the participant entity' },
  ],
  description: 'Create an involvement relation (5644) adding a participant to this occurrence',
  definition: `
let $entityRef = $entityUid.$entityName
let $participantRef = $participantUid.$participantName
let $f = $entityRef > 5644 > $participantRef
return $f
`.trim(),
};
