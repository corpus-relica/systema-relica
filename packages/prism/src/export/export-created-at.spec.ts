import { ExportService } from "./export.service";

/**
 * #1451: the export's "Created At" column is when Relica recorded the fact
 * (created_at, Gellish column 22), never its start of validity
 * (effective_from), on both ways the export reads facts.
 */
describe("Export rows — created_at (#1451)", () => {
  const row = {
    fact_uid: "2000000001",
    lh_object_uid: "1001",
    lh_object_name: "thing",
    rel_type_uid: "1146",
    rel_type_name: "is a specialization of",
    rh_object_uid: "730044",
    rh_object_name: "physical object",
    effective_from: "1994-01-01",
    created_at: "2026-11-29T22:00:00.000Z",
    author: "benson",
    collection_uid: "500",
    collection_name: "benson's Facts",
  };
  const undated = { ...row, fact_uid: "2000000002", created_at: undefined };

  let executeQuery: jest.Mock;
  let exportService: ExportService;

  const fetch = (criteria: Record<string, any>) =>
    (exportService as any).fetchFactsForExport({
      format: "csv",
      collections: ["500"],
      ...criteria,
    });

  beforeEach(() => {
    executeQuery = jest.fn().mockResolvedValue({ facts: [row, undated] });
    exportService = new ExportService(
      { executeQuery } as any,
      {} as any,
      {
        validateGelQuery: jest.fn().mockResolvedValue({ isValid: true }),
      } as any,
    );
  });

  it("reads created_at, not effective_from, on the GEL path", async () => {
    const facts = await fetch({ customGelQuery: "1001 > 1146 > ?" });

    expect(executeQuery).toHaveBeenCalledWith(
      "1001 > 1146 > ?",
      ["500"],
      expect.anything(),
    );
    expect(facts.map((f: any) => f.created_at)).toEqual([
      "2026-11-29T22:00:00.000Z",
      "",
    ]);
  });

  it("reads created_at, not effective_from, on the plain path", async () => {
    const facts = await fetch({});

    expect(executeQuery).toHaveBeenCalledWith("", ["500"], expect.anything());
    expect(facts.map((f: any) => f.created_at)).toEqual([
      "2026-11-29T22:00:00.000Z",
      "",
    ]);
  });

  it("keeps UIDs as text and leaves a missing UID blank and a missing collection null, never 0 (#34)", async () => {
    executeQuery.mockResolvedValue({
      facts: [
        row,
        {
          ...row,
          fact_uid: undefined,
          lh_object_uid: "#34E-1",
          collection_uid: null,
        },
      ],
    });
    const facts = await fetch({});

    expect(facts[0]).toMatchObject({
      fact_uid: "2000000001",
      lh_object_uid: "1001",
      rel_type_uid: "1146",
      rh_object_uid: "730044",
      collection_uid: "500",
    });
    expect(facts[1]).toMatchObject({
      fact_uid: "",
      lh_object_uid: "#34E-1",
      collection_uid: null,
    });
  });
});
