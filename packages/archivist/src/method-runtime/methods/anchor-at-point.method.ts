import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const anchorAtPointMethod: MethodDefinition = {
  name: 'anchorAtPoint',
  kindUid: STATE_UID,
  params: [
    { name: 'atMs', type: 'number', required: true, description: 'Point timestamp in ms epoch' },
  ],
  description: 'Vantage-API alias for setOccurrencePoint — anchor at a single point in time via 4800',
  returns: [{ key: 'result', description: 'The created point-in-time entity' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $result = invoke: setOccurrencePoint($entityRef, atMs=$atMs)
return $result
`.trim(),
};
