import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { CacheService } from '../../cache/cache.service';
import { FactService } from '../../fact/fact.service';
import { UIDService } from '../../uid/uid.service';
import { MethodRegistry } from '../method-registry';
import { MethodAuthorService } from '../method-author.service';

describe('Method authoring — E2E', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let authorService: MethodAuthorService;
  let servicesReady = false;
  let createdMethodUids: number[] = [];

  beforeAll(async () => {
    pgPool = new Pool({
      host: 'localhost',
      port: 5432,
      user: 'postgres',
      password: 'password',
      database: 'postgres',
    });

    redis = new Redis({
      host: 'localhost',
      port: 6379,
      password: 'redis',
      lazyConnect: true,
    });

    try {
      await pgPool.query('SELECT 1');
    } catch (err) {
      console.warn('Skipping E2E: PostgreSQL unavailable.', (err as Error).message);
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn('Skipping E2E: Redis unavailable.', (err as Error).message);
      return;
    }

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      const linearizationService = new LinearizationService(graphService, null as any);
      const cacheService = new CacheService(redis, linearizationService);
      const gellishBaseService = new GellishBaseService(graphService, cacheService);
      (linearizationService as any).gellishBaseService = gellishBaseService;

      uidService = new UIDService(graphService);
      await uidService.onModuleInit();

      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        null as any,
        uidService,
        null as any,
        null as any,
      );

      registry = new MethodRegistry(graphService);
      authorService = new MethodAuthorService(registry, factService, uidService, graphService);

      const defKindUid = await registry.resolveMethodDefKindUid();
      if (!defKindUid) {
        console.warn('Skipping E2E: Relica method definition kind not found');
        return;
      }

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', (err as Error).message);
    }
  }, 30000);

  afterAll(async () => {
    if (createdMethodUids.length > 0 && servicesReady) {
      for (const uid of createdMethodUids) {
        try {
          await authorService.removeDefinition(uid, null);
        } catch { /* cleanup best-effort */ }
      }
    }
    if (redis) {
      try { await redis.quit(); } catch { /* ignore */ }
    }
    if (pgPool) {
      try { await pgPool.end(); } catch { /* ignore */ }
    }
  });

  it('defineMethod creates a method and it appears via registry.lookup', async () => {
    if (!servicesReady) return;

    const result = await authorService.defineMethod(
      'testAuthorMethod',
      730044, // Physical Object
      [{ name: 'targetUid', type: 'uid', required: true }],
      '$entityRef > 1727 > $targetUid',
    );

    expect(result.methodEntityUid).toBeGreaterThanOrEqual(1_000_000_000);
    expect(result.name).toBe('testAuthorMethod');
    expect(result.kindUid).toBe(730044);

    createdMethodUids.push(result.methodEntityUid);

    const found = await registry.lookup(730044, 'testAuthorMethod');
    expect(found).toBeDefined();
    expect(found!.name).toBe('testAuthorMethod');
    expect(found!.entityUid).toBe(result.methodEntityUid);
    expect(found!.definition).toBe('$entityRef > 1727 > $targetUid');
  });

  it('defineMethod with invalid DSL throws', async () => {
    if (!servicesReady) return;

    await expect(
      authorService.defineMethod(
        'badMethod',
        730044,
        [],
        'this is not valid DSL at all !!!',
      ),
    ).rejects.toThrow();
  });

  it('defineMethod with invoke target returns warnings for unknown targets', async () => {
    if (!servicesReady) return;

    const result = await authorService.defineMethod(
      'testWithInvoke',
      730044,
      [{ name: 'kindUid', type: 'uid', required: true }],
      'let $entity = invoke: nonExistentMethod($entityRef, kindUid=$kindUid)\nreturn $entity',
    );

    createdMethodUids.push(result.methodEntityUid);

    expect(result.warnings).toBeDefined();
    expect(result.warnings).toContain(
      "invoke target 'nonExistentMethod' not found as a registered method",
    );
  });

  it('updateDefinition updates the DSL', async () => {
    if (!servicesReady) return;

    const created = await authorService.defineMethod(
      'testUpdateMethod',
      730044,
      [{ name: 'aspectKindUid', type: 'uid', required: true }],
      '$entityRef > 1727 > $aspectKindUid',
    );
    createdMethodUids.push(created.methodEntityUid);

    const updated = await authorService.updateDefinition(created.methodEntityUid, {
      dsl: '$entityRef > 2069 > $aspectKindUid',
    });

    expect(updated.methodEntityUid).toBe(created.methodEntityUid);
    expect(updated.name).toBe('testUpdateMethod');

    const found = await registry.lookup(730044, 'testUpdateMethod');
    expect(found).toBeDefined();
    expect(found!.definition).toBe('$entityRef > 2069 > $aspectKindUid');
  });

  it('updateDefinition rejects method with system flag', async () => {
    if (!servicesReady) return;

    const created = await authorService.defineMethod(
      'testSystemFlag',
      730044,
      [],
      '$entityRef > 1727 > $entityRef',
    );
    createdMethodUids.push(created.methodEntityUid);

    const existing = await registry.lookupByEntityUid(created.methodEntityUid);
    expect(existing).toBeDefined();

    const fd = JSON.parse(existing!.fullDefinition);
    fd.system = true;
    await graphService.execQuery(
      `UPDATE facts SET full_definition = $1
       WHERE fact_uid = $2`,
      [JSON.stringify(fd), existing!.factUid] as any,
    );

    await expect(
      authorService.updateDefinition(created.methodEntityUid, { dsl: '$entityRef > 2069 > $entityRef' }),
    ).rejects.toThrow('Cannot modify system method');
  });

  it('removeDefinition removes a user method', async () => {
    if (!servicesReady) return;

    const created = await authorService.defineMethod(
      'testRemoveMethod',
      730044,
      [],
      '$entityRef > 1727 > $entityRef',
    );

    const result = await authorService.removeDefinition(created.methodEntityUid, null);
    expect(result.removed).toBe(true);

    const found = await registry.lookup(730044, 'testRemoveMethod');
    expect(found).toBeUndefined();

    // Don't add to createdMethodUids — already removed
  });

  it('removeDefinition rejects method with system flag', async () => {
    if (!servicesReady) return;

    const created = await authorService.defineMethod(
      'testSystemRemoveFlag',
      730044,
      [],
      '$entityRef > 1727 > $entityRef',
    );

    const existing = await registry.lookupByEntityUid(created.methodEntityUid);
    const fd = JSON.parse(existing!.fullDefinition);
    fd.system = true;
    await graphService.execQuery(
      `UPDATE facts SET full_definition = $1
       WHERE fact_uid = $2`,
      [JSON.stringify(fd), existing!.factUid] as any,
    );

    await expect(
      authorService.removeDefinition(created.methodEntityUid, null),
    ).rejects.toThrow('Cannot remove system method');

    // Clean up: remove flag so afterAll can delete it
    fd.system = false;
    await graphService.execQuery(
      `UPDATE facts SET full_definition = $1
       WHERE fact_uid = $2`,
      [JSON.stringify(fd), existing!.factUid] as any,
    );
    createdMethodUids.push(created.methodEntityUid);
  });
});
