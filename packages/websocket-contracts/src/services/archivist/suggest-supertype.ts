import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { EntityCategorySchema } from "./entities";
import { ResolveJudgeInfoSchema } from "./resolve";
import { HybridSearchRetrievalSchema } from "./search";
import { uidSchema } from "@relica/types";

// =====================================================
// SUGGEST-SUPERTYPE CONTRACT (#1427)
// =====================================================

/**
 * `search:suggest-supertype` answers "which existing kinds is this new concept
 * a kind of?" for a program bringing new concepts in (stage E, #957). It is
 * not `resolve`: resolve asks which existing thing a mention IS, this asks
 * what a thing that isn't there yet is a kind OF.
 *
 * Archivist reads, in the caller's collections, the 1146 spine (every kind
 * and its supertypes; nothing is left out since #21) and finds each
 * concept's nearest kinds (search:hybrid on the word, plus the nearest kinds
 * by meaning with no cut). NOUS's placer (`nous.ai/place`) walks the spine
 * with Jev and answers candidate parents; Archivist writes their cards.
 * Measured on a private evaluation set (set 4, #1426; the set and its harness
 * are in a private repository, not published here) on the Gellish 2012 library;
 * not measured on the Gellish 2020 library (#23), so `calibrated` is false
 * by default until #49 re-measures.
 */

/** The most concepts one call may carry: a call is answered within one WS request. */
export const SUGGEST_SUPERTYPE_MAX_CONCEPTS = 10;

/** The most candidate parents answered per concept, best first. */
export const SUGGEST_SUPERTYPE_MAX_CANDIDATES = 5;

/**
 * One new concept: the word and what it means. `definition` is the text the
 * judge reads (found in the document, or drafted). `category`, `sentences`
 * and `source` are kept for a reviewer (#1429): the measured setting reads
 * only the word and the definition, so they don't change the answer.
 */
export const SuggestSupertypeConceptSchema = z.object({
  term: z.string().trim().min(1, "A word is required").max(200),
  definition: z
    .string()
    .trim()
    .min(1, "A definition is required: the judge reads it")
    .max(2000),
  definitionSource: z.enum(["found", "drafted"]).optional(),
  category: EntityCategorySchema.optional(),
  sentences: z.array(z.string().max(2000)).max(10).optional(),
  source: z.string().max(300).optional(),
});

export type SuggestSupertypeConcept = z.infer<
  typeof SuggestSupertypeConceptSchema
>;

/** One call; usually the new concepts of one document. */
export const SuggestSupertypeInputSchema = z.object({
  concepts: z
    .array(SuggestSupertypeConceptSchema)
    .min(1, "At least one concept is required")
    .max(SUGGEST_SUPERTYPE_MAX_CONCEPTS),
});

export type SuggestSupertypeInput = z.infer<typeof SuggestSupertypeInputSchema>;

export const SuggestSupertypeMessageSchema = SuggestSupertypeInputSchema.extend(
  {
    visibleCollections: z.array(uidSchema),
  },
);

export type SuggestSupertypeMessage = z.infer<
  typeof SuggestSupertypeMessageSchema
>;

/**
 * What a reviewer sees about a candidate parent, from the caller's collections:
 * its definitions (one per supertype it has), its lineage from "anything"
 * down (first supertypes), its direct supertypes and its existing subtypes
 * (the concept would become their sibling; at most 12, `childCount` all).
 */
export const SupertypeCardSchema = z.object({
  uid: uidSchema,
  name: z.string(),
  category: EntityCategorySchema,
  definitions: z.array(z.object({ asKindOf: z.string(), text: z.string() })),
  lineage: z.array(z.string()),
  directSupertypes: z.array(z.string()),
  children: z.array(z.string()),
  childCount: z.number().int().nonnegative(),
});

export type SupertypeCard = z.infer<typeof SupertypeCardSchema>;

export const SupertypeCandidateSchema = z.object({
  uid: uidSchema,
  name: z.string(),
  /** The judge's probability that it is the parent (its last round); absent when no judge answered. */
  probability: z.number().optional(),
  /** The judge's probability that every such concept is one of these. */
  isA: z.number().optional(),
  /** Why, in a line, when the setting gives one (the measured setting doesn't). */
  reason: z.string().optional(),
  card: SupertypeCardSchema,
});

export type SupertypeCandidate = z.infer<typeof SupertypeCandidateSchema>;

/** An existing kind the concept may already be (the judge read it as the same concept). */
export const SupertypeExistingSchema = z.object({
  uid: uidSchema,
  name: z.string(),
  probability: z.number(),
});

/** An existing kind with the concept's word but another sense ("table": furniture or a list). */
export const SupertypeSenseTrapSchema = z.object({
  uid: uidSchema,
  name: z.string(),
  probability: z.number(),
});

/**
 * - `confident`: the first candidate may be pre-selected: the judge's
 *   confidence ≥ the cut-off, it is sure the concept is one, the category
 *   agrees, and the concept doesn't already exist. Never answered when meaning
 *   search was unavailable;
 * - `review`: a reviewer picks among the candidates;
 * - `unplaced`: the judge found no candidate that contains the concept.
 */
export const SuggestSupertypeStatusSchema = z.enum([
  "confident",
  "review",
  "unplaced",
]);

export type SuggestSupertypeStatus = z.infer<
  typeof SuggestSupertypeStatusSchema
>;

export const SuggestSupertypeAnswerSchema = z.object({
  term: z.string(),
  status: SuggestSupertypeStatusSchema,
  /** The judge's confidence in its final pick; absent when no judge answered. */
  confidence: z.number().optional(),
  /** The judge's probability that no candidate contains the concept. */
  noneProbability: z.number().optional(),
  /** The category the judge read the concept as, and its probability. */
  category: z.object({ name: z.string(), probability: z.number() }).optional(),
  candidates: z
    .array(SupertypeCandidateSchema)
    .max(SUGGEST_SUPERTYPE_MAX_CANDIDATES),
  existsAs: z.array(SupertypeExistingSchema),
  senseTraps: z.array(SupertypeSenseTrapSchema),
  retrieval: HybridSearchRetrievalSchema,
  /** Why the judge gave no answer for this concept (then `review`, with the search candidates). */
  failed: z.string().optional(),
});

export type SuggestSupertypeAnswer = z.infer<
  typeof SuggestSupertypeAnswerSchema
>;

/**
 * Who judged, as resolve's: `calibrated` is false by default. #1427 measured
 * jev-1.13.0 at 0.9 on place-eval set 4's hold-out (set 4 and its harness are
 * in a private repository; 82–85% acceptable or
 * better, a confident right 10 of 13) on the Gellish 2012 library; that is
 * not measured on the Gellish 2020 library (#23), and #49 re-measures. `available: false` means no judge answered: every status `review`.
 */
export const SuggestSupertypeJudgeInfoSchema = ResolveJudgeInfoSchema;

export type SuggestSupertypeJudgeInfo = z.infer<
  typeof SuggestSupertypeJudgeInfoSchema
>;

/** One answer per concept, in the order sent. */
export const SuggestSupertypeResultSchema = z.object({
  answers: z.array(SuggestSupertypeAnswerSchema),
  judge: SuggestSupertypeJudgeInfoSchema,
});

export type SuggestSupertypeResult = z.infer<
  typeof SuggestSupertypeResultSchema
>;

export const SearchSuggestSupertypeRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("search:suggest-supertype"),
  payload: SuggestSupertypeMessageSchema,
});

export type SearchSuggestSupertypeRequest = z.infer<
  typeof SearchSuggestSupertypeRequestSchema
>;

export const SearchSuggestSupertypeResponseSchema = BaseResponseSchema.extend({
  data: SuggestSupertypeResultSchema.optional(),
});

export type SearchSuggestSupertypeResponse = z.infer<
  typeof SearchSuggestSupertypeResponseSchema
>;
