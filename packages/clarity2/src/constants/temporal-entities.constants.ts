// Temporal Entity Constants, read by the point and period readers. The
// writers' copies are in domains/temporal.ts (#1119, #1126).

export const TEMPORAL_ENTITY_CONSTANTS = {
  // Classification UIDs
  POINT_IN_TIME_UID: "550023", // "point in time" classification
  PERIOD_IN_TIME_UID: "2064", // "period in time" classification

  // Relation Type UIDs
  IS_CLASSIFIED_AS: "1225", // "is classified as"
  HAS_ON_SCALE_AS_VALUE: "5025", // "has on scale as value"
  BEGINS_AT: "1384", // "begins at"
  TERMINATES_AT: "1281", // "terminates at"
} as const;

// Export individual constants for convenience
export const {
  POINT_IN_TIME_UID,
  PERIOD_IN_TIME_UID,
  IS_CLASSIFIED_AS,
  HAS_ON_SCALE_AS_VALUE,
  BEGINS_AT,
  TERMINATES_AT,
} = TEMPORAL_ENTITY_CONSTANTS;
