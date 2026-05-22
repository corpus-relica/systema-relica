import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;

/**
 * getOccurrencesFor — query occurrences this physical object has participated
 * in, via a parameterized involvement relation. Pair-method to
 * addInvolvement (PO side) and getInvolvements (Occurrence side).
 *
 * Pass `involvementRelUid = 4767` for the generic "is involved in" view,
 * or a specific subtype (e.g., 5644 performer, 5478 subject).
 *
 * Uses DSL v2b parameterized rel UIDs (#688).
 */
export const getOccurrencesForMethod: MethodDefinition = {
  name: 'getOccurrencesFor',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    {
      name: 'involvementRelUid',
      type: 'number',
      required: true,
      description:
        'UID of the involvement subtype relation (e.g. 4767 base, 5644 performer, 5478 subject)',
    },
  ],
  description:
    'Get occurrences this object is involved in via a parameterized involvement relation (reverse)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $entity = $entityUid.$entityName
let $results = query: * > $involvementRelUid > $entity
return $results
`.trim(),
};
