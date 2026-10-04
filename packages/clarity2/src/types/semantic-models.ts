// Semantic model types ported from Clojure specs
// Source: packages_clj/clarity/src/io/relica/clarity/specs/

import { KindOfEntity, IndividualEntity, EntityBase } from "./base-entity";
import type {
  NamedRef,
  AspectValueRef,
  InformationStatus,
  InformationVersion,
  StatePeriod,
  StateRef,
  StateAspect,
  OccurrenceInvolvement,
  EntityName,
  RelatedRef,
  CalendarDate,
  TimedPoint,
  KindGrant,
  RequiredRole,
  OtherRelation,
} from "@relica/types";

////////////////////////////////////////////////////////////////////////////////
//                                                                   PRIMARY  //
////////////////////////////////////////////////////////////////////////////////

// Aspect models
// A kind's values (* > 1726 > kind): the first ones, how many in all, and the
// kinds this thing is itself a value of (#1156).
export interface KindValues {
  values?: NamedRef[];
  values_total?: number;
  value_of?: NamedRef[];
}

export interface KindOfAspect extends KindOfEntity, KindValues {
  category: "aspect";
}

export interface IndividualAspect extends IndividualEntity {
  category: "aspect";
  possessed_by?: NamedRef[]; // possessor > 1727 > aspect
  qualification_value?: AspectValueRef | null; // aspect > 5020 / 5025 > value
  // A time's one-step facts (#1231).
  time_of?: RelatedRef[]; // thing > 4872 / 4871 / 4800 / 4866 > self
  start_of?: NamedRef[]; // period > 1384 > self
  end_of?: NamedRef[]; // period > 1281 > self
  calendar_date?: CalendarDate | null; // from a date's UID
}

// Temporal aspect interfaces
export interface PointInTimeIndividualAspect extends IndividualAspect {
  type: "point_in_time";
  // The point's time in ms, from its value's name; null when it has no
  // readable value (#1226). The periods it starts and ends are the aspect
  // model's start_of / end_of (#1231).
  timestamp_value: number | null;
  unix_time_ms: number | null; // Unix time in milliseconds
  iso_string: string | null; // ISO 8601 formatted
  formatted_display: string | null; // Human-readable format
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
export interface KindOfInformation extends KindOfEntity, KindValues {
  category: "information";
  about?: NamedRef[]; // self > 5620 > subject kind (#1233)
}

export interface IndividualInformation extends IndividualEntity {
  category: "information";
  // Versions, decided by 1393 alone (#1156), oldest → newest when they
  // form one chain.
  versions?: InformationVersion[];
  // The 1393-head slice (1393 is successor-first: slice > 1393 > olderSlice).
  current_version?: NamedRef | null;
  // Other included pieces (self > 5444 > piece), and what includes it (#1156).
  includes?: NamedRef[];
  included_in?: NamedRef[];
  // Physical carriers (rel 4996, carrier-first: carrier > 4996 > information).
  carriers?: NamedRef[];
  // The work's own status, else its current version's (#1156).
  status?: InformationStatus | null;
  // #1233
  about?: NamedRef[]; // subject > 1273 cone / 5586 > self
  output_of?: NamedRef[]; // occurrence > 4786 > self
  input_to?: NamedRef[]; // occurrence > 4785 > self
  method_for_instances_of?: NamedRef[]; // kind > 2069 > self
  possessed_by?: NamedRef[]; // x > 1727 > self
}

// Role models
export interface KindOfRole extends KindOfEntity {
  category: "role";
  // #1232: the kinds that can play it (nearest grant first), the relations
  // that require it, what it is by definition a role of.
  possible_players?: KindGrant[];
  required_by?: RelatedRef[];
  by_definition_role_of?: NamedRef[];
}

// Relation models
export interface KindOfRelation extends KindOfEntity {
  category: "relation";
  // #841: the required roles' UIDs; #1232: named, with the defining kind.
  required_role1?: number | null;
  required_role2?: number | null;
  required_roles?: {
    role1: RequiredRole | null;
    role2: RequiredRole | null;
  };
  realization_of?: NamedRef[]; // self > 5091 > conceptual relation
  realized_by?: NamedRef[]; // realization > 5091 > self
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
  // Its defining aspects (#1155's read), its involvements by definition
  // (kind > R > x, R in the 4648 cone) and the information about it by
  // definition (information > 5620 > kind) (#1230).
  definitive_kinds_of_aspects?: DefiningAspect[];
  involvements_by_definition?: RelatedRef[];
  information_about?: NamedRef[];
}

// Its one-step facts on exact relations, the occurrence first unless said
// otherwise (#1226, #1230).
export interface IndividualOccurrence extends IndividualEntity {
  category: "occurrence";
  // > R > thing, R in the 4767 cone, place (5083) left out; R's phrase.
  involvements?: OccurrenceInvolvement[];
  period?: StatePeriod | null; // > 4872 > period
  deadline?: StatePeriod | null; // > 4871 > period
  point_in_time?: TimedPoint | null; // > 4800 > point
  place?: NamedRef | null; // > 5083 > place
  part_of?: NamedRef[]; // self > 1254 > whole
  parts?: NamedRef[]; // part > 1254 > self
  previous?: NamedRef[]; // earlier > 1388 > self
  next?: NamedRef[]; // self > 1388 > later
  began_states?: NamedRef[]; // > 4671 > state
  ended_states?: NamedRef[]; // > 4672 > state
  described_in?: NamedRef[]; // > 1273 / 5046 / 5586 > information
  causes?: NamedRef[]; // self > 1922 > effect
  caused_by?: NamedRef[]; // cause > 1922 > self
  aspects?: StateAspect[]; // > 1727 > aspect
}

// A role a kind's members can play (4714), granted on the kind or one of
// its supertypes (#1201).
export interface RoleGrant {
  uid: number;
  name: string;
  grantedBy: { uid: number; name: string };
  own: boolean;
  factUid: number;
}

// An aspect a kind has by definition (2070, 5848, 5738), granted on the
// kind or a supertype, with the value it is by definition qualified as
// (5283), if any (#1201).
export interface DefiningAspect extends RoleGrant {
  value: { uid: number; name: string } | null;
}

// State models (#1155)
export interface KindOfState extends KindOfEntity {
  category: "state";
  definitive_kinds_of_aspects?: DefiningAspect[];
}

export interface IndividualState extends IndividualEntity {
  category: "state";
  state_of?: NamedRef[]; // thing > 5448 > state
  period?: StatePeriod | null; // state > 4872 > period
  previous_state?: StateRef | null; // earlier > 1199 > state
  next_state?: StateRef | null; // state > 1199 > later
  began_by?: NamedRef | null; // cause > 4671 > state
  ended_by?: NamedRef | null; // cause > 4672 > state
  aspects?: StateAspect[]; // state > 1727 > aspect
}

// Physical Object models - ported from physical_object.clj
export interface KindOfPhysicalObject extends KindOfEntity {
  category: "physical-object";
  definitive_kinds_of_aspects?: DefiningAspect[];
  possible_kinds_of_aspects?: Array<number | KindOfAspect>;
  required_kinds_of_aspects?: Array<number | KindOfAspect>;

  definitive_kinds_of_involvements?: Array<number | KindOfOccurrence>;
  possible_kinds_of_involvements?: Array<number | KindOfOccurrence>;
  required_kinds_of_involvements?: Array<number | KindOfOccurrence>;

  definitive_kinds_of_roles?: Array<number | KindOfRole>;
  possible_kinds_of_roles?: RoleGrant[];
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
// A value (value > 1726 > kind, no 1146 or 1225), e.g. "overcast" or a piece
// of information made on the Information form (#1121). Its definitions come
// from its 1726 facts; value_of names the kinds it is a value of (#1156).
export interface ValueModel extends EntityBase, KindValues {
  nature: "qualification";
  definitions: string[];
  // Its names, as every entity's (#1227).
  names?: EntityName[];
  // A piece of information made on the Information form is a value
  // (#1121): what it is about and what carries it (#1233).
  about?: NamedRef[];
  carriers?: NamedRef[];
  other_relations?: OtherRelation[]; // #1228
  // version > 1393 > self, and self > 1393 > original: the library's
  // standards and their editions are values (#1156).
  versions?: NamedRef[];
  version_of?: NamedRef[];
}

export type AspectModel = KindOfAspect | IndividualAspect;
export type InformationModel = KindOfInformation | IndividualInformation;
export type RoleModel = KindOfRole;
export type RelationModel = KindOfRelation | IndividualRelation;
export type OccurrenceModel = KindOfOccurrence | IndividualOccurrence;
export type StateModel = KindOfState | IndividualState;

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
  | StateModel
  | KindOfEntity
  | IndividualEntity
  | ValueModel
  //
  | IndividualPointInTime
  | IndividualPeriodOfTime;
