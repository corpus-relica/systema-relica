import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/**
 * addInvolvement (Occurrence side) — generic involvement-relation creator.
 *
 * Creates one fact: this occurrence → $involvementRelUid → $object.
 * The rel UID is a parameter (performer 5644, subject 5478, etc.) — one generic
 * method replaces a family of per-subtype methods per the #686 epic design.
 */
export const addInvolvementOccurrenceMethod: MethodDefinition = {
  name: 'addInvolvement',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'objectUid', type: 'number', required: true, description: 'UID of the physical object being involved' },
    { name: 'involvementRelUid', type: 'number', required: true, description: 'UID of the involvement subtype relation (e.g. 5644 performer, 5478 subject)' },
  ],
  description: 'Create an involvement fact linking this occurrence to a physical object via a parameterized involvement-relation subtype',
  returns: [{ key: 'f', description: 'The created involvement fact' }],
  definition: `
let $occRef = $entityUid.$entityName
let $objRef = $objectUid.$objectName
let $f = $occRef > $involvementRelUid > $objRef
return $f
`.trim(),
};
