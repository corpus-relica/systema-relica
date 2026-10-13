import { Pool } from "pg";
import {
  METHOD_KIND_UID,
  INSTANCE_METHOD_WIRING_REL_UID,
  STATIC_METHOD_WIRING_REL_UID,
} from "../method-definition.constants";
import { e2ePool } from "../../../test/e2e/harness";

/**
 * E2E verification that method definitions are populated in the knowledge graph.
 *
 * Resolves the "Relica method definition" kind UID dynamically from the graph.
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048);
 * requires methods seeded in the graph the template was built from.
 */
describe("Seed method definitions — E2E verification", () => {
  let pgPool: Pool;
  let servicesReady = false;
  let methodDefKindUid: number;

  beforeAll(async () => {
    pgPool = e2ePool();

    try {
      await pgPool.query("SELECT 1");
    } catch (err) {
      console.warn(
        "Skipping E2E: PostgreSQL unavailable.",
        (err as Error).message,
      );
      return;
    }

    const kindResult = await pgPool.query(
      `SELECT lh_object_uid FROM facts
       WHERE rel_type_uid = 1146
         AND rh_object_uid = $1
         AND lh_object_name = 'Relica method definition'
       LIMIT 1`,
      [METHOD_KIND_UID],
    );
    if (kindResult.rows.length === 0) {
      console.warn(
        "Skipping E2E: Relica method definition kind not found in graph",
      );
      return;
    }
    methodDefKindUid = Number(kindResult.rows[0].lh_object_uid);
    servicesReady = true;
  }, 15000);

  afterAll(async () => {
    if (pgPool) {
      try {
        await pgPool.end();
      } catch {
        /* ignore */
      }
    }
  });

  it("has at least 70 unique method entities classified as Relica method definition", async () => {
    if (!servicesReady) return;

    const result = await pgPool.query(
      `SELECT DISTINCT lh_object_name
       FROM facts
       WHERE rel_type_uid = 1225
         AND rh_object_uid = $1`,
      [methodDefKindUid],
    );

    expect(result.rows.length).toBeGreaterThanOrEqual(70);
  });

  it("addQualifiedAspect method entity exists with valid full_definition", async () => {
    if (!servicesReady) return;

    const result = await pgPool.query(
      `SELECT lh_object_uid, full_definition
       FROM facts
       WHERE rel_type_uid = 1225
         AND rh_object_uid = $1
         AND lh_object_name = 'addQualifiedAspect'`,
      [methodDefKindUid],
    );

    expect(result.rows.length).toBe(1);

    const fd = JSON.parse(result.rows[0].full_definition);
    expect(fd).toHaveProperty("params");
    expect(fd).toHaveProperty("dsl");
    expect(fd).toHaveProperty("returns");
    expect(Array.isArray(fd.params)).toBe(true);
    expect(typeof fd.dsl).toBe("string");
    expect(fd.dsl.length).toBeGreaterThan(0);
  });

  it("addQualifiedAspect has 2069 wiring to both Physical Object and State", async () => {
    if (!servicesReady) return;

    const entityResult = await pgPool.query(
      `SELECT lh_object_uid
       FROM facts
       WHERE rel_type_uid = 1225
         AND rh_object_uid = $1
         AND lh_object_name = 'addQualifiedAspect'`,
      [methodDefKindUid],
    );

    if (entityResult.rows.length === 0) return;

    const methodUid = Number(entityResult.rows[0].lh_object_uid);

    const wiringResult = await pgPool.query(
      `SELECT lh_object_uid
       FROM facts
       WHERE rel_type_uid = $1
         AND rh_object_uid = $2`,
      [INSTANCE_METHOD_WIRING_REL_UID, methodUid],
    );

    const wiredKinds = wiringResult.rows.map((r) => Number(r.lh_object_uid));
    expect(wiredKinds).toContain(730044); // Physical Object
    expect(wiredKinds).toContain(790123); // State
  });

  it("createKind has 5 kind-side (1727) wiring facts, one per quintessential type (#1304)", async () => {
    if (!servicesReady) return;

    const entityResult = await pgPool.query(
      `SELECT lh_object_uid
       FROM facts
       WHERE rel_type_uid = 1225
         AND rh_object_uid = $1
         AND lh_object_name = 'createKind'`,
      [methodDefKindUid],
    );

    if (entityResult.rows.length === 0) return;

    const methodUid = Number(entityResult.rows[0].lh_object_uid);

    const wiringResult = await pgPool.query(
      `SELECT lh_object_uid
       FROM facts
       WHERE rel_type_uid = $1
         AND rh_object_uid = $2`,
      [STATIC_METHOD_WIRING_REL_UID, methodUid],
    );

    const wiredKinds = wiringResult.rows.map((r) => Number(r.lh_object_uid));
    expect(wiredKinds).toContain(730044); // Physical Object
    expect(wiredKinds).toContain(790229); // Aspect
    expect(wiredKinds).toContain(193671); // Occurrence
    expect(wiredKinds).toContain(160170); // Role
    expect(wiredKinds).toContain(2850); // Relation
    expect(wiredKinds.length).toBe(5);
  });

  it("create method has 3 kind-side (1727) wiring facts: Physical Object, Occurrence, Anything (#1304)", async () => {
    if (!servicesReady) return;

    const entityResult = await pgPool.query(
      `SELECT lh_object_uid
       FROM facts
       WHERE rel_type_uid = 1225
         AND rh_object_uid = $1
         AND lh_object_name = 'create'`,
      [methodDefKindUid],
    );

    if (entityResult.rows.length === 0) return;

    const methodUid = Number(entityResult.rows[0].lh_object_uid);

    const wiringResult = await pgPool.query(
      `SELECT lh_object_uid
       FROM facts
       WHERE rel_type_uid = $1
         AND rh_object_uid = $2`,
      [STATIC_METHOD_WIRING_REL_UID, methodUid],
    );

    const wiredKinds = wiringResult.rows.map((r) => Number(r.lh_object_uid));
    expect(wiredKinds).toContain(730044); // Physical Object
    expect(wiredKinds).toContain(193671); // Occurrence
    expect(wiredKinds).toContain(730000); // Anything
    expect(wiredKinds.length).toBe(3);
  });

  it("enterState method entity has valid DSL in full_definition", async () => {
    if (!servicesReady) return;

    const result = await pgPool.query(
      `SELECT full_definition
       FROM facts
       WHERE rel_type_uid = 1225
         AND rh_object_uid = $1
         AND lh_object_name = 'enterState'`,
      [methodDefKindUid],
    );

    expect(result.rows.length).toBe(1);

    const fd = JSON.parse(result.rows[0].full_definition);
    expect(fd).toHaveProperty("params");
    expect(fd).toHaveProperty("dsl");
    expect(typeof fd.dsl).toBe("string");
    expect(fd.dsl.length).toBeGreaterThan(0);
    expect(fd.params.length).toBeGreaterThanOrEqual(1);
  });

  it("subjectTo method has involvementRelUid param, not roleUid (#812)", async () => {
    if (!servicesReady) return;

    const result = await pgPool.query(
      `SELECT full_definition
       FROM facts
       WHERE rel_type_uid = 1225
         AND rh_object_uid = $1
         AND lh_object_name = 'subjectTo'`,
      [methodDefKindUid],
    );

    expect(result.rows.length).toBe(1);

    const fd = JSON.parse(result.rows[0].full_definition);
    const paramNames = fd.params.map((p: { name: string }) => p.name);
    expect(paramNames).toContain("involvementRelUid");
    expect(paramNames).not.toContain("roleUid");

    // The param is an involvement relation kind, not a role — no "role" language
    const involvementParam = fd.params.find(
      (p: { name: string }) => p.name === "involvementRelUid",
    );
    expect(involvementParam.description).not.toMatch(/role/i);

    // DSL uses the renamed variable
    expect(fd.dsl).toContain("$involvementRelUid");
    expect(fd.dsl).not.toContain("$roleUid");
  });

  // --- burger-world domain (#818, re-modeled #821) ---
  // Soft-skips when the live DB predates the burger-world seed (no standalone
  // reseed exists; delivery is via reseed or surgical patch).

  const BURGER_METHODS = ["cook", "assembleBurger", "serve", "eat"];

  const burgerWorldSeeded = async (): Promise<boolean> => {
    const probe = await pgPool.query(
      `SELECT 1 FROM facts
       WHERE rel_type_uid = 1225
         AND rh_object_uid = $1
         AND lh_object_name = 'cook'
       LIMIT 1`,
      [methodDefKindUid],
    );
    if (probe.rows.length === 0) {
      console.warn(
        "Skipping burger-world assertion: domain not present in live DB (#818)",
      );
      return false;
    }
    return true;
  };

  it("burger-world: all 4 domain methods exist with valid full_definition", async () => {
    if (!servicesReady) return;
    if (!(await burgerWorldSeeded())) return;

    for (const name of BURGER_METHODS) {
      const result = await pgPool.query(
        `SELECT full_definition
         FROM facts
         WHERE rel_type_uid = 1225
           AND rh_object_uid = $1
           AND lh_object_name = $2`,
        [methodDefKindUid, name],
      );
      expect(result.rows.length).toBe(1);

      const fd = JSON.parse(result.rows[0].full_definition);
      expect(fd).toHaveProperty("params");
      expect(fd).toHaveProperty("returns");
      expect(typeof fd.dsl).toBe("string");
      expect(fd.dsl.length).toBeGreaterThan(0);
      // domain methods, not system methods (#783)
      expect(fd.system).toBeUndefined();
      // re-model (#821): every method takes a personUid (the role player), and the
      // old role-as-physical-object params chefUid/dinerUid are gone.
      const paramNames = fd.params.map((p: { name: string }) => p.name);
      expect(paramNames).toContain("personUid");
      expect(paramNames).not.toContain("chefUid");
      expect(paramNames).not.toContain("dinerUid");
    }
  });

  it("burger-world: methods are wired to their domain kinds via 2069", async () => {
    if (!servicesReady) return;
    if (!(await burgerWorldSeeded())) return;

    const kindUidByName = async (name: string): Promise<number> => {
      const result = await pgPool.query(
        `SELECT lh_object_uid FROM facts
         WHERE rel_type_uid = 1146 AND lh_object_name = $1`,
        [name],
      );
      expect(result.rows.length).toBe(1);
      return Number(result.rows[0].lh_object_uid);
    };

    const burgerPattyUid = await kindUidByName("burger patty");
    const cheeseburgerUid = await kindUidByName("cheeseburger");

    const wiredKindFor = async (methodName: string): Promise<number[]> => {
      const entityResult = await pgPool.query(
        `SELECT lh_object_uid FROM facts
         WHERE rel_type_uid = 1225
           AND rh_object_uid = $1
           AND lh_object_name = $2`,
        [methodDefKindUid, methodName],
      );
      const methodUid = Number(entityResult.rows[0].lh_object_uid);
      const wiringResult = await pgPool.query(
        `SELECT lh_object_uid FROM facts
         WHERE rel_type_uid = $1 AND rh_object_uid = $2`,
        [INSTANCE_METHOD_WIRING_REL_UID, methodUid],
      );
      return wiringResult.rows.map((r) => Number(r.lh_object_uid));
    };

    expect(await wiredKindFor("cook")).toEqual([burgerPattyUid]);
    expect(await wiredKindFor("assembleBurger")).toEqual([cheeseburgerUid]);
    expect(await wiredKindFor("serve")).toEqual([cheeseburgerUid]);
    expect(await wiredKindFor("eat")).toEqual([cheeseburgerUid]);
  });

  it("burger-world: eat DSL transitions to the eaten state via an eating occurrence", async () => {
    if (!servicesReady) return;
    if (!(await burgerWorldSeeded())) return;

    const result = await pgPool.query(
      `SELECT full_definition FROM facts
       WHERE rel_type_uid = 1225
         AND rh_object_uid = $1
         AND lh_object_name = 'eat'`,
      [methodDefKindUid],
    );

    const fd = JSON.parse(result.rows[0].full_definition);
    // re-model (#821): eat is now a plain transitionTo(eaten), not the old
    // find-terminal-state-and-end-it GEL-negation trick.
    expect(fd.dsl).toContain("transitionTo");
    expect(fd.dsl).toContain("addInvolvement");
    expect(fd.dsl).not.toContain("!?1 > 1199 > ?");
  });
});
