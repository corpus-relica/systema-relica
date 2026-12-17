import type { Uid } from "./uid";
export interface Fact {
  sequence?: number;
  language_uid?: Uid;
  language?: string;
  lh_context_uid?: Uid;
  lh_context_name?: string;
  lh_object_uid: Uid;
  lh_cardinalities?: string;
  lh_object_name?: string;
  lh_role_uid?: Uid;
  lh_role_name?: string;
  fact_uid: Uid;
  rel_type_uid: Uid;
  rel_type_name?: string;
  rh_object_uid: Uid;
  rh_cardinalities?: string;
  rh_object_name?: string;
  rh_role_uid?: Uid;
  rh_role_name?: string;
  partial_definition?: string;
  full_definition?: string;
  uom_uid?: Uid;
  uom_name?: string;
  remarks?: string;
  approval_status?: string;
  successor_uid?: Uid;
  /** Start of validity (Gellish column 9): null when nobody stated one (#1451). */
  effective_from?: string | null;
  latest_update?: string | null;
  author?: string;
  reference?: string;
  /** null: a global fact, readable by everyone (#26: never 0). */
  collection_uid?: Uid | null;
  collection_name?: string;
  validity_context_uid?: Uid;
  validity_context_name?: string;
  intention?: string;
  /** When Relica recorded the row (plays Gellish column 22). */
  created_at?: string;
  updated_at?: string;
  /** Why the row's status became what it is (Gellish column 24, #1453). */
  reason?: string | null;
  /** UID of the person who first proposed the fact (column 13, #1453). */
  creator_uid?: Uid | null;
  /** UID half of `author`: the author of the latest change (column 6, #1453). */
  author_uid?: Uid | null;
}

export interface GELParserResult {
  type: "facts" | "or_blocks" | "or_statements";
  content: Fact[] | GELParserResult[];
}

//101 ,3, 201
export interface SubsetMin {
  lh_object_name: string;
  rel_type_name: string;
  rh_object_name: string;
}

//1, 101, 3, 201, 7
export interface SubsetMinExt extends SubsetMin {
  fact_uid: Uid;
  uom_name: string;
}

//2, 101, 1, 60, 3, 15, 201, 8, 9 and 10
export interface SubsetFlex {
  lh_object_uid: Uid;
  lh_object_name: string;
  fact_uid: Uid;
  rel_type_uid: Uid;
  rel_type_name: string;
  rh_object_uid: Uid;
  rh_object_name: string;
  approval_status: string;
  effective_from: string;
  latest_update: string;
}

//0, 69, 54, 71, 16, 2, 101, 1, 8, 67, 9, 10, 12 and 13
export interface SubsetNom {
  sequence: string;
  language_uid: Uid;
  language: string;
  lh_context_uid: Uid;
  lh_context_name: string;
  lh_object_uid: Uid;
  lh_object_name: string;
  fact_uid: Uid;
  approval_status: string;
  //succeeding_idea_uid: Uid;
  effective_from: string;
  latest_update: string;
  author: string;
  reference: string;
}

//0, 69, 54, 71, 16, 2, 101, 1, 4, 14, 8, 67, 9, 10, 12 and 13.
export interface SubsetDict extends SubsetNom {
  full_definition: string;
  remarks: string;
}

//0, 69, 54, 71, 16, 2, 101, 1, 15, 201, 14, 8, 67, 9, 10, 12 and 13.
export interface SubsetTax extends SubsetDict {
  rh_object_uid: Uid;
  rh_object_name: string;
}

export const subsetTaxKeys = [
  "sequence",
  "language_uid",
  "language",
  "lh_context_uid",
  "lh_context_name",
  "lh_object_uid",
  "lh_object_name",
  "rh_object_uid",
  "rh_object_name",
  "fact_uid",
  "approval_status",
  "effective_from",
  "latest_update",
  "author",
  "reference",
  "full_definition",
  "remarks",
];

//0, 69, 54, 71, 16, 2, 44, 101, 1, 60, 3, 15, 45, 201, 65, 4, 30, 31, 66, 7, 14, 8, 67, 9, 10, 12, 13, 50 and 68.
export interface SubsetProduct extends SubsetTax {
  sequence: string;
  language_uid: Uid;
  language: string;
  lh_context_uid: Uid;
  lh_context_name: string;
  lh_object_card: string;
  lh_object_uid: Uid;
  lh_object_name: string;
  fact_uid: Uid;
  rel_type_uid: Uid;
  rel_type_name: string;
  rh_object_card: string;
  rh_object_uid: Uid;
  rh_object_name: string;
  partial_definiton: string;
  full_definition: string;
  ext_uid: Uid;
  ext_name: string;
  uom_uid: Uid;
  uom_name: string;
  remarks: string;
  approval_status: string;
  // succeeding_idea_uid: Uid;
  effective_from: string;
  latest_update: string;
  author: string;
  reference: string;
  collection_uid: string;
  collection_name: string;
}

// 0, 69, 54, 71, 16, 39, 5, 43, 44, 2, 101, 72, 73, 19, 18, 1, 42, 60, 3, 85, 74, 75, 45, 15, 201, 34, 35, 65,
// 4, 30, 31, 32, 33, 66, 7, 76, 77, 70, 20, 14, 8, 24, 67, 9, 23, 22, 10, 11, 83, 6, 12, 78, 79, 13, 53, 50, 68.
export interface SubsetBusiness extends SubsetProduct {
  reality: string;
  intent_uid: Uid;
  intent_name: string;
  lh_role_uid: Uid;
  lh_role_name: string;
  applicability_ctx_uid: Uid;
  applicability_ctx_name: string;
  fact_description: string;
  phrase_type: string;
  rh_role_uid: Uid;
  rh_role_name: string;
  exponent_uid: Uid;
  exponent_name: string;
  probability_uid: Uid;
  probability_name: string;
  qual_acc_uid: Uid;
  qual_acc_name: string;
  picklist_uid: Uid;
  picklist_name: string;
  reason: string;
  availability_start: string;
  copy_created: string;
  creator_uid: Uid;
  creator_name: string;
  author_uid: Uid;
  addressee_uid: Uid;
  addressee_name: string;
  expression_uid: Uid;
}

// Export API Token types
export * from "./api-tokens";

// Export write-path contracts (SCION.core + DraftModel architecture)
export * from "./write-path";

// Export Quintessential Semantic Model Schemas and Types
// This is part of Phase 1 - adding Zod schemas alongside existing interfaces
export * from "./schemas/quintessential";

// Export Modelling form payloads (#1106)
export * from "./modelling";

// Export fact orientation exceptions (#1248)
export * from "./orientation";

// Temporary UIDs and the other UID predicates (#1263, #27)
export * from "./uid-predicates";
export * from "./uid-sql";

// Export the UID type, its schema and the shared UID constants (#26)
export * from "./uid";
export * from "./uid-constants";

// Gellish # numbers: a number's UID, written text and kind (#28)
export * from "./number-uids";
