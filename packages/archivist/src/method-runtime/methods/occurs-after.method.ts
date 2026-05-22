import { MethodDefinition } from '../method-runtime.types';

/** State quintessential root UID. Occurrence (193671) is a subtype of State, so dispatch reaches this method for occurrence entities via the supertype walk. */
const STATE_UID = 790123;

export const occursAfterMethod: MethodDefinition = {
  name: 'occursAfter',
  kindUid: STATE_UID,
  params: [
    { name: 'predecessorUid', type: 'number', required: true, description: 'UID of the predecessor occurrence/state in the temporal sequence' },
  ],
  description: 'Assert that this entity occurs after the given predecessor via 1388 (temporal sequence)',
  returns: [{ key: 'f', description: 'The created temporal sequence fact' }],
  definition: `
let $selfRef = $entityUid.$entityName
let $predRef = $predecessorUid.$predecessorName
let $f = $selfRef > 1388 > $predRef
return $f
`.trim(),
};
