import {
  RESOLVE_MAX_CANDIDATES,
  type ResolveMention,
  type ResolveNet,
} from "@relica/websocket-contracts";
import type { HybridHit } from "../search/search.service";
import { CandidatePool, type Candidate } from "./candidate-pool";
import { close, similarity } from "./closeness";
import { mentionVariants } from "./mention-normalise";
import { uidOf, type FactRow, type Metadata, type ResolveReads } from "./reads";
import { dropsValues, isPlainValue, searchFilterOf } from "./want-filter";
import { Uid } from "@relica/types";

/** How many hits each name search asks for. */
const NAME_LIMIT = 10;
/** How many of a related name's hits stand for it ("Morpheus" → its likeliest things). */
const ANCHORS_PER_NAME = 3;
/** How many of another mention's candidates feed cross-feeding. */
const ANCHORS_PER_MENTION = 2;

/** A thing's own names and definitions: never walked as neighbours. */
export const DEFINING = [1146, 1225, 1726];
export const NAME_FAMILY = "1980";
/** Walked a second step: an occurrence's participants, a place's occupants. */
export const INVOLVEMENT = "4767";
export const LOCATION = "5138";

export interface Kinds {
  skip: Set<Uid>;
  through: Set<Uid>;
}

/** The relation families the neighbour walk needs, from the taxonomy cache. */
export async function kindsOf(reads: ResolveReads): Promise<Kinds> {
  const [names, involvement, location] = await Promise.all([
    reads.coneOf(NAME_FAMILY),
    reads.coneOf(INVOLVEMENT),
    reads.coneOf(LOCATION),
  ]);
  return {
    skip: new Set([...DEFINING, ...names]),
    through: new Set([...involvement, ...location]),
  };
}

export const otherEnd = (f: FactRow, uid: Uid): [number, string] =>
  uidOf(f.lh_object_uid) === uid
    ? [uidOf(f.rh_object_uid), f.rh_object_name]
    : [uidOf(f.lh_object_uid), f.lh_object_name];

/**
 * One step out from a thing, and a second step through an occurrence or a place
 * (Trinity → the ship → Morpheus). Never through names, kinds or definitions:
 * through a kind everything is connected.
 */
export async function neighbours(
  reads: ResolveReads,
  kinds: Kinds,
  uid: Uid,
): Promise<Map<Uid, string>> {
  const out = new Map<Uid, string>();
  const second: number[] = [];
  for (const f of await reads.factsOf(uid)) {
    if (kinds.skip.has(uidOf(f.rel_type_uid))) continue;
    const [o, name] = otherEnd(f, uid);
    if (o === uid) continue;
    out.set(o, name);
    if (kinds.through.has(uidOf(f.rel_type_uid))) second.push(o);
  }
  const via = await Promise.all(
    second.map((o) => reads.factsOf(o).then((fs) => [o, fs] as const)),
  );
  for (const [o, facts] of via) {
    for (const g of facts) {
      if (!kinds.through.has(uidOf(g.rel_type_uid))) continue;
      const [p, name] = otherEnd(g, o);
      if (p !== uid && p !== o && !out.has(p)) out.set(p, name);
    }
  }
  return out;
}

/** Whether a thing found by neighbourhood fits the slot, roughly. */
function fits(meta: Metadata | undefined, m: ResolveMention): boolean {
  if (!meta) return false;
  switch (m.want) {
    case "individual":
      return meta.nature === "individual";
    case "kind":
      return meta.nature === "kind";
    case "relation":
      return meta.nature === "kind" && meta.category === "relation";
    case "value":
      return meta.nature === "qualification";
    case "any":
      return !isPlainValue(meta);
  }
}

/**
 * One search:hybrid. `vectors: false` asks for names only: a call fires many
 * searches at once, and each asking NOUS for its term's vector trips search's
 * pause on slow embeds (3 in a row over 0.8 s), after which every search of
 * every mention reads `unavailable` and none can be `probably-new`.
 */
export async function search(
  reads: ResolveReads,
  query: string,
  m: Pick<ResolveMention, "want" | "under">,
  { vectors = true }: { vectors?: boolean } = {},
) {
  const r = await reads.search({
    query,
    limit: NAME_LIMIT,
    ...searchFilterOf(m.want, m.under),
    ...(vectors ? {} : { vectors: false }),
  });
  const hits = dropsValues(m.want)
    ? r.hits.filter((h) => !isPlainValue(h))
    : r.hits;
  return { hits, vectors: r.retrieval.vectors };
}

/**
 * The mention as written, by name and meaning; its tidied variants by name
 * only. `meaning: false` (a related name's own search) asks names only.
 * Only searches that asked for meaning count towards the mention's retrieval.
 */
export async function nameNet(
  reads: ResolveReads,
  pool: CandidatePool,
  m: ResolveMention,
  { meaning = true }: { meaning?: boolean } = {},
) {
  const found = await Promise.all(
    mentionVariants(m.mention).map((q, i) =>
      search(reads, q, m, { vectors: meaning && i === 0 }),
    ),
  );
  found.forEach(({ hits, vectors }, i) =>
    pool.add("name", hits, meaning && i === 0 ? vectors : undefined),
  );
}

export async function descriptionNet(
  reads: ResolveReads,
  pool: CandidatePool,
  m: ResolveMention,
) {
  const description = m.context?.description?.trim();
  if (!description) return;
  const { hits, vectors } = await search(reads, description, m);
  pool.add("description", hits, vectors);
}

/** A related thing's likeliest UIDs: its own, or its name's best hits. */
async function anchorsOf(
  reads: ResolveReads,
  related: { name: string; uid?: Uid },
) {
  if (related.uid) return [related.uid];
  const pool = new CandidatePool();
  await nameNet(
    reads,
    pool,
    { mention: related.name, want: "any" },
    { meaning: false },
  );
  return pool.ranked(ANCHORS_PER_NAME).map((c) => c.uid);
}

async function neighbourCandidates(
  reads: ResolveReads,
  kinds: Kinds,
  pool: CandidatePool,
  net: ResolveNet,
  m: ResolveMention,
  anchors: Uid[],
) {
  const named = new Map<Uid, string>();
  for (const anchor of anchors) {
    for (const [u, name] of await neighbours(reads, kinds, anchor)) {
      if (close(m.mention, name) && !named.has(u)) named.set(u, name);
    }
  }
  if (!named.size) return;
  const meta = await reads.metadata([...named.keys()]);
  const lower = m.mention.toLowerCase();
  const hits: HybridHit[] = [...named]
    .filter(([u]) => fits(meta.get(u), m))
    .sort(
      ([, a], [, b]) =>
        similarity(lower, b.toLowerCase()) - similarity(lower, a.toLowerCase()),
    )
    .map(([uid, name]) => ({
      uid,
      name,
      matchedName: name,
      matchedVia: 0,
      nature: meta.get(uid)!.nature,
      category: meta.get(uid)!.category,
      definition: "",
      parents: [],
      score: 0,
      sources: {},
    }));
  pool.add(net, hits);
}

export async function neighbourNet(
  reads: ResolveReads,
  kinds: Kinds,
  pool: CandidatePool,
  m: ResolveMention,
) {
  const related = m.context?.related ?? [];
  if (!related.length) return;
  const anchors = (
    await Promise.all(related.map((r) => anchorsOf(reads, r)))
  ).flat();
  await neighbourCandidates(reads, kinds, pool, "neighbour", m, [
    ...new Set(anchors),
  ]);
}

export interface MentionCandidates {
  mention: ResolveMention;
  pool: CandidatePool;
  candidates: Candidate[];
}

/**
 * Every net, for a batch of mentions from one document: name, description and
 * neighbours per mention, then cross-feeding from the other mentions' best
 * candidates. Each mention keeps its best RESOLVE_MAX_CANDIDATES.
 */
export async function findCandidates(
  reads: ResolveReads,
  mentions: ResolveMention[],
): Promise<MentionCandidates[]> {
  const kinds = await kindsOf(reads);
  const pools = await Promise.all(
    mentions.map(async (m) => {
      const pool = new CandidatePool();
      await Promise.all([
        nameNet(reads, pool, m),
        descriptionNet(reads, pool, m),
        neighbourNet(reads, kinds, pool, m),
      ]);
      return pool;
    }),
  );
  const tops = pools.map((p) =>
    p.ranked(ANCHORS_PER_MENTION).map((c) => c.uid),
  );
  await Promise.all(
    mentions.map((m, i) => {
      const anchors = mentions.flatMap((other, j) =>
        j !== i && other.mention !== m.mention ? tops[j] : [],
      );
      return anchors.length
        ? neighbourCandidates(reads, kinds, pools[i], "cross", m, [
            ...new Set(anchors),
          ])
        : undefined;
    }),
  );
  return mentions.map((mention, i) => ({
    mention,
    pool: pools[i],
    candidates: pools[i].ranked(RESOLVE_MAX_CANDIDATES),
  }));
}
