import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * addQualifiedAspect — attach a qualified aspect to a physical object.
 *
 * Creates:
 *   1. Classification fact: new aspect entity → 1225 → aspectKindUid
 *   2. Qualification fact: aspect → 5020 → qualificationUid
 *   3. Relation fact: entity → 1727 → aspect
 */
export const addQualifiedAspectMethod: MethodDefinition = {
  name: 'addQualifiedAspect',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'aspectKindUid', type: 'number', required: true, description: 'Kind UID of the aspect to attach' },
    { name: 'qualificationUid', type: 'number', required: true, description: 'Qualification entity UID' },
  ],
  description: 'Attach a qualified aspect (e.g., colour=green) to a physical object',
  returns: [{ key: 'aspect', description: 'The created aspect entity' }],
  definition: `
let $aspect = new($entityName-$aspectKindName)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $qualificationRef = $qualificationUid.$qualificationName
$aspect > 1225 > $aspectKindRef
$aspect > 5020 > $qualificationRef
$entityRef > 1727 > $aspect
return $aspect
`.trim(),
};
