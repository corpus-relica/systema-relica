import {
  ALTERNATIVE_NAME,
  BACKWARD_PHRASE,
  FORWARD_PHRASE,
  ORIENTATION_EXCEPTIONS,
  exceptionKindOf,
  isTempUid,
  relationReadings,
  type OrientationExceptionKind,
  type RelationReadings,
  Uid,
} from "@relica/types";

import type { CacheService } from "../cache/cache.service";
import type { GellishBaseService } from "../gellish-base/gellish-base.service";
import { byFactUid } from "../graph/uid-order";
import { seenBy } from "./public-collections";
import { universalNameOf } from "./universal-names";

export const SYMBOL_RELATION = "5523";

export const NAME_TAGS_SWAPPED = new Set<Uid>(["1985"]);
const SPECIALIZATION = "1146";

const isTemp = (uid: Uid) => isTempUid(uid);

interface RelationWording {
  formal: Set<string>;
  preferred: string;
  readings: RelationReadings;
}

export const relationWordingQuery = `
  SELECT lh_object_uid AS uid, rel_type_uid, lh_object_name AS name, collection_uid
  FROM facts
  WHERE lh_object_uid = ANY($1::text[])
    AND (rel_type_uid = '${SPECIALIZATION}'
      OR (rel_type_uid IN ('${FORWARD_PHRASE}', '${BACKWARD_PHRASE}', '${ALTERNATIVE_NAME}')
          AND rh_object_uid = lh_object_uid))
  ORDER BY ${byFactUid()}
`;

const inScope =
  "($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)";

export const anyStoredNameQuery = `
  SELECT uid, name FROM (
    SELECT lh_object_uid AS uid, lh_object_name AS name, fact_uid
      FROM facts
     WHERE lh_object_uid = ANY($1::text[]) AND lh_object_uid <> rh_object_uid
       AND lh_object_name <> '' AND ${inScope}
    UNION ALL
    SELECT rh_object_uid, rh_object_name, fact_uid
      FROM facts
     WHERE rh_object_uid = ANY($1::text[]) AND lh_object_uid <> rh_object_uid
       AND rh_object_name <> '' AND rel_type_uid <> '${SYMBOL_RELATION}'
       AND ${inScope}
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
   * Fills in the names these facts leave out, and gives each relation its
   * phrase. A name comes from the facts themselves, from what the caller sees
   * in `visible`, or from the UID when it is universal; null reads every
   * collection, for internal writers.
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
        const name = text((await this.names.getNames(relation, visible))?.[0]);
        if (name) fact.rel_type_name = name;
      }
    }
    await this.fillEntityNames(facts, visible);
  }

  /**
   * Answers how each relation of these facts reads, from the names and phrases
   * the caller sees. With a null `visible`, formal names count from everywhere
   * and phrases only when everyone sees them.
   */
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
    const seen = new Set<Uid>(
      await seenBy(
        (sql, params) => this.graph.execQuery(sql, params),
        visible ?? [],
      ),
    );
    const counts = (row: Row) =>
      (visible === null && row.rel_type_uid === SPECIALIZATION) ||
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
   * Names each side of these facts that has no name yet, from the other facts
   * here, else from what the caller sees, else by the name everyone has for it.
   * A new entity, and a name that a fact is giving, are left without one.
   */
  private async fillEntityNames(
    facts: any[],
    visible: Uid[] | null,
  ): Promise<void> {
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
      const name = text((await this.names.getNames(uid, visible))?.[0]);
      if (name) found.set(uid, name);
    }
    const unnamed = [...missing].filter((uid) => !found.has(uid));
    if (unnamed.length) {
      const rows: Row[] = await this.graph.execQuery(anyStoredNameQuery, [
        unnamed,
        visible &&
          (await seenBy(
            (sql, params) => this.graph.execQuery(sql, params),
            visible,
          )),
      ]);
      for (const row of rows) {
        const uid = row.uid;
        if (!found.has(uid) && text(row.name)) found.set(uid, text(row.name));
      }
    }
    for (const uid of missing) {
      const universal = found.has(uid) ? null : universalNameOf(uid);
      if (universal) found.set(uid, universal);
    }

    for (const fact of facts) {
      for (const side of ["lh", "rh"] as const) {
        const name = found.get(fact[`${side}_object_uid`]);
        if (name && wants(fact, side)) fact[`${side}_object_name`] = name;
      }
    }
  }
}
