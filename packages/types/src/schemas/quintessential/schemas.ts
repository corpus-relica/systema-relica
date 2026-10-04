/**
 * Centralized schema definitions to resolve circular dependencies
 *
 * This file contains all schema definitions in the correct order
 * to avoid circular dependency issues with z.lazy() references.
 */

import { z } from "zod";

// ============================================================================
// BASE SCHEMAS
// ============================================================================

export const EntityNatureSchema = z.enum([
  "kind",
  "individual",
  "qualification",
]);

export const EntityCategorySchema = z.enum([
  "physical-object",
  "aspect",
  "role",
  "information",
  "relation",
  "state",
  "occurrence",
  "anything",
]);

export const AltNamesSchema = z.object({
  synonyms: z.array(z.string()).optional(),
  abbrevs: z.array(z.string()).optional(),
  codes: z.array(z.string()).optional(),
  inverses: z.array(z.string()).optional(),
});

export const MetadataSchema = z.object({
  collection: z.union([z.number(), z.string()]).optional(),
  collections: z.array(z.union([z.number(), z.string()])).optional(),
});

export const EntityBaseSchema = z.object({
  uid: z.number(),
  name: z.string(),
  nature: EntityNatureSchema,
  category: EntityCategorySchema,
  // Alternative names fields
  alt_names: AltNamesSchema.optional(),
  meta: MetadataSchema.optional(),
});

// A thing a model points at, with its name so a panel can show it (#1156).
export const NamedRefSchema = z.object({
  uid: z.number(),
  name: z.string(),
});

// A fact's other end with the fact's relation: something involved in an
// occurrence, or the thing a time is the time of (#1226, #1231).
export const RelatedRefSchema = z.object({
  relation: NamedRefSchema,
  thing: NamedRefSchema,
  factUid: z.number(),
});

// Something a kind has by being that kind, granted on the kind itself or on
// a supertype (#1201).
export const KindGrantSchema = NamedRefSchema.extend({
  grantedBy: NamedRefSchema,
  own: z.boolean(),
  factUid: z.number(),
});

// An aspect a kind has by definition (2070, 5848, 5738), with the value it is
// by definition qualified as (5283), if any (#1201).
export const DefiningAspectGrantSchema = KindGrantSchema.extend({
  value: NamedRefSchema.nullable(),
});

// A kind's values (* > 1726 > kind), the first ones only, and how many there are.
// "value_of" is the other way round: the kinds this thing is a value of.
const KindValuesFields = {
  values: z.array(NamedRefSchema).optional(),
  values_total: z.number().optional(),
  value_of: z.array(NamedRefSchema).optional(),
};

// One of a thing's names (#1227): a fact that relates it to itself with a
// name relation (1981 synonym, 1982 abbreviation, 1983 code, 1984 noun form,
// 1985 active form, 5668 infinitive, 1986 inverse phrase, 5523 symbol), with
// the fact's language unless it is English or international.
// A symbol says what it is the symbol for: the library names a unit by its
// symbol and keeps the term on the symbol fact ("megaohm is symbolised by
// Mohm", on the unit called Mohm).
export const EntityNameSchema = z.object({
  name: z.string(),
  relation: NamedRefSchema,
  language: NamedRefSchema.nullable(),
  factUid: z.number(),
  of: z.string().nullable().optional(),
});

// One stored fact, as its sentence: both ends named, the stored phrase
// between them (#1228). It stays right for facts stored in the inverse
// reading and for 5138's located-first convention.
export const FactSentenceSchema = z.object({
  factUid: z.number(),
  lh: NamedRefSchema,
  phrase: z.string(),
  rh: NamedRefSchema,
});

// A relation's facts no panel section shows: the first ones, and how many.
export const OtherRelationSchema = z.object({
  relation: NamedRefSchema,
  total: z.number(),
  facts: z.array(FactSentenceSchema),
});

// Every kind model carries its values (#1226), whatever its category, and
// the common part of every panel (#1227): its supertypes named, its direct
// subtypes and individuals (the first ones, and how many), and its names.
// `supertypes` stays a list of UIDs, which the payload validators read.
export const KindOfEntitySchema = EntityBaseSchema.extend({
  nature: z.literal("kind"),
  definitions: z.array(z.string()),
  supertypes: z.array(z.number()),
  supertype_refs: z.array(NamedRefSchema).optional(),
  ...KindValuesFields,
  // Direct subtypes (* > 1146 > kind) and individuals (* > 1225 > kind):
  // the first ones, lowest UID first, and how many there are.
  subtypes: z.array(NamedRefSchema).optional(),
  subtypes_total: z.number().optional(),
  individuals: z.array(NamedRefSchema).optional(),
  individuals_total: z.number().optional(),
  names: z.array(EntityNameSchema).optional(),
  // Its one-step facts no section shows, by relation (#1228).
  other_relations: z.array(OtherRelationSchema).optional(),
});

// An individual's kinds named, and its names (#1227); `classifiers` stays a
// list of UIDs.
export const IndividualEntitySchema = EntityBaseSchema.extend({
  nature: z.literal("individual"),
  classifiers: z.array(z.number()),
  classifier_refs: z.array(NamedRefSchema).optional(),
  names: z.array(EntityNameSchema).optional(),
  other_relations: z.array(OtherRelationSchema).optional(),
});

export const QualificationEntitySchema = EntityBaseSchema.extend({
  nature: z.literal("qualification"),
  qualified_entity: z.union([z.number(), z.lazy(() => KindOfEntitySchema)]),
});

// ============================================================================
// ROLE SCHEMAS (no dependencies)
// ============================================================================

export const KindOfRoleSchema = KindOfEntitySchema.extend({
  category: z.literal("role"),
  // Read model (#1232): the kinds that can play it, from the nearest level of
  // its 1146 chain that grants any (player > 4714 > level, as Archivist's
  // playability check walks it); the relations that require it (relation >
  // 4731 / 4733 > role); the kinds it is by definition a role of (5343,
  // read by its phrase: the library stores 25 of 27 role first).
  possible_players: z.array(KindGrantSchema).optional(),
  required_by: z.array(RelatedRefSchema).optional(),
  by_definition_role_of: z.array(NamedRefSchema).optional(),
  //
  requiring_relations: z
    .array(z.union([z.number(), z.lazy((): any => KindOfRelationSchema)]))
    .optional(),

  defined_role_players: z
    .array(z.union([z.number(), z.lazy(() => KindOfEntitySchema)]))
    .optional(),

  possible_role_players: z
    .array(z.union([z.number(), z.lazy(() => KindOfEntitySchema)]))
    .optional(),
});

// Individual roles are not defined in this schema, as roles are typically
// not explicitly instantiated as individual entities.
export const IndividualRoleSchema = IndividualEntitySchema.extend({
  category: z.literal("role"),
  // Individual roles are typically not instantiated as entities,
  // but rather as part of relations.
  // However, if needed, we could define specific instances here.
  role_player: z.union([z.number(), z.lazy(() => IndividualEntitySchema)]),
  relation: z.union([z.number(), z.lazy(() => IndividualRelationSchema)]),
});

// ============================================================================
// ASPECT SCHEMAS
// ============================================================================

export const KindOfAspectSchema = KindOfEntitySchema.extend({
  category: z.literal("aspect"),
});

// see page 362; Semantic Information Modeling Methodology
export const KindOfConceptualAspectSchema: z.ZodType<any> =
  KindOfAspectSchema.extend({
    type: z.literal("conceptual"),
    qualitative_subtypes: z
      .array(z.union([z.number(), z.lazy((): any => QualitativeAspectSchema)]))
      .optional(),
    discriminated_possessors: z
      .array(z.union([z.number(), z.lazy(() => KindOfEntitySchema)]))
      .optional(),
  });

// --

// An aspect's value: a quality (aspect > 5020 > quality) or a number on a
// scale (aspect > 5025 > number), with the fact's unit of measure.
export const AspectValueRefSchema = NamedRefSchema.extend({
  kind: z.enum(["quality", "number"]),
  unit: NamedRefSchema.nullable(),
});

// A date's day, month or year, from its UID (YYYYMMDD; a month YYYYMM00, a
// year YYYY0000; #1125): month and day are null for a month or a year.
export const CalendarDateSchema = z.object({
  year: z.number(),
  month: z.number().nullable(),
  day: z.number().nullable(),
});

export const IndividualAspectSchema = IndividualEntitySchema.extend({
  category: z.literal("aspect"),
  // Possessors (possessor > 1727 > aspect).
  possessed_by: z.array(NamedRefSchema).optional(),
  qualification_value: AspectValueRefSchema.nullable().optional(),
  // A time's one-step facts (#1231): what it is the time of (thing > R >
  // self, R exactly 4872, 4871, 4800 or 4866), the periods it starts or
  // ends (period > 1384 / 1281 > self), and a date's day, month or year.
  time_of: z.array(RelatedRefSchema).optional(),
  start_of: z.array(NamedRefSchema).optional(),
  end_of: z.array(NamedRefSchema).optional(),
  calendar_date: CalendarDateSchema.nullable().optional(),
});

export const QualitativeAspectSchema: z.ZodType<any> =
  KindOfAspectSchema.extend({
    type: z.literal("qualitative"),
    conceptual_aspect: z.union([
      z.number(),
      z.lazy((): any => KindOfConceptualAspectSchema),
    ]),
    defined_possessors: z
      .array(z.union([z.number(), z.lazy(() => KindOfEntitySchema)]))
      .optional(),
    value: z.string(),
  });

// TODO: revisit this; it's a bit sloppy to union the string, number, and KindOfRelationSchema
export const QuantitativeAspectSchema = IndividualAspectSchema.extend({
  type: z.literal("quantitative"),
  value: z.union([z.number(), z.lazy(() => IndividualAspectSchema)]).optional(),
  unit: z
    .union([z.string(), z.number(), z.lazy((): any => KindOfRelationSchema)])
    .optional(),
});

export const PointInTimeIndividualAspectSchema =
  QuantitativeAspectSchema.extend({
    type: z.literal("point-in-time"),
    // timestamp_value: z.number(),
    // unix_time_ms: z.number(),
    // iso_string: z.string(),
    // formatted_display: z.string(),
    starting_periods: z
      .array(
        z.union([z.number(), z.lazy(() => PeriodInTimeIndividualAspectSchema)]),
      )
      .optional(),
    ending_periods: z
      .array(
        z.union([z.number(), z.lazy(() => PeriodInTimeIndividualAspectSchema)]),
      )
      .optional(),
  });

export const PeriodInTimeIndividualAspectSchema = IndividualAspectSchema.extend(
  {
    type: z.literal("period-in-time"),
    start_point: z
      .object({
        uid: z.number(),
        timestamp: z.string(),
        unix_time_ms: z.number(),
      })
      .optional(),
    end_point: z
      .object({
        uid: z.number(),
        timestamp: z.string(),
        unix_time_ms: z.number(),
      })
      .optional(),
    duration_ms: z.number().optional(),
  },
);

// ============================================================================
// INFORMATION SCHEMAS
// ============================================================================
// information (970002) ⊂ aspect (790229) but is its own detected quintessential
// category since #866; dedicated model shape since #885.

// Its values (from the kind base) are its pieces of information (#1121).
export const KindOfInformationSchema = KindOfEntitySchema.extend({
  category: z.literal("information"),
  // What it is by definition information about (kind > 5620 > subject
  // kind, information first, #1233).
  about: z.array(NamedRefSchema).optional(),
});

// A status: the aspect possessed (entity > 1727 > aspect) and its value's
// name, if it has one (aspect > 5020 > quality); no semantics interpreted.
export const InformationStatusSchema = NamedRefSchema.extend({
  value: NamedRefSchema.nullable(),
});

export const InformationVersionSchema = NamedRefSchema.extend({
  status: InformationStatusSchema.nullable(),
});

export const IndividualInformationSchema = IndividualEntitySchema.extend({
  category: z.literal("information"),
  // Versions, decided by 1393 alone (#1156): included pieces that succeed
  // one another (newer > 1393 > older) and versions of this one
  // (version > 1393 > self); oldest → newest when they form one chain.
  versions: z.array(InformationVersionSchema).optional(),
  // The head of that chain; absent when the versions don't form one.
  current_version: NamedRefSchema.nullable().optional(),
  // The other pieces it includes (self > 5444 > piece), and what includes it.
  includes: z.array(NamedRefSchema).optional(),
  included_in: z.array(NamedRefSchema).optional(),
  // Physical carriers (rel 4996, carrier-first: carrier > 4996 > information).
  carriers: z.array(NamedRefSchema).optional(),
  // The work's own status, else its current version's (#1156).
  status: InformationStatusSchema.nullable().optional(),
  // #1233: what it is about (subject > R > information, R in the 1273 cone
  // or 5586), the occurrences it is an output (4786) or input (4785) of,
  // and for a method definition the kinds it is mounted on: kind > 2069 >
  // method (instances have it), kind > 1727 > method (the kind itself).
  about: z.array(NamedRefSchema).optional(),
  output_of: z.array(NamedRefSchema).optional(),
  input_to: z.array(NamedRefSchema).optional(),
  method_for_instances_of: z.array(NamedRefSchema).optional(),
  possessed_by: z.array(NamedRefSchema).optional(),
});

// ============================================================================
// STATE SCHEMAS
// ============================================================================
// state (790123); occurrences report "occurrence" first, so only real states
// get these models (#1155).

export const KindOfStateSchema = KindOfEntitySchema.extend({
  category: z.literal("state"),
  definitive_kinds_of_aspects: z.array(DefiningAspectGrantSchema).optional(),
});

// The period a state lasts (state > 4872 > period), in ms since the epoch;
// end and duration are null while the state is current.
export const StatePeriodSchema = NamedRefSchema.extend({
  start_ms: z.number().nullable(),
  end_ms: z.number().nullable(),
  duration_ms: z.number().nullable(),
});

// Another state, with its period: states of one thing often share a name.
export const StateRefSchema = NamedRefSchema.extend({
  period: StatePeriodSchema.nullable(),
});

// An aspect the state has (state > 1727 > aspect), its kind (1225) and its
// value (5020 / 5025).
export const StateAspectSchema = NamedRefSchema.extend({
  classifier: NamedRefSchema.nullable(),
  value: AspectValueRefSchema.nullable(),
});

export const IndividualStateSchema = IndividualEntitySchema.extend({
  category: z.literal("state"),
  // The thing in this state (thing > 5448 > state).
  state_of: z.array(NamedRefSchema).optional(),
  period: StatePeriodSchema.nullable().optional(),
  // Its change (earlier > 1199 > later).
  previous_state: StateRefSchema.nullable().optional(),
  next_state: StateRefSchema.nullable().optional(),
  // What began and ended it (cause > 4671 / 4672 > state).
  began_by: NamedRefSchema.nullable().optional(),
  ended_by: NamedRefSchema.nullable().optional(),
  aspects: z.array(StateAspectSchema).optional(),
});

// ============================================================================
// RELATION SCHEMAS
// ============================================================================

// A relation's required role, named, with the kind that declares it (the
// relation itself or an ancestor, #841).
export const RequiredRoleSchema = NamedRefSchema.extend({
  definedOn: NamedRefSchema,
});

export const KindOfRelationSchema = KindOfEntitySchema.extend({
  category: z.literal("relation"),
  // Read model (#1232): its required roles named; the relations it can be a
  // realization of, and those that can be realizations of it (5091).
  required_roles: z
    .object({
      role1: RequiredRoleSchema.nullable(),
      role2: RequiredRoleSchema.nullable(),
    })
    .optional(),
  realization_of: z.array(NamedRefSchema).optional(),
  realized_by: z.array(NamedRefSchema).optional(),
  // #841: nullable — a relation's required role may be unresolved (no 4731/4733
  // declared anywhere up its 1146 hierarchy). Populated by clarity2 RelationReader
  // as the resolved role kind UID (or full KindOfRole), or null.
  required_role1: z
    .union([z.number(), z.lazy((): any => KindOfRoleSchema)])
    .nullable(),
  required_role2: z
    .union([z.number(), z.lazy((): any => KindOfRoleSchema)])
    .nullable(),
});

export const KindOfConceptualRelationSchema = KindOfRelationSchema.extend({
  type: z.literal("conceptual"),
  possible_realizations: z
    .array(
      z.union([z.number(), z.lazy((): any => KindOfRealizedRelationSchema)]),
    )
    .optional(),
});

export const KindOfRealizedRelationSchema = KindOfRelationSchema.extend({
  type: z.literal("realized"),
  conceptual_relation: z.union([
    z.number(),
    z.lazy((): any => KindOfConceptualRelationSchema),
  ]),
});

export const IndividualRelationSchema = IndividualEntitySchema.extend({
  category: z.literal("relation"),
  lh_object: z.union([z.number(), z.lazy(() => IndividualEntitySchema)]),
  role1: z.union([z.number(), z.lazy(() => KindOfRoleSchema)]).optional(),
  rel_type: z.union([z.number(), z.lazy(() => KindOfRelationSchema)]),
  rh_object: z.union([z.number(), z.lazy(() => IndividualEntitySchema)]),
  role2: z.union([z.number(), z.lazy(() => KindOfRoleSchema)]).optional(),
});

// ============================================================================
// Forward declare schemas that have circular dependencies
// ============================================================================

// ============================================================================
// OCCURRENCE SCHEMAS
//============================================================================

// what, via which involvment relation
export const involvementOfKindsSchema = z.array(
  z.tuple([
    z.union([z.number(), z.lazy((): any => KindOfEntitySchema)]),
    z.union([z.number(), z.lazy((): any => KindOfRelationSchema)]),
  ]),
);

export const involvementOfIndividualsSchema = z.array(
  z.tuple([
    z.union([z.number(), z.lazy(() => IndividualPhysicalObjectSchema)]),
    z.union([z.number(), z.lazy((): any => KindOfRelationSchema)]),
  ]),
);

export const KindOfOccurrenceSchema: z.ZodType<any> = KindOfEntitySchema.extend(
  {
    category: z.literal("occurrence"),

    // Read models (#1230): its defining aspects (as a state's, #1155), how
    // its occurrences involve things by definition (kind > R > x, R in the
    // 4648 cone, each with the stored phrase), and the information about
    // it by definition (information > 5620 > kind, information first).
    definitive_kinds_of_aspects: z.array(DefiningAspectGrantSchema).optional(),
    involvements_by_definition: z.array(RelatedRefSchema).optional(),
    information_about: z.array(NamedRefSchema).optional(),

    defining_qualitative_aspects: z
      .array(z.union([z.number(), z.lazy((): any => QualitativeAspectSchema)]))
      .optional(),

    defining_components: z
      .array(z.union([z.number(), z.lazy((): any => KindOfOccurrenceSchema)]))
      .optional(),

    defining_involvements: z.array(involvementOfKindsSchema).optional(),

    //

    possible_involvements: z.array(involvementOfKindsSchema).optional(),

    possible_period_of_occurrence: z
      .union([z.number(), z.lazy(() => KindOfAspectSchema)])
      .optional(),

    possible_place_of_occurrence: z
      .union([z.number(), z.lazy(() => KindOfPhysicalObjectSchema)])
      .optional(),
  },
);

// Something involved in an occurrence (occurrence > R > thing, R in the 4767
// cone, place 5083 left out), with the fact's relation (#1226).
export const OccurrenceInvolvementSchema = RelatedRefSchema;

// A point in time with its time in ms, null when it has no readable value.
export const TimedPointSchema = NamedRefSchema.extend({
  ms: z.number().nullable(),
});

export const IndividualOccurrenceSchema: z.ZodType<any> =
  IndividualEntitySchema.extend({
    category: z.literal("occurrence"),

    // Its one-step facts (#1226, #1230), each on an exact relation, the
    // occurrence first unless said otherwise:
    // what is involved (4767 cone, place left out), with R's forward phrase;
    involvements: z.array(OccurrenceInvolvementSchema).optional(),
    // when: > 4872 > period (actual), > 4871 > period (deadline), > 4800 >
    // point;
    period: StatePeriodSchema.nullable().optional(),
    deadline: StatePeriodSchema.nullable().optional(),
    point_in_time: TimedPointSchema.nullable().optional(),
    // > 5083 > place;
    place: NamedRefSchema.nullable().optional(),
    // part > 1254 > whole (part first), both ways;
    part_of: z.array(NamedRefSchema).optional(),
    parts: z.array(NamedRefSchema).optional(),
    // earlier > 1388 > later, both ways;
    previous: z.array(NamedRefSchema).optional(),
    next: z.array(NamedRefSchema).optional(),
    // > 4671 / 4672 > state: the states it began and ended;
    began_states: z.array(NamedRefSchema).optional(),
    ended_states: z.array(NamedRefSchema).optional(),
    // > 1273 / 5046 / 5586 > information (subject first);
    described_in: z.array(NamedRefSchema).optional(),
    // cause > 1922 > effect (cause first), both ways;
    causes: z.array(NamedRefSchema).optional(),
    caused_by: z.array(NamedRefSchema).optional(),
    // > 1727 > aspect, with its kind and value.
    aspects: z.array(StateAspectSchema).optional(),

    components: z
      .array(
        z.union([z.number(), z.lazy((): any => IndividualOccurrenceSchema)]),
      )
      .optional(),
    composed: z
      .array(
        z.union([z.number(), z.lazy((): any => IndividualOccurrenceSchema)]),
      )
      .optional(),

    previous_occurrences: z
      .array(
        z.union([z.number(), z.lazy((): any => IndividualOccurrenceSchema)]),
      )
      .optional(),
    next_occurrences: z
      .array(
        z.union([z.number(), z.lazy((): any => IndividualOccurrenceSchema)]),
      )
      .optional(),

    involved: z.array(involvementOfIndividualsSchema).optional(),

    period_of_occurrence: z
      .union([
        z.number(),
        z.lazy(() => PointInTimeIndividualAspectSchema),
        z.lazy(() => PeriodInTimeIndividualAspectSchema),
        z.null(),
      ])
      .optional(),

    place_of_occurrence: z
      .union([
        z.number(),
        z.lazy(() => IndividualPhysicalObjectSchema),
        z.null(),
      ])
      .optional(),
  });

// ============================================================================
// PHYSICAL OBJECT SCHEMAS
//============================================================================

export const KindOfPhysicalObjectSchema: z.ZodType<any> =
  KindOfEntitySchema.extend({
    category: z.literal("physical-object"),

    defining_qualitative_aspects: z
      .array(z.union([z.number(), z.lazy(() => QualitativeAspectSchema)]))
      .optional(),

    defining_components: z
      .array(z.union([z.number(), z.lazy(() => KindOfPhysicalObjectSchema)]))
      .optional(),

    defining_involvements: z
      .array(z.union([z.number(), z.lazy(() => KindOfRelationSchema)]))
      .optional(),

    defining_roles: z
      .array(z.union([z.number(), z.lazy(() => KindOfRoleSchema)]))
      .optional(),

    // defining_functions: null,

    //

    possible_aspects: z
      .array(z.union([z.number(), z.lazy(() => KindOfAspectSchema)]))
      .optional(),

    // what is a part of this physical object
    possible_components: z
      .array(z.union([z.number(), z.lazy(() => KindOfPhysicalObjectSchema)]))
      .optional(),
    // what is this physical object a part of
    possible_compositions: z
      .array(z.union([z.number(), z.lazy(() => KindOfPhysicalObjectSchema)]))
      .optional(),

    // what is this physical object connected to
    possible_connections: z
      .array(z.union([z.number(), z.lazy(() => KindOfRelationSchema)]))
      .optional(),
    // what is connected to this physical object
    possible_connected: z
      .array(z.union([z.number(), z.lazy(() => KindOfRelationSchema)]))
      .optional(),

    possible_involvements: z
      .array(z.union([z.number(), z.lazy(() => KindOfRelationSchema)]))
      .optional(),

    possible_roles: z
      .array(z.union([z.number(), z.lazy(() => KindOfRoleSchema)]))
      .optional(),

    // possible_functions: null,
  });

// A thing's current state of one kind (#1229): the state with no 1199 out
// of it, its kind, and when its period started.
export const CurrentStateSchema = z.object({
  state: NamedRefSchema,
  kind: NamedRefSchema.nullable(),
  since_ms: z.number().nullable(),
});

export const IndividualPhysicalObjectSchema: z.ZodType<any> =
  IndividualEntitySchema.extend({
    category: z.literal("physical-object"),

    // Read model (#1229), each on an exact relation (or a cone where said):
    // part > 1190 > whole, both ways (its parts: the first 25 and how many);
    part_of: z.array(NamedRefSchema).optional(),
    parts: z.array(NamedRefSchema).optional(),
    parts_total: z.number().optional(),
    // occurrence > R > self, R in the 4767 cone but not 5083 (R named by its
    // backward phrase, "is participant in");
    takes_part_in: z.array(RelatedRefSchema).optional(),
    // self > 5448 > state: the current one of each kind, and how many;
    current_states: z.array(CurrentStateSchema).optional(),
    states_total: z.number().optional(),
    // self > 1727 > aspect, with its kind and value (`aspects` is the
    // Individual Physical Object payload's rows);
    possessed_aspects: z.array(StateAspectSchema).optional(),
    // located > 5138 > place (located first, lore), both ways;
    located_in: z.array(NamedRefSchema).optional(),
    contains: z.array(NamedRefSchema).optional(),
    // 1487, either side;
    connected_with: z.array(NamedRefSchema).optional(),
    // self > 4996 > information (carrier first);
    presents: z.array(NamedRefSchema).optional(),
    // self > R > information, R in the 1273 cone or 5586 (subject first),
    // with R's stored phrase ("is depicted in");
    described_in: z.array(RelatedRefSchema).optional(),
    // occurrence > 5083 > self.
    place_of: z.array(NamedRefSchema).optional(),
    aspects: z
      .array(z.union([z.number(), z.lazy(() => IndividualAspectSchema)]))
      .optional(),
    involvements: z
      .array(z.union([z.number(), z.lazy(() => IndividualOccurrenceSchema)]))
      .optional(),
    roles: z
      .array(z.union([z.number(), z.lazy(() => KindOfRoleSchema)]))
      .optional(),

    // composition

    // connection
  });

// ============================================================================
// UNION SCHEMAS
// ============================================================================

export const EntitySchema = z.union([
  KindOfEntitySchema,
  IndividualEntitySchema,
  QualificationEntitySchema,
]);

export const PhysicalObjectModelSchema = z.union([
  KindOfPhysicalObjectSchema,
  IndividualPhysicalObjectSchema,
]);

export const AspectModelSchema = z.union([
  KindOfAspectSchema,
  IndividualAspectSchema,
  PointInTimeIndividualAspectSchema,
  PeriodInTimeIndividualAspectSchema,
]);

export const RoleModelSchema = KindOfRoleSchema;

export const InformationModelSchema = z.union([
  KindOfInformationSchema,
  IndividualInformationSchema,
]);

export const StateModelSchema = z.union([
  KindOfStateSchema,
  IndividualStateSchema,
]);

export const RelationModelSchema = z.union([
  KindOfRelationSchema,
  IndividualRelationSchema,
]);

export const OccurrenceModelSchema = z.union([
  KindOfOccurrenceSchema,
  IndividualOccurrenceSchema,
]);

export const TemporalModelSchema = z.union([
  PointInTimeIndividualAspectSchema,
  PeriodInTimeIndividualAspectSchema,
]);

// ============================================================================
// TYPE EXPORTS
// ============================================================================

export type EntityNature = z.infer<typeof EntityNatureSchema>;
export type EntityCategory = z.infer<typeof EntityCategorySchema>;
export type EntityBase = z.infer<typeof EntityBaseSchema>;
export type KindOfEntity = z.infer<typeof KindOfEntitySchema>;
export type IndividualEntity = z.infer<typeof IndividualEntitySchema>;
export type QualificationEntity = z.infer<typeof QualificationEntitySchema>;
export type Entity = z.infer<typeof EntitySchema>;

export type KindOfPhysicalObject = z.infer<typeof KindOfPhysicalObjectSchema>;
export type IndividualPhysicalObject = z.infer<
  typeof IndividualPhysicalObjectSchema
>;
export type PhysicalObjectModel = z.infer<typeof PhysicalObjectModelSchema>;

export type KindOfAspect = z.infer<typeof KindOfAspectSchema>;
export type IndividualAspect = z.infer<typeof IndividualAspectSchema>;
export type PointInTimeIndividualAspect = z.infer<
  typeof PointInTimeIndividualAspectSchema
>;
export type PeriodInTimeIndividualAspect = z.infer<
  typeof PeriodInTimeIndividualAspectSchema
>;
export type AspectModel = z.infer<typeof AspectModelSchema>;

export type KindOfRole = z.infer<typeof KindOfRoleSchema>;
export type RoleModel = z.infer<typeof RoleModelSchema>;

export type NamedRef = z.infer<typeof NamedRefSchema>;
export type EntityName = z.infer<typeof EntityNameSchema>;
export type RelatedRef = z.infer<typeof RelatedRefSchema>;
export type CurrentState = z.infer<typeof CurrentStateSchema>;
export type FactSentence = z.infer<typeof FactSentenceSchema>;
export type OtherRelation = z.infer<typeof OtherRelationSchema>;
export type RequiredRole = z.infer<typeof RequiredRoleSchema>;
export type TimedPoint = z.infer<typeof TimedPointSchema>;
export type CalendarDate = z.infer<typeof CalendarDateSchema>;
export type AspectValueRef = z.infer<typeof AspectValueRefSchema>;
export type InformationStatus = z.infer<typeof InformationStatusSchema>;
export type InformationVersion = z.infer<typeof InformationVersionSchema>;
export type KindOfInformation = z.infer<typeof KindOfInformationSchema>;
export type IndividualInformation = z.infer<typeof IndividualInformationSchema>;
export type InformationModel = z.infer<typeof InformationModelSchema>;

export type KindGrant = z.infer<typeof KindGrantSchema>;
export type DefiningAspectGrant = z.infer<typeof DefiningAspectGrantSchema>;
export type KindOfState = z.infer<typeof KindOfStateSchema>;
export type StatePeriod = z.infer<typeof StatePeriodSchema>;
export type StateRef = z.infer<typeof StateRefSchema>;
export type StateAspect = z.infer<typeof StateAspectSchema>;
export type IndividualState = z.infer<typeof IndividualStateSchema>;
export type StateModel = z.infer<typeof StateModelSchema>;

export type KindOfRelation = z.infer<typeof KindOfRelationSchema>;
export type IndividualRelation = z.infer<typeof IndividualRelationSchema>;
export type RelationModel = z.infer<typeof RelationModelSchema>;

export type KindOfOccurrence = z.infer<typeof KindOfOccurrenceSchema>;
export type OccurrenceInvolvement = z.infer<typeof OccurrenceInvolvementSchema>;
export type IndividualOccurrence = z.infer<typeof IndividualOccurrenceSchema>;
export type OccurrenceModel = z.infer<typeof OccurrenceModelSchema>;

export type TemporalModel = z.infer<typeof TemporalModelSchema>;

// ============================================================================
// VALIDATORS / TYPE GUARDS
// ============================================================================

export const isPointInTimeAspect = (
  aspect: unknown,
): aspect is PointInTimeIndividualAspect => {
  return PointInTimeIndividualAspectSchema.safeParse(aspect).success;
};

export const isPeriodInTimeAspect = (
  aspect: unknown,
): aspect is PeriodInTimeIndividualAspect => {
  return PeriodInTimeIndividualAspectSchema.safeParse(aspect).success;
};
