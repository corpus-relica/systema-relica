import { MethodDefinition } from '../method-runtime.types';

const OCCURRENCE_UID = 193671;

/**
 * getSuccessorOccurrences — query occurrences that occur after this one (reverse).
 * Relation: 1388 (occurs after) — rh is the earlier occurrence, lh is the successor.
 */
export const getSuccessorOccurrencesMethod: MethodDefinition = {
  name: 'getSuccessorOccurrences',
  kindUid: OCCURRENCE_UID,
  params: [],
  description: 'Get occurrences that occur after this one (reverse 1388)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $occ = $entityUid.$entityName
let $results = query: * > 1388 > $occ
return $results
`.trim(),
};
