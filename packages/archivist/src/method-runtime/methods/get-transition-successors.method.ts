import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

/**
 * getTransitionSuccessors — query states this one was changed into (forward).
 * Relation: 1199 (is changed into)
 */
export const getTransitionSuccessorsMethod: MethodDefinition = {
  name: 'getTransitionSuccessors',
  kindUid: STATE_UID,
  params: [],
  description: 'Get states this one transitioned into (forward 1199)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $state = $entityUid.$entityName
let $results = query: $state > 1199 > *
return $results
`.trim(),
};
