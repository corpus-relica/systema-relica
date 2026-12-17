import {
  ALTERNATIVE_NAME,
  BACKWARD_PHRASE,
  FORWARD_PHRASE,
  ORIENTATION_EXCEPTIONS,
  exceptionKindOf,
  isNumberUid,
  isTempUid,
  relationReadings,
  writtenTextOf,
  type OrientationExceptionKind,
  type RelationReadings,
  Uid,
} from "@relica/types";

import type { CacheService } from "../cache/cache.service";
import type { GellishBaseService } from "../gellish-base/gellish-base.service";
import { byFactUid } from "../graph/uid-order";

/**
 * Every fact Archivist writes carries its names (#1109): no empty
 * `lh_object_name`, `rel_type_name` or `rh_object_name`, and the relation
 * named the way the forms name it, by its reading phrase ("is classified as
 * a"), not its formal name ("classification of an individual thing"). The
 * phrase rule is the forms' (`@relica/types` `relationReadings`, #1124):
 * the first phrase that reads the stored role first (lowest fact UID),
 * else the relation's name.
 *
 * A name the writer sent is kept, except a relation's formal name or one
 * of its other names (1981 on a relation, e.g. "part-whole relation", #17),
 * which becomes its phrase (they read no particular way round, and Relica
 * writes facts in the stored order, so the meaning is unchanged). The 13 relations whose library tags are swapped keep their
 * formal name: Archivist's validation reads their role-1-first phrase,
 * tagged 1986, as inverse (until #1146).
 */

/** 5523 "is symbolised by": its RH name is the symbol, not the thing's name. */
export const SYMBOL_RELATION = "5523";

/**
 * 1985 "active form": the library tagged its phrases the wrong way round,
 * like the 13 swapped-tag relations, so its role-1-first phrase is the 1986
 * one ("is an active form of", 451 of the library's 452 facts). Unlike them
 * it takes that phrase: a name row skips validation's role checks.
 */
export const NAME_TAGS_SWAPPED = new Set<Uid>(["1985"]);
const SPECIALIZATION = "1146";

/** A batch's temporary UIDs (1–99, `@relica/types` `isTempUid`, #1263). */
const isTemp = (uid: Uid) => isTempUid(uid);

/** A relation's names and phrases, from the graph and the batch. */
interface RelationWording {
  /**
   * Its names that are no reading: the left-hand names of its 1146 facts
   * and its 1981 names (#17).
   */
  formal: Set<string>;
  /** What a fact of it is stored with. */
  preferred: string;
  /** Which of its phrases read which role first, as the readers read it. */
  readings: RelationReadings;
}

// The relations' 1146 names (any collection: the name is the name), their
// 6066/1986 phrases and their 1981 names (self-referential rows), in fact
// UID order.
export const relationWordingQuery = `
  SELECT lh_object_uid AS uid, rel_type_uid, lh_object_name AS name, collection_uid
  FROM facts
  WHERE lh_object_uid = ANY($1::text[])
    AND (rel_type_uid = '${SPECIALIZATION}'
      OR (rel_type_uid IN ('${FORWARD_PHRASE}', '${BACKWARD_PHRASE}', '${ALTERNATIVE_NAME}')
          AND rh_object_uid = lh_object_uid))
  ORDER BY ${byFactUid()}
`;

// The public collections: the members (1227) of "public fact collections",
// found by name as EntityRetrievalService.getPublicCollectionUids does.
export const publicCollectionsQuery = `
  SELECT f.lh_object_uid AS uid FROM facts f
   WHERE f.rel_type_uid = '1227'
     AND f.rh_object_uid IN (SELECT lh_object_uid FROM facts
                              WHERE rel_type_uid = '1225' AND rh_object_uid = '1330'
                                AND lh_object_name = 'public fact collections')
`;

// Any name a thing carries on a stored fact, for things with no defining
// fact (e.g. the root 730000 "anything"); name rows left out.
export const anyStoredNameQuery = `
  SELECT uid, name FROM (
    SELECT lh_object_uid AS uid, lh_object_name AS name, fact_uid
      FROM facts
     WHERE lh_object_uid = ANY($1::text[]) AND lh_object_uid <> rh_object_uid
       AND lh_object_name <> ''
    UNION ALL
    SELECT rh_object_uid, rh_object_name, fact_uid
      FROM facts
     WHERE rh_object_uid = ANY($1::text[]) AND lh_object_uid <> rh_object_uid
       AND rh_object_name <> '' AND rel_type_uid <> '${SYMBOL_RELATION}'
  ) named
  ORDER BY ${byFactUid()}
`;

type Row = {
  uid: Uid;
  rel_type_uid?: Uid;
  name: unknown;
  collection_uid?: Uid | null;
};

const text = (value: unknown) => String(value ?? "").trim();

export class FactNames {
  constructor(
    private readonly graph: {
      execQuery(query: string, params?: unknown): Promise<any>;
    },
    private readonly names: Pick<GellishBaseService, "getNames">,
    private readonly cache: Pick<CacheService, "allDescendantsOf">,
  ) {}

  /**
   * Fills and normalises the names of `facts` in place. A phrase counts
   * when it is global or in a public collection (the library's phrases), or
   * in one of `visible`, the writer's collections (`null` for internal
   * writers and the scope-less dry run: none of their own), so a check and
   * the write it precedes agree, as migration 014 does.
   * Temporary UIDs (1–99) are skipped: the writer names those.
   */
  async complete(facts: any[], visible: Uid[] | null): Promise<void> {
    if (!facts.length) return;
    const wordings = await this.relationWordings(facts, visible);
    for (const fact of facts) {
      const relation = fact.rel_type_uid;
      const wording = wordings.get(relation);
      const sent = text(fact.rel_type_name);
      if (wording) {
        if (!sent || (wording.formal.has(sent) && sent !== wording.preferred)) {
          fact.rel_type_name = wording.preferred;
        }
      } else if (!sent && relation && !isTemp(relation)) {
        // A relation with no 1146 or phrase in reach: any name it has.
        const name = text((await this.names.getNames(relation))?.[0]);
        if (name) fact.rel_type_name = name;
      }
    }
    await this.fillThingNames(facts);
  }

  /** How each relation of `facts` is named, by relation UID. */
  async relationWordings(
    facts: any[],
    visible: Uid[] | null,
  ): Promise<Map<Uid, RelationWording>> {
    const relations: Uid[] = [
      ...new Set(
        facts
          .map((f) => f.rel_type_uid as Uid)
          .filter((uid) => uid && !isTemp(uid)),
      ),
    ];
    if (!relations.length) return new Map();
    const stored: Row[] = await this.graph.execQuery(relationWordingQuery, [
      relations,
    ]);
    // A relation made in the same batch is named by the batch's own facts.
    const batch: Row[] = facts
      .filter(
        (f) =>
          f.rel_type_uid === SPECIALIZATION ||
          ((f.rel_type_uid === FORWARD_PHRASE ||
            f.rel_type_uid === BACKWARD_PHRASE ||
            f.rel_type_uid === ALTERNATIVE_NAME) &&
            f.lh_object_uid === f.rh_object_uid),
      )
      .map((f) => ({
        uid: f.lh_object_uid,
        rel_type_uid: f.rel_type_uid,
        name: f.lh_object_name,
        collection_uid: f.collection_uid,
      }));
    const seen = new Set<Uid>(visible ?? []);
    const publicOnes: Row[] = await this.graph.execQuery(
      publicCollectionsQuery,
      [],
    );
    for (const row of publicOnes) seen.add(row.uid);
    const counts = (row: Row) =>
      row.rel_type_uid === SPECIALIZATION ||
      row.collection_uid == null ||
      seen.has(row.collection_uid);

    const kinds = await this.exceptionKinds(relations);
    const wordings = new Map<Uid, RelationWording>();
    for (const relation of relations) {
      const rows = [...stored, ...batch].filter(
        (row) => row.uid === relation && counts(row) && text(row.name),
      );
      const of = (rel: Uid) =>
        rows.filter((r) => r.rel_type_uid === rel).map((r) => text(r.name));
      const formal = of(SPECIALIZATION);
      const others = of(ALTERNATIVE_NAME);
      const forward = of(FORWARD_PHRASE);
      const backward = of(BACKWARD_PHRASE);
      if (!formal.length && !forward.length) continue;
      const kind = NAME_TAGS_SWAPPED.has(relation)
        ? "name-tags-swapped"
        : kinds.get(relation);
      const name = formal[0] ?? forward[0];
      wordings.set(relation, {
        formal: new Set([...formal, ...others]),
        readings: relationReadings(
          relation,
          name,
          forward,
          backward,
          kinds.get(relation),
        ),
        preferred:
          kind === "tags-swapped"
            ? name
            : relationReadings(
                relation,
                name,
                forward,
                backward,
                kind === "name-tags-swapped" ? "tags-swapped" : kind,
              ).preferred,
      });
    }
    return wordings;
  }

  /** Each relation's exception kind, its listed supertype's for a subtype. */
  private async exceptionKinds(
    relations: Uid[],
  ): Promise<Map<Uid, OrientationExceptionKind>> {
    const kinds = new Map<Uid, OrientationExceptionKind>();
    for (const relation of relations) {
      const own = exceptionKindOf(relation);
      if (own) kinds.set(relation, own);
    }
    for (const e of ORIENTATION_EXCEPTIONS.filter((e) => e.subtypes)) {
      const below = new Set(await this.cache.allDescendantsOf(e.relation));
      for (const relation of relations) {
        if (!kinds.has(relation) && below.has(relation)) {
          kinds.set(relation, e.kind);
        }
      }
    }
    return kinds;
  }

  /**
   * Empty left- and right-hand names get the thing's name: from another
   * fact of the batch, else its defining names (`getNames`), else any name
   * it carries on a stored fact, else, for a `#` number that no fact names
   * yet, its written text ("3.4" for `#34E-1`, #28). A name row (both ends
   * the same thing) keeps its left-hand name, which is the name itself, and
   * a symbol row (5523) its right-hand name, the symbol.
   */
  private async fillThingNames(facts: any[]): Promise<void> {
    const missing = new Set<Uid>();
    const wants = (fact: any, side: "lh" | "rh") => {
      const uid = fact[`${side}_object_uid`];
      if (!uid || isTemp(uid) || text(fact[`${side}_object_name`]))
        return false;
      const nameRow =
        uid === fact.lh_object_uid && fact.lh_object_uid === fact.rh_object_uid;
      if (side === "lh" && nameRow) return false;
      if (side === "rh" && fact.rel_type_uid === SYMBOL_RELATION) {
        return false;
      }
      return true;
    };
    for (const fact of facts) {
      for (const side of ["lh", "rh"] as const) {
        if (wants(fact, side)) missing.add(fact[`${side}_object_uid`]);
      }
    }
    if (!missing.size) return;

    const found = new Map<Uid, string>();
    for (const fact of facts) {
      const uid = fact.lh_object_uid;
      const name = text(fact.lh_object_name);
      if (
        missing.has(uid) &&
        name &&
        !found.has(uid) &&
        uid !== fact.rh_object_uid
      ) {
        found.set(uid, name);
      }
    }
    for (const uid of missing) {
      if (found.has(uid)) continue;
      const name = text((await this.names.getNames(uid))?.[0]);
      if (name) found.set(uid, name);
    }
    const unnamed = [...missing].filter((uid) => !found.has(uid));
    if (unnamed.length) {
      const rows: Row[] = await this.graph.execQuery(anyStoredNameQuery, [
        unnamed,
      ]);
      for (const row of rows) {
        const uid = row.uid;
        if (!found.has(uid) && text(row.name)) found.set(uid, text(row.name));
      }
    }
    // A number is named by what it is: its UID is its written value.
    for (const uid of missing) {
      if (found.has(uid) || !isNumberUid(uid)) continue;
      const written = writtenTextOf(uid);
      if (written) found.set(uid, written);
    }

    for (const fact of facts) {
      for (const side of ["lh", "rh"] as const) {
        const name = found.get(fact[`${side}_object_uid`]);
        if (name && wants(fact, side)) fact[`${side}_object_name`] = name;
      }
    }
  }
}
