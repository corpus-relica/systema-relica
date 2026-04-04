import { PullResult } from '../../pull/pull.types';
import { MethodResult } from '../method-runtime.types';

/**
 * The 6 quintessential types in Gellish ontology.
 */
export enum QuintessentialType {
  PHYSICAL_OBJECT = 'physicalObject',
  ASPECT = 'aspect',
  OCCURRENCE = 'occurrence',
  ROLE = 'role',
  RELATION = 'relation',
  STATE = 'state',
}

/**
 * Root UIDs for each quintessential type — used for lineage matching.
 */
export const QUINTESSENTIAL_ROOT_UIDS: Record<QuintessentialType, number> = {
  [QuintessentialType.PHYSICAL_OBJECT]: 730044,
  [QuintessentialType.ASPECT]: 790229,
  [QuintessentialType.OCCURRENCE]: 193671,
  [QuintessentialType.ROLE]: 160170,
  [QuintessentialType.RELATION]: 2850,
  [QuintessentialType.STATE]: 790123,
};

/**
 * Reverse lookup: root UID → quintessential type.
 */
export const ROOT_UID_TO_QUINT_TYPE = new Map<number, QuintessentialType>(
  Object.entries(QUINTESSENTIAL_ROOT_UIDS).map(([type, uid]) => [uid, type as QuintessentialType]),
);

/**
 * Entity nature: kind (has supertypes via 1146) or individual (has classification via 1225).
 */
export enum EntityNature {
  KIND = 'kind',
  INDIVIDUAL = 'individual',
}

/**
 * Result of type detection for a single UID.
 */
export interface TypeDetectionResult {
  nature: EntityNature;
  quintType: QuintessentialType;
}

/**
 * A single hydrated entity from the resolution layer.
 */
export interface ResolvedEntity {
  /** The entity UID that was resolved. */
  uid: number;
  /** Detected quintessential type. */
  quintType: QuintessentialType;
  /** Detected nature (kind or individual). */
  nature: EntityNature;
  /** Hydrated model from Pull API. */
  model: PullResult;
}

/**
 * Result of method resolution.
 *
 * - If the method had `return` refs → `resolved` contains hydrated entities.
 * - If no `return` → `raw` contains the passthrough MethodResult.
 */
export type ResolvedResult =
  | { type: 'resolved'; entities: ResolvedEntity[]; raw: MethodResult }
  | { type: 'passthrough'; raw: MethodResult };
