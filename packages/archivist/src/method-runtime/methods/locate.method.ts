import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * locate — create a location relation between an object and a location.
 *
 * Creates:
 *   1. Fact: entity (object) → 5138 → location
 */
export const locateMethod: MethodDefinition = {
  name: 'locate',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'locationUid', type: 'number', required: true, description: 'UID of the location entity' },
  ],
  description: 'Create a location relation (5138) placing this entity at a location',
  returns: [{ key: 'f', description: 'The created location fact' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $locationRef = $locationUid.$locationName
let $f = $entityRef > 5138 > $locationRef
return $f
`.trim(),
};
