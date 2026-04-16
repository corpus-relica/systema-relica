import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * removeInvolvement (Physical Object side) — dual-perspective counterpart.
 *
 * Finds and deprecates any fact matching (occurrence → $involvementRelUid → this PO).
 * Queries on the same underlying fact shape as the Occurrence-side variant so a
 * fact created from either side can be removed from either side.
 */
export const removeInvolvementPhysicalObjectMethod: MethodDefinition = {
  name: 'removeInvolvement',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'occurrenceUid', type: 'number', required: true, description: 'UID of the occurrence this physical object should be disinvolved from' },
    { name: 'involvementRelUid', type: 'number', required: true, description: 'UID of the involvement subtype relation to remove' },
  ],
  description: 'Remove an involvement fact between a given occurrence and this physical object, matched by rel UID',
  definition: `
let $occRef = $occurrenceUid.$occurrenceName
let $objRef = $entityUid.$entityName
let [$facts, $entities] = query: $occRef > $involvementRelUid > $objRef
for_each $f, $e in $facts, $entities:
  deprecate: $f
`.trim(),
};
