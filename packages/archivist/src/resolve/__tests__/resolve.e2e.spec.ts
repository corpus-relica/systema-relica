import { Pool } from "pg";
import Redis from "ioredis";
import type { NOUSJudgeItem } from "@relica/websocket-contracts";
import { SearchService } from "../../search/search.service";
import { ResolveService } from "../resolve.service";
import type { JudgeClient, JudgeResult } from "../judge-client.service";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #1309: search:resolve against a real graph. Two people share a name; the
 * document says one of them works with a third, and their card says so. The
 * judge is faked (NOUS's own is tested in NOUS): it picks the candidate whose
 * card is linked to a related thing, "new" when none is, and answers nothing
 * when told NOUS is away.
 */
describe("search:resolve — E2E (#1309)", () => {
  const WOMAN = 990013;
  const MAN = 990007;
  const VEHICLE = 670122;
  // Each name its own token: names sharing one long token find each other by name.
  const tok = () => Math.random().toString(36).slice(2, 10);
  const trin = `Trin${tok()}`;
  const morph = `Morph${tok()}`;
  const ship = `Ship${tok()}`;

  let pgPool: Pool;
  let redis: Redis;
  let services: Awaited<ReturnType<typeof buildMethodServices>>;
  let resolve: ResolveService;
  let visible: number;
  const uids: Record<string, number> = {};
  let judged: NOUSJudgeItem[][] = [];
  let nousAway = false;

  const fakeJudge: Pick<JudgeClient, "judge"> = {
    async judge(items): Promise<JudgeResult> {
      judged.push(items);
      if (nousAway)
        return {
          ok: false,
          reason: "unavailable",
          message: "NOUS is not connected",
        };
      return {
        ok: true,
        model: "fake",
        cutoff: 0.75,
        calibrated: false,
        judgements: items.map((item) => {
          const linked = item.candidates.filter(
            (c) => c.signals.linkedToRelated > 0,
          );
          if (linked.length === 1) {
            return {
              verdict: "matched",
              uid: linked[0].uid,
              probability: 0.9,
              probabilities: item.candidates.map((c) => ({
                uid: c.uid,
                probability:
                  c.uid === linked[0].uid ? 0.9 : 0.1 / item.candidates.length,
              })),
            };
          }
          if (item.mention.want === "relation" && item.candidates.length) {
            const c = item.candidates[0];
            return {
              verdict: "matched",
              uid: c.uid,
              probability: 0.9,
              probabilities: [{ uid: c.uid, probability: 0.9 }],
            };
          }
          return {
            verdict: "ambiguous",
            probabilities: [
              ...item.candidates.map((c) => ({ uid: c.uid, probability: 0.4 })),
              { uid: null, probability: 0.2 },
            ],
          };
        }),
      };
    },
  };

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    services = await buildMethodServices(redis);
    const search = new SearchService(
      services.graphService,
      services.cacheService,
      services.gellishBaseService,
    );
    resolve = new ResolveService(
      search,
      services.factService,
      services.gellishBaseService,
      services.cacheService,
      fakeJudge as JudgeClient,
    );

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 ORDER BY collection_uid LIMIT 1`,
    );
    visible = Number(collections.rows[0].collection_uid);
    const { factService } = services;
    const individual = async (
      key: string,
      name: string,
      kindUid: number,
      description: string,
    ) => {
      uids[key] = (
        await mintIndividual(factService, {
          name,
          kindUid,
          collectionUid: visible,
          partial_definition: description,
          full_definition: description,
        })
      ).uid;
    };
    await individual("hacker", trin, WOMAN, "a hacker on the ship");
    await individual("nurse", trin, WOMAN, "a night nurse at a hospital");
    await individual("captain", morph, MAN, "captain of the ship");
    await individual("ship", ship, VEHICLE, "a hovercraft");
    const located = (who: number, whoName: string) => ({
      lh_object_uid: who,
      lh_object_name: whoName,
      rel_type_uid: 5138,
      rel_type_name: "is located in",
      rh_object_uid: uids.ship,
      rh_object_name: ship,
      collection_uid: visible,
    });
    await insertFacts(factService, [
      located(uids.hacker, trin),
      located(uids.captain, morph),
    ]);
  }, 60000);

  afterAll(async () => {
    await services?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  beforeEach(() => {
    judged = [];
    nousAway = false;
  });

  const trinity = (context = {}) => ({
    mention: trin,
    want: "individual" as const,
    context,
  });

  it("finds both by name and matches the one the document connects to its related thing", async () => {
    const { answers, judge } = await resolve.resolve(
      {
        mentions: [
          trinity({
            description: "a hacker who works with Morph",
            related: [{ name: morph }],
          }),
        ],
      },
      [visible],
    );
    const [a] = answers;
    expect(judge).toMatchObject({
      model: "fake",
      available: true,
      calibrated: false,
    });
    expect(a.candidates.map((c) => c.uid)).toEqual(
      expect.arrayContaining([uids.hacker, uids.nurse]),
    );
    expect(a).toMatchObject({
      verdict: "matched",
      uid: uids.hacker,
      probability: 0.9,
    });
    expect(a.newProbability).toBeUndefined();
    const hacker = a.candidates.find((c) => c.uid === uids.hacker)!.card;
    expect(hacker.facts[0]).toBe(
      `${trin} is located in ${ship} (with ${morph})`,
    );
    expect(hacker.signals.linkedToRelated).toBeGreaterThan(0);
    expect(
      a.candidates.find((c) => c.uid === uids.nurse)!.card.signals
        .linkedToRelated,
    ).toBe(0);
  });

  it("can't tell them apart without context", async () => {
    const { answers } = await resolve.resolve({ mentions: [trinity()] }, [
      visible,
    ]);
    expect(answers[0].verdict).toBe("ambiguous");
    expect(answers[0].candidates.map((c) => c.uid)).toEqual(
      expect.arrayContaining([uids.hacker, uids.nurse]),
    );
    // The judge's p("a new thing") is answered whatever the verdict (#1310).
    expect(answers[0].newProbability).toBe(0.2);
    expect(answers[0].probability).toBeUndefined();
  });

  it("answers ambiguous, with the candidates, when no judge answers", async () => {
    nousAway = true;
    const { answers, judge } = await resolve.resolve(
      { mentions: [trinity({ related: [{ name: morph }] })] },
      [visible],
    );
    expect(judge).toMatchObject({
      available: false,
      reason: "NOUS is not connected",
      model: null,
    });
    expect(answers[0].verdict).toBe("ambiguous");
    expect(answers[0].candidates.length).toBeGreaterThanOrEqual(2);
  });

  it("refuses an under or a related UID the caller can't see", async () => {
    await expect(
      resolve.resolve({ mentions: [{ ...trinity(), under: 999999999999 }] }, [
        visible,
      ]),
    ).rejects.toThrow("999999999999 is not a thing in your collections");
    await expect(
      resolve.resolve(
        { mentions: [trinity({ related: [{ name: "x", uid: uids.ship }] })] },
        [123],
      ),
    ).rejects.toThrow("is not a thing in your collections");
  });

  it("says which reading of a relation the mention used", async () => {
    const { answers } = await resolve.resolve(
      { mentions: [{ mention: "has as part", want: "relation" }] },
      [visible, 1047, 1049],
    );
    const [a] = answers;
    expect(a.verdict).toBe("matched");
    const card = a.candidates.find((c) => c.uid === a.uid)!.card;
    expect(card.readings?.role2First).toContain("has as part");
    expect(a.reading).toEqual({
      first: "role2",
      phrase: "has as part",
      via: "1986",
    });
  });

  it("reads nothing for an empty scope", async () => {
    const { answers, judge } = await resolve.resolve(
      { mentions: [trinity()] },
      [],
    );
    expect(answers[0]).toMatchObject({ verdict: "ambiguous", candidates: [] });
    expect(judge.available).toBe(false);
    expect(judged).toHaveLength(0);
  });
});
