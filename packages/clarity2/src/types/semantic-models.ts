// Semantic model types ported from Clojure specs
// Source: packages_clj/clarity/src/io/relica/clarity/specs/

import { KindOfEntity, IndividualEntity } from "./base-entity";

////////////////////////////////////////////////////////////////////////////////
//                                                                   PRIMARY  //
////////////////////////////////////////////////////////////////////////////////

// Aspect models
export interface KindOfAspect extends KindOfEntity {
  category: "aspect";
  // Add aspect-specific properties here
}

export interface IndividualAspect extends IndividualEntity {
  category: "aspect";
  possessed_by?: number[]; // Entities that have this aspect instance
  qualification_value?: number | null; // If this is a quantified aspect
}

// Temporal aspect interfaces
export interface PointInTimeIndividualAspect extends IndividualAspect {
  type: "point_in_time";
  timestamp_value: number; // Raw timestamp value
  unix_time_ms: number; // Unix time in milliseconds
  iso_string: string; // ISO 8601 formatted
  formatted_display: string; // Human-readable format
  is_start_of_periods: number[]; // Periods where this is start point
  is_end_of_periods: number[]; // Periods where this is end point
}

export interface PeriodInTimeIndividualAspect extends IndividualAspect {
  type: "period_in_time";
  start_point?: {
    uid: number;
    timestamp: string;
    unix_time_ms: number;
  };
  end_point?: {
    uid: number;
    timestamp: string;
    unix_time_ms: number;
  };
  duration_ms?: number; // Duration in milliseconds if both points exist
}

// Type guards for temporal aspects
export function isPointInTimeAspect(
  aspect: IndividualAspect,
): aspect is PointInTimeIndividualAspect {
  return "type" in aspect && aspect.type === "point_in_time";
}

export function isPeriodInTimeAspect(
  aspect: IndividualAspect,
): aspect is PeriodInTimeIndividualAspect {
  return "type" in aspect && aspect.type === "period_in_time";
}

// Information models
// information (970002) ⊂ aspect (790229) but is its own detected quintessential
// category since #866; dedicated model shape since #885.
export interface KindOfInformation extends KindOfEntity {
  category: "information";
}

export interface IndividualInformation extends IndividualEntity {
  category: "information";
  // Version slices (rel 5444, includer-first: work > 5444 > slice),
  // chain-ordered oldest → newest via 1393 succession edges.
  versions?: number[];
  // The 1393-head slice UID (1393 is successor-first: slice > 1393 > olderSlice).
  current_version?: number | null;
  // Physical carrier UIDs (rel 4996, carrier-first: carrier > 4996 > information).
  carriers?: number[];
  // Status aspect UID (rel 1727 possession); no status semantics interpreted.
  status?: number | null;
}

// Role models
export interface KindOfRole extends KindOfEntity {
  category: "role";
  // Add role-specific properties here
}

// Relation models
export interface KindOfRelation extends KindOfEntity {
  category: "relation";
  // Add relation-specific properties here
}

export interface IndividualRelation extends IndividualEntity {
  category: "relation";
  role_players?: Array<{
    roleUid: number;
    playerUid: number;
    playerName: string;
  }>; // Entities playing roles in this relation instance
  realized_from?: {
    uid: number;
    name: string;
  } | null; // Conceptual relation this realizes
  temporal_context?: any; // Temporal context of this relation instance
  spatial_context?: any; // Spatial context of this relation instance
}

// Occurrence models
export interface KindOfOccurrence extends KindOfEntity {
  category: "occurrence";
  // Add occurrence-specific properties here
}

export interface IndividualOccurrence extends IndividualEntity {
  category: "occurrence";
  // Add individual occurrence properties here
  // location_in_time is a single UID or null for frontend compatibility
  // (internally may be stored as array but exposed as single value)
  location_in_time?:
    | number
    | IndividualPointInTime
    | IndividualPeriodOfTime
    | null;
  involved?: Array<number | IndividualPhysicalObject>;
}

// Physical Object models - ported from physical_object.clj
export interface KindOfPhysicalObject extends KindOfEntity {
  category: "physical-object";
  definitive_kinds_of_aspects?: Array<number | KindOfAspect>;
  possible_kinds_of_aspects?: Array<number | KindOfAspect>;
  required_kinds_of_aspects?: Array<number | KindOfAspect>;

  definitive_kinds_of_involvements?: Array<number | KindOfOccurrence>;
  possible_kinds_of_involvements?: Array<number | KindOfOccurrence>;
  required_kinds_of_involvements?: Array<number | KindOfOccurrence>;

  definitive_kinds_of_roles?: Array<number | KindOfRole>;
  possible_kinds_of_roles?: Array<number | KindOfRole>;
  required_kinds_of_roles?: Array<number | KindOfRole>;
}

export interface IndividualPhysicalObject extends IndividualEntity {
  category: "physical-object";
  aspects?: Array<number | IndividualAspect>;
  involvements?: Array<number | IndividualOccurrence>;
  roles?: Array<number | KindOfRole>;
}

// Union types for convenience
export type PhysicalObjectModel =
  | KindOfPhysicalObject
  | IndividualPhysicalObject;
export type AspectModel = KindOfAspect | IndividualAspect;
export type InformationModel = KindOfInformation | IndividualInformation;
export type RoleModel = KindOfRole;
export type RelationModel = KindOfRelation | IndividualRelation;
export type OccurrenceModel = KindOfOccurrence | IndividualOccurrence;

////////////////////////////////////////////////////////////////////////////////
//                                                                 SECONDARY  //
////////////////////////////////////////////////////////////////////////////////

export interface IndividualPointInTime extends IndividualEntity {
  category: "aspect";
  type: "point-in-time"; // Explicitly define as point-in-time
  // Point-in-time specific properties (MDR-001: UNIX timestamps in milliseconds)
  value?: number; // UNIX timestamp in milliseconds
  formatted_value?: string; // Human-readable date/time
}

export interface IndividualPeriodOfTime extends IndividualEntity {
  category: "aspect";
  type: "period-in-time";
  // Period-of-time specific properties
  start_point?: number | IndividualPointInTime;
  end_point?: number | IndividualPointInTime;
  duration?: number; // Calculated duration in milliseconds
  // has_start?: boolean; // Indicates if start_point is populated
  // has_end?: boolean; // Indicates if end_point is populated
}

export type PointInTimeModel = IndividualPointInTime;
export type PeriodOfTimeModel = IndividualPeriodOfTime;

////////////////////////////////////////////////////////////////////////////////
//                                                              FINAL EXPORT  //
////////////////////////////////////////////////////////////////////////////////

// Generic semantic model type
export type SemanticModel =
  | PhysicalObjectModel
  | AspectModel
  | InformationModel
  | RoleModel
  | RelationModel
  | OccurrenceModel
  | KindOfEntity
  | IndividualEntity
  //
  | IndividualPointInTime
  | IndividualPeriodOfTime;
