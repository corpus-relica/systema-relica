import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const causeBeginOfMethod: MethodDefinition = {
  name: 'causeBeginOf',
  kindUid: STATE_UID,
  params: [
    { name: 'stateUid', type: 'number', required: true, description: 'UID of the state whose beginning this occurrence caused' },
  ],
  description: 'Assert that this occurrence is the cause of the beginning of the given state via 4671 (is cause of begin of)',
  returns: [{ key: 'f', description: 'The created causal-begin fact' }],
  definition: `
let $selfRef = $entityUid.$entityName
let $stateRef = $stateUid.$stateName
let $f = $selfRef > 4671 > $stateRef
return $f
`.trim(),
};
