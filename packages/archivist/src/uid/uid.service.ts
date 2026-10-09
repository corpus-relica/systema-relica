import { Injectable, OnModuleInit } from "@nestjs/common";
import { GraphServicePg } from "../graph/graph.service.pg";
import { noteMinted } from "../graph/transaction-scope";

/**
 * PostgreSQL implementation of UID Service
 * Manages unique ID generation for facts and entities.
 *
 * Allocation is backed by Postgres sequences (fact_uid_seq / entity_uid_seq,
 * created by db migration 002) rather than in-memory counters, so every
 * writer against the same database — the live Archivist, E2E suites that
 * construct their own UIDService, tooling — draws from a single authority and
 * out-of-band writes can never stale a running process (#926).
 *
 * Ranges (enforced by the sequences' MINVALUE/MAXVALUE):
 *   entity UIDs (lh_object_uid / rh_object_uid): 1,000,000,001 .. 1,999,999,999
 *   fact UIDs (fact_uid):                        2,000,000,001 .. 2,999,999,999
 * Range exhaustion surfaces as Postgres "reached maximum value" on nextval.
 */
@Injectable()
export class UIDService implements OnModuleInit {
  private static readonly FACT_SEQ = "fact_uid_seq";
  private static readonly ENTITY_SEQ = "entity_uid_seq";

  private static readonly FACT_MIN = 2000000000;
  private static readonly FACT_MAX = 2999999999;
  private static readonly ENTITY_MIN = 1000000000;
  private static readonly ENTITY_MAX = 1999999999;

  constructor(private readonly graphService: GraphServicePg) {}

  async onModuleInit() {
    // Belt-and-braces: push the sequences forward past any facts written while
    // this process (or the sequences themselves) didn't exist — e.g. a restored
    // dump or a surgical INSERT done with Archivist down. Never moves backward.
    // Fails loudly if the sequences are missing (run db migration 002).
    await this.syncWithDatabase();

    const [factNext, entityNext] = await Promise.all([
      this.peekNext(UIDService.FACT_SEQ),
      this.peekNext(UIDService.ENTITY_SEQ),
    ]);
    console.log(
      `UIDService (PostgreSQL) initialized — next fact UID: ${factNext}, next entity UID: ${entityNext}`,
    );
  }

  /**
   * Reserve UIDs for fact_uid column (facts/relationships).
   * Atomic across processes: allocation is a Postgres nextval.
   */
  async reserveFactUID(n = 1): Promise<number[]> {
    return this.allocate(UIDService.FACT_SEQ, n);
  }

  /**
   * Reserve UIDs for entity columns (lh_object_uid, rh_object_uid).
   * Atomic across processes: allocation is a Postgres nextval.
   */
  async reserveEntityUID(n = 1): Promise<number[]> {
    const uids = await this.allocate(UIDService.ENTITY_SEQ, n);
    noteMinted(uids);
    return uids;
  }

  /**
   * Get the highest fact UID handed out by the sequence so far.
   * (Range floor if nothing has been allocated yet.)
   */
  async getFactUidHighest(): Promise<number> {
    return (await this.peekNext(UIDService.FACT_SEQ)) - 1;
  }

  /**
   * Get the highest entity UID handed out by the sequence so far.
   * (Range floor if nothing has been allocated yet.)
   */
  async getEntityUidHighest(): Promise<number> {
    return (await this.peekNext(UIDService.ENTITY_SEQ)) - 1;
  }

  /**
   * Push both sequences forward to at least the current DB max — never
   * backward. Called at startup and via uid:calibrate-counters after bulk
   * loaders (Prism seed) that write UIDs without going through the sequences.
   */
  async syncWithDatabase(): Promise<void> {
    await this.syncSequence(
      UIDService.FACT_SEQ,
      `SELECT COALESCE(MAX(fact_uid), 0) as max_uid
         FROM facts
        WHERE fact_uid BETWEEN $1 AND $2`,
      [UIDService.FACT_MIN, UIDService.FACT_MAX],
    );

    // Per-column range filters: a combined OR-query's MAX can pick an
    // out-of-range value from the row's other column.
    await this.syncSequence(
      UIDService.ENTITY_SEQ,
      `SELECT GREATEST(
                COALESCE((SELECT MAX(lh_object_uid) FROM facts
                           WHERE lh_object_uid BETWEEN $1 AND $2), 0),
                COALESCE((SELECT MAX(rh_object_uid) FROM facts
                           WHERE rh_object_uid BETWEEN $1 AND $2), 0)
              ) as max_uid`,
      [UIDService.ENTITY_MIN, UIDService.ENTITY_MAX],
    );
  }

  private async allocate(seq: string, n: number): Promise<number[]> {
    const rows = await this.graphService.execQuery(
      `SELECT nextval('${seq}') as uid FROM generate_series(1, $1)`,
      [n],
    );
    return rows.map((row: { uid: string | number }) => Number(row.uid));
  }

  /** Next value the sequence would hand out, without consuming it. */
  private async peekNext(seq: string): Promise<number> {
    const rows = await this.graphService.execQuery(
      `SELECT last_value, is_called FROM ${seq}`,
      [],
    );
    const lastValue = Number(rows[0].last_value);
    return rows[0].is_called ? lastValue + 1 : lastValue;
  }

  private async syncSequence(
    seq: string,
    maxQuery: string,
    params: number[],
  ): Promise<void> {
    const rows = await this.graphService.execQuery(maxQuery, params);
    const dbMax = Number(rows?.[0]?.max_uid ?? 0);
    const seqNext = await this.peekNext(seq);

    // dbMax + 1 > seqNext implies dbMax >= the sequence MINVALUE, so the
    // setval below can never violate the range floor.
    if (dbMax + 1 > seqNext) {
      await this.graphService.execQuery(`SELECT setval('${seq}', $1, true)`, [
        dbMax,
      ]);
      console.log(
        `UIDService: ${seq} synced forward, next value: ${dbMax + 1}`,
      );
    }
  }
}
