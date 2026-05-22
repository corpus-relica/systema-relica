import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * create — create a new individual physical object classified under an existing kind.
 *
 * Creates:
 *   1. A new entity with the given name
 *   2. A classification fact (1225) linking it to the kind
 */
export const createMethod: MethodDefinition = {
  name: 'create',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'name', type: 'string', required: true, description: 'Name of the new individual' },
    { name: 'kindUid', type: 'number', required: true, description: 'UID of the kind to classify under' },
  ],
  description: 'Create a new individual physical object classified under a kind',
  returns: [{ key: 'newEntity', description: 'The created individual entity' }],
  definition: `
let $newEntity = new($name)
let $kindRef = $kindUid.$kindName
$newEntity > 1225 > $kindRef
return $newEntity
`.trim(),
};
