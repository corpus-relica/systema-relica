/**
 * A value of a kind: `value > 1726 > kind`, "teal is a qualification of
 * colour" (#1122). Qualify Aspect, Qualify Information (#1123), Kind of
 * Aspect's values (#1111) and the defining aspects' new values (#1110) write
 * and check values here, so they can't drift apart. The facts are in
 * docs/dev/modelling-expressions.md ("Qualitative subtype").
 */
import type { ModellingMeta, NewValue } from "@relica/types";
import type { Fact } from "../types/fact-generation.types";
import type { NameReader } from "../orchestration/definition/readers/name.reader";
import type { ArchivistService } from "../foundation/core/archivist/archivist.service";
import { Named, Relation, definitionOf } from "./kind-definition";
import { tempAfter, tempsLeftAfter } from "./temp-uids";
import { Uid } from "@relica/types";

/** Qualifier first: the value on the left, the kind it qualifies on the right. */
export const QUALIFICATION = {
  uid: "1726",
  phrase: "is a qualification of",
} as const;

export type FactOf = (
  lh: Named,
  rel: Relation,
  rh: Named,
  extra?: Partial<Fact>,
) => Fact;

/**
 * `value > 1726 > kind`, with the library's definition split: "between green
 * and blue" and "is a colour between green and blue".
 */
export const qualificationFact = (
  fact: FactOf,
  value: Named,
  kind: Named,
  clause: string,
): Fact => fact(value, QUALIFICATION, kind, definitionOf(kind.name, clause));

/**
 * The problems with the values a form adds to a kind, one message per
 * problem: a row with no name, a name already in the list, the kind's own
 * name, or a name the kind already has (`existing`, case-insensitive).
 * Each message starts with the row's `label`, "Value 2" by default.
 */
export function newValueErrors(
  values: NewValue[],
  {
    kindName,
    noun = "aspect",
    existing = [],
    label = (i: number) => `Value ${i + 1}`,
  }: {
    kindName: string;
    noun?: string;
    existing?: string[];
    label?: (i: number) => string;
  },
): string[] {
  const errors: string[] = [];
  const kindKey = kindName.trim().toLowerCase();
  const taken = new Set(existing.map((name) => name.trim().toLowerCase()));
  const seen = new Set<string>();
  values.forEach((value, i) => {
    const which = label(i);
    const name = value.name.trim();
    const key = name.toLowerCase();
    if (!name) errors.push(`${which}: give it a name, or remove the row.`);
    else if (kindKey && key === kindKey) {
      errors.push(`${which}: a value can't have the ${noun}'s own name.`);
    } else if (seen.has(key)) {
      errors.push(`${which}: "${name}" is already in the list.`);
    } else if (taken.has(key)) {
      errors.push(
        `${which}: ${kindName.trim()} already has a value called "${name}".`,
      );
    }
    seen.add(key);
  });
  return errors;
}

/** The part of a Qualify form's payload that becomes facts. */
export interface NewValuesPayload {
  /** The first new value's temporary UID; the others follow. */
  uid: Uid;
  values: NewValue[];
  meta: ModellingMeta;
}

/**
 * A Qualify form's new values of `kind` (#1122, #1123): one
 * `value > 1726 > kind` per named row, numbered from the payload's `uid`.
 * Rows left empty are skipped; the form's checks report them.
 */
export function newValueFacts(payload: NewValuesPayload, kind: Named): Fact[] {
  const { collection } = payload.meta;
  const values = payload.values.filter((v) => v.name.trim());
  if (values.length - 1 > tempsLeftAfter(payload.uid)) {
    throw new Error(
      `At most ${tempsLeftAfter(payload.uid) + 1} new values in one submit`,
    );
  }

  const fact: FactOf = (lh, rel, rh, extra = {}) => ({
    lh_object_uid: lh.uid,
    lh_object_name: lh.name,
    rel_type_uid: rel.uid,
    rel_type_name: rel.phrase,
    rh_object_uid: rh.uid,
    rh_object_name: rh.name,
    partial_definition: "",
    collection_uid: collection.uid,
    collection_name: collection.name,
    ...extra,
  });

  return values.map((v, i) =>
    qualificationFact(
      fact,
      { uid: tempAfter(payload.uid, i), name: v.name.trim() },
      kind,
      v.definition,
    ),
  );
}

/** What a Qualify form's checks know about its pick, from Archivist. */
export interface QualifiedKind {
  metadata: Map<Uid, { nature: string; category: string }>;
  names: Map<Uid, string>;
  /** The pick's ancestors, looked up only for a `root` rule. */
  ancestors: Uid[];
  /** The names of the kind's values today. */
  existing: string[];
}

/**
 * Which kinds a Qualify form takes. Qualify Aspect takes the kinds whose
 * category is aspect, so a kind of information or a role, also under aspect,
 * is refused there. Qualify Information takes every kind under information,
 * whatever category it reports (#1123): "character set" is also a physical
 * object, and the library gives it values.
 */
export type QualifiedKindRule = { category: string } | { root: Uid };

/** Whether the rule takes the pick, given what was looked up about it. */
export function takesPick(
  uid: Uid,
  rule: QualifiedKindRule,
  picked: Pick<QualifiedKind, "metadata" | "ancestors">,
): boolean {
  const m = picked.metadata.get(uid);
  if (m?.nature !== "kind") return false;
  return "category" in rule
    ? m.category === rule.category
    : uid === rule.root || picked.ancestors.includes(rule.root);
}

/**
 * Looks up a Qualify form's pick in the caller's collections: its name, its
 * nature and category, its ancestors (for a `root` rule) and, only when the
 * rule takes it, the names of its values.
 */
export async function lookUpQualifiedKind(
  uid: Uid,
  rule: QualifiedKindRule,
  visibleCollections: Uid[] | undefined,
  readers: {
    nameReader: Pick<NameReader, "resolveNames">;
    archivistService: Pick<
      ArchivistService,
      "getEntitiesMetadata" | "getAncestors" | "getQualificationNames"
    >;
  },
): Promise<QualifiedKind> {
  const scope = visibleCollections ?? [];
  const picked = uid ? [uid] : [];
  const names = await readers.nameReader.resolveNames(
    picked,
    visibleCollections,
  );
  const metadata = picked.length
    ? await readers.archivistService.getEntitiesMetadata(picked, scope)
    : new Map<Uid, { nature: string; category: string }>();
  const ancestors =
    "root" in rule && metadata.get(uid)?.nature === "kind" && uid !== rule.root
      ? await readers.archivistService.getAncestors(uid, scope)
      : [];
  const existing = takesPick(uid, rule, { metadata, ancestors })
    ? await readers.archivistService.getQualificationNames(uid, scope)
    : [];
  return { metadata, names, ancestors, existing };
}
