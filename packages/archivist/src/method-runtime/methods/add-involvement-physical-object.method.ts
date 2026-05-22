import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * addInvolvement (Physical Object side) — dual-perspective counterpart.
 *
 * Creates the same fact shape as the Occurrence-side variant
 * (occurrence → $involvementRelUid → physicalObject), but the lh is the
 * occurrence param and the rh is the ambient entity (this physical object).
 * Resulting DB fact is identical regardless of which side invoked.
 */
export const addInvolvementPhysicalObjectMethod: MethodDefinition = {
  name: 'addInvolvement',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'occurrenceUid', type: 'number', required: true, description: 'UID of the occurrence this physical object is involved in' },
    { name: 'involvementRelUid', type: 'number', required: true, description: 'UID of the involvement subtype relation (e.g. 5644 performer, 5478 subject)' },
  ],
  description: 'Create an involvement fact linking an occurrence to this physical object via a parameterized involvement-relation subtype',
  returns: [{ key: 'f', description: 'The created involvement fact' }],
  definition: `
let $occRef = $occurrenceUid.$occurrenceName
let $objRef = $entityUid.$entityName
let $f = $occRef > $involvementRelUid > $objRef
return $f
`.trim(),
};
