import { MethodDefinition } from '../method-runtime.types';

const ANYTHING_UID = 730000;

/**
 * getSupertypes — query the supertypes of this kind.
 * Relation: 1146 (is a specialization of)
 *
 * Registered on ANYTHING so it is inherited by all entities.
 */
export const getSupertypesMethod: MethodDefinition = {
  name: 'getSupertypes',
  kindUid: ANYTHING_UID,
  params: [],
  description: 'Get the supertypes of this kind (forward 1146)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: $entity > 1146 > *
return $results
`.trim(),
};
