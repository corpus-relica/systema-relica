import { MethodDefinition } from '../method-runtime.types';

const OCCURRENCE_UID = 193671;

/**
 * getPredecessorOccurrences — query occurrences this one occurs after (forward).
 * Relation: 1388 (occurs after).
 */
export const getPredecessorOccurrencesMethod: MethodDefinition = {
  name: 'getPredecessorOccurrences',
  kindUid: OCCURRENCE_UID,
  params: [],
  description: 'Get occurrences this one occurs after (forward 1388)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $occ = $entityUid.$entityName
let $results = query: $occ > 1388 > *
return $results
`.trim(),
};
