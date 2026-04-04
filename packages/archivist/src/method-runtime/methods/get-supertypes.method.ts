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
let $results = query: $entity > 1146 > *
return $results
`.trim();

/**
 * getSupertypes — query the supertypes of this kind.
 * Relation: 1146 (is a specialization of)
 *
 * Registered on all 5 root kinds so it's available for any kind entity.
 */
export const getSupertypesMethods: MethodDefinition[] = ROOT_KINDS.map(({ uid }) => ({
  name: 'getSupertypes',
  kindUid: uid,
  params: [],
  description: 'Get the supertypes of this kind (forward 1146)',
  definition: DSL,
}));
