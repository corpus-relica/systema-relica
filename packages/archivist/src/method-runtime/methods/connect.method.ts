import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * connect — create a connection relation between two physical objects.
 *
 * Creates:
 *   1. Fact: entity → 1487 → target
 */
export const connectMethod: MethodDefinition = {
  name: 'connect',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'targetUid', type: 'number', required: true, description: 'UID of the entity to connect to' },
  ],
  description: 'Create a connection relation (1487) between this entity and a target',
  returns: [{ key: 'f', description: 'The created connection fact' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $targetRef = $targetUid.$targetName
let $f = $entityRef > 1487 > $targetRef
return $f
`.trim(),
};
