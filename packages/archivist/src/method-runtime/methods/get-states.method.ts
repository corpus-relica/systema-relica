import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getStates — query states this physical object is or has been in (forward).
 * Relation: 5448 (is in state)
 */
export const getStatesMethod: MethodDefinition = {
  name: 'getStates',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get states this object is in (forward 5448)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: $entity > 5448 > *
return $results
`.trim(),
};
