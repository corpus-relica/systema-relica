import { MethodDefinition } from '../method-runtime.types';

/** OCCURRENCE kind UID */
const OCCURRENCE_UID = 193671;

/**
 * createOccurrence — create a new individual occurrence classified under a given
 * occurrence kind. Delegates to `create` via `invoke:`, which must be registered
 * on a lineage ancestor of the caller (ANYTHING_UID = 730000 handles this
 * universally; see MethodBootstrapper).
 *
 * Produces 1 fact (the 1225 classification from `create`).
 */
export const createOccurrenceMethod: MethodDefinition = {
  name: 'createOccurrence',
  kindUid: OCCURRENCE_UID,
  params: [
    { name: 'name', type: 'string', required: true, description: 'Name of the new occurrence' },
    { name: 'kindUid', type: 'number', required: true, description: 'UID of the occurrence kind' },
  ],
  description: 'Create a new individual occurrence classified under a kind',
  returns: [{ key: 'newEntity', description: 'The created occurrence entity' }],
  definition: `
let $kindRef = $kindUid.$kindName
let $newEntity = invoke: create($kindRef, name=$name)
return $newEntity
`.trim(),
};
