import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getParts — query entities that are parts of this physical object (reverse).
 * Relation: 1190 (is part of)
 */
export const getPartsMethod: MethodDefinition = {
  name: 'getParts',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [],
  description: 'Get entities that are parts of this object (reverse 1190)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: * > 1190 > $entity
return $results
`.trim(),
};
