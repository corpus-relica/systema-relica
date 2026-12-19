import type { ModellingPayload, PayloadOf } from "..";

const valid: PayloadOf<"kind-of-aspect"> = {
  modelType: "kind-of-aspect",
  uid: "1",
  name: "hue",
  nature: "kind",
  category: "aspect",
  definitions: ["that is a colour attribute"],
  supertypes: ["790229"],
  values: [{ name: "reddish", definition: "" }],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

const { definitions: _definitions, ...withoutDefinitions } = valid;

// @ts-expect-error `definitions` is missing
export const missing: PayloadOf<"kind-of-aspect"> = withoutDefinitions;

export const unknownKey: PayloadOf<"kind-of-aspect"> = {
  ...valid,
  // @ts-expect-error `definition` is not a field (the payload has `definitions`)
  definition: ["x"],
};

export const wrongType: PayloadOf<"kind-of-aspect"> = {
  ...valid,
  // @ts-expect-error `supertypes` holds UIDs as text, not numbers (#26)
  supertypes: [790229],
};

// @ts-expect-error `definition` is not a field
export const readsUnknown = (p: PayloadOf<"kind-of-aspect">) => p.definition;

export const topLevelCollection = (p: PayloadOf<"kind-of-aspect">) =>
  // @ts-expect-error there is no top-level `collection`
  p.collection;

export const aspectType: PayloadOf<"kind-of-aspect"> = {
  ...valid,
  // @ts-expect-error a kind of aspect is always a subtype; values go in `values`
  type: "qualitative",
};
export const aspectSupertypeNames: PayloadOf<"kind-of-aspect"> = {
  ...valid,
  // @ts-expect-error Clarity2 names the supertypes from the DB (#1103)
  supertypeNames: ["aspect"],
};

export const aspectInverses: PayloadOf<"kind-of-aspect"> = {
  ...valid,
  alt_names: {
    synonyms: [],
    abbrevs: [],
    codes: [],
    // @ts-expect-error a kind of aspect has no inverses
    inverses: [],
  },
};

export const valueWithoutDefinition: PayloadOf<"kind-of-aspect"> = {
  ...valid,
  // @ts-expect-error `definition` is missing
  values: [{ name: "reddish" }],
};

// @ts-expect-error "kind-of-nothing" is not an adopted model type
export type Nope = PayloadOf<"kind-of-nothing">;

export const definitionsOf = (p: ModellingPayload): string[] =>
  p.modelType === "kind-of-aspect" ? p.definitions : [];

const kpo: PayloadOf<"kind-of-physical-object"> = {
  modelType: "kind-of-physical-object",
  uid: "1",
  name: "red car",
  nature: "kind",
  category: "physical-object",
  definitions: ["of which its colour is red"],
  supertypes: ["670024"],
  defining_aspects: [
    {
      name: "colour of a red car",
      aspect: "550003",
      value: "551759",
      newValue: null,
    },
  ],
  defining_components: [
    {
      part: "1000006814",
      perWhole: { min: 1, max: 1 },
      perPart: { min: 0, max: "n" },
    },
  ],
  intended_functions: ["193426"],
  defining_roles: [],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const kpoInverses: PayloadOf<"kind-of-physical-object"> = {
  ...kpo,
  alt_names: {
    synonyms: [],
    abbrevs: [],
    codes: [],
    // @ts-expect-error a kind of physical object has no inverses
    inverses: [],
  },
};

export const rowUnknownKey: PayloadOf<"kind-of-physical-object"> = {
  ...kpo,
  defining_aspects: [
    {
      name: "colour of a red car",
      aspect: "550003",
      value: "551759",
      newValue: null,
      // @ts-expect-error a row names its entities by UID only
      valueName: "red",
    },
  ],
};

export const wrongMax: PayloadOf<"kind-of-physical-object"> = {
  ...kpo,
  defining_components: [
    {
      part: "1000006814",
      perWhole: null,
      // @ts-expect-error "many" is not a maximum
      perPart: { min: 0, max: "many" },
    },
  ],
};

export const countLeftOut: PayloadOf<"kind-of-physical-object"> = {
  ...kpo,
  // @ts-expect-error `perPart` is missing
  defining_components: [{ part: "1000006814", perWhole: null }],
};

export const possibleField: PayloadOf<"kind-of-physical-object"> = {
  ...kpo,
  // @ts-expect-error kind forms send definitions only (#1110)
  possible_roles: [160170],
};

export const newValueWithoutDefinition: PayloadOf<"kind-of-physical-object"> = {
  ...kpo,
  defining_aspects: [
    {
      name: "colour of a teal car",
      aspect: "550003",
      value: null,
      // @ts-expect-error `definition` is missing
      newValue: { name: "teal" },
    },
  ],
};

const kor: PayloadOf<"kind-of-role"> = {
  modelType: "kind-of-role",
  uid: "1",
  name: "welding inspector",
  nature: "kind",
  category: "role",
  definitions: ["that checks welds against their specification"],
  supertypes: ["990202"],
  player: "990010",
  possessor: null,
  requiring_relations: [{ relation: "4761", position: "role-2" }],
  alt_names: { synonyms: ["weld inspector"], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const rolePlayers: PayloadOf<"kind-of-role"> = {
  ...kor,
  // @ts-expect-error `player` is one UID
  player: ["990010"],
};

export const rolePossiblePlayers: PayloadOf<"kind-of-role"> = {
  ...kor,
  // @ts-expect-error kind forms send definitions only
  possible_role_players: [730044],
};

export const roleSide: PayloadOf<"kind-of-role"> = {
  ...kor,
  // @ts-expect-error "second" is not a side
  requiring_relations: [{ relation: "4761", position: "second" }],
};

export const roleInverses: PayloadOf<"kind-of-role"> = {
  ...kor,
  alt_names: {
    synonyms: [],
    abbrevs: [],
    codes: [],
    // @ts-expect-error a kind of role has no inverses
    inverses: [],
  },
};

const korel: PayloadOf<"kind-of-relation"> = {
  modelType: "kind-of-relation",
  uid: "1",
  name: "involvement as inspector",
  nature: "kind",
  category: "relation",
  definitions: [
    "that indicates that the performer checks the result against a specification",
  ],
  supertypes: ["4761"],
  role1: null,
  role2: "640043",
  phrases: { forward: ["has as inspector"], inverse: ["is inspector in"] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const relationRoles: PayloadOf<"kind-of-relation"> = {
  ...korel,
  // @ts-expect-error `role2` is one UID
  role2: ["640043"],
};

export const relationAltNames: PayloadOf<"kind-of-relation"> = {
  ...korel,
  // @ts-expect-error a synonym is a forward phrase
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
};

export const relationLegacyRoles: PayloadOf<"kind-of-relation"> = {
  ...korel,
  // @ts-expect-error `role1`, not `required_role1`
  required_role1: 5529,
};

export const relationPhraseSides: PayloadOf<"kind-of-relation"> = {
  ...korel,
  phrases: {
    forward: [],
    // @ts-expect-error `inverse`, not `backward`
    backward: ["is inspector in"],
  },
};

const koo: PayloadOf<"kind-of-occurrence"> = {
  modelType: "kind-of-occurrence",
  uid: "1",
  name: "car washing",
  nature: "kind",
  category: "occurrence",
  definitions: ["that removes dirt from a car"],
  supertypes: ["194407"],
  defining_aspects: [],
  defining_involvements: [{ relation: "5530", kind: "670024" }],
  alt_names: {
    synonyms: [],
    abbrevs: [],
    codes: [],
    noun_forms: ["car wash"],
    active_forms: [],
  },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const occurrenceTuple: PayloadOf<"kind-of-occurrence"> = {
  ...koo,
  // @ts-expect-error a row is { relation, kind }
  defining_involvements: [[670024, 5530, "car", "concerning"]],
};

export const occurrencePossible: PayloadOf<"kind-of-occurrence"> = {
  ...koo,
  // @ts-expect-error kind forms send definitions only (#1100)
  possible_involvements: [],
};
export const occurrenceComponents: PayloadOf<"kind-of-occurrence"> = {
  ...koo,
  // @ts-expect-error no "by definition" part relation for occurrences (#1114 D2)
  defining_components: [],
};

export const occurrenceNameForms: PayloadOf<"kind-of-occurrence"> = {
  ...koo,
  // @ts-expect-error `active_forms` is missing
  alt_names: { synonyms: [], abbrevs: [], codes: [], noun_forms: [] },
};

export const occurrenceInverses: PayloadOf<"kind-of-occurrence"> = {
  ...koo,
  alt_names: {
    ...koo.alt_names,
    // @ts-expect-error a kind of occurrence has no inverses
    inverses: [],
  },
};

const kos: PayloadOf<"kind-of-state"> = {
  modelType: "kind-of-state",
  uid: "1",
  name: "overheated state",
  nature: "kind",
  category: "state",
  definitions: ["in which a thing is hotter than it is designed to be"],
  supertypes: ["790552"],
  defining_aspects: [
    {
      name: "temperature of an overheated state",
      aspect: "550038",
      value: "589197",
      newValue: null,
    },
  ],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const stateValues: PayloadOf<"kind-of-state"> = {
  ...kos,
  // @ts-expect-error no values list on a kind of state
  values: [],
};

export const stateInverses: PayloadOf<"kind-of-state"> = {
  ...kos,
  alt_names: {
    ...kos.alt_names,
    // @ts-expect-error a kind of state has no inverses
    inverses: [],
  },
};

export const stateCategory: PayloadOf<"kind-of-state"> = {
  ...kos,
  // @ts-expect-error an occurrence has its own form (#1115 D3)
  category: "occurrence",
};

const koi: PayloadOf<"kind-of-information"> = {
  modelType: "kind-of-information",
  uid: "1",
  name: "confidential report",
  nature: "kind",
  category: "information",
  definitions: ["that may be read only by the people it is addressed to"],
  supertypes: ["490220"],
  about: ["191535"],
  defining_aspects: [
    {
      name: "confidentiality of a confidential report",
      aspect: "790826",
      value: null,
      newValue: { name: "confidential", definition: "" },
    },
  ],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const informationValues: PayloadOf<"kind-of-information"> = {
  ...koi,
  // @ts-expect-error no values list on a kind of information
  values: [],
};

export const informationInverses: PayloadOf<"kind-of-information"> = {
  ...koi,
  alt_names: {
    ...koi.alt_names,
    // @ts-expect-error a kind of information has no inverses
    inverses: [],
  },
};

export const informationAboutNames: PayloadOf<"kind-of-information"> = {
  ...koi,
  // @ts-expect-error `about` holds UIDs as text, not numbers
  about: [670024],
};

const qualify: PayloadOf<"qualify-aspect"> = {
  modelType: "qualify-aspect",
  uid: "1",
  aspect: "550003",
  values: [{ name: "teal", definition: "between green and blue" }],
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const qualifyAspectName: PayloadOf<"qualify-aspect"> = {
  ...qualify,
  // @ts-expect-error `aspect` holds a UID as text, not a number
  aspect: 550003,
};

export const qualifyValueUid: PayloadOf<"qualify-aspect"> = {
  ...qualify,
  // @ts-expect-error a new value has no UID of its own
  values: [{ name: "teal", definition: "", uid: "2" }],
};

const qualifyInformation: PayloadOf<"qualify-information"> = {
  modelType: "qualify-information",
  uid: "1",
  information: "970035",
  values: [{ name: "API 9999", definition: "for the testing of widget pumps" }],
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const qualifyInformationName: PayloadOf<"qualify-information"> = {
  ...qualifyInformation,
  // @ts-expect-error `information` holds a UID as text, not a number
  information: 970002,
};

export const qualifyInformationAspect: PayloadOf<"qualify-information"> = {
  ...qualifyInformation,
  // @ts-expect-error no `aspect` on Qualify Information
  aspect: "970035",
};

const individualAspect: PayloadOf<"individual-aspect"> = {
  modelType: "individual-aspect",
  uid: "1",
  name: "Marc's phone-mass",
  nature: "individual",
  category: "aspect",
  kind: "550020",
  possessor: "1000000099",
  value: { mode: "number", number: "0.21", unit: "570039" },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const individualAspectQuality: PayloadOf<"individual-aspect"> = {
  ...individualAspect,
  value: {
    mode: "quality",
    quality: null,
    newQuality: { name: "teal", definition: "between green and blue" },
  },
};

export const individualAspectNumber: PayloadOf<"individual-aspect"> = {
  ...individualAspect,
  value: {
    mode: "number",
    // @ts-expect-error the number is sent as typed text
    number: 0.21,
    unit: "570039",
  },
};

export const individualAspectMixed: PayloadOf<"individual-aspect"> = {
  ...individualAspect,
  value: {
    mode: "number",
    number: "0.21",
    unit: "570039",
    // @ts-expect-error `quality` belongs to the quality mode
    quality: "550004",
  },
};

export const individualAspectOwners: PayloadOf<"individual-aspect"> = {
  ...individualAspect,
  // @ts-expect-error one possessor
  possessor: ["1000000099"],
};

const individualPhysicalObject: PayloadOf<"individual-physical-object"> = {
  modelType: "individual-physical-object",
  uid: "1",
  name: "Zephyr's phone",
  nature: "individual",
  category: "physical-object",
  kinds: ["1000000001"],
  description: "Zephyr's everyday phone",
  alt_names: { synonyms: ["Z-phone"], abbrevs: [], codes: [] },
  aspects: [
    {
      name: "Zephyr's phone-colour",
      kind: "550003",
      value: { mode: "quality", quality: "551599", newQuality: null },
    },
    {
      name: "Zephyr's phone-mass",
      kind: "550020",
      value: { mode: "number", number: "0.19", unit: "570039" },
    },
  ],
  involvements: [{ occurrence: "1000000086", relation: "5644" }],
  wholes: [],
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const individualPhysicalObjectInverses: PayloadOf<"individual-physical-object"> =
  {
    ...individualPhysicalObject,
    alt_names: {
      synonyms: [],
      abbrevs: [],
      codes: [],
      // @ts-expect-error no inverses on an individual
      inverses: ["is a phone of"],
    },
  };

export const individualPhysicalObjectAspectUid: PayloadOf<"individual-physical-object"> =
  {
    ...individualPhysicalObject,
    // @ts-expect-error aspects are rows
    aspects: [550003],
  };

export const individualPhysicalObjectInvolvement: PayloadOf<"individual-physical-object"> =
  {
    ...individualPhysicalObject,
    // @ts-expect-error an involvement is {occurrence, relation}
    involvements: [1000000086],
  };

export const individualPhysicalObjectRoles: PayloadOf<"individual-physical-object"> =
  {
    ...individualPhysicalObject,
    // @ts-expect-error no roles
    roles: [640118],
  };

const individualOccurrence: PayloadOf<"individual-occurrence"> = {
  modelType: "individual-occurrence",
  uid: "1",
  name: "Tuesday jam session",
  nature: "individual",
  category: "occurrence",
  kinds: ["1000000022"],
  description: "An evening of music at the square",
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  period: { mode: "new", start: 1791309600000, end: 1791320400000 },
  place: "1000004360",
  involvements: [{ entity: "1000000081", relation: "5644" }],
  parts: [],
  wholes: ["1000003807"],
  previous: ["1000003812"],
  next: [],
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const individualOccurrencePeriodUid: PayloadOf<"individual-occurrence"> =
  {
    ...individualOccurrence,
    // @ts-expect-error period is {mode, ...}
    period: "1000006388",
  };

export const individualOccurrenceExistingTimes: PayloadOf<"individual-occurrence"> =
  {
    ...individualOccurrence,
    period: {
      mode: "existing",
      period: "1000006388",
      // @ts-expect-error no times on a picked period
      start: 1791309600000,
    },
  };

export const individualOccurrenceInvolvement: PayloadOf<"individual-occurrence"> =
  {
    ...individualOccurrence,
    // @ts-expect-error an involvement is {entity, relation}
    involvements: [1000000081],
  };

export const individualOccurrenceInverses: PayloadOf<"individual-occurrence"> =
  {
    ...individualOccurrence,
    alt_names: {
      synonyms: [],
      abbrevs: [],
      codes: [],
      // @ts-expect-error no inverses on an individual
      inverses: ["x"],
    },
  };
export const individualOccurrenceComponents: PayloadOf<"individual-occurrence"> =
  {
    ...individualOccurrence,
    // @ts-expect-error parts, not components
    components: [1000001681],
  };

const pieceOfInformation: PayloadOf<"piece-of-information"> = {
  modelType: "piece-of-information",
  uid: "1",
  name: "Kitchen leak note",
  kinds: ["490217"],
  text: "Water comes through over the kitchen when it rains.",
  about: [{ subject: "1000006815", relation: "5046" }],
  carriers: ["1000006748"],
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const pieceOfInformationAbout: PayloadOf<"piece-of-information"> = {
  ...pieceOfInformation,
  // @ts-expect-error an about row is {subject, relation}
  about: ["1000006815"],
};

export const pieceOfInformationNature: PayloadOf<"piece-of-information"> = {
  ...pieceOfInformation,
  // @ts-expect-error not an individual
  nature: "individual",
};
export const pieceOfInformationDescription: PayloadOf<"piece-of-information"> =
  {
    ...pieceOfInformation,
    // @ts-expect-error the text, not a description
    description: "x",
  };
export const pieceOfInformationVersions: PayloadOf<"piece-of-information"> = {
  ...pieceOfInformation,
  // @ts-expect-error no versions on this form
  versions: [],
};

const temporalPeriod: PayloadOf<"temporal-entity"> = {
  modelType: "temporal-entity",
  uid: "1",
  times: { type: "period", start: 1791309600000, end: 1791511200000 },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const temporalEntityName: PayloadOf<"temporal-entity"> = {
  ...temporalPeriod,
  // @ts-expect-error named from its times
  name: "Bedtime",
};

export const temporalEntityPointStart: PayloadOf<"temporal-entity"> = {
  ...temporalPeriod,
  // @ts-expect-error a point's time is `at`
  times: { type: "point", start: 1791309600000 },
};

export const temporalEntityOccurrence: PayloadOf<"temporal-entity"> = {
  ...temporalPeriod,
  // @ts-expect-error Individual Occurrence makes an occurrence's period
  occurrence: "1000006976",
};

const individualState: PayloadOf<"individual-state"> = {
  modelType: "individual-state",
  uid: "1",
  name: "demoKettle - Hot State",
  nature: "individual",
  category: "state",
  object: "1000006617",
  kind: "1000006615",
  description: "",
  aspects: [
    {
      name: "demoKettle - Hot State-temperature",
      kind: "550038",
      value: { mode: "number", number: "100", unit: "570117" },
    },
  ],
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const individualStateObjects: PayloadOf<"individual-state"> = {
  ...individualState,
  // @ts-expect-error one object
  object: ["1000006617"],
};

export const individualStateStart: PayloadOf<"individual-state"> = {
  ...individualState,
  // @ts-expect-error no begin time
  start: 1791309600000,
};

export const individualStatePrevious: PayloadOf<"individual-state"> = {
  ...individualState,
  // @ts-expect-error no previous state
  previous: "1000006616",
};

const date: PayloadOf<"date"> = {
  modelType: "date",
  date: "2026-10-01",
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const dateUid: PayloadOf<"date"> = {
  ...date,
  // @ts-expect-error no uid
  uid: "20261001",
};

export const dateName: PayloadOf<"date"> = {
  ...date,
  // @ts-expect-error named from the date
  name: "10/01/2026",
};

export const dateValue: PayloadOf<"date"> = {
  ...date,
  // @ts-expect-error the field is `date`
  dateValue: "2026-10-01",
};

const binaryFact: PayloadOf<"binary-fact"> = {
  modelType: "binary-fact",
  left: "1000000110",
  relation: "1190",
  expression: "is a part of",
  right: "2700848",
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const binaryFactNested: PayloadOf<"binary-fact"> = {
  ...binaryFact,
  // @ts-expect-error the left thing is a UID, `left`
  lh_object: { lh_object_uid: 1000000110, lh_object_name: "postal area" },
};

export const binaryFactName: PayloadOf<"binary-fact"> = {
  ...binaryFact,
  // @ts-expect-error no name
  name: "postal area 94610 is a part of California",
};

export const binaryFactDefinition: PayloadOf<"binary-fact"> = {
  ...binaryFact,
  // @ts-expect-error no definition
  partial_definition: "postal area 94610 is a part of California",
};

const name: PayloadOf<"name"> = {
  modelType: "name",
  thing: "190142",
  relation: "1982",
  name: "R&D",
  language: null,
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

export const nameThingName: PayloadOf<"name"> = {
  ...name,
  // @ts-expect-error the thing is a UID, `thing`
  thingName: "research and development",
};

export const nameUid: PayloadOf<"name"> = {
  ...name,
  // @ts-expect-error no uid
  uid: "190142",
};

export const nameDefinition: PayloadOf<"name"> = {
  ...name,
  // @ts-expect-error no definition
  definition: "R&D is an abbreviation of research and development",
};

export const nameLanguage: PayloadOf<"name"> = {
  ...name,
  // @ts-expect-error a language UID as text, not a number
  language: 910037,
};

export const emptyPick: PayloadOf<"binary-fact"> = {
  ...binaryFact,
  relation: null,
};
export const zeroPick: PayloadOf<"binary-fact"> = {
  ...binaryFact,
  // @ts-expect-error 0 isn't a UID; an empty pick is null
  relation: 0,
};
