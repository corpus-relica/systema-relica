import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const causedByEndMethod: MethodDefinition = {
  name: 'causedByEnd',
  kindUid: STATE_UID,
  params: [
    { name: 'occurrenceUid', type: 'number', required: true, description: 'UID of the occurrence that caused the end of this state' },
  ],
  description: 'Assert that the end of this state was caused by the given occurrence via 4672 (is cause of end of)',
  returns: [{ key: 'f', description: 'The created causal-end fact' }],
  definition: `
let $selfRef = $entityUid.$entityName
let $occRef = $occurrenceUid.$occurrenceName
let $f = $occRef > 4672 > $selfRef
return $f
`.trim(),
};
