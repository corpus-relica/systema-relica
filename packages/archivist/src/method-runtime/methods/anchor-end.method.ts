import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const anchorEndMethod: MethodDefinition = {
  name: 'anchorEnd',
  kindUid: STATE_UID,
  params: [
    { name: 'atMs', type: 'number', required: true, description: 'End timestamp in ms epoch' },
  ],
  description: 'Vantage-API alias for setOccurrenceEnd — close the existing open period on this occurrence',
  returns: [{ key: 'result', description: 'The closed period entity' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $result = invoke: setOccurrenceEnd($entityRef, atMs=$atMs)
return $result
`.trim(),
};
