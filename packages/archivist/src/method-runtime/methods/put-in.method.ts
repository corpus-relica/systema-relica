import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * putIn — create a containment relation between an item and a container.
 *
 * Creates:
 *   1. Fact: entity (item) → 4692 → container
 */
export const putInMethod: MethodDefinition = {
  name: 'putIn',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'containerUid', type: 'number', required: true, description: 'UID of the container entity' },
  ],
  description: 'Create a containment relation (4692) placing this entity in a container',
  returns: [{ key: 'f', description: 'The created containment fact' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $containerRef = $containerUid.$containerName
let $f = $entityRef > 4692 > $containerRef
return $f
`.trim(),
};
