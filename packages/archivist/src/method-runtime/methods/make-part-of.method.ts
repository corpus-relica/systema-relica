import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * makePartOf — create a composition relation between a part and a whole.
 *
 * Creates:
 *   1. Fact: entity (part) → 1190 → whole
 */
export const makePartOfMethod: MethodDefinition = {
  name: 'makePartOf',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'wholeUid', type: 'number', required: true, description: 'UID of the whole entity this becomes part of' },
  ],
  description: 'Create a composition relation (1190) making this entity part of a whole',
  returns: [{ key: 'f', description: 'The created composition fact' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $wholeRef = $wholeUid.$wholeName
let $f = $entityRef > 1190 > $wholeRef
return $f
`.trim(),
};
