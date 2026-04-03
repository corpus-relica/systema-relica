import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * removePart — remove a part-whole relation between two physical objects.
 *
 * Inverse of `makePartOf`. Takes a factUid (available from Pull results)
 * and deprecates (deletes) the fact.
 */
export const removePartMethod: MethodDefinition = {
  name: 'removePart',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'factUid', type: 'number', required: true, description: 'UID of the part-whole fact to remove' },
  ],
  description: 'Remove a part-whole relation by deprecating the fact',
  definition: `deprecate: $factUid`,
};
