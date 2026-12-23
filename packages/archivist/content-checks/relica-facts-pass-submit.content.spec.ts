import { Pool } from "pg";
import Redis from "ioredis";
import { e2ePool, e2eRedis } from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * Relica's own facts pass Submit's check on the library — content check (#21)
 *
 * Every fact Relica wrote goes through the check `fact:submitBatch` runs
 * before writing (`FactService.checkBatch`): names, relation phrases,
 * required roles and who can play them. Relica's facts are those in a Relica
 * collection (a collection UID of 1,000,000,000 or more,
 * `isLibraryCollection`'s other side) and the rows its 900 files add to
 * library collections (author "Relica (#n)"). On a fresh install they are
 * seeds 099, 199 and the 900 files; they must name the 2020 library, so a
 * 2012 kind, relation or role that 2020 dropped or moved shows here as a
 * refusal, naming the fact.
 *
 * Left out: a method's wiring to the kind it is mounted on (`kind > 2069 >
 * method`, `kind > 1727 > method`). Method authoring writes it directly,
 * without Submit's check (MethodAuthorService), and a mount on 730000
 * "anything" or 2850 "relation" isn't an aspect possession Gellish 2020's
 * roles allow: it is Relica's convention for "this kind has this method".
 * Left out too: a collection's classification (`collection > 1225 > 970178
 * "collection of ideas"` or a kind of it). Relica's collection code writes
 * it directly (SubmissionService), and on Gellish 2020 970178 is a plural
 * object under "concept", not an individual thing, so 1225's first role
 * refuses it; the library classifies its own 78 collections the same way.
 *
 * Known, until #47: on Gellish 2020, 970028 proposition and 491285
 * statement are values of communicative intent (a quality), no longer
 * information, so Relica's tort kinds (kinds of proposition) and the
 * content `say` writes (a value of statement) can't be presented, included
 * or described like information. A refusal whose fact has such a thing at
 * either end is listed apart and doesn't fail the check; #47 removes this.
 *
 * Set aside: the context "SRLC:General" (UID 9999999999), which most seeded
 * facts carry and no fact defines. Submit refuses a new fact that names it, as
 * it does anything undefined, so each such fact is checked without its context;
 * the rest of it is checked like any other.
 *
 * The check runs as an admin who sees every collection, so Relica's own
 * relation phrases count. Duplicates are not looked for (a stored fact would
 * match itself); `seed duplicates` below finds identical facts in SQL.
 *
 * Content check (#1056): reads the snapshot, writes nothing. A failure is a
 * finding about Relica's seeds.
 */
describe("Relica's own facts pass Submit's check — content check (#21)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  const CHUNK = 200;
  const UNDEFINED_CONTEXT = "9999999999";

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis({ lazyConnect: true });
    await redis.connect();
    s = await buildMethodServices(redis);
  });

  afterAll(async () => {
    await pgPool?.end();
    redis?.disconnect();
    await (s?.graphService as any)?.pgPool?.end();
  });

  it("every fact in a Relica collection passes Submit's check", async () => {
    const collections = (
      await pgPool.query<{ c: string }>(
        "SELECT DISTINCT collection_uid c FROM facts WHERE collection_uid IS NOT NULL",
      )
    ).rows.map((r) => r.c);
    const rows = (
      await pgPool.query(
        `SELECT * FROM facts
          WHERE (length(collection_uid) >= 10 OR author LIKE 'Relica (#%')
            AND NOT (rel_type_uid IN ('2069', '1727') AND rh_object_uid IN (
                  SELECT m.lh_object_uid FROM facts m
                    JOIN facts k ON k.lh_object_uid = m.rh_object_uid
                   WHERE m.rel_type_uid = '1225' AND k.rel_type_uid = '1146'
                     AND k.lh_object_name = 'Relica method definition'
                     AND k.rh_object_uid = '911621'))
            AND NOT (rel_type_uid = '1225' AND (rh_object_uid = '970178' OR rh_object_uid IN (
                  SELECT lh_object_uid FROM facts
                   WHERE rel_type_uid = '1146' AND rh_object_uid = '970178')))
          ORDER BY length(fact_uid), fact_uid`,
      )
    ).rows;
    expect(rows.length).toBeGreaterThan(0);

    const statementLike = new Set(
      (
        await pgPool.query<{ u: string }>(
          `WITH RECURSIVE k(u) AS (
             SELECT u COLLATE "C" FROM (VALUES ('970028'), ('491285')) v(u)
             UNION
             SELECT f.lh_object_uid FROM facts f JOIN k ON f.rh_object_uid = k.u
              WHERE f.rel_type_uid IN ('1146', '1225', '1726'))
           SELECT u FROM k`,
        )
      ).rows.map((r) => r.u),
    );
    const known: string[] = [];
    const refused: string[] = [];
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const copies = chunk.map((r) => ({
        ...r,
        lh_context_uid:
          r.lh_context_uid === UNDEFINED_CONTEXT ? null : r.lh_context_uid,
      }));
      const verdict = await s.factService.checkBatch(copies, collections);
      if (verdict.valid) continue;
      if (!verdict.validationErrors?.length) {
        refused.push(`chunk ${i}: ${verdict.message}`);
        continue;
      }
      for (const e of verdict.validationErrors) {
        const r = chunk[e.index];
        const list =
          statementLike.has(r.lh_object_uid) ||
          statementLike.has(r.rh_object_uid)
            ? known
            : refused;
        list.push(
          `${r.fact_uid} [${r.collection_name}] ${r.lh_object_uid} ${r.lh_object_name} > ` +
            `${r.rel_type_uid} ${r.rel_type_name} > ${r.rh_object_uid} ${r.rh_object_name}: ` +
            `${e.field}: ${e.message}`,
        );
      }
    }
    if (known.length) {
      console.log(
        `${known.length} refused, known until #47 (statements and propositions):\n${known.join("\n")}`,
      );
    }
    if (refused.length) {
      console.log(
        `${refused.length} refused of ${rows.length}:\n${refused.join("\n")}`,
      );
    }
    expect(refused).toEqual([]);
  }, 600_000);

  it("seed duplicates: no two Relica facts are the same triple in one collection", async () => {
    const dups = (
      await pgPool.query(
        `SELECT collection_uid, lh_object_uid, rel_type_uid, rh_object_uid,
                lh_object_name, string_agg(fact_uid, ',' ORDER BY fact_uid) uids
           FROM facts
          WHERE length(collection_uid) >= 10
            AND lh_object_uid <> rh_object_uid
          GROUP BY 1, 2, 3, 4, 5
         HAVING count(*) > 1`,
      )
    ).rows.map(
      (r) =>
        `${r.lh_object_name} ${r.lh_object_uid} > ${r.rel_type_uid} > ${r.rh_object_uid} in ${r.collection_uid}: ${r.uids}`,
    );
    expect(dups).toEqual([]);
  });
});
