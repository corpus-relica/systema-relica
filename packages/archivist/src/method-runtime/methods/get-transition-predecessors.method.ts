import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

/**
 * getTransitionPredecessors — query states that were changed into this one (reverse).
 * Relation: 1199 (is changed into)
 */
export const getTransitionPredecessorsMethod: MethodDefinition = {
  name: 'getTransitionPredecessors',
  kindUid: STATE_UID,
  params: [],
  description: 'Get states that transitioned into this one (reverse 1199)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $state = $entityUid.$entityName
let $results = query: * > 1199 > $state
return $results
`.trim(),
};
