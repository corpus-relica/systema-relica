import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;
const IS_CAUSE_OF_END_OF_REL = 4672;

export const endStateMethod: MethodDefinition = {
  name: 'endState',
  kindUid: STATE_UID,
  params: [
    {
      name: 'viaOccurrenceKindUid',
      type: 'number',
      required: true,
      description:
        'UID of the occurrence kind to inline-instantiate as the causing occurrence',
    },
    {
      name: 'viaOccurrenceUid',
      type: 'number',
      required: false,
      description:
        'UID of an existing occurrence to use instead of creating a new one',
    },
    {
      name: 'atMs',
      type: 'number',
      required: false,
      description:
        'Termination timestamp in ms epoch (also sets end time on the state)',
    },
  ],
  description:
    'End this state by creating a via-occurrence and wiring cause-of-end (4672); optionally set end time',
  returns: [
    { key: 'state', description: 'This state entity' },
    { key: 'viaOccurrence', description: 'The occurrence that caused the end of this state' },
  ],
  definition: `
let $stateRef = $entityUid.$entityName
let $viaOccKindRef = $viaOccurrenceKindUid.$viaOccurrenceKindName
let $viaOcc = $viaOccurrenceUid.$viaOccurrenceKindName?
let $viaOccName = str($entityName - $viaOccurrenceKindName)
if: $viaOccurrenceUid not_exists
  let $viaOcc = invoke: create($viaOccKindRef, name=$viaOccName)
$viaOcc > ${IS_CAUSE_OF_END_OF_REL} > $stateRef
if: $atMs exists
  invoke: setOccurrenceEnd($stateRef, atMs=$atMs)
return:
  state: $stateRef
  viaOccurrence: $viaOcc
`.trim(),
};
