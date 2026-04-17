import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * removeFromLocation — remove a specific location relation between this object and a location.
 *
 * Inverse of `locate`. Takes a locationUid, queries for matching 5138 facts,
 * and deprecates the matching fact(s).
 */
export const removeFromLocationMethod: MethodDefinition = {
  name: 'removeFromLocation',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'locationUid', type: 'number', required: true, description: 'UID of the location to remove from' },
  ],
  description: 'Remove a specific location relation (5138) between this entity and the given location',
  definition: `
let $entityRef = $entityUid.$entityName
let $locationRef = $locationUid.$locationName
let [$facts, $entities] = query: $entityRef > 5138 > $locationRef
for_each $f, $e in $facts, $entities:
  deprecate: $f
`.trim(),
};
