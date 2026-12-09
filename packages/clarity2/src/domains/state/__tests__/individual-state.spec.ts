import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ModelTypeDetectorService } from "../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../orchestration/definition/validation/type.detector";
import { ModelType } from "../../../types/fact-generation.types";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../validation/model-validation.service";
import { StateWriter } from "../definition/state.writer";
import { StateValidator, PickedEntities } from "../shared/state.validator";

// #1120: the Individual State form's payload puts one physical object into
// a state of one kind, as enterState writes it: the state classified under
// its kind, and `object > 5448 "is in state" > state`, plus the aspects the
// state has, written as Individual Physical Object writes its aspects. No
// time and no order (#1191).

type Payload = PayloadOf<"individual-state">;

const COLLECTION = { uid: "1000000000", name: "Marc's Facts" };
const SCOPE = [COLLECTION.uid, "132042"];
const KETTLE = "1000006617";
const HOT = "1000006615";
const TEMPERATURE = "550038";
const DEG_C = "570117";
const HOT_VALUE = "589197";
const COLOUR = "550003";

const payload: Payload = {
  modelType: "individual-state",
  uid: "1",
  name: "demoKettle - Hot State",
  nature: "individual",
  category: "state",
  object: KETTLE,
  kind: HOT,
  description: "",
  aspects: [],
  meta: { collection: COLLECTION },
};

const temperatureRow = {
  name: "demoKettle - Hot State-temperature",
  kind: TEMPERATURE,
  value: { mode: "number" as const, number: "100", unit: DEG_C },
};

const KIND = "kind";
const ENTITIES: Record<Uid, [string, string, string]> = {
  [KETTLE]: ["demoKettle", "individual", "physical-object"],
  [HOT]: ["Hot State", KIND, "state"],
  "790123": ["state", KIND, "state"],
  "190382": ["to be", KIND, "state"],
  "194407": ["washing", KIND, "occurrence"],
  [HOT_VALUE]: ["hot", "qualification", "aspect"],
  [TEMPERATURE]: ["temperature", KIND, "aspect"],
  [DEG_C]: ["degree Celsius", KIND, "aspect"],
  [COLOUR]: ["colour", KIND, "aspect"],
  "1000006614": ["Kettle", KIND, "physical-object"],
  "1000006673": ["belief state", KIND, "state"],
  "1900000001": ["Kitchen leak note", "individual", "information"],
  "1900000002": ["morningBoil", "individual", "occurrence"],
  "1900000003": ["demoKettle - Cold State", "individual", "state"],
  "920245": ["natural number", KIND, "aspect"],
};

const picked: PickedEntities = {
  names: new Map(Object.entries(ENTITIES).map(([uid, [name]]) => [uid, name])),
  metadata: new Map(
    Object.entries(ENTITIES).map(([uid, [, nature, category]]) => [
      uid,
      { nature, category },
    ]),
  ),
};

const nameReader = () =>
  new NameReader({
    getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
      uids.map((uid) => ({
        uid,
        facts: [{ lh_object_name: ENTITIES[uid]?.[0] ?? `name of ${uid}` }],
      })),
    ),
  } as any);

const writer = (
  // the caller sees no number classified unless a test says so (#31)
  archivist: any = { getValueKinds: jest.fn(async () => []) },
) => new StateWriter(new StateValidator(), nameReader(), archivist);

const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: SCOPE,
};

const row = (f: any) => [
  f.lh_object_uid,
  f.lh_object_name,
  f.rel_type_uid,
  f.rel_type_name,
  f.rh_object_uid,
  f.rh_object_name,
];

/** An aspect row's picks as lookUpAspectPicks finds them. */
const pickedAspect = {
  ...picked,
  kindAncestors: [],
  qualityKinds: [],
  existing: [],
  unitAncestors: ["1733"],
};

const check = (p: Payload) =>
  new StateValidator().checkIndividualState(
    p,
    picked,
    p.aspects.map(() => pickedAspect),
  );

describe("state writer: Individual State payload (#1120)", () => {
  it("writes the fact spec: the state's classification, then the object in it", async () => {
    const facts = await writer().generateFacts(payload, options);

    expect(facts.map(row)).toEqual([
      [
        "1",
        "demoKettle - Hot State",
        "1225",
        "is classified as a",
        HOT,
        "Hot State",
      ],
      [
        KETTLE,
        "demoKettle",
        "5448",
        "is in state",
        "1",
        "demoKettle - Hot State",
      ],
    ]);
    for (const f of facts) {
      expect(f.collection_uid).toBe(COLLECTION.uid);
      expect(f.collection_name).toBe(COLLECTION.name);
      expect(f.partial_definition).toBe("");
      expect(f.full_definition ?? "").toBe("");
    }
  });

  it("puts a description in both definition columns of the classification", async () => {
    const [classification, inState] = await writer().generateFacts(
      { ...payload, description: "  boiling since breakfast  " },
      options,
    );

    expect(classification.partial_definition).toBe("boiling since breakfast");
    expect(classification.full_definition).toBe("boiling since breakfast");
    expect(inState.partial_definition).toBe("");
  });

  it("leaves out a fact whose pick is still missing", async () => {
    const noObject = await writer().generateFacts(
      { ...payload, object: null },
      options,
    );
    expect(noObject.map((f) => f.rel_type_uid)).toEqual(["1225"]);

    const noKind = await writer().generateFacts(
      { ...payload, kind: null },
      options,
    );
    expect(noKind.map((f) => f.rel_type_uid)).toEqual(["5448"]);
  });

  it("refuses an untagged individual state", async () => {
    const untagged = { nature: "individual", category: "state", name: "x" };
    await expect(
      writer().generateFacts(untagged as any, options),
    ).rejects.toThrow("Individual State form's payload");
    expect(writer().validateModel(untagged)).toEqual({
      valid: false,
      errors: [
        "An individual state is written from the Individual State form's payload (modelType individual-state)",
      ],
      warnings: [],
    });
  });

  it("is routed by its nature and category, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(payload)).toBe(
      ModelType.INDIVIDUAL_STATE,
    );
    expect(new TypeDetector().detectModelType(payload)).toBe(
      ModelType.INDIVIDUAL_STATE,
    );
    expect(writer().canHandle(ModelType.INDIVIDUAL_STATE)).toBe(true);
    expect(writer().canHandle(ModelType.KIND_OF_STATE)).toBe(true);
    expect(checkModellingPayload(payload)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({ ...payload, start: 1791309600000 }),
    ).toMatchObject({ status: "invalid" });
  });

  it("passes the gateway's structure check", () => {
    expect(
      new ModelValidator(new TypeDetector()).validateModel(payload),
    ).toMatchObject({ valid: true, errors: [] });
    expect(
      new ModelValidationService(new ModelTypeDetectorService()).validateModel(
        payload,
      ),
    ).toMatchObject({ valid: true, errors: [] });
  });
});

describe("state writer: an individual state's aspects (#1120)", () => {
  it("writes each aspect the state has after the state, as Individual Physical Object does", async () => {
    const facts = await writer().generateFacts(
      { ...payload, aspects: [temperatureRow] },
      options,
    );

    expect(facts.slice(2).map(row)).toEqual([
      [
        "2",
        "demoKettle - Hot State-temperature",
        "1225",
        "is classified as a",
        TEMPERATURE,
        "temperature",
      ],
      [
        "1",
        "demoKettle - Hot State",
        "1727",
        "has aspect",
        "2",
        "demoKettle - Hot State-temperature",
      ],
      [
        "#100",
        "100",
        "1726",
        "is a qualification of",
        "920245",
        "natural number",
      ],
      [
        "2",
        "demoKettle - Hot State-temperature",
        "5025",
        "maps on scale to",
        "#100",
        "100",
      ],
    ]);
    expect(facts[5]).toMatchObject({
      uom_uid: DEG_C,
      uom_name: "degree Celsius",
    });
  });

  it("writes no second 1726 for a number the caller sees classified, and gives the next aspect the next temporary UID", async () => {
    const facts = await writer({
      getValueKinds: jest.fn(async (uid: Uid) =>
        uid === "#100" ? ["920245"] : [],
      ),
    }).generateFacts(
      {
        ...payload,
        aspects: [
          temperatureRow,
          {
            name: "demoKettle - Hot State-colour",
            kind: COLOUR,
            value: { mode: "quality", quality: HOT_VALUE, newQuality: null },
          },
        ],
      },
      options,
    );

    expect(
      facts
        .slice(2)
        .map((f) => [f.lh_object_uid, f.rel_type_uid, f.rh_object_uid]),
    ).toEqual([
      ["2", "1225", TEMPERATURE],
      ["1", "1727", "2"],
      ["2", "5025", "#100"],
      ["3", "1225", COLOUR],
      ["1", "1727", "3"],
      ["3", "5020", HOT_VALUE],
    ]);
  });

  it("skips an aspect row whose kind isn't picked yet", async () => {
    const facts = await writer().generateFacts(
      { ...payload, aspects: [{ ...temperatureRow, kind: null }] },
      options,
    );
    expect(facts).toHaveLength(2);
  });

  it("checks each aspect row as Individual Physical Object does", () => {
    expect(
      check({
        ...payload,
        aspects: [
          { ...temperatureRow, name: " " },
          { ...temperatureRow, kind: "1000006614" },
          temperatureRow,
        ],
      }).errors,
    ).toEqual([
      "Aspect 1: give it a name.",
      "Aspect 2: Kettle is not a kind of aspect.",
      'Two aspects are called "demoKettle - Hot State-temperature".',
    ]);
  });
});

describe("state validator: Individual State checks (#1120)", () => {
  it("passes a complete state", () => {
    expect(check(payload)).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("takes state itself and the library's verbs as the kind", () => {
    expect(check({ ...payload, kind: "790123" }).errors).toEqual([]);
    expect(check({ ...payload, kind: "190382" }).errors).toEqual([]);
  });

  it("needs a name, an object and a kind", () => {
    expect(
      check({ ...payload, name: " ", object: null, kind: null }).errors,
    ).toEqual([
      "Give the state a name.",
      "Pick the object: the physical object that is in the state.",
      "Pick the kind of state.",
    ]);
  });

  it("refuses an occurrence kind, a value and a kind of physical object as the kind", () => {
    expect(check({ ...payload, kind: "194407" }).errors).toEqual([
      "washing is a kind of occurrence, not a kind of state.",
    ]);
    expect(check({ ...payload, kind: "589197" }).errors).toEqual([
      "hot is a value, not a kind of state.",
    ]);
    expect(check({ ...payload, kind: "1000006614" }).errors).toEqual([
      "Kettle is a kind of physical object, not a kind of state.",
    ]);
    expect(check({ ...payload, kind: "1900000003" }).errors).toEqual([
      "demoKettle - Cold State is an individual, not a kind; pick what kind of thing it is.",
    ]);
  });

  it("takes only an individual physical object as the object", () => {
    expect(check({ ...payload, object: "1000006614" }).errors).toEqual([
      "Kettle is a kind, not an individual; pick a physical object itself.",
    ]);
    expect(check({ ...payload, object: "1900000001" }).errors).toEqual([
      "Kitchen leak note is not a physical object.",
    ]);
    expect(check({ ...payload, object: "1900000002" }).errors).toEqual([
      "morningBoil is not a physical object.",
    ]);
    expect(check({ ...payload, object: "1900000003" }).errors).toEqual([
      "demoKettle - Cold State is not a physical object.",
    ]);
  });
});

describe("state writer: checkModel for an individual state (#1120)", () => {
  it("reads the object's and the kind's metadata from the caller's collections", async () => {
    const getEntitiesMetadata = jest.fn(async () => picked.metadata);
    const result = await writer({ getEntitiesMetadata }).checkModel(
      { ...payload, kind: "194407" },
      { visibleCollections: SCOPE },
    );

    expect(getEntitiesMetadata).toHaveBeenCalledWith([KETTLE, "194407"], SCOPE);
    expect(result.errors).toEqual([
      "washing is a kind of occurrence, not a kind of state.",
    ]);
  });

  it("asks Archivist nothing when nothing is picked yet", async () => {
    const getEntitiesMetadata = jest.fn();
    const result = await writer({ getEntitiesMetadata }).checkModel(
      { ...payload, object: null, kind: null },
      { visibleCollections: SCOPE },
    );

    expect(getEntitiesMetadata).not.toHaveBeenCalled();
    expect(result.valid).toBe(false);
  });
});
