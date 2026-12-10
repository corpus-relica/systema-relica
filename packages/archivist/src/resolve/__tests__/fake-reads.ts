import type { HybridSearchInput } from "@relica/websocket-contracts";
import type { HybridHit } from "../../search/search.service";
import type { FactRow, Metadata, ResolveReads } from "../reads";
import { Uid } from "@relica/types";

/** A tiny graph for resolve's unit specs. */
export interface FakeGraph {
  things: Record<
    Uid,
    { name: string; meta: Metadata; definition?: string; collection?: string }
  >;
  facts: Array<[Uid, Uid, string, Uid]>; // lh, rel, phrase, rh
  /** query → uids, in rank order; a function sees the whole input. */
  search?: (
    input: HybridSearchInput,
  ) => Array<{ uid: Uid; trgm?: number; vector?: number }>;
  cones?: Record<Uid, Uid[]>;
  chains?: Record<Uid, string[][]>;
  vectors?: "used" | "skipped" | "unavailable";
  roles?: Record<
    Uid,
    {
      role1: { uid: Uid; name: string } | null;
      role2: { uid: Uid; name: string } | null;
    }
  >;
  /** role → the things that can play it */
  players?: Record<Uid, Uid[]>;
}

export const hitOf = (g: FakeGraph, uid: Uid, sources = {}): HybridHit => ({
  uid,
  name: g.things[uid].name,
  matchedName: g.things[uid].name,
  matchedVia: "1225",
  nature: g.things[uid].meta.nature,
  category: g.things[uid].meta.category,
  definition: g.things[uid].definition ?? "",
  parents: [],
  score: 1,
  sources,
});

export function fakeReads(g: FakeGraph): ResolveReads & { calls: string[] } {
  const calls: string[] = [];
  let n = 1;
  // A name fact relates a thing to itself, the name on the left (#1124).
  const naming = (lh: Uid, rel: Uid, rh: Uid) =>
    lh === rh && ["1981", "1982", "1983", "1986", "6066"].includes(rel);
  const rows: FactRow[] = g.facts.map(([lh, rel, phrase, rh]) => ({
    fact_uid: String(2000000000 + n++),
    lh_object_uid: lh,
    lh_object_name: naming(lh, rel, rh) ? phrase : g.things[lh]?.name ?? lh,
    rel_type_uid: rel,
    rel_type_name: naming(lh, rel, rh) ? "is a name of" : phrase,
    rh_object_uid: rh,
    rh_object_name: g.things[rh]?.name ?? rh,
    partial_definition: rel === "1225" ? g.things[lh]?.definition ?? "" : "",
    collection_name: rel === "1225" ? g.things[lh]?.collection ?? null : null,
  }));
  return {
    calls,
    async search(input) {
      calls.push(`search:${input.query}`);
      const found = g.search?.(input) ?? [];
      return {
        hits: found
          .filter((f) => g.things[f.uid])
          .map((f) => hitOf(g, f.uid, { trgm: f.trgm, vector: f.vector })),
        retrieval: { vectors: g.vectors ?? "used" },
      };
    },
    async factsOf(uid) {
      calls.push(`facts:${uid}`);
      return rows.filter(
        (r) => r.lh_object_uid === uid || r.rh_object_uid === uid,
      );
    },
    async metadata(uids) {
      return new Map(
        uids.filter((u) => g.things[u]).map((u) => [u, g.things[u].meta]),
      );
    },
    async coneOf(uid) {
      return new Set([uid, ...(g.cones?.[uid] ?? [])]);
    },
    async kindChain(uid) {
      return g.chains?.[uid] ?? [];
    },
    async subtypeNames() {
      return [];
    },
    async requiredRoles(uid) {
      return g.roles?.[uid] ?? { role1: null, role2: null };
    },
    async canPlay(thing, role) {
      return g.players?.[role]?.includes(thing) ?? false;
    },
  };
}

const person = (
  name: string,
  definition?: string,
): FakeGraph["things"][Uid] => ({
  name,
  meta: { nature: "individual", category: "physical-object" },
  definition,
  collection: "resolve lab",
});

/** Two Trinitys: one on Morpheus's ship, a nurse at a hospital. */
export const twoTrinitys: FakeGraph = {
  things: {
    1: person("Trinity", "a hacker in Morpheus's crew"),
    2: person("Trinity", "a night nurse at St. Mary's hospital"),
    3: person("Morpheus", "captain of the Nebuchadnezzar"),
    4: {
      name: "Nebuchadnezzar",
      meta: { nature: "individual", category: "physical-object" },
    },
    5: {
      name: "St. Mary's hospital",
      meta: { nature: "individual", category: "physical-object" },
    },
    6: {
      name: "the crew talks on the ship",
      meta: { nature: "individual", category: "occurrence" },
    },
    7: person("Neo", "a hacker who is woken out of the Matrix"),
    990013: {
      name: "woman",
      meta: { nature: "kind", category: "physical-object" },
    },
  },
  facts: [
    ["1", "1225", "is classified as a", "990013"],
    ["2", "1225", "is classified as a", "990013"],
    ["1", "5138", "is located in", "4"],
    ["3", "5138", "is located in", "4"],
    ["2", "5138", "is located in", "5"],
    ["6", "5644", "has as participant", "1"],
    ["6", "5644", "has as participant", "3"],
    ["6", "5644", "has as participant", "7"],
  ],
  search: (input) => {
    if (/hacker/i.test(input.query))
      return [
        { uid: "1", vector: 0.78 },
        { uid: "7", vector: 0.66 },
      ];
    if (/trinity/i.test(input.query))
      return [
        { uid: "2", trgm: 1 },
        { uid: "1", trgm: 1 },
      ];
    if (/morpheus/i.test(input.query)) return [{ uid: "3", trgm: 1 }];
    if (/^neo/i.test(input.query)) return [{ uid: "7", trgm: 1 }];
    return [];
  },
};
