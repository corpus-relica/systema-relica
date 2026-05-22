import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getWholes — query entities this physical object is part of (forward).
 * Relation: 1190 (is part of)
 */
export const getWholesMethod: MethodDefinition = {
  name: 'getWholes',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get entities this object is part of (forward 1190)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: $entity > 1190 > *
return $results
`.trim(),
};
