import Redis from "ioredis";
import { Pool } from "pg";
import { DeleteScope, EntitiesDeletedEvent } from "@relica/websocket-contracts";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { LastDefinitionError } from "../../fact/grounding";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * #1392: deleting an occurrence or a state takes its period along, with the
 * period's points and their time values, when nothing else uses them and the
 * caller may delete them. A shared point, a period something else still
 * uses, and anything the caller may not delete stay, and the delete goes
 * ahead. Every entity-delete path has it: the service (what Portal's routes
 * reach) and a method's `delete:` step.
 *
 * Real services against the file's clone. The caller owns collection `own`
 * and can't see collection `hidden`.
 */
describe("entity delete takes its place in time along — E2E (#1392)", () => {
  const OCCURRENCE = 193671;
  const STATE = 790123;
  const PHYSICAL_OBJECT = 730044;
  const PERIOD_IN_TIME = 2064;
  const POINT_IN_TIME = 550023;

  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let entityEvents: EntitiesDeletedEvent[];
  let own: number;
  let hidden: number;
  let scope: DeleteScope;
  let timeInMs: number;
  let occurrenceKind: number;
  let stateKind: number;
  let objectKind: number;

  let counter = 0;
  const unique = (label: string) => `fx ${label} ${++counter}`;
  let nextMs = Date.UTC(2031, 0, 1);

  /** Every fact that still mentions `uid`. */
  const factsOf = async (uid: number) =>
    (
      await pgPool.query(
        `SELECT fact_uid FROM facts
          WHERE lh_object_uid = $1 OR rh_object_uid = $1 OR uom_uid = $1`,
        [uid],
      )
    ).rowCount;

  const gone = async (...uids: number[]) => {
    for (const uid of uids)
      expect({ uid, facts: await factsOf(uid) }).toEqual({ uid, facts: 0 });
  };
  const kept = async (...uids: number[]) => {
    for (const uid of uids) {
      expect({ uid, kept: (await factsOf(uid)) > 0 }).toEqual({
        uid,
        kept: true,
      });
    }
  };

  const thing = async (kindUid: number, collectionUid = own) =>
    (
      await mintIndividual(s.factService, {
        name: unique("thing"),
        kindUid,
        collectionUid,
      })
    ).uid;

  /** A point in time with its ms value, as findOrCreatePoint writes one. */
  const point = async (collectionUid = own) => {
    const ms = nextMs++;
    const [classification, qualification] = await insertFacts(s.factService, [
      {
        lh_object_uid: 1,
        lh_object_name: `${ms}·${timeInMs}`,
        rel_type_uid: 1225,
        rh_object_uid: POINT_IN_TIME,
        collection_uid: collectionUid,
      },
      {
        lh_object_uid: 2,
        lh_object_name: String(ms),
        rel_type_uid: 1726,
        rh_object_uid: timeInMs,
        collection_uid: collectionUid,
      },
      {
        lh_object_uid: 1,
        rel_type_uid: 5025,
        rh_object_uid: 2,
        collection_uid: collectionUid,
      },
    ]);
    return {
      uid: Number(classification.lh_object_uid),
      value: Number(qualification.lh_object_uid),
    };
  };

  type Point = Awaited<ReturnType<typeof point>>;

  /** A period from `begin` to `end` (either may be left out), as openPeriod/closePeriod write it. */
  const period = async (
    ends: { begin?: Point; end?: Point },
    collectionUid = own,
  ) => {
    const { uid } = await mintIndividual(s.factService, {
      name: unique("period"),
      kindUid: PERIOD_IN_TIME,
      collectionUid,
    });
    const links: [number, Point | undefined][] = [
      [1384, ends.begin],
      [1281, ends.end],
    ];
    const facts = links
      .filter(([, at]) => at)
      .map(([rel, at]) => ({
        lh_object_uid: uid,
        rel_type_uid: rel,
        rh_object_uid: at.uid,
        collection_uid: collectionUid,
      }));
    if (facts.length) await insertFacts(s.factService, facts);
    return uid;
  };

  const link = (lh: number, rel: number, rh: number, collectionUid = own) =>
    insertFacts(s.factService, [
      {
        lh_object_uid: lh,
        rel_type_uid: rel,
        rh_object_uid: rh,
        collection_uid: collectionUid,
      },
    ]);

  /** An occurrence (or state) during a fresh period with two fresh points. */
  const timed = async (kindUid = occurrenceKind) => {
    const begin = await point();
    const end = await point();
    const p = await period({ begin, end });
    const uid = await thing(kindUid);
    await link(uid, 4872, p);
    return { uid, period: p, begin, end };
  };

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const deletionEvents = new DeletionEventBus();
    deletionEvents.onEntitiesDeleted((event) => entityEvents.push(event));
    s = await buildMethodServices(redis, { deletionEvents });

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
        WHERE collection_uid IS NOT NULL AND collection_uid > 0
        ORDER BY collection_uid LIMIT 2`,
    );
    [own, hidden] = collections.rows.map((row) => Number(row.collection_uid));
    scope = {
      visibleCollections: [own],
      writableCollections: [own],
      isAdmin: false,
    };

    // Relica-made (its UID differs per environment), so found by name.
    const [unit] = (
      await pgPool.query(
        `SELECT lh_object_uid FROM facts
          WHERE lh_object_name = 'time in milliseconds'
            AND rel_type_uid = 1146 AND rh_object_uid = 4690
          ORDER BY fact_uid LIMIT 1`,
      )
    ).rows;
    if (!unit) throw new Error("No 'time in milliseconds' kind under 4690");
    timeInMs = Number(unit.lh_object_uid);

    occurrenceKind = await mintFixtureKind(s.factService, {
      name: "fx_cascadeOccurrence",
      parentUid: OCCURRENCE,
      parentName: "occurrence",
      collectionUid: own,
    });
    stateKind = await mintFixtureKind(s.factService, {
      name: "fx_cascadeState",
      parentUid: STATE,
      parentName: "state",
      collectionUid: own,
    });
    objectKind = await mintFixtureKind(s.factService, {
      name: "fx_cascadeObject",
      parentUid: PHYSICAL_OBJECT,
      parentName: "physical object",
      collectionUid: own,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_drop",
      kindUid: occurrenceKind,
      params: [{ name: "target", type: "uid", required: true }],
      dsl: "delete: $target",
    });
  }, 60000);

  beforeEach(() => {
    entityEvents = [];
  });

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("takes an occurrence's period, both points and their values", async () => {
    const meeting = await timed();

    await s.conceptService.deleteEntity(meeting.uid, scope);

    await gone(
      meeting.uid,
      meeting.period,
      meeting.begin.uid,
      meeting.begin.value,
      meeting.end.uid,
      meeting.end.value,
    );
  });

  it("leaves no period of nothing behind (the issue's query)", async () => {
    const meeting = await timed();

    await s.conceptService.deleteEntity(meeting.uid, scope);

    const { rows } = await pgPool.query(
      `WITH RECURSIVE fam(uid) AS (
         SELECT 4800::bigint
         UNION SELECT f.lh_object_uid FROM facts f
           JOIN fam ON f.rh_object_uid = fam.uid AND f.rel_type_uid = 1146)
       SELECT DISTINCT p.lh_object_uid FROM facts p
        WHERE p.rel_type_uid = 1225 AND p.rh_object_uid = 2064
          AND p.lh_object_uid = $1
          AND NOT EXISTS (SELECT 1 FROM facts x
                 WHERE (x.lh_object_uid = p.lh_object_uid OR x.rh_object_uid = p.lh_object_uid)
                   AND x.rel_type_uid IN (SELECT uid FROM fam))`,
      [meeting.period],
    );
    expect(rows).toEqual([]);
  });

  it("takes a state's period the same way", async () => {
    const cold = await timed(stateKind);

    await s.conceptService.deleteEntity(cold.uid, scope);

    await gone(cold.period, cold.begin.uid, cold.end.uid, cold.end.value);
  });

  it("takes an end-only period (#1349) and its one point", async () => {
    const end = await point();
    const p = await period({ end });
    const meeting = await thing(occurrenceKind);
    await link(meeting, 4872, p);

    await s.conceptService.deleteEntity(meeting, scope);

    await gone(p, end.uid, end.value);
  });

  it("keeps a point another period begins at, and its value", async () => {
    const meeting = await timed();
    const lunch = await thing(occurrenceKind);
    const lunchPeriod = await period({ begin: meeting.begin });
    await link(lunch, 4872, lunchPeriod);

    await s.conceptService.deleteEntity(meeting.uid, scope);

    await gone(meeting.period, meeting.end.uid, meeting.end.value);
    await kept(meeting.begin.uid, meeting.begin.value, lunchPeriod, lunch);
  });

  it("keeps a period that is also another thing's deadline, with its points", async () => {
    const meeting = await timed();
    const task = await thing(occurrenceKind);
    await link(task, 4871, meeting.period);

    await s.conceptService.deleteEntity(meeting.uid, scope);

    await gone(meeting.uid);
    await kept(meeting.period, meeting.begin.uid, meeting.end.uid);
  });

  it("takes a point the occurrence is anchored to directly (4800)", async () => {
    const at = await point();
    const call = await thing(occurrenceKind);
    await link(call, 4800, at.uid);

    await s.conceptService.deleteEntity(call, scope);

    await gone(at.uid, at.value);
  });

  it("keeps a period the caller may not delete, and still deletes the occurrence", async () => {
    const begin = await point(hidden);
    const p = await period({ begin }, hidden);
    const meeting = await thing(occurrenceKind);
    await link(meeting, 4872, p);

    await expect(
      s.conceptService.deleteEntity(meeting, scope),
    ).resolves.toMatchObject({ result: "success" });

    await gone(meeting);
    await kept(p, begin.uid, begin.value);
  });

  it("takes a period two deleted things share, in one batch", async () => {
    const meeting = await timed();
    const minutes = await thing(occurrenceKind);
    await link(minutes, 4872, meeting.period);

    await s.conceptService.deleteEntities([meeting.uid, minutes], scope);

    await gone(meeting.period, meeting.begin.uid, meeting.end.uid);
  });

  it("deletes nothing when the batch is refused (#810)", async () => {
    const meeting = await timed();
    const { uid: gizmoKind } = await mintKind(s.factService, {
      name: unique("gizmo kind"),
      parentUid: objectKind,
      collectionUid: own,
    });
    // An individual of the kind being deleted, which another fact mentions,
    // would be left with no classification: the batch is refused.
    const gizmo = await mintIndividual(s.factService, {
      name: unique("gizmo"),
      kindUid: gizmoKind,
      collectionUid: own,
    });
    await link(gizmo.uid, 5754, await thing(objectKind));

    await expect(
      s.conceptService.deleteEntities([meeting.uid, gizmoKind], scope),
    ).rejects.toBeInstanceOf(LastDefinitionError);

    await kept(meeting.uid, meeting.period, meeting.begin.uid, meeting.end.uid);
  });

  it("announces the occurrence and everything taken along in one event", async () => {
    const meeting = await timed();

    await s.conceptService.deleteEntity(meeting.uid, scope);

    expect(entityEvents).toHaveLength(1);
    expect([...entityEvents[0].uids].sort()).toEqual(
      [
        meeting.uid,
        meeting.period,
        meeting.begin.uid,
        meeting.begin.value,
        meeting.end.uid,
        meeting.end.value,
      ].sort(),
    );
  });

  describe("a method's delete: step", () => {
    const dryRun = (target: number) =>
      s.runtime.dryRunInvoke(target, "fx_drop", { target }, [own], own, own);
    const invoke = (target: number) =>
      s.runtime.invoke(target, "fx_drop", { target }, [own], own, own);

    it("lists the period's facts in a dry run and deletes nothing", async () => {
      const meeting = await timed();
      const periodFacts = (
        await pgPool.query(
          `SELECT fact_uid FROM facts WHERE lh_object_uid = $1`,
          [meeting.period],
        )
      ).rows.map((row) => Number(row.fact_uid));

      const dry = await dryRun(meeting.uid);

      const wouldDelete = dry.wouldDelete.map((row) => Number(row.fact_uid));
      expect(wouldDelete).toEqual(expect.arrayContaining(periodFacts));
      await kept(meeting.uid, meeting.period, meeting.begin.uid);
      expect(entityEvents).toEqual([]);
    }, 20000);

    it("takes the period along in a real invoke", async () => {
      const meeting = await timed();

      await invoke(meeting.uid);

      await gone(
        meeting.uid,
        meeting.period,
        meeting.begin.uid,
        meeting.end.value,
      );
    }, 20000);
  });
});
