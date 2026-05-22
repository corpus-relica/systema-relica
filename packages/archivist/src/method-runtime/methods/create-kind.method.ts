import { MethodDefinition } from '../method-runtime.types';

/** Quintessential type UIDs that each get a createKind method. */
const QUINTESSENTIAL_TYPES: { name: string; uid: number }[] = [
  { name: 'Physical Object', uid: 730044 },
  { name: 'Aspect', uid: 790229 },
  { name: 'Occurrence', uid: 193671 },
  { name: 'Role', uid: 160170 },
  { name: 'Relation', uid: 2850 },
];

/**
 * Shared DSL for all createKind methods:
 *   1. Create a new entity with the given name
 *   2. Establish a specialization fact (1146) linking it to the supertype
 *   3. Optionally set partial_definition/full_definition from description
 */
const CREATE_KIND_DSL = `
let $newKind = new($name)
let $supertypeRef = $supertypeUid.$supertypeName
$newKind > 1146 > $supertypeRef [definition=$description]
return $newKind
`.trim();

const CREATE_KIND_PARAMS: MethodDefinition['params'] = [
  { name: 'name', type: 'string', required: true, description: 'Name of the new kind' },
  { name: 'supertypeUid', type: 'number', required: true, description: 'UID of the supertype kind' },
  { name: 'description', type: 'string', required: false, description: 'Definition/description of the new kind' },
];

/**
 * createKind methods — one per quintessential type.
 *
 * Each registers the same DSL on a different owner kind UID so that
 * method dispatch routes to the correct definition based on the
 * entity's classification.
 */
export const createKindMethods: MethodDefinition[] = QUINTESSENTIAL_TYPES.map(
  ({ name: typeName, uid }) => ({
    name: 'createKind',
    kindUid: uid,
    params: CREATE_KIND_PARAMS,
    description: `Create a new kind of ${typeName} as a specialization of an existing kind`,
    returns: [{ key: 'newKind', description: `The created ${typeName} kind entity` }],
    definition: CREATE_KIND_DSL,
  }),
);
