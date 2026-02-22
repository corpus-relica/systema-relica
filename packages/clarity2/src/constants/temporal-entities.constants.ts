// Temporal Entity Constants
// Extracted from modelling.service.ts for better organization
// Constants from frontend CreateTemporalEntity.tsx

export const TEMPORAL_ENTITY_CONSTANTS = {
  // Classification UIDs
  POINT_IN_TIME_UID: 550023, // "point in time" classification
  PERIOD_IN_TIME_UID: 2064, // "period in time" classification

  // Relation Type UIDs
  IS_CLASSIFIED_AS: 1225, // "is classified as"
  HAS_ON_SCALE_AS_VALUE: 5025, // "has on scale as value" / "starts at"
  BEGINS_AT: 1384, // "begins at"
  TERMINATES_AT: 1281, // "terminates at"

  // Unit of Measure
  UNIX_TIME_MILLISECONDS: 1000000306, // Temporal unit of measure
} as const;

// Export individual constants for convenience
export const {
  POINT_IN_TIME_UID,
  PERIOD_IN_TIME_UID,
  IS_CLASSIFIED_AS,
  HAS_ON_SCALE_AS_VALUE,
  BEGINS_AT,
  TERMINATES_AT,
  UNIX_TIME_MILLISECONDS,
} = TEMPORAL_ENTITY_CONSTANTS;
