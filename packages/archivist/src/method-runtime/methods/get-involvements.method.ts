import { MethodDefinition } from '../method-runtime.types';

const OCCURRENCE_UID = 193671;

/**
 * getInvolvements — query physical objects involved in this occurrence via a
 * parameterized involvement relation. Pair-method to addInvolvement
 * (Occurrence side) and getOccurrencesFor (PO side).
 *
 * Pass `involvementRelUid = 4767` for the generic "is involved in" view,
 * or a specific subtype (e.g., 5644 performer, 5478 subject).
 *
 * Uses DSL v2b parameterized rel UIDs (#688).
 */
export const getInvolvementsMethod: MethodDefinition = {
  name: 'getInvolvements',
  kindUid: OCCURRENCE_UID,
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
    'Get physical objects involved in this occurrence via a parameterized involvement relation (forward)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $occ = $entityUid.$entityName
let $results = query: $occ > $involvementRelUid > *
return $results
`.trim(),
};
