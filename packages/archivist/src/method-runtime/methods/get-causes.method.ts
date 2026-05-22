import { MethodDefinition } from '../method-runtime.types';

const STATE_UID = 790123;

/**
 * getCauses — query causes of this state or occurrence (forward).
 * Relation: 1922 (has as cause)
 *
 * Registered on State (790123). Occurrence (193671) is a subtype of State per
 * Gellish, so dispatch reaches invocations on occurrence entities via the
 * supertype walk — matches the single-mount pattern from #693 (relateCause).
 */
export const getCausesMethod: MethodDefinition = {
  name: 'getCauses',
  kindUid: STATE_UID,
  params: [],
  description: 'Get causes of this state or occurrence (forward 1922)',
  returns: [{ key: 'results', description: 'Matched entities from the query' }],
  definition: `
let $effect = $entityUid.$entityName
let $results = query: $effect > 1922 > *
return $results
`.trim(),
};
