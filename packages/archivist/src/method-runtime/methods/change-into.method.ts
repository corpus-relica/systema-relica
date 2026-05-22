import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

const IS_CHANGED_INTO_REL = 1199;
const IS_CAUSE_OF_END_OF_REL = 4672;
const IS_CAUSE_OF_BEGIN_OF_REL = 4671;

export const changeIntoMethod: MethodDefinition = {
  name: 'changeInto',
  kindUid: STATE_UID,
  params: [
    {
      name: 'toStateKindUid',
      type: 'number',
      required: true,
      description: 'UID of the successor state kind to instantiate',
    },
    {
      name: 'viaOccurrenceKindUid',
      type: 'number',
      required: true,
      description:
        'UID of the occurrence kind that causes the transition',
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
        'Transition timestamp in ms epoch (shared as end of fromState and begin of toState)',
    },
  ],
  description:
    'Transition this state into a new state via an inline-instantiated occurrence; wires 1199/4672/4671 and optionally sets temporal anchors',
  returns: [
    { key: 'toState', description: 'The newly created successor state entity' },
    { key: 'viaOccurrence', description: 'The occurrence linking from-state to to-state' },
    { key: 'fromState', description: 'The previous state that was exited' },
  ],
  definition: `
let $fromStateRef = $entityUid.$entityName
let $viaOccKindRef = $viaOccurrenceKindUid.$viaOccurrenceKindName
let $toStateKindRef = $toStateKindUid.$toStateKindName
let $viaOcc = $viaOccurrenceUid.$viaOccurrenceKindName?
let $occupants = query: * > 5448 > $fromStateRef
let $po = first($occupants)
guard: $po exists
let $viaOccName = str($entityName - $viaOccurrenceKindName)
let $newState = invoke: enterState($po, stateKindUid=$toStateKindUid)
if: $viaOccurrenceUid not_exists
  let $viaOcc = invoke: create($viaOccKindRef, name=$viaOccName)
$fromStateRef > ${IS_CHANGED_INTO_REL} > $newState
$viaOcc > ${IS_CAUSE_OF_END_OF_REL} > $fromStateRef
$viaOcc > ${IS_CAUSE_OF_BEGIN_OF_REL} > $newState
if: $atMs exists
  invoke: setOccurrenceEnd($fromStateRef, atMs=$atMs)
  invoke: setOccurrenceBegin($newState, atMs=$atMs)
return:
  toState: $newState
  viaOccurrence: $viaOcc
  fromState: $fromStateRef
`.trim(),
};
