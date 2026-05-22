import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const isTriggeredByMethod: MethodDefinition = {
  name: 'isTriggeredBy',
  kindUid: STATE_UID,
  params: [
    { name: 'triggerUid', type: 'number', required: true, description: 'UID of the entity that triggered this occurrence/state' },
  ],
  description: 'Assert that this entity is triggered by the given trigger via 4603 (is triggered by)',
  returns: [{ key: 'f', description: 'The created triggered-by fact' }],
  definition: `
let $selfRef = $entityUid.$entityName
let $triggerRef = $triggerUid.$triggerName
let $f = $selfRef > 4603 > $triggerRef
return $f
`.trim(),
};
