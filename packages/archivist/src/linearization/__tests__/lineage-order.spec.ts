import { LinearizationService, LineageC3Error } from "../linearization.service";
import { Uid } from "@relica/types";

const ROOT = "730000";
const PO = "730044";

const fact = (lh: Uid, rh: Uid, factUid: number) => ({
  fact_uid: String(factUid),
  lh_object_uid: lh,
  rh_object_uid: rh,
  rel_type_uid: "1146",
});

const serviceOver = (rows: ReturnType<typeof fact>[]) =>
  new LinearizationService(
    { execQuery: jest.fn().mockResolvedValue(rows) } as any,
    null as any,
  );

/** Two same-depth parents whose own parents are stated in opposite orders. */
const CONFLICT = [
  fact(PO, ROOT, 1),
  fact("10", PO, 2),
  fact("11", "10", 3),
  fact("12", "10", 4),
  fact("20", "11", 10),
  fact("20", "12", 20),
  fact("21", "12", 5),
  fact("21", "11", 15),
  fact("30", "20", 30),
  fact("30", "21", 31),
];

describe("LinearizationService lineage order (#46)", () => {
  it("orders a kind with C3 when C3 has an answer", async () => {
    const service = serviceOver([
      fact("1", ROOT, 1),
      fact("2", ROOT, 2),
      fact("3", "1", 3),
      fact("3", "2", 4),
    ]);
    await expect(
      service.lineageWithOrder("3", null, { strict: true }),
    ).resolves.toEqual({ lineage: ["3", "1", "2", ROOT], order: "c3" });
  });

  it("gives a kind C3 can't order the fallback lineage", async () => {
    const service = serviceOver(CONFLICT);
    await expect(
      service.lineageWithOrder("30", null, { strict: true }),
    ).resolves.toEqual({
      lineage: ["30", "20", "21", "11", "12", "10", PO, ROOT],
      order: "fallback",
    });
    await expect(
      service.calculateLineage("30", null, { strict: true }),
    ).resolves.toEqual(["30", "20", "21", "11", "12", "10", PO, ROOT]);
  });

  it("still refuses a kind whose hierarchy has a cycle", async () => {
    const service = serviceOver([
      fact("1", ROOT, 1),
      fact("2", "3", 2),
      fact("3", "2", 3),
      fact("4", "2", 4),
    ]);
    await expect(
      service.calculateLineage("4", null, { strict: true }),
    ).rejects.toBeInstanceOf(LineageC3Error);
  });

  it("answers nothing for a kind with no hierarchy, or an empty scope", async () => {
    await expect(serviceOver([]).lineageWithOrder("9")).resolves.toEqual({
      lineage: [],
      order: "c3",
    });
    await expect(
      serviceOver(CONFLICT).calculateLineage("30", []),
    ).resolves.toEqual([]);
  });
});
