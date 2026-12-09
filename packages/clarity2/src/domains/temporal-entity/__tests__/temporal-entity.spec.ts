import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { TemporalEntityWriter } from "../temporal-entity.writer";
import { ModelTypeDetectorService } from "../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../orchestration/definition/validation/type.detector";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../validation/model-validation.service";
import { ModelType } from "../../../types/fact-generation.types";

// #1126: Create Temporal Entity writes one point or one standalone period
// the way findOrCreatePoint / openPeriod / closePeriod do, through the
// shared domains/temporal.ts, reusing the points the caller can see.

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const TIME_KIND = "1000000023";
const START = 1791309600000; // 6 Oct 2026 18:00 UTC
const END = 1791511200000; // 9 Oct 2026 02:00 UTC
const SCOPE = [COLLECTION.uid];

const payload = (
  times: PayloadOf<"temporal-entity">["times"],
): PayloadOf<"temporal-entity"> => ({
  modelType: "temporal-entity",
  uid: "1",
  times,
  meta: { collection: COLLECTION },
});
const POINT = payload({ type: "point", at: START });
const PERIOD = payload({ type: "period", start: START, end: END });

/** Archivist with these existing points and values (name → UID). */
const archivist = (
  points: Record<string, Uid> = {},
  values: Record<string, Uid> = {},
  timeKind: Uid | null = TIME_KIND,
) => ({
  findSubtypeByName: jest.fn(async () => timeKind),
  findIndividualByName: jest.fn(
    async (_kind: Uid, name: string) => points[name] ?? null,
  ),
  findValueByName: jest.fn(
    async (_kind: Uid, name: string) => values[name] ?? null,
  ),
});
const writer = (a = archivist()) => new TemporalEntityWriter(a as any);
const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: SCOPE,
};

const base = {
  partial_definition: "",
  collection_uid: COLLECTION.uid,
  collection_name: COLLECTION.name,
};
const pointBundle = (point: Uid, value: Uid, ms: number) => [
  {
    ...base,
    lh_object_uid: point,
    lh_object_name: `${ms}·${TIME_KIND}`,
    rel_type_uid: "1225",
    rel_type_name: "is classified as a",
    rh_object_uid: "550023",
    rh_object_name: "point in time",
    full_definition: "",
  },
  {
    ...base,
    lh_object_uid: value,
    lh_object_name: `${ms}`,
    rel_type_uid: "1726",
    rel_type_name: "is a qualification of",
    rh_object_uid: TIME_KIND,
    rh_object_name: "time in milliseconds",
    full_definition: "",
  },
  {
    ...base,
    lh_object_uid: point,
    lh_object_name: `${ms}·${TIME_KIND}`,
    rel_type_uid: "5025",
    rel_type_name: "maps on scale to",
    rh_object_uid: value,
    rh_object_name: `${ms}`,
  },
];
const triples = (facts: any[]) =>
  facts.map((f) => [f.lh_object_uid, f.rel_type_uid, f.rh_object_uid]);

describe("temporal entity writer (#1126)", () => {
  it("writes a new point's three facts", async () => {
    const facts = await writer().generateFacts(POINT, options);

    expect(facts).toEqual(pointBundle("1", "2", START));
  });

  it("reuses a visible value of the point's time", async () => {
    const a = archivist({}, { [`${START}`]: "1000006400" });

    const facts = await writer(a).generateFacts(POINT, options);

    expect(triples(facts)).toEqual([
      ["1", "1225", "550023"],
      ["1", "5025", "1000006400"],
    ]);
    expect(a.findValueByName).toHaveBeenCalledWith(
      TIME_KIND,
      `${START}`,
      SCOPE,
    );
  });

  it("writes the sample period's nine facts", async () => {
    const facts = await writer().generateFacts(PERIOD, options);

    expect(facts).toEqual([
      {
        ...base,
        lh_object_uid: "1",
        lh_object_name: `period·${START}`,
        rel_type_uid: "1225",
        rel_type_name: "is classified as a",
        rh_object_uid: "2064",
        rh_object_name: "period in time",
        full_definition: "",
      },
      ...pointBundle("2", "3", START),
      {
        ...base,
        lh_object_uid: "1",
        lh_object_name: `period·${START}`,
        rel_type_uid: "1384",
        rel_type_name: "begins at",
        rh_object_uid: "2",
        rh_object_name: `${START}·${TIME_KIND}`,
      },
      ...pointBundle("4", "5", END),
      {
        ...base,
        lh_object_uid: "1",
        lh_object_name: `period·${START}`,
        rel_type_uid: "1281",
        rel_type_name: "terminates at",
        rh_object_uid: "4",
        rh_object_name: `${END}·${TIME_KIND}`,
      },
    ]);
  });

  it("writes an open period without an end", async () => {
    const facts = await writer().generateFacts(
      payload({ type: "period", start: START, end: null }),
      options,
    );

    expect(triples(facts)).toEqual([
      ["1", "1225", "2064"],
      ["2", "1225", "550023"],
      ["3", "1726", TIME_KIND],
      ["2", "5025", "3"],
      ["1", "1384", "2"],
    ]);
  });

  it("starts at a point the caller can already see", async () => {
    const a = archivist({ [`${START}·${TIME_KIND}`]: "1000006386" });

    const facts = await writer(a).generateFacts(PERIOD, options);

    expect(triples(facts)).toEqual([
      ["1", "1225", "2064"],
      ["1", "1384", "1000006386"],
      ["2", "1225", "550023"],
      ["3", "1726", TIME_KIND],
      ["2", "5025", "3"],
      ["1", "1281", "2"],
    ]);
    expect(a.findIndividualByName).toHaveBeenCalledWith(
      "550023",
      `${START}·${TIME_KIND}`,
      SCOPE,
    );
    expect(a.findSubtypeByName).toHaveBeenCalledWith(
      "4690",
      "time in milliseconds",
      SCOPE,
    );
  });

  it("writes nothing without a start, or past an end before it", async () => {
    expect(
      await writer().generateFacts(
        payload({ type: "point", at: null }),
        options,
      ),
    ).toEqual([]);
    expect(
      await writer().generateFacts(
        payload({ type: "period", start: null, end: END }),
        options,
      ),
    ).toEqual([]);
    expect(
      triples(
        await writer().generateFacts(
          payload({ type: "period", start: END, end: START }),
          options,
        ),
      ),
    ).toHaveLength(5);
  });

  it("refuses an untagged model", async () => {
    await expect(
      writer().generateFacts({ temporalType: "point" } as any, options),
    ).rejects.toThrow("Create Temporal Entity form's payload");
  });
});

describe("temporal entity checks (#1126)", () => {
  const check = (p: PayloadOf<"temporal-entity">, a = archivist()) =>
    writer(a).checkModel(p, { visibleCollections: SCOPE });

  it("accepts a new point and a period", async () => {
    expect(await check(POINT)).toEqual({
      valid: true,
      errors: [],
      warnings: [],
    });
    expect((await check(PERIOD)).errors).toEqual([]);
    expect(
      (await check(payload({ type: "period", start: START, end: null })))
        .errors,
    ).toEqual([]);
  });

  it("refuses a point the caller can already see, naming it", async () => {
    const result = await check(
      POINT,
      archivist({ [`${START}·${TIME_KIND}`]: "1000006386" }),
    );

    expect(result.errors).toEqual([
      `There's already a point at this time: ${START}·${TIME_KIND} (1000006386).`,
    ]);
  });

  it("needs a point's time", async () => {
    expect((await check(payload({ type: "point", at: null }))).errors).toEqual([
      "Give the point's time.",
    ]);
    expect((await check(payload({ type: "point", at: 1.5 }))).errors).toEqual([
      "The point's time is not a time.",
    ]);
  });

  it("checks a period's times as Individual Occurrence does", async () => {
    expect(
      (await check(payload({ type: "period", start: null, end: END }))).errors,
    ).toEqual(["Give the period's start time."]);
    expect(
      (await check(payload({ type: "period", start: END, end: START }))).errors,
    ).toEqual(["The period's end time must come after its start time."]);
  });

  it("says when the time-in-ms kind isn't visible", async () => {
    const result = await check(POINT, archivist({}, {}, null));

    expect(result.errors).toEqual([
      'No kind "time in milliseconds" under representation of time is visible, so no point in time can be made.',
    ]);
  });

  it("refuses a model without the payload tag", async () => {
    expect(
      await writer().checkModel(
        { temporalType: "point" },
        { visibleCollections: SCOPE },
      ),
    ).toEqual({
      valid: false,
      errors: [
        "A point or period in time is written from the Create Temporal Entity form's payload (modelType temporal-entity)",
      ],
      warnings: [],
    });
  });
});

describe("temporal entity routing (#1126)", () => {
  it("is routed by its tag, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(PERIOD)).toBe(
      ModelType.TEMPORAL_ENTITY,
    );
    expect(new TypeDetector().detectModelType(POINT)).toBe(
      ModelType.TEMPORAL_ENTITY,
    );
    expect(writer().canHandle(ModelType.TEMPORAL_ENTITY)).toBe(true);
    expect(checkModellingPayload(PERIOD)).toEqual({ status: "valid" });
    expect(checkModellingPayload({ ...PERIOD, name: "Bedtime" })).toMatchObject(
      { status: "invalid" },
    );
  });

  it("passes the gateway's structure check without a name", () => {
    expect(
      new ModelValidator(new TypeDetector()).validateModel(PERIOD),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
    expect(
      new ModelValidationService(new ModelTypeDetectorService()).validateModel(
        POINT,
      ),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
  });

  it("no longer detects the old form's models", () => {
    for (const model of [
      { temporalType: "point", name: "Bedtime" },
      { type: "period-in-time", name: "Bedtime" },
    ]) {
      expect(() =>
        new ModelTypeDetectorService().detectModelType(model),
      ).toThrow("Unable to detect model type");
      expect(() => new TypeDetector().detectModelType(model)).toThrow(
        "Unable to detect model type",
      );
    }
  });
});
