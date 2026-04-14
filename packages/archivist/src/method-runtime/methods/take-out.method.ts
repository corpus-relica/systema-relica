import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * takeOut — remove a containment relation between two physical objects.
 *
 * Inverse of `putIn`. Takes a factUid (available from Pull results)
 * and deprecates (deletes) the fact.
 */
export const takeOutMethod: MethodDefinition = {
  name: 'takeOut',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'factUid', type: 'number', required: true, description: 'UID of the containment fact to remove' },
  ],
  description: 'Remove a containment relation by deprecating the fact',
  definition: `deprecate: $factUid`,
};
