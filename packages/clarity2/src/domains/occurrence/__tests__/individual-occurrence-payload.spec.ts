import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ModelTypeDetectorService } from "../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../orchestration/definition/validation/type.detector";
import { ModelType } from "../../../types/fact-generation.types";
import { OccurrenceWriter } from "../definition/occurrence.writer";
import { OccurrenceValidator } from "../shared/occurrence.validator";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../validation/model-validation.service";

// #1119: the Individual Occurrence form's payload becomes one occurrence:
// classified under its kinds (the description in both columns), its
// synonyms, its period (4872; a new one with its points, as `openPeriod`
// and `closePeriod` write it), its place (5083), its involvements
// occurrence first, its parts and wholes (1254, part first), and what comes
// before and after it (1388, earlier first). It replaces #1108's
// period-and-place spec, which pinned the untyped path.

type Payload = PayloadOf<"individual-occurrence">;

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const MEETING = "1000000022";
const PERIOD = "1000006388";
const SQUARE = "1000004360";
const MARC = "1000000081";
const TUESDAY = "1000003807";
const STANDUP = "1000003812";
const PATTY = "1000001681";
const PARTICIPANT = "5644";
const COOK = "1000000257";
const TIME_IN_MS = "1000000023";
const START = 1791309600000;
const END = 1791320400000;
const NAMES: Record<Uid, string> = {
  [MEETING]: "meeting",
  [PERIOD]: "period·1783900128217",
  [SQUARE]: "Jack London Square",
  [MARC]: "Marc-Philippe",
  [TUESDAY]: "TheTuesday",
  [STANDUP]: "StandupMeeting",
  [PATTY]: "ThePatty - burger cooking",
  [PARTICIPANT]: "involvement as participant",
  [COOK]: "involvement as cook",
};
// Points in time on "dev", by name, and values of time in milliseconds.
const POINTS: Record<string, Uid> = {
  [`${END}·${TIME_IN_MS}`]: "1000009001",
};
const VALUES: Record<string, Uid> = { [`${START}`]: "1000009100" };
// Forward phrases (1981) by relation; the cook has none.
const PHRASES: Record<Uid, { fact_uid: Uid; name: string }[]> = {
  [PARTICIPANT]: [{ fact_uid: "1001", name: "has as participant" }],
  "4761": [
    { fact_uid: "2003", name: "has as performer" },
    { fact_uid: "2001", name: "is performed by" },
  ],
};

// The #1119 fact spec's sample.
const payload: Payload = {
  modelType: "individual-occurrence",
  uid: "1",
  name: "Tuesday jam session",
  nature: "individual",
  category: "occurrence",
  kinds: [MEETING],
  description: "An evening of music at the square",
  alt_names: { synonyms: ["jam"], abbrevs: [], codes: [] },
  period: { mode: "new", start: START, end: END },
  place: SQUARE,
  involvements: [{ entity: MARC, relation: PARTICIPANT }],
  parts: [],
  wholes: [TUESDAY],
  previous: [STANDUP],
  next: [],
  meta: { collection: COLLECTION },
};

const lookups: Uid[][] = [];
const pointLookups: [Uid, string, Uid[]][] = [];
const writer = (
  timeKind: Uid | null = TIME_IN_MS,
  points = POINTS,
  values = VALUES,
) =>
  new OccurrenceWriter(
    new OccurrenceValidator(),
    new NameReader({
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) => {
        lookups.push(uids);
        return uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: NAMES[uid] ?? `${uid}` }],
        }));
      }),
    } as any),
    {
      findSubtypeByName: jest.fn(async (supertype: Uid, name: string) =>
        supertype === "4690" && name === "time in milliseconds"
          ? timeKind
          : null,
      ),
      findIndividualByName: jest.fn(
        async (kind: Uid, name: string, scope: Uid[]) => {
          pointLookups.push([kind, name, scope]);
          return name in points ? points[name] : null;
        },
      ),
      findValueByName: jest.fn(async (kind: Uid, name: string) =>
        kind === TIME_IN_MS && name in values ? values[name] : null,
      ),
      getFactsWithExactRelation: jest.fn(async (uid: Uid) =>
        (PHRASES[uid] ?? []).map((p) => ({
          fact_uid: p.fact_uid,
          lh_object_uid: uid,
          lh_object_name: p.name,
          rel_type_uid: "1981",
          rh_object_uid: uid,
        })),
      ),
    } as any,
  );

const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: [COLLECTION.uid],
};

const triples = (facts: any[]) =>
  facts.map((f) => [
    f.lh_object_uid,
    f.lh_object_name,
    f.rel_type_uid,
    f.rel_type_name,
    f.rh_object_uid,
    f.rh_object_name,
  ]);

const noPoints = {};
const startPoint = `${START}·${TIME_IN_MS}`;
const endPoint = `${END}·${TIME_IN_MS}`;

describe("individual-occurrence writer (#1119)", () => {
  it("writes the sample's facts in order", async () => {
    const facts = await writer(TIME_IN_MS, noPoints, {}).generateFacts(
      payload,
      options,
    );

    expect(triples(facts)).toEqual([
      [
        "1",
        "Tuesday jam session",
        "1225",
        "is classified as a",
        MEETING,
        "meeting",
      ],
      ["1", "jam", "1981", "is a synonym of", "1", "Tuesday jam session"],
      [
        "2",
        `period·${START}`,
        "1225",
        "is classified as a",
        "2064",
        "period in time",
      ],
      [
        "3",
        startPoint,
        "1225",
        "is classified as a",
        "550023",
        "point in time",
      ],
      [
        "4",
        `${START}`,
        "1726",
        "is a qualification of",
        TIME_IN_MS,
        "time in milliseconds",
      ],
      ["3", startPoint, "5025", "maps on scale to", "4", `${START}`],
      ["2", `period·${START}`, "1384", "begins at", "3", startPoint],
      ["5", endPoint, "1225", "is classified as a", "550023", "point in time"],
      [
        "6",
        `${END}`,
        "1726",
        "is a qualification of",
        TIME_IN_MS,
        "time in milliseconds",
      ],
      ["5", endPoint, "5025", "maps on scale to", "6", `${END}`],
      ["2", `period·${START}`, "1281", "terminates at", "5", endPoint],
      [
        "1",
        "Tuesday jam session",
        "4872",
        "occurs during",
        "2",
        `period·${START}`,
      ],
      [
        "1",
        "Tuesday jam session",
        "5083",
        "has as place of occurrence",
        SQUARE,
        "Jack London Square",
      ],
      [
        "1",
        "Tuesday jam session",
        PARTICIPANT,
        "has as participant",
        MARC,
        "Marc-Philippe",
      ],
      [
        "1",
        "Tuesday jam session",
        "1254",
        "composition of an occurrence",
        TUESDAY,
        "TheTuesday",
      ],
      [
        STANDUP,
        "StandupMeeting",
        "1388",
        "occurs before",
        "1",
        "Tuesday jam session",
      ],
    ]);
    expect(facts[0]).toMatchObject({
      partial_definition: "An evening of music at the square",
      full_definition: "An evening of music at the square",
      collection_uid: COLLECTION.uid,
      collection_name: COLLECTION.name,
    });
    expect(facts[0].approval_status).toBeUndefined();
    expect(facts[1]).toMatchObject({
      partial_definition: "",
      approval_status: "proposed",
    });
    // The points' and values' definitions are empty, and 5025 has no unit.
    for (const f of facts.slice(2, 11)) {
      expect(f.partial_definition).toBe("");
      expect(f.full_definition ?? "").toBe("");
      expect(f.uom_uid).toBeUndefined();
    }
    expect(facts.every((f) => f.collection_uid === COLLECTION.uid)).toBe(true);
  });

  it("reuses a visible point and a visible value", async () => {
    pointLookups.length = 0;
    const facts = await writer().generateFacts(payload, options);

    // The end point exists (1000009001), so none of its facts are written;
    // the start point is new but its value exists (1000009100).
    expect(
      triples(facts).filter(([, , rel]) =>
        ["1225", "1726", "5025", "1384", "1281"].includes(rel as Uid),
      ),
    ).toEqual([
      [
        "1",
        "Tuesday jam session",
        "1225",
        "is classified as a",
        MEETING,
        "meeting",
      ],
      [
        "2",
        `period·${START}`,
        "1225",
        "is classified as a",
        "2064",
        "period in time",
      ],
      [
        "3",
        startPoint,
        "1225",
        "is classified as a",
        "550023",
        "point in time",
      ],
      ["3", startPoint, "5025", "maps on scale to", "1000009100", `${START}`],
      ["2", `period·${START}`, "1384", "begins at", "3", startPoint],
      ["2", `period·${START}`, "1281", "terminates at", "1000009001", endPoint],
    ]);
    expect(pointLookups).toEqual([
      ["550023", startPoint, [COLLECTION.uid]],
      ["550023", endPoint, [COLLECTION.uid]],
    ]);
  });

  it("writes a period with only a start, and an existing period as picked", async () => {
    const open = await writer(TIME_IN_MS, noPoints).generateFacts(
      { ...payload, period: { mode: "new", start: START, end: null } },
      options,
    );
    expect(
      open.filter((f) => ["1384", "1281", "4872"].includes(f.rel_type_uid)),
    ).toHaveLength(2);
    expect(open.find((f) => f.rel_type_uid === "1281")).toBeUndefined();

    const picked = await writer().generateFacts(
      { ...payload, period: { mode: "existing", period: PERIOD } },
      options,
    );
    expect(
      triples(picked).filter(([, , rel]) =>
        ["2064", "550023", "1384", "1281", "4872"].includes(rel as Uid),
      ),
    ).toEqual([
      [
        "1",
        "Tuesday jam session",
        "4872",
        "occurs during",
        PERIOD,
        "period·1783900128217",
      ],
    ]);
    expect(picked.find((f) => f.rh_object_uid === "2064")).toBeUndefined();
  });

  it("writes parts and wholes part first, previous and next earlier first", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        period: { mode: "none" },
        place: null,
        involvements: [],
        parts: [PATTY],
        wholes: [TUESDAY],
        previous: [STANDUP],
        next: [PATTY],
      },
      options,
    );
    expect(
      facts
        .filter((f) => ["1254", "1388"].includes(f.rel_type_uid))
        .map((f) => [f.lh_object_uid, f.rel_type_uid, f.rh_object_uid]),
    ).toEqual([
      [PATTY, "1254", "1"],
      ["1", "1254", TUESDAY],
      [STANDUP, "1388", "1"],
      ["1", "1388", PATTY],
    ]);
  });

  it("reads an involvement with the relation's first forward phrase, or its name", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        involvements: [
          { entity: MARC, relation: "4761" },
          { entity: MARC, relation: COOK },
        ],
      },
      options,
    );
    expect(
      facts
        .filter((f) => f.rh_object_uid === MARC)
        .map((f) => [f.lh_object_uid, f.rel_type_uid, f.rel_type_name]),
    ).toEqual([
      ["1", "4761", "is performed by"],
      ["1", COOK, "involvement as cook"],
    ]);
  });

  it("leaves out what isn't picked yet, so a half-filled form still previews", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        kinds: [null],
        alt_names: { synonyms: [""], abbrevs: [], codes: [] },
        period: { mode: "new", start: null, end: null },
        place: null,
        involvements: [
          { entity: MARC, relation: null },
          { entity: null, relation: PARTICIPANT },
        ],
        parts: [null],
        wholes: [null],
        previous: [null],
        next: [null],
      },
      options,
    );
    expect(facts).toEqual([]);

    const existing = await writer().generateFacts(
      { ...payload, period: { mode: "existing", period: null } },
      options,
    );
    expect(existing.find((f) => f.rel_type_uid === "4872")).toBeUndefined();
  });

  it("names the picks from the caller's collections", async () => {
    lookups.length = 0;
    await writer().generateFacts(
      { ...payload, period: { mode: "existing", period: PERIOD } },
      options,
    );
    expect(lookups).toHaveLength(1);
    expect([...lookups[0]].sort()).toEqual(
      [MEETING, PERIOD, SQUARE, MARC, PARTICIPANT, TUESDAY, STANDUP].sort(),
    );
  });

  it("can't make a period when the time kind isn't visible", async () => {
    await expect(writer(null).generateFacts(payload, options)).rejects.toThrow(
      /time in milliseconds/,
    );
  });

  it("refuses an untagged individual occurrence", async () => {
    const untagged = { name: "the jam session", nature: "individual" } as any;
    expect(writer().validateModel(untagged)).toMatchObject({ valid: false });
    await expect(writer().generateFacts(untagged, options)).rejects.toThrow(
      /Individual Occurrence form's payload/,
    );
  });

  it("is routed by its nature and category, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(payload)).toBe(
      ModelType.INDIVIDUAL_OCCURRENCE,
    );
    expect(new TypeDetector().detectModelType(payload)).toBe(
      ModelType.INDIVIDUAL_OCCURRENCE,
    );
    expect(writer().canHandle(ModelType.INDIVIDUAL_OCCURRENCE)).toBe(true);
    expect(checkModellingPayload(payload)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({ ...payload, components: [PATTY] }),
    ).toMatchObject({ status: "invalid" });
    expect(
      checkModellingPayload({
        ...payload,
        alt_names: { ...payload.alt_names, inverses: ["x"] },
      }),
    ).toMatchObject({ status: "invalid" });
    expect(checkModellingPayload({ ...payload, period: PERIOD })).toMatchObject(
      { status: "invalid" },
    );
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

  it("fails to compile a misspelt field", () => {
    const misspelt: Payload = {
      ...payload,
      // @ts-expect-error the field is `kinds`
      classifiers: [MEETING],
    };
    expect(misspelt).toBeDefined();
  });
});
