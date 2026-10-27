import { relationReadings, type RelationReadings } from "@relica/types";
import type {
  ResolveContext,
  ResolveReading,
} from "@relica/websocket-contracts";
import { LOCATION } from "./candidate-nets";
import { similarity } from "./closeness";
import { uidOf, type ResolveReads } from "./reads";

/** A relation's wordings by the role each reads first, from `@relica/types` (#1248). */
export async function readingsOf(
  reads: ResolveReads,
  uid: number,
  name: string,
): Promise<RelationReadings & { synonyms: string[]; inverses: string[] }> {
  const facts = await reads.factsOf(uid);
  const phrases = (rel: number) =>
    facts
      .filter(
        (f) =>
          uidOf(f.rel_type_uid) === rel &&
          uidOf(f.lh_object_uid) === uid &&
          uidOf(f.rh_object_uid) === uid,
      )
      .sort((a, b) => uidOf(a.fact_uid) - uidOf(b.fact_uid))
      .map((f) => f.lh_object_name);
  const synonyms = phrases(1981);
  const inverses = phrases(1986);
  // 5138 and its subtypes read their name and 1981 phrases role 2 first.
  const under5138 = (await reads.coneOf(LOCATION)).has(uid);
  return {
    ...relationReadings(
      uid,
      name,
      synonyms,
      inverses,
      under5138 ? "stored-role-2-first" : undefined,
    ),
    synonyms,
    inverses,
  };
}

/**
 * Which of the matched relation's wordings the mention used, and so which end
 * it puts first: "has as part" (1986 of 1190) puts role 2 first.
 */
export async function readingOf(
  reads: ResolveReads,
  uid: number,
  name: string,
  mention: string,
): Promise<ResolveReading> {
  const r = await readingsOf(reads, uid, name);
  const m = mention.trim().toLowerCase();
  const wordings = [...r.role1First, ...r.role2First].filter(Boolean);
  const phrase = wordings.reduce((best, w) => {
    const score = (x: string) =>
      x.toLowerCase() === m ? 2 : similarity(m, x.toLowerCase());
    return score(w) > score(best) ? w : best;
  }, wordings[0] ?? name);
  const via =
    phrase === name ? "name" : r.synonyms.includes(phrase) ? "1981" : "1986";
  return {
    first: r.role1First.includes(phrase) ? "role1" : "role2",
    phrase,
    via,
  };
}

/**
 * Whether a relation fits the two ends the document gives (its roles playable
 * by them, either way round). Unknown ends, or roles the relation doesn't
 * declare, never rule it out.
 */
export async function fitsEnds(
  reads: ResolveReads,
  uid: number,
  ends: ResolveContext["ends"],
): Promise<boolean> {
  const [a, b] = [ends?.[0]?.uid, ends?.[1]?.uid];
  if (!a || !b) return true;
  const { role1, role2 } = await reads.requiredRoles(uid);
  if (!role1 || !role2) return true;
  const can = (thing: number, role: number) => reads.canPlay(thing, role);
  const [a1, b2, a2, b1] = await Promise.all([
    can(a, role1.uid),
    can(b, role2.uid),
    can(a, role2.uid),
    can(b, role1.uid),
  ]);
  return (a1 && b2) || (a2 && b1);
}
