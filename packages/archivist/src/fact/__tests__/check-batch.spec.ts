import { FactService } from "../fact.service";
import { storedFactsQuery } from "../duplicates";
import { seenDefinitionsQuery } from "../visibility-access";
import { Uid } from "@relica/types";

const SEEN = ["1146", "1190", "730044", "2001", "2002"];

describe("FactService.checkBatch", () => {
  const names: Record<Uid, string> = {
    730044: "physical object",
    1146: "is a specialization of",
  };

  let validate: jest.Mock;
  let service: FactService;

  const draft = () => ({
    lh_object_uid: "1",
    lh_object_name: "teapot",
    rel_type_uid: "1146",
    rh_object_uid: "730044",
    collection_uid: "500",
  });

  beforeEach(() => {
    validate = jest.fn().mockResolvedValue({ isValid: true });
    service = new FactService(
      { execQuery: jest.fn(async () => []) } as any,
      {
        getNames: jest.fn(async (uid: Uid) => (names[uid] ? [names[uid]] : [])),
      } as any,
      { allDescendantsOf: jest.fn(async () => []) } as any,
      {} as any,
      {} as any,
      { simpleValidateBinaryFact: validate } as any,
      {} as any,
    );
  });

  it("fills in missing names from UIDs before validating", async () => {
    const facts = [draft()];
    await expect(service.checkBatch(facts, null)).resolves.toEqual({
      valid: true,
      validationErrors: [],
    });
    expect(validate.mock.calls[0][0]).toMatchObject({
      lh_object_name: "teapot",
      rel_type_name: "is a specialization of",
      rh_object_name: "physical object",
    });
    expect(facts[0]).toHaveProperty("rh_object_name", "physical object");
  });

  it("reports each failing fact by its index", async () => {
    validate.mockResolvedValueOnce({ isValid: true }).mockResolvedValueOnce({
      isValid: false,
      field: "rh",
      expected: "physical object",
      actual: "pot",
      message: "name mismatch",
    });

    const result = await service.checkBatch([draft(), draft()], null);

    expect(result).toEqual({
      valid: false,
      message: "Batch validation failed: 1 of 2 facts failed validation",
      validationErrors: [
        expect.objectContaining({
          index: 1,
          lh_object_uid: "1",
          rel_type_uid: "1146",
          field: "rh",
          expected: "physical object",
          actual: "pot",
          message: "name mismatch",
        }),
      ],
    });
  });

  it("makes a fact that throws that fact's error, not the batch's (#1265)", async () => {
    validate
      .mockRejectedValueOnce(new Error("no required role"))
      .mockResolvedValueOnce({ isValid: true });

    const result = await service.checkBatch([draft(), draft()], null);

    expect(result.valid).toBe(false);
    expect(result.validationErrors).toEqual([
      expect.objectContaining({
        index: 0,
        field: "general",
        message: "Validation error: no required role",
      }),
    ]);
  });

  it("refuses a fact that names an unavailable thing for that alone, by its own index", async () => {
    (service as any).graphService = {
      execQuery: jest.fn(async (sql: string) =>
        sql === seenDefinitionsQuery ? SEEN.map((uid) => ({ uid })) : [],
      ),
    };
    validate.mockResolvedValue({ isValid: false, message: "name mismatch" });

    const hidden = { ...draft(), rh_object_uid: "1000000009", uom_uid: "77" };
    const result = await service.checkBatch([hidden, draft()], ["500"]);

    expect(result.message).toBe(
      "Batch validation failed: 2 of 2 facts failed validation",
    );
    expect(
      [...result.validationErrors]
        .sort((a, b) => a.index - b.index)
        .map(({ index, field, message, expected }) => ({
          index,
          field,
          message,
          expected,
        })),
    ).toEqual([
      { index: 0, field: "rh", message: "1000000009 is unavailable" },
      { index: 1, field: undefined, message: "name mismatch" },
    ]);
    expect(validate).toHaveBeenCalledTimes(1);
    expect(hidden).not.toHaveProperty("rh_object_name");
  });

  describe("duplicates (#810)", () => {
    const stored = (lh: Uid, rh: Uid) => ({
      lh_object_uid: lh,
      lh_object_name: "Marc's living room",
      rel_type_uid: "1190",
      rel_type_name: "is a part of",
      rh_object_uid: rh,
      rh_object_name: "Apt 302",
    });

    it("isn't looked for without the caller's collections", async () => {
      const result = await service.checkBatch([draft(), draft()], null);
      expect(result).toEqual({ valid: true, validationErrors: [] });
    });

    it("reports a fact given twice, and one that exists where the caller can see it", async () => {
      const execQuery = jest.fn(async (sql: string) =>
        sql === seenDefinitionsQuery
          ? SEEN.map((uid) => ({ uid }))
          : sql !== storedFactsQuery
            ? []
            : [
                {
                  idx: 1,
                  fact_uid: "2000000254",
                  lh_object_uid: "2001",
                  rh_object_uid: "2002",
                  lh_object_name: "Marc's living room",
                  rel_type_name: "is a part of",
                  rh_object_name: "Apt 302",
                },
              ],
      );
      (service as any).graphService = { execQuery };

      const result = await service.checkBatch(
        [stored("2001", "2002"), draft(), draft()],
        ["500"],
        ["500", "600"],
      );

      expect(result).toEqual({
        valid: false,
        message: "Batch validation failed: 2 of 3 facts failed validation",
        validationErrors: [
          expect.objectContaining({
            index: 0,
            field: "general",
            message:
              "Marc's living room is a part of Apt 302 already exists (fact 2000000254)",
          }),
          expect.objectContaining({
            index: 2,
            field: "general",
            message:
              "teapot is a specialization of physical object is given twice (also fact 2 of this batch)",
          }),
        ],
      });
      const [, params] = (
        execQuery.mock.calls as unknown as [string, unknown[]][]
      ).find(([sql]) => sql === storedFactsQuery)!;
      expect(params[0]).toEqual(["2001"]);
      expect(params[5]).toEqual(["500", "600"]);
    });
  });
});
