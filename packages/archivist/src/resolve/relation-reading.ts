import {
  BACKWARD_PHRASE,
  FORWARD_PHRASE,
  compareUids,
  exceptionKindOf,
  relationReadings,
  type RelationReadings,
  Uid,
} from "@relica/types";
import type {
  ResolveContext,
  ResolveReading,
} from "@relica/websocket-contracts";
import { LOCATION } from "./candidate-nets";
import { similarity } from "./closeness";
import { type ResolveReads } from "./reads";

/** A relation's wordings by the role each reads first, from `@relica/types` (#1248). */
export async function readingsOf(
  reads: ResolveReads,
  uid: Uid,
  name: string,
): Promise<RelationReadings & { forward: string[]; backward: string[] }> {
  const facts = await reads.factsOf(uid);
  const phrases = (rel: Uid) =>
    facts
      .filter(
        (f) =>
          f.rel_type_uid === rel &&
          f.lh_object_uid === uid &&
          f.rh_object_uid === uid,
      )
      .sort((a, b) => compareUids(a.fact_uid, b.fact_uid))
      .map((f) => f.lh_object_name);
  const forward = phrases(FORWARD_PHRASE);
  const backward = phrases(BACKWARD_PHRASE);
  // 5138 and its subtypes are stored role 2 first; a subtype with an entry
  // of its own (4692, 5880 …) reads by that entry.
  const under5138 = (await reads.coneOf(LOCATION)).has(uid);
  return {
    ...relationReadings(
      uid,
      name,
      forward,
      backward,
      exceptionKindOf(uid) ?? (under5138 ? "stored-role-2-first" : undefined),
    ),
    forward,
    backward,
  };
}

/**
 * How much closer a mention must be to one direction's wordings than to the
 * other's for an unrecorded wording to get a reading (#1310): "is the father
 * of" is 0.81 from "is a father of" (role 1) and about 0.4 from "has as
 * father", but "is married to" is 0.85 from "is married by" (role 2) and 0.73
 * from "is married with" (role 1), too close to tell.
 */
export const READING_MARGIN = 0.2;

/**
 * Which of the matched relation's wordings the mention used, and so which end
 * it puts first: "has as part" (1986 of 1190) puts role 2 first. A mention
 * that is none of the wordings reads like the closest one only when that
 * direction is clearly closer (READING_MARGIN); otherwise there is no reading
 * (undefined), and the caller decides which way round the fact goes.
 */
export async function readingOf(
  reads: ResolveReads,
  uid: Uid,
  name: string,
  mention: string,
): Promise<ResolveReading | undefined> {
  const r = await readingsOf(reads, uid, name);
  const m = mention.trim().replace(/\s+/g, " ").toLowerCase();
  const wordings = [...r.role1First, ...r.role2First].filter(Boolean);
  const via = (phrase: string): ResolveReading["via"] =>
    phrase === name ? "name" : r.forward.includes(phrase) ? "6066" : "1986";
  const reading = (phrase: string): ResolveReading => ({
    first: r.role1First.includes(phrase) ? "role1" : "role2",
    phrase,
    via: via(phrase),
  });
  const exact = wordings.find((w) => w.toLowerCase() === m);
  if (exact) return reading(exact);
  const best = (list: string[]) =>
    list
      .filter(Boolean)
      .map((w) => ({ w, s: similarity(m, w.toLowerCase()) }))
      .sort((a, b) => b.s - a.s)[0];
  const one = best(r.role1First);
  const two = best(r.role2First);
  const top = !two || (one && one.s >= two.s) ? one : two;
  const other = top === one ? two : one;
  if (!top) return undefined;
  if (other && top.s - other.s < READING_MARGIN) return undefined;
  return reading(top.w);
}

/**
 * Whether a relation fits the two ends the document gives (its roles playable
 * by them, either way round). Unknown ends, or roles the relation doesn't
 * declare, never rule it out.
 */
export async function fitsEnds(
  reads: ResolveReads,
  uid: Uid,
  ends: ResolveContext["ends"],
): Promise<boolean> {
  const [a, b] = [ends?.[0]?.uid, ends?.[1]?.uid];
  if (!a || !b) return true;
  const { role1, role2 } = await reads.requiredRoles(uid);
  if (!role1 || !role2) return true;
  const can = (thing: Uid, role: Uid) => reads.canPlay(thing, role);
  const [a1, b2, a2, b1] = await Promise.all([
    can(a, role1.uid),
    can(b, role2.uid),
    can(a, role2.uid),
    can(b, role1.uid),
  ]);
  return (a1 && b2) || (a2 && b1);
}
