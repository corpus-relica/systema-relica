import { MethodDefinition } from '../method-runtime.types';

const OCCURRENCE_UID = 193671;

/**
 * getParticipants — query participants of this occurrence.
 * Relation: 5644 (has as participant)
 */
export const getParticipantsMethod: MethodDefinition = {
  name: 'getParticipants',
  kindUid: OCCURRENCE_UID,
  params: [],
  description: 'Get participants of this occurrence (forward 5644)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: $entity > 5644 > *
return $results
`.trim(),
};
