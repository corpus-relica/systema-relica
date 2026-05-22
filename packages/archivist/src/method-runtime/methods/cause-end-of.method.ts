import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const causeEndOfMethod: MethodDefinition = {
  name: 'causeEndOf',
  kindUid: STATE_UID,
  params: [
    { name: 'stateUid', type: 'number', required: true, description: 'UID of the state whose ending this occurrence caused' },
  ],
  description: 'Assert that this occurrence is the cause of the end of the given state via 4672 (is cause of end of)',
  returns: [{ key: 'f', description: 'The created causal-end fact' }],
  definition: `
let $selfRef = $entityUid.$entityName
let $stateRef = $stateUid.$stateName
let $f = $selfRef > 4672 > $stateRef
return $f
`.trim(),
};
