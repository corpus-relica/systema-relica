import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getConnected — query entities this physical object is connected to (forward).
 * Relation: 1487 (is connected to)
 */
export const getConnectedMethod: MethodDefinition = {
  name: 'getConnected',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get entities this object is connected to (forward 1487)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: $entity > 1487 > *
return $results
`.trim(),
};
