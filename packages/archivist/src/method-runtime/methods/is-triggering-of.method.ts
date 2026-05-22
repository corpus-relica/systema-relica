import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const isTriggeringOfMethod: MethodDefinition = {
  name: 'isTriggeringOf',
  kindUid: STATE_UID,
  params: [
    { name: 'targetUid', type: 'number', required: true, description: 'UID of the entity that this occurrence/state triggers' },
  ],
  description: 'Assert that this entity is triggering the given target via 4604 (is triggering of)',
  returns: [{ key: 'f', description: 'The created triggering fact' }],
  definition: `
let $selfRef = $entityUid.$entityName
let $targetRef = $targetUid.$targetName
let $f = $selfRef > 4604 > $targetRef
return $f
`.trim(),
};
