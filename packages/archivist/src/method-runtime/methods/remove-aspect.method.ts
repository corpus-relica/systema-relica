import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * removeAspect — remove an aspect from a physical object.
 *
 * Handles both qualified and quantitative aspects:
 *
 * 1. Query: find value entities linked via 5025 (quantitative only — returns 0 for qualified)
 * 2. Deprecate: remove the "has as aspect" relation fact (1727)
 * 3. For each value entity: delete it (removes 1726 classification + 5025 link)
 * 4. Delete: remove the aspect entity itself (removes 1225 classification, 5020 qualification)
 */
export const removeAspectMethod: MethodDefinition = {
  name: 'removeAspect',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'factUid', type: 'number', required: true, description: 'UID of the "has as aspect" (1727) relation fact to remove' },
    { name: 'aspectUid', type: 'number', required: true, description: 'UID of the aspect entity to delete' },
  ],
  description: 'Remove an aspect from a physical object — deprecates the relation and deletes the aspect entity and any value entities',
  definition: `
let [$valueFacts, $valueEntities] = query: $aspectUid > 5025 > *
deprecate: $factUid
for_each $vf, $ve in $valueFacts, $valueEntities:
  delete: $ve
delete: $aspectUid
`.trim(),
};
