import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * disconnect — remove a connection relation between two physical objects.
 *
 * Inverse of `connect`. Takes a factUid (available from Pull results)
 * and deprecates (deletes) the fact.
 */
export const disconnectMethod: MethodDefinition = {
  name: 'disconnect',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'factUid', type: 'number', required: true, description: 'UID of the connection fact to remove' },
  ],
  description: 'Remove a connection relation by deprecating the fact',
  definition: `deprecate: $factUid`,
};
