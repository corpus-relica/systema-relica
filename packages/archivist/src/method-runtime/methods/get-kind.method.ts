import { MethodDefinition } from '../method-runtime.types';

/** Root kind UIDs for all 5 quintessential types. */
const ROOT_KINDS = [
  { uid: 730044, label: 'Physical Object' },
  { uid: 790229, label: 'Aspect' },
  { uid: 193671, label: 'Occurrence' },
  { uid: 160170, label: 'Role' },
  { uid: 2850,   label: 'Relation' },
];

const DSL = `
let $entity = $entityUid.$entityName
let $results = query: $entity > 1225 > *
return $results
`.trim();

/**
 * getKind — query the kind(s) this individual is classified as.
 * Relation: 1225 (is classified as)
 *
 * Registered on all 5 root kinds so it's available for any individual.
 */
export const getKindMethods: MethodDefinition[] = ROOT_KINDS.map(({ uid }) => ({
  name: 'getKind',
  kindUid: uid,
  params: [],
  description: 'Get the kind(s) this individual is classified as (forward 1225)',
  definition: DSL,
}));
