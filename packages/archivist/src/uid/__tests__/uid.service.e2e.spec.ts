import { Pool } from "pg";
import { ConfigService } from "@nestjs/config";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { UIDService } from "../uid.service";
import { e2ePool } from "../../../test/e2e/harness";
import {
  compareUids,
  isMintedEntityUid,
  isMintedFactUid,
  Uid,
} from "@relica/types";

/** The UID `steps` after a minted one: the sequences count in whole numbers. */
const uidAfter = (uid: Uid, steps: number): Uid =>
  (BigInt(uid) + BigInt(steps)).toString();

/**
 * UID allocation — cross-instance safety (#926).
 *
 * Regression for the staleness class where UIDService's in-memory counters
 * (seeded once at onModuleInit) diverged from the DB after out-of-band
 * writers, making every live fact write 422 with facts_pkey violations until
 * restart ("E2Es pass while live writes fail").
 *
 * Allocation is now backed by Postgres sequences (made by db/init.sql), so
 * these tests model the failing scenario directly: multiple independently
 * constructed UIDService instances against the same live database — exactly
 * an E2E-suite process running alongside the tmux Archivist — must never
 * allocate overlapping UIDs, with no restart or re-init of the "older"
 * instance.
 */
describe("UIDService — sequence-backed cross-instance allocation (#926)", () => {
  let pgPool: Pool;
  let graphServiceA: GraphServicePg;
  let graphServiceB: GraphServicePg;
  let liveInstance: UIDService; // constructed FIRST — plays the long-running Archivist
  let outOfBandInstance: UIDService; // constructed later — plays an E2E suite / tool
  let servicesReady = false;

  beforeAll(async () => {
    pgPool = e2ePool();

    try {
      await pgPool.query("SELECT 1");
      await pgPool.query(`SELECT last_value FROM fact_uid_seq`);
      await pgPool.query(`SELECT last_value FROM entity_uid_seq`);
    } catch (err) {
      console.warn(
        "Skipping E2E: PostgreSQL or UID sequences unavailable (db/init.sql creates the sequences).",
        (err as Error).message,
      );
      return;
    }

    const configService = new ConfigService();
    graphServiceA = new GraphServicePg(configService);
    graphServiceB = new GraphServicePg(configService);

    liveInstance = new UIDService(graphServiceA);
    await liveInstance.onModuleInit();

    outOfBandInstance = new UIDService(graphServiceB);
    await outOfBandInstance.onModuleInit();

    servicesReady = true;
  });

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    await pgPool.end();
  });

  // A raw write at a chosen fact_uid, deliberately bypassing FactService: it
  // plays the out-of-band writer / surgical SQL patch that these tests are about.
  const insertMinimalFact = async (factUid: Uid, lhUid: Uid, rhUid: Uid) => {
    await pgPool.query(
      // e2e-policy-exception: the out-of-band raw INSERT at a chosen fact_uid is the scenario under test (#926)
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name)
       VALUES ($1, $2, 'uid_e2e_lh', '1146', 'is a specialization of', $3, 'uid_e2e_rh')`,
      [factUid, lhUid, rhUid],
    );
  };

  it("two independent instances never allocate overlapping UIDs (interleaved batches)", async () => {
    if (!servicesReady) return;

    const factUids: Uid[] = [];
    const entityUids: Uid[] = [];

    for (let round = 0; round < 3; round++) {
      factUids.push(...(await liveInstance.reserveFactUID(5)));
      factUids.push(...(await outOfBandInstance.reserveFactUID(5)));
      entityUids.push(...(await liveInstance.reserveEntityUID(5)));
      entityUids.push(...(await outOfBandInstance.reserveEntityUID(5)));
    }

    expect(new Set(factUids).size).toBe(factUids.length);
    expect(new Set(entityUids).size).toBe(entityUids.length);
    // Facts are minted from 2,000,000,000, entities from 1,000,000,000 up
    // to there: asked of the predicates, never by comparing text.
    factUids.forEach((uid) => expect(isMintedFactUid(uid)).toBe(true));
    entityUids.forEach((uid) => {
      expect(isMintedEntityUid(uid)).toBe(true);
      expect(isMintedFactUid(uid)).toBe(false);
    });
  });

  it("the #926 scenario: out-of-band write, then the older live instance writes without restart", async () => {
    if (!servicesReady) return;

    // Out-of-band writer (an E2E suite) allocates and INSERTs a fact.
    const [oobFactUid] = await outOfBandInstance.reserveFactUID(1);
    const [oobLh, oobRh] = await outOfBandInstance.reserveEntityUID(2);
    await insertMinimalFact(oobFactUid, oobLh, oobRh);

    // The "long-running" instance — constructed BEFORE that write, no
    // re-init, no calibrate — allocates next. Pre-#926 this returned the
    // already-taken UID and the INSERT threw facts_pkey.
    const [liveFactUid] = await liveInstance.reserveFactUID(1);
    const [liveLh, liveRh] = await liveInstance.reserveEntityUID(2);

    expect(liveFactUid).not.toBe(oobFactUid);
    await expect(
      insertMinimalFact(liveFactUid, liveLh, liveRh),
    ).resolves.not.toThrow();
  });

  it("syncWithDatabase pushes the sequence forward past facts inserted around it (surgical patch), never backward", async () => {
    if (!servicesReady) return;

    // Simulate a surgical SQL patch: a fact_uid written above the sequence,
    // without allocating through it.
    const [base] = await liveInstance.reserveFactUID(1);
    const patchedFactUid = uidAfter(base, 5);
    const [lh, rh] = await liveInstance.reserveEntityUID(2);
    await insertMinimalFact(patchedFactUid, lh, rh);

    await liveInstance.syncWithDatabase();

    // Next allocation from EITHER instance lands above the patched UID.
    const [afterSync] = await outOfBandInstance.reserveFactUID(1);
    expect(compareUids(afterSync, patchedFactUid)).toBeGreaterThan(0);

    // Forward-only: a second sync (DB max now below the sequence after the
    // allocation above) must not move the sequence backward.
    await outOfBandInstance.syncWithDatabase();
    const [afterSecondSync] = await liveInstance.reserveFactUID(1);
    expect(compareUids(afterSecondSync, afterSync)).toBeGreaterThan(0);
  });

  it("batch and concurrent in-process allocations are unique and ordered", async () => {
    if (!servicesReady) return;

    const batch = await liveInstance.reserveFactUID(50);
    expect(batch).toHaveLength(50);
    expect(new Set(batch).size).toBe(50);
    for (let i = 1; i < batch.length; i++) {
      expect(compareUids(batch[i], batch[i - 1])).toBeGreaterThan(0);
    }

    // Concurrent allocations across both instances — no in-process mutex
    // exists or is needed; nextval is atomic in Postgres.
    const results = await Promise.all([
      liveInstance.reserveEntityUID(10),
      outOfBandInstance.reserveEntityUID(10),
      liveInstance.reserveEntityUID(10),
      outOfBandInstance.reserveEntityUID(10),
    ]);
    const all = results.flat();
    expect(new Set(all).size).toBe(all.length);
  });

  it("getFactUidHighest/getEntityUidHighest report the last handed-out UID without consuming", async () => {
    if (!servicesReady) return;

    const [allocated] = await liveInstance.reserveFactUID(1);
    const highest = await outOfBandInstance.getFactUidHighest();
    expect(compareUids(highest, allocated)).toBeGreaterThanOrEqual(0);

    // Peeking must not consume: the next allocation is exactly highest + 1.
    const [next] = await liveInstance.reserveFactUID(1);
    expect(next).toBe(uidAfter(highest, 1));
  });
});
