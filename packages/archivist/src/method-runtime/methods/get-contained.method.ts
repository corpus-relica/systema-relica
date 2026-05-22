import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getContained — query entities contained in this physical object (reverse).
 * Relation: 4692 (is contained in)
 */
export const getContainedMethod: MethodDefinition = {
  name: 'getContained',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get entities contained in this object (reverse 4692)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: * > 4692 > $entity
return $results
`.trim(),
};
