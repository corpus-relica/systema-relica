import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

/**
 * getStateOccupant — query the physical object that is in this state (reverse).
 * Relation: 5448 (is in state)
 *
 * Typically returns a single physical object per state.
 */
export const getStateOccupantMethod: MethodDefinition = {
  name: 'getStateOccupant',
  kindUid: STATE_UID,
  params: [],
  description: 'Get the physical object occupying this state (reverse 5448)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $state = $entityUid.$entityName
let $results = query: * > 5448 > $state
return $results
`.trim(),
};
