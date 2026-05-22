import { MethodDefinition } from '../method-runtime.types';

const ANYTHING_UID = 730000;

/**
 * getSubtypes — query the subtypes of this kind.
 * Relation: 1146 (is a specialization of)
 *
 * Registered on ANYTHING so it is inherited by all entities.
 */
export const getSubtypesMethod: MethodDefinition = {
  name: 'getSubtypes',
  kindUid: ANYTHING_UID,
  params: [],
  description: 'Get the subtypes of this kind (reverse 1146)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: * > 1146 > $entity
return $results
`.trim(),
};
