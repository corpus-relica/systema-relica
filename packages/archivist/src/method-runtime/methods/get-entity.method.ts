import { MethodDefinition } from '../method-runtime.types';

const ANYTHING_UID = 730000;

/**
 * getEntity — return this entity UID for resolution-layer hydration.
 *
 * Registered on ANYTHING so it is inherited by all entities.
 */
export const getEntityMethod: MethodDefinition = {
  name: 'getEntity',
  kindUid: ANYTHING_UID,
  params: [],
  description: 'Return the entity UID for resolution-layer hydration',
  returns: [{ key: 'entityUid', description: 'This entity UID' }],
  definition: 'return $entityUid',
};
