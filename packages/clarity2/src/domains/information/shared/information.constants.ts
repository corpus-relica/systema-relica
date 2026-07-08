/**
 * Information Domain Constants
 *
 * information (970002) ⊂ aspect (790229) but is its own detected quintessential
 * category since #866; dedicated reader since #885.
 */

// Root kind UID for information (documents, notes, datasets, ...)
export const INFORMATION_UID = 970002;

export const INFORMATION_RELATION_UIDS = {
  // 5444 "is made up of" — includer-first: work > 5444 > version slice (#863)
  INCLUDES: 5444,
  // 1393 succession — successor-first: slice > 1393 > olderSlice (#863)
  SUCCESSION: 1393,
  // 4996 "presentation of information on physical object" — carrier-first:
  // carrier > 4996 > information (#865)
  PRESENTATION: 4996,
  // 1727 aspect possession — possessor-first: entity > 1727 > aspect
  POSSESSION: 1727,
} as const;
