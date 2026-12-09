import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { GraphServicePg } from "../graph.service.pg";
import { byFactUid, byUid } from "../uid-order";
import { e2ePool } from "../../../test/e2e/harness";

/**
 * #30: what the graph service answers on a text install. Each case here is a
 * failure that gives no error (#14's spike): a UID read as a number, or
 * ordered as plain text.
 */
describe("the graph service on text UIDs — E2E (#30)", () => {
  let pgPool: Pool;
  let graph: GraphServicePg;

  beforeAll(() => {
    pgPool = e2ePool();
    graph = new GraphServicePg(new ConfigService());
  });

  afterAll(async () => {
    await (graph as any)?.pgPool?.end?.();
    await pgPool?.end();
  });

  it("answers every UID column as the text Postgres holds", async () => {
    const [stored] = await graph.execQuery<Record<string, unknown>>(
      `SELECT fact_uid, lh_object_uid, rel_type_uid, rh_object_uid, collection_uid
         FROM facts WHERE rel_type_uid = '1146' AND collection_uid IS NOT NULL
        LIMIT 1`,
    );
    for (const column of [
      "fact_uid",
      "lh_object_uid",
      "rel_type_uid",
      "rh_object_uid",
      "collection_uid",
    ]) {
      expect(typeof stored[column]).toBe("string");
    }
    expect(stored.rel_type_uid).toBe("1146");
  });

  it("answers a # number UID as written, in a row and in an array", async () => {
    const rows = await graph.execQuery<{
      lh_object_uid: string;
      uom_uid: string | null;
      uids: string[];
    }>(
      `SELECT $1::text AS lh_object_uid, NULL::text AS uom_uid, $2::text[] AS uids`,
      ["#34E-1", ["#340E-2", "#-5", "730000"]],
    );
    expect(rows).toEqual([
      {
        lh_object_uid: "#34E-1",
        uom_uid: null,
        uids: ["#340E-2", "#-5", "730000"],
      },
    ]);
  });

  it("'lowest fact UID' is 999 before 1000, which plain text order gets wrong", async () => {
    const facts = `(VALUES ('1000'), ('999'), ('2000000001'), ('10')) AS f(fact_uid)`;
    const lowestFirst = await graph.execQuery<{ fact_uid: string }>(
      `SELECT fact_uid FROM ${facts} ORDER BY ${byFactUid()}`,
    );
    expect(lowestFirst.map((row) => row.fact_uid)).toEqual([
      "10",
      "999",
      "1000",
      "2000000001",
    ]);
    const highestFirst = await graph.execQuery<{ fact_uid: string }>(
      `SELECT fact_uid FROM ${facts} ORDER BY ${byFactUid("fact_uid", true)} LIMIT 1`,
    );
    expect(highestFirst[0].fact_uid).toBe("2000000001");

    // What the fix is for: text order alone puts '1000' first.
    const asText = await graph.execQuery<{ fact_uid: string }>(
      `SELECT fact_uid FROM ${facts} ORDER BY fact_uid COLLATE "C" LIMIT 1`,
    );
    expect(asText[0].fact_uid).toBe("10");
    const secondAsText = await graph.execQuery<{ fact_uid: string }>(
      `SELECT fact_uid FROM ${facts} ORDER BY fact_uid COLLATE "C" OFFSET 1 LIMIT 1`,
    );
    expect(secondAsText[0].fact_uid).toBe("1000");
  });

  it("orders entity UIDs with # numbers among them: digits by size, then the numbers", async () => {
    const things = `(VALUES ('730000'), ('#34E-1'), ('999'), ('#-5'), ('1000')) AS t(uid)`;
    const ordered = await graph.execQuery<{ uid: string }>(
      `SELECT uid FROM ${things} ORDER BY ${byUid("uid")}`,
    );
    // Digit UIDs in number order, then the numbers (shorter first).
    expect(ordered.map((row) => row.uid)).toEqual([
      "999",
      "1000",
      "730000",
      "#-5",
      "#34E-1",
    ]);
  });
});
