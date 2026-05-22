import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const anchorBeginMethod: MethodDefinition = {
  name: 'anchorBegin',
  kindUid: STATE_UID,
  params: [
    { name: 'atMs', type: 'number', required: true, description: 'Begin timestamp in ms epoch' },
  ],
  description: 'Vantage-API alias for setOccurrenceBegin — open a new period on this occurrence',
  returns: [{ key: 'result', description: 'The created begin-period entity' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $result = invoke: setOccurrenceBegin($entityRef, atMs=$atMs)
return $result
`.trim(),
};
