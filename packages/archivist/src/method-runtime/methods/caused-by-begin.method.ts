import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const causedByBeginMethod: MethodDefinition = {
  name: 'causedByBegin',
  kindUid: STATE_UID,
  params: [
    { name: 'occurrenceUid', type: 'number', required: true, description: 'UID of the occurrence that caused the beginning of this state' },
  ],
  description: 'Assert that the beginning of this state was caused by the given occurrence via 4671 (is cause of begin of)',
  returns: [{ key: 'f', description: 'The created causal-begin fact' }],
  definition: `
let $selfRef = $entityUid.$entityName
let $occRef = $occurrenceUid.$occurrenceName
let $f = $occRef > 4671 > $selfRef
return $f
`.trim(),
};
