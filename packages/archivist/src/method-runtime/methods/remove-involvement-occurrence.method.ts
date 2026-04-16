import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/**
 * removeInvolvement (Occurrence side) — inverse of addInvolvement from this perspective.
 *
 * Finds and deprecates any fact matching (this occurrence → $involvementRelUid → $object).
 * Uses query+for_each pattern (same as `removeFromLocation`) since caller passes
 * (objectUid, involvementRelUid) rather than a fact UID.
 */
export const removeInvolvementOccurrenceMethod: MethodDefinition = {
  name: 'removeInvolvement',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'objectUid', type: 'number', required: true, description: 'UID of the physical object to disinvolve' },
    { name: 'involvementRelUid', type: 'number', required: true, description: 'UID of the involvement subtype relation to remove' },
  ],
  description: 'Remove an involvement fact between this occurrence and a given physical object, matched by rel UID',
  definition: `
let $occRef = $entityUid.$entityName
let $objRef = $objectUid.$objectName
let [$facts, $entities] = query: $occRef > $involvementRelUid > $objRef
for_each $f, $e in $facts, $entities:
  deprecate: $f
`.trim(),
};
