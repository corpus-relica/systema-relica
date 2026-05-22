import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const isInitiatingMethod: MethodDefinition = {
  name: 'isInitiating',
  kindUid: STATE_UID,
  params: [
    { name: 'targetUid', type: 'number', required: true, description: 'UID of the entity that this occurrence/state initiates' },
  ],
  description: 'Assert that this entity is initiating the given target via 2026 (is initiating)',
  returns: [{ key: 'f', description: 'The created initiating fact' }],
  definition: `
let $selfRef = $entityUid.$entityName
let $targetRef = $targetUid.$targetName
let $f = $selfRef > 2026 > $targetRef
return $f
`.trim(),
};
