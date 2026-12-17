import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { EntityCategorySchema, EntityNatureSchema } from "./entities";
import { HybridSearchRetrievalSchema } from "./search";
import { uidSchema, type Uid } from "@relica/types";

// =====================================================
// RESOLVE CONTRACT (#1309)
// =====================================================

/**
 * `search:resolve` answers "which existing thing does this mention mean?" for a
 * program: an importer filling a method's parameter, or the modeller agent
 * filling a session field.
 *
 * Archivist finds candidates (search:hybrid on the mention and the context's
 * description, related things' neighbours, the batch's other mentions), writes
 * an evidence card for each from the caller's collections, and asks NOUS's
 * judge (`nous.ai/judge`) to pick one. The answer is a verdict with the
 * candidates and their cards. Designed and measured in the resolve lab (its
 * evaluation sets and harness are in a private repository, not published here).
 */

/** The most mentions one call may carry: a call is answered within one WS request. */
export const RESOLVE_MAX_MENTIONS = 25;

/** The most candidates judged per mention (the lab's 8, best first). */
export const RESOLVE_MAX_CANDIDATES = 8;

/**
 * What the slot being filled takes. Without `under`:
 * - `kind`: any kind (under 730000);
 * - `individual`: any individual;
 * - `value`: needs `under`, the kind whose values are meant;
 * - `relation`: any kind of relation (under 2850, states and occurrences left out);
 * - `any`: anything but values (pieces of information count, as in search).
 */
export const ResolveWantSchema = z.enum([
  "kind",
  "individual",
  "value",
  "relation",
  "any",
]);

export type ResolveWant = z.infer<typeof ResolveWantSchema>;

/** A thing the document connects the mention to, by name; with its UID once known. */
export const ResolveRelatedSchema = z.object({
  name: z.string().min(1),
  uid: uidSchema.optional(),
});

export type ResolveRelated = z.infer<typeof ResolveRelatedSchema>;

/**
 * What the document says about the mention. It is what tells two things with
 * the same name apart (two Trinitys): without it the lab got 30 of 52 rows
 * right, with it 46.
 */
export const ResolveContextSchema = z.object({
  /** The sentence or two around the mention, as written. */
  passage: z.string().max(2000).optional(),
  /** The caller's short summary: "a hacker who works with Morpheus". */
  description: z.string().max(500).optional(),
  related: z.array(ResolveRelatedSchema).max(20).optional(),
  /**
   * For a relation: the thing written before the phrase and the one after
   * ("Trinity" and "room 303" in "Trinity is located in room 303"). With both
   * UIDs known, only relations whose roles they can play are candidates.
   */
  ends: z.tuple([ResolveRelatedSchema, ResolveRelatedSchema]).optional(),
  /** The document's title. */
  source: z.string().max(300).optional(),
});

export type ResolveContext = z.infer<typeof ResolveContextSchema>;

export const ResolveMentionSchema = z
  .object({
    mention: z.string().trim().min(1, "A mention is required"),
    want: ResolveWantSchema,
    under: uidSchema.optional(),
    context: ResolveContextSchema.optional(),
  })
  .refine((m) => m.want !== "value" || m.under !== undefined, {
    message: "A value is always a value of some kind: give `under`",
    path: ["under"],
  });

export type ResolveMention = z.infer<typeof ResolveMentionSchema>;

/**
 * One call. The mentions come from one document: each one's candidates may come
 * from the others' (a candidate's neighbour named like another mention).
 */
export const ResolveInputSchema = z.object({
  mentions: z
    .array(ResolveMentionSchema)
    .min(1, "At least one mention is required")
    .max(RESOLVE_MAX_MENTIONS),
});

export type ResolveInput = z.infer<typeof ResolveInputSchema>;

/**
 * The refusal of an `under` or a related UID the caller can't see, from
 * Archivist. Like search (#1217) it is refused, never answered empty, and it
 * doesn't say whether the thing exists.
 */
export const resolveHiddenThingMessage = (uid: Uid) =>
  `${uid} is not a thing in your collections`;

export const ResolveMessageSchema = ResolveInputSchema.extend({
  visibleCollections: z.array(uidSchema),
});

export type ResolveMessage = z.infer<typeof ResolveMessageSchema>;

/** How a candidate was found: its name, the context's description, a related thing's neighbours, another mention's. */
export const ResolveNetSchema = z.enum([
  "name",
  "description",
  "neighbour",
  "cross",
]);

export type ResolveNet = z.infer<typeof ResolveNetSchema>;

/**
 * Which end a relation's matched wording puts first (#1248): its name and
 * 6066 base phrases read role 1 first, its 1986 inverse phrases role 2
 * first (#17), with `@relica/types`' orientation exceptions.
 */
export const ResolveReadingSchema = z.object({
  first: z.enum(["role1", "role2"]),
  /** The wording that matched the mention. */
  phrase: z.string(),
  via: z.enum(["name", "6066", "1986"]),
});

export type ResolveReading = z.infer<typeof ResolveReadingSchema>;

/**
 * What the judge sees about a candidate, from the caller's collections only.
 * `facts` are stored sentences, at most 10: those touching a related thing
 * first (a shared scene or place says "(with Morpheus)"), then those that
 * describe it, then the rest. `kindChain` is nearest first, a level per entry.
 */
export const EvidenceCardSchema = z.object({
  uid: uidSchema,
  names: z.array(z.string()),
  nature: EntityNatureSchema,
  category: EntityCategorySchema,
  definition: z.string(),
  collection: z.string().nullable(),
  kinds: z.array(z.string()).optional(),
  kindChain: z.array(z.array(z.string())),
  subtypes: z.array(z.string()).optional(),
  /** A relation's wordings, by which end they put first. */
  readings: z
    .object({
      role1First: z.array(z.string()),
      role2First: z.array(z.string()),
    })
    .optional(),
  /** A relation's required roles, by name. */
  roles: z
    .object({ role1: z.string().nullable(), role2: z.string().nullable() })
    .optional(),
  facts: z.array(z.string()),
  signals: z.object({
    foundBy: z.array(ResolveNetSchema),
    /** search:hybrid's `sources.trgm` (0–1), 0 when not found by name. */
    nameCloseness: z.number(),
    /** search:hybrid's `sources.vector` (0–1), 0 when not found by meaning. */
    meaningCloseness: z.number(),
    exactName: z.boolean(),
    /** Its facts other than names and definitions. */
    facts: z.number().int(),
    /** Related things it is linked to, directly or through a shared scene or place. */
    linkedToRelated: z.number().int(),
  }),
});

export type EvidenceCard = z.infer<typeof EvidenceCardSchema>;

export const ResolveCandidateSchema = z.object({
  uid: uidSchema,
  name: z.string(),
  /** The judge's probability that it is the thing; absent when no judge answered. */
  probability: z.number().optional(),
  card: EvidenceCardSchema,
});

export type ResolveCandidate = z.infer<typeof ResolveCandidateSchema>;

/**
 * - `matched`: `uid` is the thing (the judge's probability ≥ the cut-off);
 * - `probably-new`: none of the candidates is it (never answered when meaning
 *   search was unavailable); the nearest candidates are still listed;
 * - `ambiguous`: can't tell; a reviewer decides.
 */
export const ResolveVerdictSchema = z.enum([
  "matched",
  "probably-new",
  "ambiguous",
]);

export type ResolveVerdict = z.infer<typeof ResolveVerdictSchema>;

/**
 * Who judged, with what cut-off. `calibrated` is false by default: #1310
 * measured jev-1.13.0 at 0.75 on the Gellish 2012 library (on evaluation sets in
 * a private repository), and that setting is
 * not measured on the Gellish 2020 library (#23); #49 re-measures. `available: false` means no judge answered
 * (NOUS down, slow or unconfigured): every verdict is `ambiguous`.
 */
export const ResolveJudgeInfoSchema = z.object({
  model: z.string().nullable(),
  cutoff: z.number().nullable(),
  calibrated: z.boolean(),
  available: z.boolean(),
  /** Why no judge answered, when it didn't. */
  reason: z.string().optional(),
});

export type ResolveJudgeInfo = z.infer<typeof ResolveJudgeInfoSchema>;

export const ResolveAnswerSchema = z.object({
  mention: z.string(),
  verdict: ResolveVerdictSchema,
  /** The matched thing, for `matched`. */
  uid: uidSchema.optional(),
  /** The judge's probability for its pick ("a new thing" included). */
  probability: z.number().optional(),
  /**
   * The judge's probability that none of the candidates is it ("a new thing"),
   * whatever the verdict; absent when no judge answered. With each candidate's
   * `probability` it lets a caller (#1310's calibration) apply another cut-off.
   */
  newProbability: z.number().optional(),
  /**
   * For a matched relation: which end its wording puts first. Absent when the
   * mention is none of the relation's wordings and isn't clearly closer to
   * one direction's ("is married to" between "is married with" and "is
   * married by", #1310): the caller decides which way round the fact goes.
   */
  reading: ResolveReadingSchema.optional(),
  candidates: z.array(ResolveCandidateSchema),
  retrieval: HybridSearchRetrievalSchema,
});

export type ResolveAnswer = z.infer<typeof ResolveAnswerSchema>;

/** One answer per mention, in the order sent. */
export const ResolveResultSchema = z.object({
  answers: z.array(ResolveAnswerSchema),
  judge: ResolveJudgeInfoSchema,
});

export type ResolveResult = z.infer<typeof ResolveResultSchema>;

export const SearchResolveRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("search:resolve"),
  payload: ResolveMessageSchema,
});

export type SearchResolveRequest = z.infer<typeof SearchResolveRequestSchema>;

export const SearchResolveResponseSchema = BaseResponseSchema.extend({
  data: ResolveResultSchema.optional(),
});

export type SearchResolveResponse = z.infer<typeof SearchResolveResponseSchema>;
