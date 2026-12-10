/* eslint-env jest */
import { checkModellingPayload } from "@relica/types";
import type { ModellingModelType } from "@relica/types";
import { FORM_PAYLOADS } from "..";
import { valueDefinition } from "../qualify";
import {
  aspectValuePayload,
  emptyAspectValue,
  suggestedIndividualAspectName,
} from "../individualAspect";
import {
  emptyInvolvedRow,
  emptyPeriod,
  periodPayload,
  timeMs,
} from "../individualOccurrence";
import { emptyAboutRow } from "../information";
import { suggestedIndividualStateName } from "../individualState";
import { dateLabel } from "../date";
import { fullDefinition } from "../definitions";
import { emptyInvolvementRow } from "../individualPhysicalObject";
import {
  emptyAspectRow,
  rekindedAspectRow,
  renamedAspectRows,
} from "../aspectRows";
import { mapFormToModel } from "../../../../hooks/useClarity2Modelling";
import { modelKey } from "../../../../hooks/modellingPreview";

jest.mock("../../../../socket", () => ({
  portalWs: { sendRequest: jest.fn() },
}));

// #1106: each adopted form sends a payload Clarity2 accepts (the same check
// Clarity2 runs), and every field the form edits is either sent or listed as
// deliberately not sent.

const COLLECTION = { uid: "1000000000", name: "Marc's Facts" };

/** A filled-in form per adopted payload, beyond its initial values. */
const FILLED: { [K in ModellingModelType]: object } = {
  "binary-fact": {
    left: "1000000110",
    leftName: "postal area 94610",
    relation: "1190",
    relationName:
      "assembly relation of a part in a whole individual physical object",
    expression: "is a part of",
    right: "2700848",
    rightName: "California",
  },
  date: { date: "2026-10-01" },
  name: {
    thing: "190142",
    thingName: "research and development",
    relation: "1982",
    name: "R&D",
    language: "910039",
  },
  "individual-aspect": {
    name: "Marc's phone-mass",
    kind: "550020",
    kindName: "mass",
    possessor: "1000000099",
    possessorName: "Marc's phone",
    value: {
      ...emptyAspectValue(),
      mode: "number",
      number: "0.21",
      unit: "570039",
      unitName: "kg",
    },
  },
  "individual-occurrence": {
    name: "Tuesday jam session",
    kinds: ["1000000022"],
    kindNames: ["meeting"],
    description: "An evening of music at the square",
    synonyms: ["jam"],
    period: {
      ...emptyPeriod(),
      mode: "new",
      start: "2026-10-06T18:00",
      end: "2026-10-06T21:00",
    },
    place: "1000004360",
    placeName: "Jack London Square",
    involvements: [
      {
        entity: "1000000081",
        entityName: "Marc-Philippe",
        relation: "5644",
        relationName: "involvement as participant",
      },
    ],
    wholes: ["1000003807"],
    wholeNames: ["TheTuesday"],
    previous: ["1000003812"],
    previousNames: ["StandupMeeting"],
  },
  "individual-physical-object": {
    name: "Zephyr's phone",
    kinds: ["1000000001"],
    kindNames: ["mobile phone"],
    description: "Zephyr's everyday phone",
    synonyms: ["Z-phone"],
    aspects: [
      {
        name: "Zephyr's phone-colour",
        kind: "550003",
        kindName: "colour",
        value: {
          ...emptyAspectValue(),
          quality: "551599",
          qualityName: "blue",
        },
      },
      {
        name: "Zephyr's phone-mass",
        kind: "550020",
        kindName: "mass",
        value: {
          ...emptyAspectValue(),
          mode: "number",
          number: "0.19",
          unit: "570039",
          unitName: "kg",
        },
      },
    ],
    involvements: [
      {
        occurrence: "1000000086",
        occurrenceName: "Phone chat, catchup",
        relation: "5644",
        relationName: "involvement as participant",
      },
    ],
    wholes: ["1000000500"],
    wholeNames: ["Zephyr's desk set"],
  },
  "piece-of-information": {
    name: "Kitchen leak note",
    kinds: ["490217"],
    kindNames: ["note"],
    text: "Water comes through over the kitchen when it rains.",
    about: [
      {
        subject: "1000006815",
        subjectName: "the roof",
        relation: "5046",
        relationName: "inclusion of information about an individual thing",
      },
    ],
    carriers: ["1000006748"],
    carrierNames: ["Police Report 26-4411 printout"],
  },
  "qualify-aspect": {
    kind: "550003",
    kindName: "colour",
    values: [
      { name: "teal", definition: "between green and blue" },
      { name: "ochre", definition: "" },
    ],
  },
  "qualify-information": {
    kind: "970035",
    kindName: "API standard",
    values: [
      { name: "API 9999", definition: "for the testing of widget pumps" },
      { name: "API 9998", definition: "" },
    ],
  },
  "individual-state": {
    name: "demoKettle - Hot State",
    object: "1000006617",
    objectName: "demoKettle",
    kind: "1000006615",
    kindName: "Hot State",
    description: "Just boiled for tea",
    aspects: [
      {
        name: "demoKettle - Hot State-temperature",
        kind: "550038",
        kindName: "temperature",
        value: {
          ...emptyAspectValue(),
          mode: "number",
          number: "100",
          unit: "570117",
          unitName: "degree Celsius",
        },
      },
    ],
  },
  "temporal-entity": {
    type: "period",
    start: "2026-10-06T18:00",
    end: "2026-10-09T02:00",
  },
  "kind-of-aspect": {
    name: "ripeness",
    supertypes: ["551008", "551004"],
    supertypeNames: ["quality", "property"],
    definitions: ["that indicates how ready a fruit is", "that can be seen"],
    values: [
      { name: "unripe", definition: "that is not yet ready to eat" },
      { name: "ripe", definition: "" },
    ],
    synonyms: ["degree of ripeness"],
    abbreviations: ["rp"],
    codes: ["R"],
  },
  "kind-of-information": {
    name: "confidential incident report",
    supertypes: ["490220", "910003"],
    supertypeNames: ["report", "record"],
    definitions: [
      "that describes an incident: what happened, and what was done about it",
      "of an incident",
    ],
    about: ["191535"],
    aboutNames: ["incident"],
    defining_aspects: [
      {
        aspect: "790826",
        aspectName: "confidentiality",
        value: null,
        valueName: "",
        name: "",
        newValue: { name: "confidential", definition: "" },
      },
    ],
    synonyms: ["incident record"],
    abbreviations: [],
    codes: ["IR-C"],
  },
  "kind-of-occurrence": {
    name: "hydraulic lifting",
    supertypes: ["193904", "194407"],
    supertypeNames: ["lifting", "washing"],
    definitions: ["that is done by a hydraulic mechanism", "that rinses"],
    defining_aspects: [
      {
        aspect: "790321",
        aspectName: "operating principle",
        value: "911018",
        valueName: "hydraulic",
        name: "",
        newValue: null,
      },
    ],
    defining_involvements: [
      { relation: "5530", kind: "670024", kindName: "car" },
    ],
    synonyms: ["hydraulic hoisting"],
    abbreviations: [],
    codes: [],
    noun_forms: ["hydraulic lift"],
    active_forms: [],
  },
  "kind-of-physical-object": {
    name: "red car",
    definitions: ["of which its colour is red"],
    supertypes: ["670024"],
    supertypeNames: ["car"],
    defining_aspects: [
      {
        aspect: "550003",
        aspectName: "colour",
        value: "551759",
        valueName: "red",
        name: "",
        newValue: null,
      },
    ],
    defining_components: [
      {
        part: "1000006814",
        partName: "Roof",
        perWholeMin: "1",
        perWholeMax: "1",
        perPartMin: "0",
        perPartMax: "n",
      },
    ],
    intended_functions: ["193426"],
    intended_functions_names: ["transport"],
    defining_roles: [],
    defining_roles_names: [],
    synonyms: ["crimson car"],
    abbreviations: [],
    codes: [],
  },
  "kind-of-relation": {
    name: "involvement as inspector",
    supertypes: ["4761", "5687"],
    supertypeNames: ["involvement as performer", "involvement as mechanism"],
    definitions: ["that checks the result", "that uses an instrument"],
    role1: null,
    role1Name: "",
    role2: "640043",
    role2Name: "inspector",
    forwardPhrases: ["has as inspector", "inspection involvement"],
    inversePhrases: ["is inspector in"],
  },
  "kind-of-role": {
    name: "welding inspector",
    supertypes: ["990202", "990128"],
    supertypeNames: ["role of a person", "organizational position"],
    definitions: ["that checks welds", "that a company fills"],
    player: "990010",
    playerName: "person",
    possessor: null,
    possessorName: "",
    requiring_relations: [{ relation: "4761", position: "role-2" }],
    requiringRelationNames: ["involvement as performer"],
    synonyms: ["weld inspector"],
    abbreviations: ["WI"],
    codes: [],
  },
  "kind-of-state": {
    name: "overheated state",
    supertypes: ["790552", "790123"],
    supertypeNames: ["thermal state", "state"],
    definitions: [
      "in which a thing is hotter than it is designed to be",
      "that a thing should not be in",
    ],
    defining_aspects: [
      {
        aspect: "550038",
        aspectName: "temperature",
        value: "589197",
        valueName: "hot",
        name: "",
        newValue: null,
      },
    ],
    synonyms: ["overheating"],
    abbreviations: [],
    codes: ["OH"],
  },
};

const PROBE = { __probe__: true };

/** Whether `toPayload` reads `field`: changing it changes the payload. */
function reads(
  toPayload: (values: any) => unknown,
  values: Record<string, unknown>,
  field: string,
): boolean {
  const before = modelKey(toPayload(values));
  try {
    return modelKey(toPayload({ ...values, [field]: PROBE })) !== before;
  } catch {
    return true; // it touched the field and choked on the probe
  }
}

describe.each(Object.keys(FORM_PAYLOADS) as ModellingModelType[])(
  "%s form payload",
  (modelType) => {
    const { initialValues, toPayload, notSent } = FORM_PAYLOADS[
      modelType
    ] as any;
    const initial = initialValues(COLLECTION);
    const filled = { ...initial, ...FILLED[modelType] };

    it("sends a payload Clarity2 accepts, from the initial values", () => {
      expect(checkModellingPayload(toPayload(initial))).toEqual({
        status: "valid",
      });
    });

    it("sends a payload Clarity2 accepts, from a filled-in form", () => {
      expect(checkModellingPayload(toPayload(filled))).toEqual({
        status: "valid",
      });
    });

    it("is what mapFormToModel sends for this form", () => {
      expect(mapFormToModel(filled, modelType)).toEqual(toPayload(filled));
    });

    it.each(Object.keys(initial))(
      "sends %s, or lists it as not sent",
      (field) => {
        if (field in notSent) {
          expect(reads(toPayload, initial, field)).toBe(false);
        } else {
          expect(reads(toPayload, initial, field)).toBe(true);
        }
      },
    );

    it("lists only fields the form has", () => {
      expect(
        Object.keys(notSent).filter((field) => !(field in initial)),
      ).toEqual([]);
    });
  },
);

describe("Kind of Aspect payload (#1111)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["kind-of-aspect"];
  const values = { ...initialValues(COLLECTION), ...FILLED["kind-of-aspect"] };

  it("sends each supertype with its own definition, and the values as typed", () => {
    const payload = toPayload(values as any);

    expect(payload.supertypes).toEqual(["551008", "551004"]);
    expect(payload.definitions).toEqual([
      "that indicates how ready a fruit is",
      "that can be seen",
    ]);
    expect(payload.values).toEqual([
      { name: "unripe", definition: "that is not yet ready to eat" },
      { name: "ripe", definition: "" },
    ]);
  });

  it("sends no inverses, no type and no display names", () => {
    const payload = toPayload(values as any) as Record<string, any>;

    expect(payload.alt_names).toEqual({
      synonyms: ["degree of ripeness"],
      abbrevs: ["rp"],
      codes: ["R"],
    });
    expect(payload).not.toHaveProperty("type");
    expect(payload).not.toHaveProperty("supertypeNames");
  });
});

describe("Kind of Role payload (#1112)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["kind-of-role"];
  const values = { ...initialValues(COLLECTION), ...FILLED["kind-of-role"] };

  it("starts under role, with no player, possessor or requiring relation", () => {
    const payload = toPayload(initialValues(COLLECTION));

    expect(payload.supertypes).toEqual(["160170"]);
    expect(payload.player).toBeNull();
    expect(payload.possessor).toBeNull();
    expect(payload.requiring_relations).toEqual([]);
  });

  it("sends each supertype with its own definition, the player and the requiring relations", () => {
    const payload = toPayload(values as any);

    expect(payload.supertypes).toEqual(["990202", "990128"]);
    expect(payload.definitions).toEqual([
      "that checks welds",
      "that a company fills",
    ]);
    expect(payload.player).toBe("990010");
    expect(payload.possessor).toBeNull();
    expect(payload.requiring_relations).toEqual([
      { relation: "4761", position: "role-2" },
    ]);
  });

  it("sends no inverses, no possible players and no display names", () => {
    const payload = toPayload(values as any) as Record<string, any>;

    expect(payload.alt_names).toEqual({
      synonyms: ["weld inspector"],
      abbrevs: ["WI"],
      codes: [],
    });
    expect(payload).not.toHaveProperty("possible_role_players");
    expect(payload).not.toHaveProperty("playerName");
    expect(payload).not.toHaveProperty("requiringRelationNames");
  });
});

describe("Kind of Relation payload (#1113)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["kind-of-relation"];
  const values = {
    ...initialValues(COLLECTION),
    ...FILLED["kind-of-relation"],
  };

  it("starts under relation, keeping both inherited roles and with no phrases", () => {
    const payload = toPayload(initialValues(COLLECTION));

    expect(payload.supertypes).toEqual(["2850"]);
    expect(payload.role1).toBeNull();
    expect(payload.role2).toBeNull();
    expect(payload.phrases).toEqual({ forward: [], inverse: [] });
  });

  it("sends each supertype with its own definition, the roles and the phrases", () => {
    const payload = toPayload(values as any);

    expect(payload.supertypes).toEqual(["4761", "5687"]);
    expect(payload.definitions).toEqual([
      "that checks the result",
      "that uses an instrument",
    ]);
    expect([payload.role1, payload.role2]).toEqual([null, "640043"]);
    expect(payload.phrases).toEqual({
      forward: ["has as inspector", "inspection involvement"],
      inverse: ["is inspector in"],
    });
  });

  it("sends no alternative names beyond the phrases, and no display names", () => {
    const payload = toPayload(values as any) as Record<string, any>;

    expect(payload).not.toHaveProperty("alt_names");
    expect(payload).not.toHaveProperty("required_role1");
    expect(payload).not.toHaveProperty("role2Name");
  });
});

describe("Kind of Occurrence payload (#1114)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["kind-of-occurrence"];
  const values = {
    ...initialValues(COLLECTION),
    ...(FILLED["kind-of-occurrence"] as any),
  };

  it("starts under occurrence, with nothing defined by definition", () => {
    const initial = toPayload(initialValues(COLLECTION));
    expect(initial.supertypes).toEqual(["193671"]);
    expect(initial.defining_aspects).toEqual([]);
    expect(initial.defining_involvements).toEqual([]);
  });

  it("sends each supertype with its own definition, the named aspect and the involvements", () => {
    const payload = toPayload(values);
    expect(payload.supertypes).toEqual(["193904", "194407"]);
    expect(payload.definitions).toEqual([
      "that is done by a hydraulic mechanism",
      "that rinses",
    ]);
    expect(payload.defining_aspects).toEqual([
      {
        name: "operating principle of a hydraulic lifting",
        aspect: "790321",
        value: "911018",
        newValue: null,
      },
    ]);
    expect(payload.defining_involvements).toEqual([
      { relation: "5530", kind: "670024" },
    ]);
  });

  it("sends the noun and active forms with the other names, and no inverses or display names", () => {
    const payload = toPayload(values);
    expect(payload.alt_names).toEqual({
      synonyms: ["hydraulic hoisting"],
      abbrevs: [],
      codes: [],
      noun_forms: ["hydraulic lift"],
      active_forms: [],
    });
    expect(JSON.stringify(payload)).not.toMatch(
      /supertypeNames|kindName|aspectName|valueName|inverses|possible/,
    );
  });
});

describe("Kind of State payload (#1115)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["kind-of-state"];
  const values = {
    ...initialValues(COLLECTION),
    ...(FILLED["kind-of-state"] as any),
  };

  it("starts under state, with nothing defined by definition", () => {
    const initial = toPayload(initialValues(COLLECTION));
    expect(initial.supertypes).toEqual(["790123"]);
    expect(initial.defining_aspects).toEqual([]);
  });

  it("sends each supertype with its own definition and the named aspect", () => {
    const payload = toPayload(values);
    expect(payload.supertypes).toEqual(["790552", "790123"]);
    expect(payload.definitions).toEqual([
      "in which a thing is hotter than it is designed to be",
      "that a thing should not be in",
    ]);
    expect(payload.defining_aspects).toEqual([
      {
        name: "temperature of an overheated state",
        aspect: "550038",
        value: "589197",
        newValue: null,
      },
    ]);
  });

  it("sends the other names, and no inverses, values or display names", () => {
    const payload = toPayload(values);
    expect(payload.alt_names).toEqual({
      synonyms: ["overheating"],
      abbrevs: [],
      codes: ["OH"],
    });
    expect(JSON.stringify(payload)).not.toMatch(
      /supertypeNames|aspectName|valueName|inverses|"values"/,
    );
  });
});

describe("Kind of Information payload (#1116)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["kind-of-information"];
  const values = {
    ...initialValues(COLLECTION),
    ...(FILLED["kind-of-information"] as any),
  };

  it("starts under information, about nothing, with nothing defined by definition", () => {
    const initial = toPayload(initialValues(COLLECTION));
    expect(initial.supertypes).toEqual(["970002"]);
    expect(initial.about).toEqual([]);
    expect(initial.defining_aspects).toEqual([]);
  });

  it("sends each supertype with its own definition, what it is about and the named aspect", () => {
    const payload = toPayload(values);
    expect(payload.supertypes).toEqual(["490220", "910003"]);
    expect(payload.definitions).toEqual([
      "that describes an incident: what happened, and what was done about it",
      "of an incident",
    ]);
    expect(payload.about).toEqual(["191535"]);
    expect(payload.defining_aspects).toEqual([
      {
        name: "confidentiality of a confidential incident report",
        aspect: "790826",
        value: null,
        newValue: { name: "confidential", definition: "" },
      },
    ]);
  });

  it("sends the other names, and no inverses, values or display names", () => {
    const payload = toPayload(values);
    expect(payload.alt_names).toEqual({
      synonyms: ["incident record"],
      abbrevs: [],
      codes: ["IR-C"],
    });
    expect(JSON.stringify(payload)).not.toMatch(
      /supertypeNames|aboutNames|aspectName|valueName|inverses|"values"/,
    );
  });
});

describe("Kind of Physical Object payload (#1110)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["kind-of-physical-object"];
  const filled = {
    ...initialValues(COLLECTION),
    ...(FILLED["kind-of-physical-object"] as any),
  };

  it("names an unnamed defining aspect after its aspect and the kind", () => {
    expect(toPayload(filled).defining_aspects).toEqual([
      {
        name: "colour of a red car",
        aspect: "550003",
        value: "551759",
        newValue: null,
      },
    ]);
    const named = {
      ...filled,
      defining_aspects: [
        { ...filled.defining_aspects[0], name: " body colour " },
      ],
    };
    expect(toPayload(named).defining_aspects[0].name).toBe("body colour");
  });

  it("sends a value the form adds, with its definition", () => {
    const adding = {
      ...filled,
      defining_aspects: [
        {
          ...filled.defining_aspects[0],
          value: null,
          valueName: "teal",
          newValue: {
            name: "teal",
            definition: "that is between blue and green",
          },
        },
      ],
    };
    expect(toPayload(adding).defining_aspects).toEqual([
      {
        name: "colour of a red car",
        aspect: "550003",
        value: null,
        newValue: {
          name: "teal",
          definition: "that is between blue and green",
        },
      },
    ]);
  });

  it("sends a part's counts as typed, with n or nothing for no maximum", () => {
    const counts = (row: object) =>
      toPayload({
        ...filled,
        defining_components: [{ ...filled.defining_components[0], ...row }],
      }).defining_components[0];

    expect(counts({})).toEqual({
      part: "1000006814",
      perWhole: { min: 1, max: 1 },
      perPart: { min: 0, max: "n" },
    });
    expect(
      counts({
        perWholeMin: "2",
        perWholeMax: "",
        perPartMin: "",
        perPartMax: "",
      }),
    ).toMatchObject({ perWhole: { min: 2, max: "n" }, perPart: null });
    expect(() => counts({ perWholeMax: "many" })).toThrow('"n"');
  });

  it("sends empty picks as 0, for Clarity2 to report", () => {
    const withEmpty = {
      ...filled,
      intended_functions: [null],
      defining_roles: [null],
    };
    expect(toPayload(withEmpty)).toMatchObject({
      intended_functions: [null],
      defining_roles: [null],
    });
  });
  it("sends each supertype with its own definition (#1147)", () => {
    const payload = toPayload({
      ...filled,
      supertypes: ["670024", "730044"],
      supertypeNames: ["car", "physical object"],
      definitions: ["of which its colour is red", "that is red"],
    });
    expect(payload.supertypes).toEqual(["670024", "730044"]);
    expect(payload.definitions).toEqual([
      "of which its colour is red",
      "that is red",
    ]);
  });

  it("sends the other names, and no inverses or display names (#1147)", () => {
    const payload = toPayload(filled);
    expect(payload.alt_names).toEqual({
      synonyms: ["crimson car"],
      abbrevs: [],
      codes: [],
    });
    expect(JSON.stringify(payload)).not.toMatch(
      /supertypeNames|aspectName|valueName|inverses|functions_names|roles_names/,
    );
  });
});

describe("Qualify Aspect payload (#1122)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["qualify-aspect"];

  it("starts with no aspect and one empty value row", () => {
    const initial = toPayload(initialValues(COLLECTION));
    expect(initial.aspect).toBeNull();
    expect(initial.values).toEqual([{ name: "", definition: "" }]);
  });

  it("sends the picked kind as `aspect`", () => {
    expect(
      toPayload({ ...initialValues(COLLECTION), kind: "550003" }),
    ).not.toHaveProperty("information");
  });

  it("sends the aspect's UID and each value with its definition, not the aspect's name", () => {
    const payload = toPayload({
      ...initialValues(COLLECTION),
      ...(FILLED["qualify-aspect"] as any),
    });
    expect(payload).toEqual({
      modelType: "qualify-aspect",
      uid: "1",
      aspect: "550003",
      values: [
        { name: "teal", definition: "between green and blue" },
        { name: "ochre", definition: "" },
      ],
      meta: { collection: COLLECTION },
    });
  });
});

describe("Qualify Information payload (#1123)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["qualify-information"];

  it("starts with no kind and one empty value row", () => {
    const initial = toPayload(initialValues(COLLECTION));
    expect(initial.information).toBeNull();
    expect(initial.values).toEqual([{ name: "", definition: "" }]);
  });

  it("sends the kind's UID as `information` and each value with its definition, not the kind's name", () => {
    const payload = toPayload({
      ...initialValues(COLLECTION),
      ...(FILLED["qualify-information"] as any),
    });
    expect(payload).toEqual({
      modelType: "qualify-information",
      uid: "1",
      information: "970035",
      values: [
        { name: "API 9999", definition: "for the testing of widget pumps" },
        { name: "API 9998", definition: "" },
      ],
      meta: { collection: COLLECTION },
    });
  });

  it("shares Qualify Aspect's form values", () => {
    expect(initialValues(COLLECTION)).toEqual(
      FORM_PAYLOADS["qualify-aspect"].initialValues(COLLECTION),
    );
  });
});

describe("a value's definition in the Qualify value list (#1123)", () => {
  it("shows the clause", () => {
    expect(
      valueDefinition(
        {
          partial_definition: "for the testing of widget pumps",
          full_definition: "is an API standard for the testing of widget pumps",
        },
        "API standard",
      ),
    ).toBe("for the testing of widget pumps");
  });

  it("shows nothing for the library's bare sentence", () => {
    expect(
      valueDefinition(
        {
          partial_definition: "",
          full_definition: "is a dimensional specification ",
        },
        "dimensional specification",
      ),
    ).toBe("");
    expect(valueDefinition({}, "API standard")).toBe("");
  });

  it("shows a full definition that says more", () => {
    expect(
      valueDefinition(
        { partial_definition: null, full_definition: "is a note on safety" },
        "information",
      ),
    ).toBe("is a note on safety");
  });
});

describe("Individual Aspect payload (#1118)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["individual-aspect"];
  const filled = {
    ...initialValues(COLLECTION),
    ...(FILLED["individual-aspect"] as any),
  };

  it("starts with no owner, no kind and an empty quality", () => {
    expect(toPayload(initialValues(COLLECTION))).toMatchObject({
      possessor: null,
      kind: null,
      value: { mode: "quality", quality: null, newQuality: null },
    });
  });

  it("sends the owner and the kind by UID, and the number as typed with its unit", () => {
    expect(toPayload(filled)).toEqual({
      modelType: "individual-aspect",
      uid: "1",
      name: "Marc's phone-mass",
      nature: "individual",
      category: "aspect",
      kind: "550020",
      possessor: "1000000099",
      value: { mode: "number", number: "0.21", unit: "570039" },
      meta: { collection: COLLECTION },
    });
  });

  it("sends only the chosen kind of value, and keeps 0", () => {
    const value = {
      ...emptyAspectValue(),
      quality: "550004",
      qualityName: "blue",
      number: "0",
      unit: "570039",
    };
    expect(aspectValuePayload({ ...value, mode: "none" })).toEqual({
      mode: "none",
    });
    expect(aspectValuePayload({ ...value, mode: "quality" })).toEqual({
      mode: "quality",
      quality: "550004",
      newQuality: null,
    });
    expect(aspectValuePayload({ ...value, mode: "number" })).toEqual({
      mode: "number",
      number: "0",
      unit: "570039",
    });
  });

  it("sends a new quality with its definition instead of a picked one", () => {
    expect(
      aspectValuePayload({
        ...emptyAspectValue(),
        quality: "550004",
        newQuality: { name: "teal", definition: "between green and blue" },
      }),
    ).toEqual({
      mode: "quality",
      quality: null,
      newQuality: { name: "teal", definition: "between green and blue" },
    });
  });

  it("suggests the methods' name, owner-kind, once both are picked", () => {
    expect(suggestedIndividualAspectName(" Marc's phone ", "mass")).toBe(
      "Marc's phone-mass",
    );
    expect(suggestedIndividualAspectName("Marc's phone", "")).toBe("");
  });

  it("passes Clarity2's shape check in every mode", () => {
    for (const mode of ["none", "quality", "number"] as const) {
      expect(
        checkModellingPayload(
          toPayload({ ...filled, value: { ...filled.value, mode } }),
        ),
      ).toEqual({ status: "valid" });
    }
  });
});

describe("Individual Physical Object payload (#1117)", () => {
  const { initialValues, toPayload } =
    FORM_PAYLOADS["individual-physical-object"];
  const filled = {
    ...initialValues(COLLECTION),
    ...(FILLED["individual-physical-object"] as any),
  };

  it("starts with one empty kind and no rows", () => {
    expect(toPayload(initialValues(COLLECTION))).toMatchObject({
      kinds: [null],
      description: "",
      aspects: [],
      involvements: [],
      wholes: [],
    });
  });

  it("sends the sample by UID: kinds, aspect rows, involvements and wholes", () => {
    expect(toPayload(filled)).toEqual({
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
      wholes: ["1000000500"],
      meta: { collection: COLLECTION },
    });
  });

  it("starts an involvement as participant, and an aspect row empty", () => {
    expect(emptyInvolvementRow()).toMatchObject({
      occurrence: null,
      relation: "5644",
    });
    expect(emptyAspectRow()).toMatchObject({
      name: "",
      kind: null,
      value: { mode: "quality" },
    });
  });

  it("suggests an aspect's name from the object and its kind, until it is edited", () => {
    const row = rekindedAspectRow(emptyAspectRow(), "Zephyr's phone", {
      uid: "550020",
      name: "mass",
    });
    expect(row.name).toBe("Zephyr's phone-mass");

    const renamed = renamedAspectRows(
      [row, { ...row, name: "the weight" }],
      "Zephyr's phone",
      "Zed's phone",
    );
    expect(renamed.map((r) => r.name)).toEqual([
      "Zed's phone-mass",
      "the weight",
    ]);
  });

  it("drops a row's quality when its kind changes, keeping the mode", () => {
    const colour = (FILLED["individual-physical-object"] as any).aspects[0];
    const row = rekindedAspectRow(colour, "Zephyr's phone", {
      uid: "550040",
      name: "shade",
    });
    expect(row).toMatchObject({
      name: "Zephyr's phone-shade",
      kind: "550040",
      value: { mode: "quality", quality: null, qualityName: "" },
    });
    expect(
      rekindedAspectRow(colour, "Zephyr's phone", {
        uid: "550003",
        name: "colour",
      }).value,
    ).toBe(colour.value);
  });
});

describe("Individual Occurrence payload (#1119)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["individual-occurrence"];
  const filled = {
    ...initialValues(COLLECTION),
    ...(FILLED["individual-occurrence"] as any),
  };

  it("starts with one empty kind, no period and no rows", () => {
    expect(toPayload(initialValues(COLLECTION))).toMatchObject({
      kinds: [null],
      description: "",
      period: { mode: "none" },
      place: null,
      involvements: [],
      parts: [],
      wholes: [],
      previous: [],
      next: [],
    });
  });

  it("sends the sample by UID, with a new period's times in ms", () => {
    expect(toPayload(filled)).toEqual({
      modelType: "individual-occurrence",
      uid: "1",
      name: "Tuesday jam session",
      nature: "individual",
      category: "occurrence",
      kinds: ["1000000022"],
      description: "An evening of music at the square",
      alt_names: { synonyms: ["jam"], abbrevs: [], codes: [] },
      period: {
        mode: "new",
        start: new Date("2026-10-06T18:00").getTime(),
        end: new Date("2026-10-06T21:00").getTime(),
      },
      place: "1000004360",
      involvements: [{ entity: "1000000081", relation: "5644" }],
      parts: [],
      wholes: ["1000003807"],
      previous: ["1000003812"],
      next: [],
      meta: { collection: COLLECTION },
    });
  });

  it("sends only the chosen period", () => {
    const period = {
      mode: "existing" as const,
      period: "1000006388",
      periodName: "period·1783900128217",
      start: "2026-10-06T18:00",
      end: "",
    };
    expect(periodPayload(period)).toEqual({
      mode: "existing",
      period: "1000006388",
    });
    expect(periodPayload({ ...period, mode: "none" })).toEqual({
      mode: "none",
    });
    expect(periodPayload({ ...period, mode: "new" })).toEqual({
      mode: "new",
      start: new Date("2026-10-06T18:00").getTime(),
      end: null,
    });
  });

  it("reads an empty or unreadable time as none", () => {
    expect(timeMs("")).toBeNull();
    expect(timeMs("  ")).toBeNull();
    expect(timeMs("not a time")).toBeNull();
    expect(timeMs("1970-01-01T00:00Z")).toBe(0);
  });

  it("starts an involvement as participant", () => {
    expect(emptyInvolvedRow()).toMatchObject({
      entity: null,
      relation: "5644",
    });
  });
});

describe("Information payload (#1121)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["piece-of-information"];
  const filled = {
    ...initialValues(COLLECTION),
    ...(FILLED["piece-of-information"] as any),
  };

  it("starts with one empty kind, no text and no rows", () => {
    expect(toPayload(initialValues(COLLECTION))).toEqual({
      modelType: "piece-of-information",
      uid: "1",
      name: "",
      kinds: [null],
      text: "",
      about: [],
      carriers: [],
      meta: { collection: COLLECTION },
    });
  });

  it("sends the sample by UID", () => {
    expect(toPayload(filled)).toEqual({
      modelType: "piece-of-information",
      uid: "1",
      name: "Kitchen leak note",
      kinds: ["490217"],
      text: "Water comes through over the kitchen when it rains.",
      about: [{ subject: "1000006815", relation: "5046" }],
      carriers: ["1000006748"],
      meta: { collection: COLLECTION },
    });
  });

  it("starts an about row as is described in", () => {
    expect(emptyAboutRow()).toMatchObject({ subject: null, relation: "5046" });
  });

  it("shows the text as it will be stored for the kind", () => {
    expect(fullDefinition("note", filled.text)).toBe(
      "is a note Water comes through over the kitchen when it rains.",
    );
  });
});

describe("Create Temporal Entity payload (#1126)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["temporal-entity"];
  const filled = {
    ...initialValues(COLLECTION),
    ...(FILLED["temporal-entity"] as any),
  };
  // datetime-local values are in the person's time zone.
  const START = new Date("2026-10-06T18:00").getTime();
  const END = new Date("2026-10-09T02:00").getTime();

  it("starts as a point with no time", () => {
    expect(toPayload(initialValues(COLLECTION))).toEqual({
      modelType: "temporal-entity",
      uid: "1",
      times: { type: "point", at: null },
      meta: { collection: COLLECTION },
    });
  });

  it("sends a period's times in milliseconds", () => {
    expect(toPayload(filled).times).toEqual({
      type: "period",
      start: START,
      end: END,
    });
  });

  it("sends an open period's end as null", () => {
    expect(toPayload({ ...filled, end: "" }).times).toEqual({
      type: "period",
      start: START,
      end: null,
    });
  });

  it("sends a point at its time, without the period's end", () => {
    expect(toPayload({ ...filled, type: "point" }).times).toEqual({
      type: "point",
      at: START,
    });
  });
});

describe("Individual State payload (#1120)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["individual-state"];
  const filled = {
    ...initialValues(COLLECTION),
    ...(FILLED["individual-state"] as any),
  };

  it("starts with no object, no kind and no aspects", () => {
    expect(toPayload(initialValues(COLLECTION))).toMatchObject({
      object: null,
      kind: null,
      name: "",
      description: "",
      aspects: [],
    });
  });

  it("sends the object and the kind by UID, with the name and description", () => {
    expect(toPayload(filled)).toEqual({
      modelType: "individual-state",
      uid: "1",
      name: "demoKettle - Hot State",
      nature: "individual",
      category: "state",
      object: "1000006617",
      kind: "1000006615",
      description: "Just boiled for tea",
      aspects: [
        {
          name: "demoKettle - Hot State-temperature",
          kind: "550038",
          value: { mode: "number", number: "100", unit: "570117" },
        },
      ],
      meta: { collection: COLLECTION },
    });
  });

  it("suggests the methods' name, object - kind, once both are picked", () => {
    expect(suggestedIndividualStateName(" demoKettle ", "Hot State")).toBe(
      "demoKettle - Hot State",
    );
    expect(suggestedIndividualStateName("demoKettle", "")).toBe("");
    expect(suggestedIndividualStateName("", "Hot State")).toBe("");
  });
});

describe("Create Binary Fact payload (#1124)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS["binary-fact"];

  it("starts with nothing picked", () => {
    expect(toPayload(initialValues(COLLECTION))).toEqual({
      modelType: "binary-fact",
      left: null,
      relation: null,
      expression: "",
      right: null,
      meta: { collection: COLLECTION },
    });
  });

  it("sends the things as the author placed them and the expression as picked", () => {
    expect(
      toPayload({
        ...initialValues(COLLECTION),
        left: "2700848",
        leftName: "California",
        relation: "1190",
        relationName: "assembly relation",
        expression: "has as part",
        right: "1000000110",
        rightName: "postal area 94610",
      }),
    ).toEqual({
      modelType: "binary-fact",
      left: "2700848",
      relation: "1190",
      expression: "has as part",
      right: "1000000110",
      meta: { collection: COLLECTION },
    });
  });
});

describe("Add Name payload (#1194)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS.name;

  it("starts with nothing picked, in English", () => {
    expect(toPayload(initialValues(COLLECTION))).toEqual({
      modelType: "name",
      thing: null,
      relation: null,
      name: "",
      language: null,
      meta: { collection: COLLECTION },
    });
  });

  it("sends the thing, the kind of name, the name as typed and the language", () => {
    expect(
      toPayload({
        ...initialValues(COLLECTION),
        thing: "2700848",
        thingName: "Egypt",
        relation: "1981",
        name: "ÉGYPTE ",
        language: "910039",
      }),
    ).toEqual({
      modelType: "name",
      thing: "2700848",
      relation: "1981",
      name: "ÉGYPTE ",
      language: "910039",
      meta: { collection: COLLECTION },
    });
  });
});

describe("Create Date payload (#1125)", () => {
  const { initialValues, toPayload } = FORM_PAYLOADS.date;

  it("starts with no date", () => {
    expect(toPayload(initialValues(COLLECTION))).toEqual({
      modelType: "date",
      date: "",
      meta: { collection: COLLECTION },
    });
  });

  it("sends the date as the date field gives it", () => {
    expect(
      toPayload({ ...initialValues(COLLECTION), date: " 2026-10-01 " }).date,
    ).toBe("2026-10-01");
  });

  it("labels the date as Clarity2 names it, with its UID", () => {
    expect(dateLabel("2026-10-01")).toBe("10/01/2026 (UID 20261001)");
    expect(dateLabel("")).toBeNull();
    expect(dateLabel("2026-10")).toBeNull();
  });
});
