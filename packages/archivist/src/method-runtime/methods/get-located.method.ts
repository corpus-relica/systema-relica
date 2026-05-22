import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getLocated — query entities located at this physical object (reverse).
 * Relation: 5138 (is located at)
 */
export const getLocatedMethod: MethodDefinition = {
  name: 'getLocated',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get entities located at this object (reverse 5138)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: * > 5138 > $entity
return $results
`.trim(),
};
