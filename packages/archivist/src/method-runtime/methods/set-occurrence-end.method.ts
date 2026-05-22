import { MethodDefinition } from '../method-runtime.types';

/** STATE kind UID — temporal anchoring is state-level; occurrence inherits via supertype walk. */
const STATE_UID = 790123;

/**
 * setOccurrenceEnd — close the existing open period on an occurrence or state.
 *
 * Queries for the entity's period (4872), extracts the first result, and
 * delegates to closePeriod (which interns the end point via findOrCreatePoint
 * and wires 1281). Returns guardSkipped when no period exists — strict error
 * mode (Option A from #727): callers must call setOccurrenceBegin first.
 *
 * Produces 1–4 facts from closePeriod chain (1 from 1281 + 0–3 from
 * findOrCreatePoint depending on point interning). Zero direct facts.
 *
 * Registered on State (790123). Occurrence (193671) inherits via the
 * supertype walk — same pattern as causal methods (#693).
 */
export const setOccurrenceEndMethod: MethodDefinition = {
  name: 'setOccurrenceEnd',
  kindUid: STATE_UID,
  params: [
    { name: 'atMs', type: 'number', required: true, description: 'End timestamp in ms epoch' },
  ],
  description: 'Close the existing open period on an occurrence or state via canonical closePeriod',
  returns: [{ key: 'period', description: 'The closed period entity' }],
  definition: `
let $entityRef = $entityUid.$entityName
let [$periodFacts, $periods] = query: $entityRef > 4872 > *
let $period = first($periods)
guard: $period exists
invoke: closePeriod($period, endMs=$atMs)
return $period
`.trim(),
};
