import { EvalCase, Ref, isRelicaRef } from "./types";
import { ResolvedCase } from "./metrics";
import { Uid, uidOrderSql } from "@relica/types";
import { publicCollectionsQuery } from "../src/fact/public-collections";

export interface GraphLookup {
  /**
   * Answers the things named `name` that are a kind of, an individual of or a
   * value of something named `kind`.
   */
  findRelica(name: string, kind: string): Promise<Uid[]>;
  /** Answers every name the thing carries on the left of a fact. */
  namesOf(uid: Uid): Promise<string[]>;
  /**
   * Whether a fact with the thing on the left is global or in one of the
   * collections of `scope`.
   */
  visibleIn(uid: Uid, scope: Uid[]): Promise<boolean>;
  /** Answers the public collections. */
  publicCollections(): Promise<Uid[]>;
}

export interface RefProblem {
  caseId: string;
  field: string;
  ref: Ref;
  problem: string;
}

export interface Resolution {
  uid: Uid | null;
  drift?: string;
  problem?: string;
}

export async function resolveRef(
  lookup: GraphLookup,
  ref: Ref,
): Promise<Resolution> {
  if (!isRelicaRef(ref)) return { uid: ref.uid };
  const found = await lookup.findRelica(ref.name, ref.kind);
  if (found.length === 0)
    return { uid: null, problem: `no "${ref.name}" under "${ref.kind}"` };
  if (found.includes(ref.pin)) return { uid: ref.pin };
  if (found.length > 1)
    return {
      uid: null,
      problem: `"${ref.name}" under "${ref.kind}" is ${found.join(", ")}, none of them the pin ${ref.pin}`,
    };
  return {
    uid: found[0],
    drift: `"${ref.name}" is ${found[0]} now, pinned ${ref.pin}`,
  };
}

export interface CaseResolution {
  resolved: ResolvedCase;
  valuesOf?: Uid;
  problems: RefProblem[];
  drift: string[];
}

export async function resolveCase(
  lookup: GraphLookup,
  c: EvalCase,
): Promise<CaseResolution> {
  const problems: RefProblem[] = [];
  const drift: string[] = [];
  const resolveAll = async (field: string, refs: Ref[] = []) => {
    const uids: Uid[] = [];
    for (const ref of refs) {
      const r = await resolveRef(lookup, ref);
      if (r.problem)
        problems.push({ caseId: c.id, field, ref, problem: r.problem });
      if (r.drift) drift.push(`${c.id} ${field}: ${r.drift}`);
      if (r.uid !== null) uids.push(r.uid);
    }
    return uids;
  };
  const expect = await resolveAll("expect", c.expect);
  const acceptable = await resolveAll("acceptable", c.acceptable);
  const forbid = await resolveAll("forbid", c.forbid);
  const [valuesOf] = c.valuesOf
    ? await resolveAll("valuesOf", [c.valuesOf])
    : [];
  return {
    resolved: { case: c, expect, acceptable, forbid },
    ...(valuesOf !== undefined ? { valuesOf } : {}),
    problems,
    drift,
  };
}

/** Answers the collections Benson can see: his own and the public ones. */
export async function scopeOf(
  lookup: GraphLookup,
  ownCollection: Uid,
): Promise<Uid[]> {
  return [ownCollection, ...(await lookup.publicCollections())];
}

/**
 * Answers every problem with a set against today's data: a ref that doesn't
 * resolve, a library thing that lost its recorded name, a right answer Benson
 * can't see, or a forbidden one he can. A moved pin is reported as drift, not
 * as a problem.
 */
export async function verifyCases(
  lookup: GraphLookup,
  cases: EvalCase[],
  scope: Uid[],
): Promise<{ problems: RefProblem[]; drift: string[] }> {
  const problems: RefProblem[] = [];
  const drift: string[] = [];
  for (const c of cases) {
    const r = await resolveCase(lookup, c);
    problems.push(...r.problems);
    drift.push(...r.drift);
    const fields: [string, Ref[] | undefined, boolean][] = [
      ["expect", c.expect, true],
      ["acceptable", c.acceptable, true],
      ["valuesOf", c.valuesOf && [c.valuesOf], true],
      ["forbid", c.forbid, false],
    ];
    for (const [field, refs, mustSee] of fields)
      for (const ref of refs ?? []) {
        const { uid } = await resolveRef(lookup, ref);
        if (uid === null) continue;
        const names = await lookup.namesOf(uid);
        if (names.length === 0) {
          problems.push({
            caseId: c.id,
            field,
            ref,
            problem: `${uid} has no facts`,
          });
          continue;
        }
        if (!isRelicaRef(ref) && !names.includes(ref.name))
          problems.push({
            caseId: c.id,
            field,
            ref,
            problem: `${uid} isn't named "${ref.name}" any more`,
          });
        const visible = await lookup.visibleIn(uid, scope);
        if (mustSee && !visible)
          problems.push({
            caseId: c.id,
            field,
            ref,
            problem: `${uid} is hidden from benson`,
          });
        if (!mustSee && visible)
          problems.push({
            caseId: c.id,
            field,
            ref,
            problem: `${uid} is visible to benson, so forbidding it tests nothing`,
          });
      }
  }
  return { problems, drift };
}

type Row = Record<string, unknown>;

export function pgLookup(pool: {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Row[] }>;
}): GraphLookup {
  const uids = (rows: Row[]) => rows.map((r) => r.uid as Uid);
  return {
    async findRelica(name, kind) {
      const { rows } = await pool.query(
        `SELECT lh_object_uid AS uid FROM facts
          WHERE lh_object_name = $1 AND rh_object_name = $2
            AND rel_type_uid IN ('1146', '1225', '1726')
          GROUP BY lh_object_uid
          ORDER BY ${uidOrderSql("lh_object_uid")}`,
        [name, kind],
      );
      return uids(rows);
    },
    async namesOf(uid) {
      const { rows } = await pool.query(
        `SELECT DISTINCT lh_object_name AS name FROM facts WHERE lh_object_uid = $1`,
        [uid],
      );
      return rows.map((r) => String(r.name));
    },
    async visibleIn(uid, scope) {
      const { rows } = await pool.query(
        `SELECT 1 FROM facts WHERE lh_object_uid = $1
            AND (collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
          LIMIT 1`,
        [uid, scope],
      );
      return rows.length > 0;
    },
    async publicCollections() {
      const { rows } = await pool.query(publicCollectionsQuery);
      return uids(rows);
    },
  };
}
