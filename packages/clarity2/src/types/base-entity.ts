// Base entity types ported from Clojure specs
// Source: packages_clj/clarity/src/io/relica/clarity/specs/base.clj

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
  methodDefinition?: MethodDefinitionInfo;
}

export interface QualificationEntity extends EntityBase {
  nature: "qualification";
  qualified_entity: number | KindOfEntity;
}

export type Entity = KindOfEntity | IndividualEntity | QualificationEntity;
