import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf } from "@relica/types";

import { DateWriter, dayDate } from "../date.writer";
import { ModelTypeDetectorService } from "../../../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../../../orchestration/definition/validation/type.detector";
import { ModelValidator } from "../../../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../../../validation/model-validation.service";
import { ModelType } from "../../../../../types/fact-generation.types";

// #1125: Create Date writes one date, `YYYYMMDD > 1225 > 550571`, named
// MM/DD/YYYY with both definition columns empty, and refuses a date the
// caller can already see.

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const SCOPE = [COLLECTION.uid];

const payload = (date: string): PayloadOf<"date"> => ({
  modelType: "date",
  date,
  meta: { collection: COLLECTION },
});
const OCT_1 = payload("2026-10-01");

/** Archivist with these visible classification facts. */
const archivist = (facts: any[] = []) => ({
  getDefinitiveFacts: jest.fn(async () => facts),
});
const writer = (a: any = archivist()) => new DateWriter(a);
const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: SCOPE,
};
const check = (p: unknown, a: any = archivist()) =>
  writer(a).checkModel(p, { visibleCollections: SCOPE });

describe("date writer (#1125)", () => {
  it("writes the date's one fact", async () => {
    expect(await writer().generateFacts(OCT_1, options)).toEqual([
      {
        lh_object_uid: "20261001",
        lh_object_name: "10/01/2026",
        rel_type_uid: "1225",
        rel_type_name: "is classified as a",
        rh_object_uid: "550571",
        rh_object_name: "date",
        partial_definition: "",
        full_definition: "",
        collection_uid: COLLECTION.uid,
        collection_name: COLLECTION.name,
      },
    ]);
  });

  it("writes nothing without a real date", async () => {
    for (const date of ["", "2026-02-30", "10/01/2026", "2026-1-1"]) {
      expect(await writer().generateFacts(payload(date), options)).toEqual([]);
    }
  });

  it("refuses an untagged model", async () => {
    await expect(
      writer().generateFacts({ dateValue: "2026-10-01" } as any, options),
    ).rejects.toThrow("Create Date form's payload");
  });
});

describe("dayDate (#1125)", () => {
  it("turns YYYY-MM-DD into the date's UID and MM/DD/YYYY name", () => {
    expect(dayDate("2026-10-01")).toEqual({
      uid: "20261001",
      name: "10/01/2026",
    });
    expect(dayDate(" 1500-01-01 ")).toEqual({
      uid: "15000101",
      name: "01/01/1500",
    });
    expect(dayDate("2028-02-29")).toEqual({
      uid: "20280229",
      name: "02/29/2028",
    });
  });

  it("is null for anything that isn't a real date", () => {
    for (const text of ["", "2026-02-29", "2026-13-01", "2026-10-1", "x"]) {
      expect(dayDate(text)).toBeNull();
    }
  });
});

describe("date checks (#1125)", () => {
  it("accepts a new date, looking it up in the caller's collections", async () => {
    const a = archivist();
    expect(await check(OCT_1, a)).toEqual({
      valid: true,
      errors: [],
      warnings: [],
    });
    expect(a.getDefinitiveFacts).toHaveBeenCalledWith("20261001", SCOPE);
  });

  it("refuses a date the caller can already see, naming it as stored", async () => {
    const result = await check(
      payload("1978-05-14"),
      archivist([
        {
          lh_object_uid: "19780514",
          lh_object_name: "05/14/78",
          rel_type_uid: "1225",
          rh_object_uid: "550571",
          rh_object_name: "date",
        },
      ]),
    );

    expect(result.errors).toEqual([
      "05/14/78 (19780514) already exists, as a date.",
    ]);
  });

  it("refuses a library day too, with its kind", async () => {
    const result = await check(
      payload("1997-12-13"),
      archivist([
        {
          lh_object_uid: "19971213",
          lh_object_name: "13/12/97",
          rel_type_uid: "1225",
          rh_object_uid: "553136",
          rh_object_name: "day in time",
        },
      ]),
    );

    expect(result.errors).toEqual([
      "13/12/97 (19971213) already exists, as a day in time.",
    ]);
  });

  it("needs a real date in the years 1500 to 2999", async () => {
    expect((await check(payload(""))).errors).toEqual(["Give the date."]);
    expect((await check(payload("2026-02-30"))).errors).toEqual([
      "There is no date 2026-02-30.",
    ]);
    expect((await check(payload("1499-12-31"))).errors).toEqual([
      "A date's year is from 1500 to 2999.",
    ]);
    expect((await check(payload("3000-01-01"))).errors).toEqual([
      "A date's year is from 1500 to 2999.",
    ]);
  });

  it("reports an Archivist error rather than taking it for 'not there'", async () => {
    const a = {
      getDefinitiveFacts: jest.fn(async () => {
        throw new Error("Archivist is down");
      }),
    };

    expect((await check(OCT_1, a)).errors).toEqual(["Archivist is down"]);
  });

  it("refuses a model without the payload tag", async () => {
    expect(await check({ dateValue: "2026-10-01" })).toEqual({
      valid: false,
      errors: [
        "A date is written from the Create Date form's payload (modelType date)",
      ],
      warnings: [],
    });
  });
});

describe("date routing (#1125)", () => {
  it("is routed by its tag, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(OCT_1)).toBe(
      ModelType.DATE,
    );
    expect(new TypeDetector().detectModelType(OCT_1)).toBe(ModelType.DATE);
    expect(writer().canHandle(ModelType.DATE)).toBe(true);
    expect(checkModellingPayload(OCT_1)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({ modelType: "date", dateValue: "2026-10-01" }),
    ).toMatchObject({ status: "invalid" });
  });

  it("passes the gateway's structure check without a name", () => {
    expect(
      new ModelValidator(new TypeDetector()).validateModel(OCT_1),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
    expect(
      new ModelValidationService(new ModelTypeDetectorService()).validateModel(
        OCT_1,
      ),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
  });
});
