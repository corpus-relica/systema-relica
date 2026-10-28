import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { EntityCategorySchema, EntityNatureSchema } from "./entities";

// =====================================================
// SEARCH MESSAGE TYPES (from archivist websocket.types.ts)
// =====================================================

/**
 * What a picker restricted to a kind lists (#1104):
 * - `constraint`: the kind itself and its subtypes;
 * - `individuals-of`: the individuals classified (1225) under the kind or any
 *   of its subtypes. 730000 "anything" means every individual.
 *
 * `exclude` leaves out other kinds with their subtypes (#1122): aspects
 * without information and roles are `{ uid: 790229, exclude: [970002, 160170] }`.
 *
 * `withoutValues` leaves out a `constraint` list's values, the entries that
 * come from a 1726 "is a qualification of" fact (#1123): Qualify Aspect and
 * Qualify Information pick a kind, never a value.
 */
export const SearchFilterSchema = z.object({
  type: z.enum(["constraint", "individuals-of"]),
  uid: z.number().int().positive(),
  exclude: z.array(z.number().int().positive()).optional(),
  withoutValues: z.boolean().optional(),
});

export type SearchFilter = z.infer<typeof SearchFilterSchema>;

/**
 * Search message data structure
 */
export const SearchMessageSchema = z.object({
  searchTerm: z.string(),
  collectionUID: z.number().optional(),
  page: z.number().optional(),
  pageSize: z.number().optional(),
  filter: SearchFilterSchema.optional(),
  visibleCollections: z.array(z.number()),
});

export type SearchMessage = z.infer<typeof SearchMessageSchema>;

/**
 * UID search message data structure
 */
export const UidSearchMessageSchema = z.object({
  uid: z.number(),
  visibleCollections: z.array(z.number()),
});

export type UidSearchMessage = z.infer<typeof UidSearchMessageSchema>;

// =====================================================
// SEARCH GENERAL CONTRACT
// =====================================================

export const SearchGeneralRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("search:general"),
  payload: SearchMessageSchema,
});

export type SearchGeneralRequest = z.infer<typeof SearchGeneralRequestSchema>;

export const SearchGeneralResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type SearchGeneralResponse = z.infer<typeof SearchGeneralResponseSchema>;

// =====================================================
// SEARCH INDIVIDUAL CONTRACT
// =====================================================

export const SearchIndividualRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("search:individual"),
  payload: SearchMessageSchema,
});

export type SearchIndividualRequest = z.infer<
  typeof SearchIndividualRequestSchema
>;

export const SearchIndividualResponseSchema = BaseResponseSchema.extend({
  data: z.array(z.any()),
});

export type SearchIndividualResponse = z.infer<
  typeof SearchIndividualResponseSchema
>;

// =====================================================
// SEARCH KIND CONTRACT
// =====================================================

export const SearchKindRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("search:kind"),
  payload: SearchMessageSchema,
});

export type SearchKindRequest = z.infer<typeof SearchKindRequestSchema>;

export const SearchKindResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type SearchKindResponse = z.infer<typeof SearchKindResponseSchema>;

// =====================================================
// SEARCH EXECUTE CONTRACT
// =====================================================

export const SearchExecuteRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("search:execute"),
  payload: SearchMessageSchema,
});

export type SearchExecuteRequest = z.infer<typeof SearchExecuteRequestSchema>;

export const SearchExecuteResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type SearchExecuteResponse = z.infer<typeof SearchExecuteResponseSchema>;

// =====================================================
// SEARCH UID CONTRACT
// =====================================================

export const SearchUidRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("search:uid"),
  payload: UidSearchMessageSchema,
});

export type SearchUidRequest = z.infer<typeof SearchUidRequestSchema>;

export const SearchUidResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type SearchUidResponse = z.infer<typeof SearchUidResponseSchema>;

// =====================================================
// SEARCH HYBRID CONTRACT (#959)
// =====================================================

/** How many hits `search:hybrid` returns unless asked, and at most. */
export const HYBRID_SEARCH_DEFAULT_LIMIT = 20;
export const HYBRID_SEARCH_MAX_LIMIT = 100;

/**
 * A ranked search for things by any of their names (#959). It reads every
 * name a thing has (its kind, individual or value rows, and every name fact:
 * synonyms, abbreviations, codes, symbols, readings …) and answers one hit
 * per thing, best first.
 *
 * - `filter` is `search:general`'s; values are left out unless asked for, so
 *   its `withoutValues` changes nothing here.
 * - Values are left out: a thing with a 1726 fact and no 1146 fact is a value.
 *   `valuesOf` searches the values of one kind and its subtypes; with a
 *   `filter` too, both apply.
 * - Numbers and dates are never fuzzy-matched.
 * - `collectionUID` matches only names stored in that collection, which must
 *   be one of the caller's (another is refused, #1217). What each thing is,
 *   its definition and its parents still come from all of them. A meaning
 *   match counts only if the thing is defined in that collection.
 *
 * Meaning matches (#965): the term is also embedded (NOUS) and compared with
 * the things' stored embeddings, under the same rules. Names come first: the
 * strong name matches, then up to one weak name match the meaning side also
 * found, then up to 5 meaning-only matches, then the weak name matches, then
 * the other meaning matches. `vectors: false` asks for names only. Terms
 * under 3 characters, numbers and a number kind's values are never matched
 * by meaning. When meaning search can't run (NOUS down or slow, no key, no
 * embeddings), the answer has names only and says so in `retrieval`.
 */
export const HybridSearchInputSchema = z.object({
  query: z.string(),
  filter: SearchFilterSchema.optional(),
  valuesOf: z.number().int().positive().optional(),
  collectionUID: z.number().int().positive().optional(),
  limit: z.number().int().positive().max(HYBRID_SEARCH_MAX_LIMIT).optional(),
  vectors: z.boolean().optional(),
});

export type HybridSearchInput = z.infer<typeof HybridSearchInputSchema>;

/**
 * The refusal of a `collectionUID` the caller can't see (#1217), from Portal
 * and Archivist alike. It doesn't say whether the collection exists.
 */
export const hybridSearchHiddenCollectionMessage = (collectionUID: number) =>
  `collectionUID ${collectionUID} is not one of your collections`;

export const HybridSearchMessageSchema = HybridSearchInputSchema.extend({
  visibleCollections: z.array(z.number()),
});

export type HybridSearchMessage = z.infer<typeof HybridSearchMessageSchema>;

/** A parent of a found thing: the other side of one of its defining facts. */
export const HybridSearchParentSchema = z.object({
  uid: z.number(),
  name: z.string(),
  via: z.number(),
});

export type HybridSearchParent = z.infer<typeof HybridSearchParentSchema>;

/**
 * One thing found. `name` is the thing's own name; `matchedName` is the name
 * that matched and `matchedVia` the relation type of the fact that carries it
 * (1146/1225/1726: its own name; 1981: a synonym; 5523: a symbol …).
 * `definition` is its defining fact's `partial_definition` (the description
 * model views show), "" when it has none.
 * `parents` is the other side of each of its defining facts, lowest fact UID
 * first: a kind's supertypes (`via` 1146), an individual's kind (1225), a
 * value's kind (1726); empty when none is in the caller's collections (#1208).
 * A thing found only by meaning has its own name as `matchedName` and its
 * defining relation (1146/1225/1726) as `matchedVia`.
 * `score` only orders the hits (best first, from 1 down towards 0); compare
 * hits within one answer, never across answers. `sources` says which side
 * found the thing and how well: `trgm` the name's word similarity (0–1),
 * `vector` the cosine similarity of the meaning match (#965).
 */
export const HybridSearchHitSchema = z.object({
  uid: z.number(),
  name: z.string(),
  matchedName: z.string(),
  matchedVia: z.number(),
  nature: EntityNatureSchema,
  category: EntityCategorySchema,
  definition: z.string(),
  parents: z.array(HybridSearchParentSchema),
  score: z.number(),
  sources: z.object({
    trgm: z.number().optional(),
    vector: z.number().optional(),
  }),
});

export type HybridSearchHit = z.infer<typeof HybridSearchHitSchema>;

/**
 * Whether meaning matches were part of the answer (#965): `used`; `skipped`
 * (not asked for, or a term meaning search never runs on, or the name
 * matches already filled the answer); `unavailable` (NOUS down, slow or
 * unconfigured, or no embeddings), so the answer has name matches only.
 */
export const HybridSearchRetrievalSchema = z.object({
  vectors: z.enum(["used", "skipped", "unavailable"]),
});

export type HybridSearchRetrieval = z.infer<typeof HybridSearchRetrievalSchema>;

export const HybridSearchResultSchema = z.object({
  hits: z.array(HybridSearchHitSchema),
  retrieval: HybridSearchRetrievalSchema,
});

export type HybridSearchResult = z.infer<typeof HybridSearchResultSchema>;

export const SearchHybridRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("search:hybrid"),
  payload: HybridSearchMessageSchema,
});

export type SearchHybridRequest = z.infer<typeof SearchHybridRequestSchema>;

export const SearchHybridResponseSchema = BaseResponseSchema.extend({
  data: HybridSearchResultSchema.optional(),
});

export type SearchHybridResponse = z.infer<typeof SearchHybridResponseSchema>;

// =====================================================
// SEARCH SERVICE ACTIONS
// =====================================================

export const SearchActions = {
  GENERAL: "search:general",
  INDIVIDUAL: "search:individual",
  KIND: "search:kind",
  EXECUTE: "search:execute",
  UID: "search:uid",
  HYBRID: "search:hybrid",
  /** Which existing thing a mention means (#1309): see ./resolve. */
  RESOLVE: "search:resolve",
  /** Which existing kinds a new concept is a kind of (#1427): see ./suggest-supertype. */
  SUGGEST_SUPERTYPE: "search:suggest-supertype",
} as const;

export type SearchActionType =
  (typeof SearchActions)[keyof typeof SearchActions];

// =====================================================
// SEARCH EVENTS
// =====================================================

export const SearchEvents = {
  GENERAL_RESULTS: "search:general:results",
  INDIVIDUAL_RESULTS: "search:individual:results",
  KIND_RESULTS: "search:kind:results",
  EXECUTE_RESULTS: "search:execute:results",
  UID_RESULTS: "search:uid:results",
  HYBRID_RESULTS: "search:hybrid:results",
  ERROR: "search:error",
} as const;

export type SearchEventType = (typeof SearchEvents)[keyof typeof SearchEvents];
