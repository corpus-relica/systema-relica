import { MethodDefinition } from '../method-runtime.types';

const PHYSICAL_OBJECT_UID = 730044;
const IS_IN_STATE_REL = 5448;
const IS_CHANGED_INTO_REL = 1199;

export const transitionToMethod: MethodDefinition = {
  name: 'transitionTo',
  kindUid: PHYSICAL_OBJECT_UID,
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
      description: 'Transition timestamp in ms epoch',
    },
    {
      name: 'fromStateUid',
      type: 'number',
      required: false,
      description:
        'Explicit from-state instance UID; validated against terminal set (not yet wired — reserved for multi-state disambiguation)',
    },
    {
      name: 'fromStateKindUid',
      type: 'number',
      required: false,
      description:
        'From-state kind UID; filters/validates terminals by classification (not yet wired — reserved for multi-state disambiguation)',
    },
  ],
  description:
    'Find this PO\'s terminal state (no outgoing 1199) and transition it via changeInto. Single-state assumption: uses first() on terminal set. fromStateUid/fromStateKindUid reserved for future multi-state disambiguation.',
  returns: [
    { key: 'toState', description: 'The newly created successor state entity' },
    { key: 'viaOccurrence', description: 'The occurrence linking from-state to to-state' },
    { key: 'fromState', description: 'The previous state that was exited' },
  ],
  definition: `
let $poRef = $entityUid.$entityName
let $terminalStates = query:
  $poRef > ${IS_IN_STATE_REL} > ?1
  !?1 > ${IS_CHANGED_INTO_REL} > ?
let $activeState = first($terminalStates)
guard: $activeState exists
let { toState: $newState, viaOccurrence: $viaOcc, fromState: $fromStateRef } = invoke: changeInto($activeState, toStateKindUid=$toStateKindUid, viaOccurrenceKindUid=$viaOccurrenceKindUid, viaOccurrenceUid=$viaOccurrenceUid?, atMs=$atMs?)
return:
  toState: $newState
  viaOccurrence: $viaOcc
  fromState: $fromStateRef
`.trim(),
};
