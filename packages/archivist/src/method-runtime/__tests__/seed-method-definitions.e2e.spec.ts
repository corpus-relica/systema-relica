import { Pool } from 'pg';
import {
  METHOD_KIND_UID,
  INSTANCE_METHOD_WIRING_REL_UID,
} from '../method-definition.constants';

/**
 * E2E verification that method definitions are populated in the knowledge graph.
 *
 * Resolves the "Relica method definition" kind UID dynamically from the graph.
 *
 * Requires:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Methods seeded in graph
 */
describe('Seed method definitions — E2E verification', () => {
  let pgPool: Pool;
  let servicesReady = false;
  let methodDefKindUid: number;

  beforeAll(async () => {
    pgPool = new Pool({
      host: 'localhost',
      port: 5432,
      user: 'postgres',
      password: 'password',
      database: 'postgres',
    });

    try {
      await pgPool.query('SELECT 1');
    } catch (err) {
      console.warn('Skipping E2E: PostgreSQL unavailable.', (err as Error).message);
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
      console.warn('Skipping E2E: Relica method definition kind not found in graph');
      return;
    }
    methodDefKindUid = Number(kindResult.rows[0].lh_object_uid);
    servicesReady = true;
  }, 15000);

  afterAll(async () => {
    if (pgPool) {
      try { await pgPool.end(); } catch { /* ignore */ }
    }
  });

  it('has at least 70 unique method entities classified as Relica method definition', async () => {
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

  it('addQualifiedAspect method entity exists with valid full_definition', async () => {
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
    expect(fd).toHaveProperty('params');
    expect(fd).toHaveProperty('dsl');
    expect(fd).toHaveProperty('returns');
    expect(Array.isArray(fd.params)).toBe(true);
    expect(typeof fd.dsl).toBe('string');
    expect(fd.dsl.length).toBeGreaterThan(0);
  });

  it('addQualifiedAspect has 2069 wiring to both Physical Object and State', async () => {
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

  it('createKind has 5 wiring facts (one per quintessential type)', async () => {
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
      [INSTANCE_METHOD_WIRING_REL_UID, methodUid],
    );

    const wiredKinds = wiringResult.rows.map((r) => Number(r.lh_object_uid));
    expect(wiredKinds).toContain(730044); // Physical Object
    expect(wiredKinds).toContain(790229); // Aspect
    expect(wiredKinds).toContain(193671); // Occurrence
    expect(wiredKinds).toContain(160170); // Role
    expect(wiredKinds).toContain(2850);   // Relation
    expect(wiredKinds.length).toBe(5);
  });

  it('create method has 3 wiring facts (Physical Object, Occurrence, Anything)', async () => {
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
      [INSTANCE_METHOD_WIRING_REL_UID, methodUid],
    );

    const wiredKinds = wiringResult.rows.map((r) => Number(r.lh_object_uid));
    expect(wiredKinds).toContain(730044); // Physical Object
    expect(wiredKinds).toContain(193671); // Occurrence
    expect(wiredKinds).toContain(730000); // Anything
    expect(wiredKinds.length).toBe(3);
  });

  it('enterState method entity has valid DSL in full_definition', async () => {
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
    expect(fd).toHaveProperty('params');
    expect(fd).toHaveProperty('dsl');
    expect(typeof fd.dsl).toBe('string');
    expect(fd.dsl.length).toBeGreaterThan(0);
    expect(fd.params.length).toBeGreaterThanOrEqual(1);
  });

  it('subjectTo method has involvementRelUid param, not roleUid (#812)', async () => {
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
    expect(paramNames).toContain('involvementRelUid');
    expect(paramNames).not.toContain('roleUid');

    // The param is an involvement relation kind, not a role — no "role" language
    const involvementParam = fd.params.find(
      (p: { name: string }) => p.name === 'involvementRelUid',
    );
    expect(involvementParam.description).not.toMatch(/role/i);

    // DSL uses the renamed variable
    expect(fd.dsl).toContain('$involvementRelUid');
    expect(fd.dsl).not.toContain('$roleUid');
  });
});
