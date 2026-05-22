import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getLocation — query the location of this physical object (forward).
 * Relation: 5138 (is located at)
 */
export const getLocationMethod: MethodDefinition = {
  name: 'getLocation',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get the location of this object (forward 5138)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: $entity > 5138 > *
return $results
`.trim(),
};
