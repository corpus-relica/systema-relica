import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

/**
 * getEffects — query effects caused by this state or occurrence (reverse).
 * Relation: 1922 (has as cause)
 *
 * Registered on State only; reaches Occurrence via supertype walk (#693).
 */
export const getEffectsMethod: MethodDefinition = {
  name: 'getEffects',
  kindUid: STATE_UID,
  params: [],
  description: 'Get effects of this state or occurrence (reverse 1922)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $cause = $entityUid.$entityName
let $results = query: * > 1922 > $cause
return $results
`.trim(),
};
