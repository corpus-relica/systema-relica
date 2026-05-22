import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

export const anchorWithPeriodMethod: MethodDefinition = {
  name: 'anchorWithPeriod',
  kindUid: STATE_UID,
  params: [
    { name: 'beginMs', type: 'number', required: true, description: 'Start timestamp in ms epoch' },
    { name: 'endMs', type: 'number', required: true, description: 'End timestamp in ms epoch' },
  ],
  description: 'Vantage-API alias for setOccurrencePeriod — wire a fully-bounded period via openPeriod + closePeriod',
  returns: [{ key: 'result', description: 'The created period entity' }],
  definition: `
let $entityRef = $entityUid.$entityName
let $result = invoke: setOccurrencePeriod($entityRef, beginMs=$beginMs, endMs=$endMs)
return $result
`.trim(),
};
