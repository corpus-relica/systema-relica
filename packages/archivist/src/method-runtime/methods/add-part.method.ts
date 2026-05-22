import { MethodDefinition } from '../method-runtime.types';

const OCCURRENCE_UID = 193671;

export const addPartMethod: MethodDefinition = {
  name: 'addPart',
  kindUid: OCCURRENCE_UID,
  params: [
    {
      name: 'partKindUid',
      type: 'number',
      required: true,
      description:
        'UID of the occurrence kind to instantiate as a sub-occurrence',
    },
    {
      name: 'partUid',
      type: 'number',
      required: false,
      description:
        'UID of an existing occurrence to use as the part instead of creating a new one',
    },
  ],
  description:
    'Create a sub-occurrence of the given kind and wire it as a temporal part of this occurrence',
  returns: [
    { key: 'part', description: 'The created or provided sub-occurrence entity' },
    { key: 'compositionFact', description: 'The composition fact (1190) linking part to whole' },
  ],
  definition: `
let $wholeRef = $entityUid.$entityName
let $partKindRef = $partKindUid.$partKindName
let $part = $partUid.$partKindName?
let $partName = str($entityName - $partKindName)
if: $partUid not_exists
  let $part = invoke: createOccurrence($partKindRef, name=$partName, kindUid=$partKindUid)
let $compFact = $part > 1190 > $wholeRef
return:
  part: $part
  compositionFact: $compFact
`.trim(),
};
