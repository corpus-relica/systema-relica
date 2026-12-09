import type {
  NOUSPlaceSpineRow,
  SupertypeCard,
} from "@relica/websocket-contracts";
import { byFactUid } from "../graph/uid-order";

/**
 * The 1146 spine the placer walks (#1427), as ctx `place-eval/placelab/
 * taxonomy.py` reads it (#1426): every specialization fact in the caller's
 * collections and global ones, by fact UID, as `[kind, kind's name, supertype,
 * supertype's name, definition]`. The definition is `full_definition`, else
 * `partial_definition`: the one place-eval measured (model views show the
 * partial one). The order is part of what was measured: the questions show a
 * kind's first few subtypes.
 *
 * Positional: $1 the caller's collections.
 */
export const spineQuery = `
  SELECT lh_object_uid, lh_object_name, rh_object_uid, rh_object_name,
    coalesce(nullif(full_definition, ''), nullif(partial_definition, ''), '') AS definition
  FROM facts
  WHERE rel_type_uid = '1146'
    AND lh_object_uid <> rh_object_uid
    AND (collection_uid = ANY($1::text[]) OR collection_uid IS NULL)
  ORDER BY ${byFactUid()}
`;

/**
 * Left out of every placement (#1426, operator, Checkpoint 2): 192806 "to
 * occur", the library's 1,269 "to …" verb kinds (category state). They sit
 * beside their occurrence twins and pull event concepts onto the verb; on
 * place-eval set 4's tune split leaving them out took 71 to 81 of 93
 * acceptable. Part of the calibrated setting: a change here is a re-run.
 */
export const EXCLUDED_FROM_PLACEMENT = [192806];

/** Most-specific first, as `_getCategoryImpl` (the roots nest). */
const CATEGORY_ROOTS: Array<[SupertypeCard["category"], number]> = [
  ["physical-object", 730044],
  ["role", 160170],
  ["information", 970002],
  ["aspect", 790229],
  ["occurrence", 193671],
  ["state", 790123],
  ["relation", 2850],
];

/** How many existing subtypes a card shows (place-eval's FINAL_SUBTYPES). */
const CARD_CHILDREN = 12;

type Kind = {
  uid: number;
  name: string;
  parents: number[];
  defs: Array<{ parent: number; text: string }>;
};

export const toSpineRows = (rows: any[]): NOUSPlaceSpineRow[] =>
  rows.map((r) => [
    Number(r.lh_object_uid),
    r.lh_object_name ?? "",
    Number(r.rh_object_uid),
    r.rh_object_name ?? "",
    r.definition ?? "",
  ]);

/** The kinds of a spine, built as the placer builds them (NOUS `kinds_from_rows`). */
export class Spine {
  readonly kinds = new Map<number, Kind>();
  private readonly children = new Map<number, number[]>();

  constructor(readonly rows: NOUSPlaceSpineRow[]) {
    const ensure = (uid: number, name: string) => {
      let k = this.kinds.get(uid);
      if (!k) {
        k = { uid, name, parents: [], defs: [] };
        this.kinds.set(uid, k);
      }
      return k;
    };
    for (const [lh, lhName, rh, rhName, text] of rows) {
      if (lh === rh) continue;
      const k = ensure(lh, lhName);
      ensure(rh, rhName);
      if (!k.parents.includes(rh)) k.parents.push(rh);
      if (text && !k.defs.some((d) => d.parent === rh))
        k.defs.push({ parent: rh, text });
    }
    for (const k of this.kinds.values())
      for (const p of k.parents)
        if (this.kinds.has(p)) {
          const list = this.children.get(p) ?? [];
          list.push(k.uid);
          this.children.set(p, list);
        }
  }

  has(uid: number): boolean {
    return this.kinds.has(uid);
  }

  childrenOf(uid: number): number[] {
    return this.children.get(uid) ?? [];
  }

  /** `uid` and every kind left with no surviving supertype once it goes (place-eval's `gone_with`). */
  goneWith(uid: number): Set<number> {
    const gone = new Set<number>([uid]);
    const queue = [uid];
    while (queue.length) {
      for (const c of this.childrenOf(queue.pop()!)) {
        if (gone.has(c)) continue;
        const parents = this.kinds.get(c)!.parents;
        if (parents.every((p) => gone.has(p) || !this.kinds.has(p))) {
          gone.add(c);
          queue.push(c);
        }
      }
    }
    return gone;
  }

  /** The spine without the excluded kinds and what they leave without a supertype. */
  withoutExcluded(excluded = EXCLUDED_FROM_PLACEMENT): Spine {
    const gone = new Set<number>();
    for (const uid of excluded)
      if (this.has(uid)) for (const g of this.goneWith(uid)) gone.add(g);
    if (!gone.size) return this;
    return new Spine(
      this.rows.filter(([lh, , rh]) => !gone.has(lh) && !gone.has(rh)),
    );
  }

  /** Distance up to each ancestor. */
  ancestors(uid: number): Map<number, number> {
    const dist = new Map<number, number>();
    let frontier = [uid];
    let d = 1;
    while (frontier.length) {
      const next: number[] = [];
      for (const u of frontier)
        for (const p of this.kinds.get(u)?.parents ?? [])
          if (!dist.has(p)) {
            dist.set(p, d);
            next.push(p);
          }
      frontier = next;
      d++;
    }
    return dist;
  }

  /** Names from the root down to `uid`, following first supertypes. */
  lineage(uid: number): string[] {
    const names: string[] = [];
    const seen = new Set<number>();
    let cur: number | undefined = uid;
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      const k = this.kinds.get(cur);
      if (!k) break;
      names.unshift(k.name);
      cur = k.parents[0];
    }
    return names;
  }

  category(uid: number): SupertypeCard["category"] {
    const anc = this.ancestors(uid);
    for (const [name, root] of CATEGORY_ROOTS)
      if (uid === root || anc.has(root)) return name;
    return "anything";
  }

  card(uid: number): SupertypeCard {
    const k = this.kinds.get(uid)!;
    const children = this.childrenOf(uid);
    return {
      uid,
      name: k.name,
      category: this.category(uid),
      definitions: k.defs
        .filter((d) => this.has(d.parent))
        .map((d) => ({
          asKindOf: this.kinds.get(d.parent)!.name,
          text: d.text,
        })),
      lineage: this.lineage(uid),
      directSupertypes: k.parents
        .filter((p) => this.has(p))
        .map((p) => this.kinds.get(p)!.name),
      children: children
        .slice(0, CARD_CHILDREN)
        .map((c) => this.kinds.get(c)!.name),
      childCount: children.length,
    };
  }
}
