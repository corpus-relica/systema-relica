import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getContainers — query entities this physical object is contained in (forward).
 * Relation: 4692 (is contained in)
 */
export const getContainersMethod: MethodDefinition = {
  name: 'getContainers',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get entities this object is contained in (forward 4692)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: $entity > 4692 > *
return $results
`.trim(),
};
