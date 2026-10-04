// Base entity types ported from Clojure specs
// Source: packages_clj/clarity/src/io/relica/clarity/specs/base.clj

import type { EntityName, NamedRef, OtherRelation } from "@relica/types";

export type EntityNature = "kind" | "individual" | "qualification";

export type EntityCategory =
  | "physical-object"
  | "aspect"
  | "role"
  | "information"
  | "relation"
  | "state"
  | "occurrence"
  | "anything";

export interface EntityBase {
  uid: number;
  name: string;
  nature: EntityNature;
  category: EntityCategory;
}

export interface KindOfEntity extends EntityBase {
  nature: "kind";
  definitions: string[];
  supertypes: number[];
  // Its values (* > 1726 > kind): the first ones, how many in all, and the
  // kinds it is itself a value of; every kind has them (#1156, #1226).
  values?: NamedRef[];
  values_total?: number;
  value_of?: NamedRef[];
  // The common part of every kind's panel (#1227): `supertypes` named, its
  // direct subtypes and individuals (the first ones, lowest UID first, and
  // how many), and its names.
  supertype_refs?: NamedRef[];
  subtypes?: NamedRef[];
  subtypes_total?: number;
  individuals?: NamedRef[];
  individuals_total?: number;
  names?: EntityName[];
  // Its one-step facts no section shows, by relation (#1228).
  other_relations?: OtherRelation[];
}

export interface MethodDefinitionInfo {
  factUid: number;
  name: string;
  description?: string;
  params: Array<{
    name: string;
    type: string;
    required: boolean;
    description?: string;
  }>;
  returns?: Array<{ key: string; description?: string }>;
  dsl: string;
}

export interface IndividualEntity extends EntityBase {
  nature: "individual";
  classifiers: number[];
  // `classifiers` named, and its names (#1227).
  classifier_refs?: NamedRef[];
  names?: EntityName[];
  other_relations?: OtherRelation[];
  methodDefinition?: MethodDefinitionInfo;
}

export interface QualificationEntity extends EntityBase {
  nature: "qualification";
  qualified_entity: number | KindOfEntity;
}

export type Entity = KindOfEntity | IndividualEntity | QualificationEntity;
