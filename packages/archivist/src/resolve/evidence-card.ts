import type { EvidenceCard, ResolveMention } from "@relica/websocket-contracts";
import type { Candidate } from "./candidate-pool";
import { otherEnd, type Kinds } from "./candidate-nets";
import { close } from "./closeness";
import { uidOf, type FactRow, type ResolveReads } from "./reads";
import { readingsOf } from "./relation-reading";
import { Uid } from "@relica/types";

/** At most this many facts on a card. */
export const CARD_FACTS = 10;
const SUBTYPES = 5;
const NAMING = new Set([1981, 1982, 1983, 1986]);
const SYMBOL = "5523";
const DEFINING = new Set([1146, 1225, 1726]);
/** Facts that describe a thing: aspects, place, occurrences, ownership, parts, values, time. */
const DESCRIBING = new Set([
  1727, 5138, 5644, 4767, 4907, 1190, 1260, 5020, 5025, 4872,
]);

const quoted = (name: string) =>
  name && name.includes(" ") ? `‹${name}›` : name || "?";

/** A fact as its stored sentence: the stored phrase already says which end is which (#1248). */
export function sentence(f: FactRow): string {
  const s = `${quoted(f.lh_object_name)} ${f.rel_type_name} ${quoted(f.rh_object_name)}`;
  return f.uom_name ? `${s} ${f.uom_name}` : s;
}

const own = (f: FactRow, uid: Uid) =>
  uidOf(f.lh_object_uid) === uid && uidOf(f.rh_object_uid) === uid;

/**
 * What the judge sees about one candidate (#1309, resolve lab L4), from the
 * caller's collections only: names, what it is, its definition and collection,
 * a relation's readings and roles, its facts (those touching the mention's
 * related things first, directly or through a shared scene or place), and how
 * it was found.
 */
export async function evidenceCard(
  reads: ResolveReads,
  kinds: Kinds,
  candidate: Candidate,
  mention: ResolveMention,
): Promise<EvidenceCard> {
  const { uid, hit } = candidate;
  const [facts, meta] = await Promise.all([
    reads.factsOf(uid),
    reads.metadata([uid]),
  ]);
  const nature = meta.get(uid)?.nature ?? hit.nature;
  const category = meta.get(uid)?.category ?? hit.category;

  const names = new Set([hit.name]);
  for (const f of facts) {
    const rel = uidOf(f.rel_type_uid);
    if (NAMING.has(rel) && own(f, uid)) names.add(f.lh_object_name);
    if (rel === SYMBOL && uidOf(f.lh_object_uid) === uid)
      names.add(f.rh_object_name);
  }
  const defining = facts.filter(
    (f) =>
      DEFINING.has(uidOf(f.rel_type_uid)) && uidOf(f.lh_object_uid) === uid,
  );
  const definition =
    hit.definition ||
    defining.find((f) => f.partial_definition)?.partial_definition ||
    "";
  const collection =
    defining.find((f) => f.collection_name)?.collection_name ?? null;

  const card: EvidenceCard = {
    uid,
    names: [...names].filter(Boolean).sort(),
    nature,
    category,
    definition,
    collection,
    kindChain: [],
    facts: [],
    signals: {
      foundBy: [...new Set(candidate.found.map((f) => f.net))].sort(),
      nameCloseness: 0,
      meaningCloseness: 0,
      exactName: false,
      facts: 0,
      linkedToRelated: 0,
    },
  };

  if (nature === "kind") {
    const [chain, subtypes] = await Promise.all([
      reads.kindChain(uid, 3),
      reads.subtypeNames(uid),
    ]);
    card.kindChain = chain;
    card.subtypes = subtypes.slice(0, SUBTYPES);
  } else {
    const kindFacts = defining.filter((f) => uidOf(f.rel_type_uid) !== 1146);
    card.kinds = kindFacts.map((f) => f.rh_object_name);
    if (kindFacts.length) {
      card.kindChain = [
        card.kinds,
        ...(await reads.kindChain(uidOf(kindFacts[0].rh_object_uid), 2)),
      ];
    }
  }

  // A relation search finds only relation kinds; with a narrow scope a relation's
  // category can read "anything" (its route to 2850 hidden), so ask the mention.
  if (
    nature === "kind" &&
    (category === "relation" || mention.want === "relation")
  ) {
    const readings = await readingsOf(reads, uid, hit.name);
    card.readings = {
      role1First: readings.role1First,
      role2First: readings.role2First,
    };
    const roles = await reads.requiredRoles(uid);
    card.roles = {
      role1: roles.role1?.name ?? null,
      role2: roles.role2?.name ?? null,
    };
  }

  const relatedNames = (mention.context?.related ?? []).map((r) => r.name);
  const relatedUids = new Set(
    (mention.context?.related ?? []).flatMap((r) => (r.uid ? [r.uid] : [])),
  );
  const isRelated = (o: Uid, name: string) =>
    relatedUids.has(o) || relatedNames.some((n) => close(n, name));

  const lateral = facts.filter(
    (f) => !kinds.skip.has(uidOf(f.rel_type_uid)) && !own(f, uid),
  );
  // Related things met through the fact's other end: a shared scene, ship, room.
  const withRelated = new Map<FactRow, string[]>();
  await Promise.all(
    lateral.map(async (f) => {
      if (!kinds.through.has(uidOf(f.rel_type_uid))) return;
      const [o] = otherEnd(f, uid);
      const met = new Set<string>();
      for (const g of await reads.factsOf(o)) {
        if (!kinds.through.has(uidOf(g.rel_type_uid))) continue;
        const [p, name] = otherEnd(g, o);
        if (p !== uid && isRelated(p, name)) met.add(name);
      }
      if (met.size) withRelated.set(f, [...met].sort());
    }),
  );
  const tier = (f: FactRow) => {
    const [o, name] = otherEnd(f, uid);
    if (isRelated(o, name) || withRelated.has(f)) return 0;
    return DESCRIBING.has(uidOf(f.rel_type_uid)) ? 1 : 2;
  };
  lateral.sort(
    (a, b) => tier(a) - tier(b) || uidOf(a.fact_uid) - uidOf(b.fact_uid),
  );
  card.facts = lateral.slice(0, CARD_FACTS).map((f) => {
    const met = withRelated.get(f);
    return met ? `${sentence(f)} (with ${met.join(", ")})` : sentence(f);
  });

  const m = mention.mention
    .toLowerCase()
    .trim()
    .replace(/^"+|[".]+$/g, "");
  card.signals = {
    ...card.signals,
    nameCloseness: Math.max(
      0,
      ...candidate.found.map((f) => f.sources.trgm ?? 0),
    ),
    meaningCloseness: Math.max(
      0,
      ...candidate.found.map((f) => f.sources.vector ?? 0),
    ),
    exactName: card.names.some((n) => n.toLowerCase() === m),
    facts: lateral.length,
    linkedToRelated: new Set(
      lateral.filter((f) => tier(f) === 0).map((f) => otherEnd(f, uid)[0]),
    ).size,
  };
  return card;
}
