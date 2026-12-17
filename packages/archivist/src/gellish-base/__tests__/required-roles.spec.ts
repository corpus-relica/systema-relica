import { GellishBaseService } from "../gellish-base.service";
import { Uid } from "@relica/types";

/**
 * Required roles on the Gellish 2020 library (#16): a relation names role 1
 * with 5944 and role 2 with 5945, `relation > 59xx > role`, each resolved
 * from the nearest level of the relation's chain that declares it. 2012's
 * 4731/4733 are other relations in 2020 and are not read.
 */
describe("required roles (#16)", () => {
  const ROLE_FACTS = [
    // relation 2850 itself, as in the 2020 library (facts 1027927/8)
    ["1027927", "2850", "5944", "5954", "first role in a relation"],
    ["1027928", "2850", "5945", "5955", "second role in a relation"],
    // 1190 "assembly relation" declares role 2 only
    ["9001", "1190", "5945", "4744", "whole"],
    // a stale 2012-style row: must never be read
    ["9002", "1190", "4731", "4743", "part"],
  ].map(([fact_uid, lh, rel, rh, rhName]) => ({
    fact_uid,
    lh_object_uid: lh,
    rel_type_uid: rel,
    rh_object_uid: rh,
    rh_object_name: rhName,
  }));

  // Each relation's specialization hierarchy, nearest first (its 1146 facts).
  const HIERARCHY: Record<Uid, Uid[]> = {
    "1190": ["1190", "2850"],
    "2850": ["2850"],
  };
  // Each role's cached lineage, the role itself first.
  const LINEAGES: Record<Uid, Uid[]> = {
    "4744": ["4744", "4824", "160170", "730000"],
    "5954": ["5954", "160170", "730000"],
  };

  let service: GellishBaseService;

  beforeEach(() => {
    const execQuery = jest.fn(async (sql: string, params: any[]) => {
      if (sql.includes("rh_object_uid = $1")) {
        const [level, ...rels] = params;
        return ROLE_FACTS.filter(
          (f) => f.rh_object_uid === level && rels.includes(f.rel_type_uid),
        );
      }
      const [lh, rel] = params;
      return ROLE_FACTS.filter(
        (f) => f.lh_object_uid === lh && f.rel_type_uid === rel,
      );
    });
    const cacheService = {
      lineageOf: jest.fn(async (uid: Uid) => LINEAGES[uid] ?? []),
    };
    service = new GellishBaseService({ execQuery } as any, cacheService as any);
    (service as any)._getSpecializationHierarchyInternal = jest.fn(
      async (uid: Uid) => ({
        facts: (HIERARCHY[uid] ?? []).map((lh) => ({ lh_object_uid: lh })),
        entities: [],
      }),
    );
  });

  it("2850's own roles are 5954 and 5955", async () => {
    expect((await service.getRequiredRole1("2850"))?.rh_object_uid).toBe(
      "5954",
    );
    expect((await service.getRequiredRole2("2850"))?.rh_object_uid).toBe(
      "5955",
    );
  });

  it("each role from the nearest level that declares it, never from 4731", async () => {
    const { role1Fact, role2Fact } =
      await service.getEffectiveRequiredRoleFacts("1190");
    expect(role1Fact.fact_uid).toBe("1027927"); // climbed to 2850
    expect(role2Fact.fact_uid).toBe("9001"); // its own
    expect(await service.getRequiredRoles("1190")).toEqual({
      role1: {
        uid: "5954",
        name: "first role in a relation",
        definedOn: "2850",
      },
      role2: { uid: "4744", name: "whole", definedOn: "1190" },
    });
  });

  it("a relation whose chain declares no role answers null", async () => {
    expect(await service.getRequiredRole1("1990")).toBeNull();
    expect(await service.getRequiredRole2("1990")).toBeNull();
  });

  it("requiring relations: the nearest level of the role's lineage named by 5944/5945", async () => {
    const rows = await service.getRequiringRelations("4744");
    expect(rows.map((r: any) => r.fact_uid)).toEqual(["9001"]);
    expect(
      (await service.getRequiringRelations("5954")).map((r: any) => r.fact_uid),
    ).toEqual(["1027927"]);
  });
});
