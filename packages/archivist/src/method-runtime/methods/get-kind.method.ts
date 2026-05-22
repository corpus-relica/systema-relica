import { MethodDefinition } from '../method-runtime.types';

const ANYTHING_UID = 730000;

/**
 * getKind — query the kind(s) this individual is classified as.
 * Relation: 1225 (is classified as)
 *
 * Registered on ANYTHING so it is inherited by all entities.
 */
export const getKindMethod: MethodDefinition = {
  name: 'getKind',
  kindUid: ANYTHING_UID,
  params: [],
  description: 'Get the kind(s) this individual is classified as (forward 1225)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: $entity > 1225 > *
return $results
`.trim(),
};
