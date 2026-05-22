import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getConnections — query entities connected to this physical object (reverse).
 * Relation: 1487 (is connected to)
 */
export const getConnectionsMethod: MethodDefinition = {
  name: 'getConnections',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get entities connected to this object (reverse 1487)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: * > 1487 > $entity
return $results
`.trim(),
};
