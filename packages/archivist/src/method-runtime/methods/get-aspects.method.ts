import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getAspects — query aspects possessed by this physical object.
 * Relation: 1727 (has as aspect)
 */
export const getAspectsMethod: MethodDefinition = {
  name: 'getAspects',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get aspects of this object (forward 1727)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: $entity > 1727 > *
return $results
`.trim(),
};
