import { readFileSync } from "fs";
import Redis from "ioredis";
import { join } from "path";
import { Pool } from "pg";
import { tempUid, Uid } from "@relica/types";
import {
  CREATE_DENIED_MESSAGE,
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";
import { PushService } from "../../pull/push.service";
import { FactHandlers } from "../../websocket/handlers/fact.handlers";
import { PullHandlers } from "../../websocket/handlers/pull.handlers";
import { FactNames } from "../fact-names";

const GROUP_NAME = "public fact collections";
const PHYSICAL_OBJECT = "730044";
const RELATION = "2850";
const PHRASE = "6066";
const MEMBER = "1227";
const LINK = "5754";
const CHECK_SCRIPT = readFileSync(
  join(__dirname, "../../../../..", "docs/dev/public-memberships.check.sql"),
  "utf8",
);

describe("who may make a collection public, E2E (#182)", () => {
  let pool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let facts: FactHandlers;
  let pull: PullHandlers;
  let group: Uid;
  let collectionKind: Uid;
  let publicBefore: Uid[];

  const client = null as any;
  const publicNow = () => s.entityRetrieval.getPublicCollectionUids();

  const collection = async (name: string) =>
    (
      await mintIndividual(s.factService, {
        name: `fx ${name}`,
        kindUid: collectionKind,
      })
    ).uid;

  const user = (own: Uid): DeleteScope => ({
    visibleCollections: [...publicBefore, own],
    writableCollections: [own],
    defaultCollectionId: own,
    isAdmin: false,
  });

  const admin = (own: Uid): DeleteScope => ({ ...user(own), isAdmin: true });

  const membership = (of: Uid, storedIn: Uid | null) => ({
    lh_object_uid: of,
    lh_object_name: "fx collection",
    rel_type_uid: MEMBER,
    rel_type_name: "is an element of",
    rh_object_uid: group,
    rh_object_name: GROUP_NAME,
    collection_uid: storedIn,
  });

  const membershipsOf = async (uid: Uid) =>
    (
      await pool.query(
        "SELECT fact_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2",
        [uid, MEMBER],
      )
    ).rows;

  const ownFact = async (own: Uid, extra: Record<string, unknown> = {}) => {
    const thing = await mintIndividual(s.factService, {
      name: "fx thing",
      kindUid: PHYSICAL_OBJECT,
      collectionUid: own,
    });
    const [row] = await insertFacts(s.factService, [
      {
        lh_object_uid: thing.uid,
        rel_type_uid: LINK,
        rh_object_uid: PHYSICAL_OBJECT,
        collection_uid: own,
        ...extra,
      },
    ]);
    return row.fact_uid as Uid;
  };

  beforeAll(async () => {
    pool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    facts = new FactHandlers(s.factService, s.gellishBaseService);
    pull = new PullHandlers(
      null as any,
      new PushService(
        (s.factService as any).uidService,
        s.factService,
        s.graphService,
        s.gellishBaseService,
      ),
    );
    group = (
      await pool.query(
        "SELECT lh_object_uid AS uid FROM facts WHERE lh_object_name = $1 AND rel_type_uid = '1225'",
        [GROUP_NAME],
      )
    ).rows[0].uid;
    collectionKind = (
      await pool.query(
        "SELECT lh_object_uid AS uid FROM facts WHERE lh_object_name = 'personal collection of facts' AND rel_type_uid = '1146'",
      )
    ).rows[0].uid;
    publicBefore = await publicNow();
    expect(publicBefore.length).toBeGreaterThan(0);
  }, 60000);

  afterAll(async () => {
    await s?.graphService?.onModuleDestroy();
    await pool?.end();
    redis?.disconnect();
  });

  it("refuses a user publishing their own collection or another user's", async () => {
    const own = await collection("own");
    const victim = await collection("victim");
    const outcomes: unknown[] = [];

    for (const target of [own, victim]) {
      const answer = await facts
        .handleFactCreate(
          { ...membership(target, own), callerScope: user(own) } as any,
          client,
        )
        .then(
          () => "accepted",
          (error: Error) => error.message,
        );
      outcomes.push({
        answer,
        listed: (await publicNow()).includes(target),
        written: (await membershipsOf(target)).length,
      });
    }

    const refused = {
      answer: CREATE_DENIED_MESSAGE,
      listed: false,
      written: 0,
    };
    expect(outcomes).toEqual([refused, refused]);
    expect(await publicNow()).toEqual(publicBefore);
  });

  it("refuses every write route to publishing a collection", async () => {
    const own = await collection("router");
    const victim = await collection("routed");
    const callerScope = user(own);
    const joins = {
      lh_object_uid: victim,
      rel_type_uid: MEMBER,
      rh_object_uid: group,
    };
    const stray = await ownFact(own, {
      lh_object_uid: own,
      rel_type_uid: MEMBER,
      rh_object_uid: group,
    });
    const strays = await membershipsOf(own);

    const routes: Record<string, () => Promise<unknown>> = {
      submitFact: () =>
        facts.handleFactSubmitFact(
          { ...membership(victim, own), callerScope } as any,
          client,
        ),
      submitBatch: () =>
        facts.handleFactSubmitBatch(
          { facts: [membership(victim, own)], callerScope },
          client,
        ),
      relate: () =>
        facts.handleRelateByTriple(
          { ...joins, collection_uid: own, callerScope },
          client,
        ),
      "persist, new draft": () =>
        pull.handlePushPersist(
          {
            drafts: [{ fact_uid: tempUid(1), ...membership(victim, own) }],
            callerScope,
          },
          client,
        ),
      "persist, existing draft": async () =>
        pull.handlePushPersist(
          { drafts: [{ fact_uid: await ownFact(own), ...joins }], callerScope },
          client,
        ),
      "update into a membership": async () =>
        facts.handleFactUpdate(
          { fact_uid: await ownFact(own), ...joins, callerScope },
          client,
        ),
      "update of a stored membership's left side": () =>
        facts.handleFactUpdate(
          { fact_uid: stray, lh_object_uid: victim, callerScope },
          client,
        ),
      "batch update": async () =>
        facts.handleFactUpsertBatch(
          {
            updates: [{ fact_uid: await ownFact(own), ...joins }],
            callerScope,
          },
          client,
        ),
    };

    for (const [route, write] of Object.entries(routes)) {
      const denial = /persist, new|submit|relate/.test(route)
        ? CREATE_DENIED_MESSAGE
        : UPDATE_DENIED_MESSAGE;
      const answer = await write().then(
        () => "accepted",
        (error: Error) => error.message,
      );
      expect({ route, answer }).toEqual({ route, answer: denial });
      expect(await membershipsOf(victim)).toEqual([]);
    }

    const twice = await ownFact(own);
    const result = await facts.handleFactUpsertBatch(
      {
        updates: [
          { fact_uid: twice, rel_type_uid: MEMBER },
          { fact_uid: twice, lh_object_uid: victim, rh_object_uid: group },
        ],
        callerScope,
      },
      client,
    );
    expect(result.failed).toEqual([
      { fact_uid: twice, error: UPDATE_DENIED_MESSAGE },
    ]);
    expect(await membershipsOf(victim)).toEqual([]);

    expect(await membershipsOf(own)).toEqual(strays);
    expect(await publicNow()).toEqual(publicBefore);
  });

  it("publishes nothing through a membership fact stored in a collection", async () => {
    const own = await collection("stored");
    const relation = await mintKind(s.factService, {
      name: "fx relation",
      parentUid: RELATION,
    });
    await insertFacts(s.factService, [
      membership(own, own),
      {
        lh_object_uid: relation.uid,
        lh_object_name: "fx hidden phrase",
        rel_type_uid: PHRASE,
        rh_object_uid: relation.uid,
        collection_uid: own,
      },
    ]);

    expect(await publicNow()).toEqual(publicBefore);
    const wordings = await new FactNames(
      s.graphService,
      s.gellishBaseService,
      s.cacheService,
    ).relationWordings([{ rel_type_uid: relation.uid }], []);
    expect(wordings.get(relation.uid)?.preferred).toBe("fx relation");
  });

  it("ignores a second group named like the public collections", async () => {
    const own = await collection("grouper");
    for (const storedIn of [own, null]) {
      const [second] = await insertFacts(s.factService, [
        {
          lh_object_uid: tempUid(1),
          lh_object_name: GROUP_NAME,
          rel_type_uid: "1225",
          rh_object_uid: "1330",
          collection_uid: storedIn,
        },
      ]);
      await insertFacts(s.factService, [
        { ...membership(own, null), rh_object_uid: second.lh_object_uid },
      ]);
    }

    expect(await publicNow()).toEqual(publicBefore);
  });

  it("lets an admin publish a collection they can see and no other", async () => {
    const own = await collection("admin's");
    const unseen = await collection("unseen");
    const publish = (of: Uid, storedIn: Uid | null) =>
      facts.handleFactCreate(
        { ...membership(of, storedIn), callerScope: admin(own) } as any,
        client,
      );

    await expect(publish(unseen, null)).rejects.toThrow(CREATE_DENIED_MESSAGE);
    await expect(publish(own, own)).rejects.toThrow(/global fact/);
    expect(await publicNow()).toEqual(publicBefore);

    await publish(own, null);
    expect(
      (await publicNow()).filter((u) => !publicBefore.includes(u)),
    ).toEqual([own]);
    publicBefore = await publicNow();
  });

  it("accepts the membership facts Prism setup writes", async () => {
    const loaded = await collection("loaded by setup");
    await facts.handleFactCreate(
      {
        lh_object_uid: loaded,
        lh_object_name: "fx loaded by setup",
        rel_type_uid: MEMBER,
        rel_type_name: "is an element of",
        rh_object_uid: group,
        rh_object_name: GROUP_NAME,
        collection_uid: null,
        collection_name: null,
        partial_definition: "fx",
        full_definition: "fx",
        callerScope: {
          visibleCollections: [loaded],
          writableCollections: [],
          isAdmin: true,
        },
      } as any,
      client,
    );

    expect(await publicNow()).toContain(loaded);
  });

  it("the check script lists a planted membership fact, a second group and an install that publishes nothing", async () => {
    const problems = async (query: Pool["query"]) =>
      ((await (query as any)(CHECK_SCRIPT)).rows as { problem: string }[]).map(
        (row) => row.problem,
      );

    const listed = await problems(pool.query.bind(pool) as any);
    expect(new Set(listed)).toEqual(
      new Set(["membership fact that is not global", "second group"]),
    );

    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await connection.query(
        "UPDATE facts SET rel_type_uid = '4730' WHERE rel_type_uid = '1227'",
      );
      expect(
        await problems(connection.query.bind(connection) as any),
      ).toContain("no public collection");
    } finally {
      await connection.query("ROLLBACK");
      connection.release();
    }
  });
});
