import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;
const DEFAULT_SUBJECT_ROLE_UID = 5644;

/**
 * subjectTo — compound vantage write on Physical Object.
 *
 * Creates an occurrence of the given kind and wires this physical object
 * as a participant via an involvement relation. Defaults to "has as subject"
 * (5644) when no explicit roleUid is provided.
 *
 * Produces 2 facts:
 *   1. Classification of the new occurrence (via invoke: createOccurrence)
 *   2. Involvement: occurrence → roleUid → physicalObject
 */
export const subjectToMethod: MethodDefinition = {
  name: 'subjectTo',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    {
      name: 'occurrenceKindUid',
      type: 'number',
      required: true,
      description: 'UID of the occurrence kind to instantiate',
    },
    {
      name: 'occurrenceUid',
      type: 'number',
      required: false,
      description:
        'UID of an existing occurrence to use instead of creating a new one',
    },
    {
      name: 'roleUid',
      type: 'number',
      required: false,
      description:
        'UID of the involvement relation (defaults to 5644 has-as-subject)',
    },
  ],
  description:
    'Create an occurrence of the given kind and wire this physical object as subject (or specified role)',
  returns: [
    { key: 'occurrence', description: 'The created or provided occurrence entity' },
    { key: 'involvementFact', description: 'The involvement fact linking occurrence to this physical object' },
  ],
  definition: `
let $poRef = $entityUid.$entityName
let $occKindRef = $occurrenceKindUid.$occurrenceKindName
let $occ = $occurrenceUid.$occurrenceKindName?
let $occName = str($entityName - $occurrenceKindName)
if: $occurrenceUid not_exists
  let $occ = invoke: createOccurrence($occKindRef, name=$occName, kindUid=$occurrenceKindUid)
if: $roleUid not_exists
  let $invFact = $occ > ${DEFAULT_SUBJECT_ROLE_UID} > $poRef
if: $roleUid exists
  let $invFact = $occ > $roleUid > $poRef
return:
  occurrence: $occ
  involvementFact: $invFact
`.trim(),
};
