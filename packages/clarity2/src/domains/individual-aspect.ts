/**
 * An aspect of an individual (#1118): its own individual, classified under
 * an aspect kind, possessed by its owner, and valued by a named quality or
 * a number. "Marc's phone-mass" is a mass, Marc's phone has it, and it is
 * 0.21 kg. Individual Aspect writes and checks it here, and so do the
 * aspect rows of Individual Physical Object (#1117) and Individual State
 * (#1120). The facts are in
 * docs/dev/modelling-expressions.md ("Aspects of individuals"), and match
 * what `addQualifiedAspect` and `addQuantitativeAspect` write.
 */
import type { AspectRow, AspectValue, PayloadOf } from "@relica/types";
import type { Fact } from "../types/fact-generation.types";
import type { NameReader } from "../orchestration/definition/readers/name.reader";
import type { ArchivistService } from "../foundation/core/archivist/archivist.service";
import type { Named } from "./kind-definition";
import { FactOf, newValueErrors, qualificationFact } from "./qualification";
import { classificationFact, repeats } from "./individual";
import {
  Uid,
  howToWriteNumber,
  numberKindOf,
  numberUidOf,
} from "@relica/types";

/**
 * An aspect's picks as a form sends them: its kind, its value and, on
 * Individual Aspect, its owner (an Individual Physical Object's aspects are
 * owned by the object itself, #1117).
 */
export type AspectPicks = Pick<
  PayloadOf<"individual-aspect">,
  "kind" | "value"
> & {
  possessor?: Uid;
};

/** The owner first, then the aspect; the aspect first, then its value. */
export const INDIVIDUAL_ASPECT_RELATIONS = {
  POSSESSION: { uid: "1727", phrase: "has aspect" },
  QUALITY: { uid: "5020", phrase: "is qualified as" },
  NUMBER: { uid: "5025", phrase: "maps on scale to" },
} as const;

/** Every unit of measure is under scale, as a kind or as a scale's value. */
export const SCALE = "1733";

/**
 * A number's UID is its written value (MDR-003, #31): "3.4" is `#34E-1`,
 * "3.40" `#340E-2`, two different numbers. The text is taken exactly as
 * written, never trimmed or tidied (as `addQuantitativeAspect` takes it,
 * #28), so a number is never looked up by its name.
 */
export const isNumberText = (text: string) => numberUidOf(text) !== null;

/**
 * Whether the caller already sees a number classified (its 1726 to any
 * kind), so the form writes no second one: Archivist's `getValueKinds`, in
 * the caller's collections. Another kind than the number's own is left to
 * Submit's check, which refuses it (#28).
 */
export type NumberKinds = (number: Uid) => Promise<Uid[]>;

/** A kind's name, for a number's 1726 (2012 and 2020 name two differently). */
export type KindName = (kind: Uid) => Promise<string>;

/**
 * An aspect's value with its UIDs and names known. A new quality or number
 * has a temporary UID and becomes `value > 1726 > kind` too.
 */
export type ResolvedAspectValue =
  | { mode: "none" }
  | { mode: "quality"; quality: Named; definition: string | null }
  | {
      mode: "number";
      number: Named;
      /** The kind to classify the number as, or null: the caller sees one. */
      classifyAs: Named | null;
      unit: Named | null;
    };

/**
 * Gives a new quality the form adds its temporary UID. `first` is false
 * when the same form already added that quality, so it is written once
 * (#1117: two aspects can share a new value).
 */
export type NewValueUid = (
  kind: Uid,
  name: string,
) => { uid: Uid; first: boolean };

/**
 * An aspect's value with its UIDs and names: an existing quality as
 * picked, a new quality with a temporary UID, and a number by its `#` UID,
 * classified under the kind its text gives (`numberKindOf`) only when the
 * caller sees no classification of it yet. A value not filled in yet, or a
 * number not written as one, is "none"; the checks report it.
 */
export async function resolveAspectValue(
  value: AspectValue,
  kind: Uid,
  {
    named,
    numberKinds,
    kindName,
    newValueUid,
  }: {
    named: (uid: Uid) => Named | null;
    numberKinds: NumberKinds;
    kindName: KindName;
    newValueUid: NewValueUid;
  },
): Promise<ResolvedAspectValue> {
  if (value.mode === "quality") {
    const newName = value.newQuality?.name.trim();
    if (newName) {
      const { uid, first } = newValueUid(kind, newName);
      return {
        mode: "quality",
        quality: { uid, name: newName },
        definition: first ? value.newQuality!.definition : null,
      };
    }
    if (!value.newQuality && value.quality) {
      return {
        mode: "quality",
        quality: named(value.quality)!,
        definition: null,
      };
    }
  } else if (value.mode === "number" && isNumberText(value.number)) {
    const text = value.number;
    const uid = numberUidOf(text)!;
    const own = numberKindOf(uid)!; // the kind follows from the UID
    const seen = (await numberKinds(uid)).length > 0;
    return {
      mode: "number",
      number: { uid, name: text },
      classifyAs: seen ? null : { uid: own, name: await kindName(own) },
      unit: named(value.unit),
    };
  }
  return { mode: "none" };
}

/**
 * The facts of one aspect of an individual, in this order: its
 * classification, its possession, a new quality or number, and its value.
 * A part not picked yet (`null`) is left out; the checks report it.
 * `definition` is null for an existing quality and the clause ("" for
 * none) for a new one.
 */
export function individualAspectFacts(
  fact: FactOf,
  {
    aspect,
    kind,
    possessor,
    value,
  }: {
    aspect: Named;
    kind: Named | null;
    possessor: Named | null;
    value: ResolvedAspectValue;
  },
): Fact[] {
  const R = INDIVIDUAL_ASPECT_RELATIONS;
  const facts: Fact[] = [];

  if (kind) facts.push(classificationFact(fact, aspect, kind));
  if (possessor) facts.push(fact(possessor, R.POSSESSION, aspect));

  if (value.mode === "quality") {
    if (value.definition !== null && kind) {
      facts.push(
        qualificationFact(fact, value.quality, kind, value.definition),
      );
    }
    facts.push(fact(aspect, R.QUALITY, value.quality));
  } else if (value.mode === "number") {
    if (value.classifyAs) {
      facts.push(qualificationFact(fact, value.number, value.classifyAs, ""));
    }
    facts.push(
      fact(
        aspect,
        R.NUMBER,
        value.number,
        value.unit
          ? { uom_uid: value.unit.uid, uom_name: value.unit.name }
          : {},
      ),
    );
  }

  return facts;
}

/** What the checks know about an aspect's picks, from Archivist. */
export interface PickedAspect {
  metadata: Map<Uid, { nature: string; category: string }>;
  names: Map<Uid, string>;
  /** The aspect kind's ancestors, when a picked quality is checked. */
  kindAncestors: Uid[];
  /** The kinds the picked quality is a value of. */
  qualityKinds: Uid[];
  /** The aspect kind's values today, when a new quality is checked. */
  existing: string[];
  /** The unit's ancestors, when a unit is picked. */
  unitAncestors: Uid[];
}

/** Whether a pick is a kind whose category is aspect (not role or information). */
const isAspectKind = (m: { nature: string; category: string } | undefined) =>
  m?.nature === "kind" && m.category === "aspect";

/**
 * Looks up an aspect's picks in the caller's collections: their names,
 * natures and categories, and only what the checks then need.
 */
export async function lookUpAspectPicks(
  picks: AspectPicks,
  visibleCollections: Uid[] | undefined,
  readers: {
    nameReader: Pick<NameReader, "resolveNames">;
    archivistService: Pick<
      ArchivistService,
      | "getEntitiesMetadata"
      | "getAncestors"
      | "getQualificationNames"
      | "getValueKinds"
    >;
  },
): Promise<PickedAspect> {
  const { kind, possessor, value } = picks;
  const scope = visibleCollections ?? [];
  const quality = value.mode === "quality" ? value.quality : null;
  const newQuality = value.mode === "quality" ? value.newQuality : null;
  const unit = value.mode === "number" ? value.unit : null;

  const uids = [
    ...new Set(
      [kind, possessor, quality, unit].filter((uid): uid is Uid => !!uid),
    ),
  ];
  const names = await readers.nameReader.resolveNames(uids, visibleCollections);
  const metadata = uids.length
    ? await readers.archivistService.getEntitiesMetadata(uids, scope)
    : new Map<Uid, { nature: string; category: string }>();
  const kindTaken = isAspectKind(metadata.get(kind));

  const [kindAncestors, qualityKinds, existing, unitAncestors] =
    await Promise.all([
      quality && kindTaken
        ? readers.archivistService.getAncestors(kind, scope)
        : [],
      quality ? readers.archivistService.getValueKinds(quality, scope) : [],
      newQuality && kindTaken
        ? readers.archivistService.getQualificationNames(kind, scope)
        : [],
      unit ? readers.archivistService.getAncestors(unit, scope) : [],
    ]);

  return {
    metadata,
    names,
    kindAncestors,
    qualityKinds,
    existing,
    unitAncestors,
  };
}

/** Why a pick can't be the aspect's kind, if it can't. */
function aspectKindProblem(
  name: string,
  m: { nature: string; category: string } | undefined,
): string | null {
  if (isAspectKind(m)) return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of aspect; pick the aspect it is a value of.`;
  }
  if (m?.nature === "kind" && m.category === "role") {
    return `${name} is a role, not a kind of aspect.`;
  }
  if (m?.nature === "kind" && m.category === "information") {
    return `${name} is a kind of information, not of aspect.`;
  }
  return `${name} is not a kind of aspect.`;
}

/** Why a pick can't own the aspect, if it can't. */
function possessorProblem(
  name: string,
  m: { nature: string; category: string } | undefined,
): string | null {
  if (m?.nature === "individual") return null;
  if (m?.nature === "kind") {
    return `${name} is a kind, not an individual; pick the individual that has the aspect.`;
  }
  if (m?.nature === "qualification") {
    return `${name} is a value, not an individual.`;
  }
  return `${name} is not an individual.`;
}

/**
 * The problems with an aspect's owner, kind and value, one message per
 * problem, each saying what to fix. `possessor` is checked only when the
 * form picks one.
 */
export function aspectErrors(
  picks: AspectPicks,
  picked: PickedAspect,
): string[] {
  const errors: string[] = [];
  const nameOf = (uid: Uid) => picked.names.get(uid) ?? `UID ${uid}`;
  const { kind, possessor, value } = picks;

  if (possessor !== undefined) {
    if (!possessor) {
      errors.push("Pick the owner: the individual that has this aspect.");
    } else {
      const problem = possessorProblem(
        nameOf(possessor),
        picked.metadata.get(possessor),
      );
      if (problem) errors.push(problem);
    }
  }

  const kindName = kind ? nameOf(kind) : "";
  const kindTaken = isAspectKind(picked.metadata.get(kind));
  if (!kind) errors.push("Pick the kind of aspect.");
  else {
    const problem = aspectKindProblem(kindName, picked.metadata.get(kind));
    if (problem) errors.push(problem);
  }

  if (value.mode === "quality") {
    if (value.newQuality && !value.newQuality.name.trim()) {
      errors.push("Give the new quality a name.");
    } else if (value.newQuality) {
      errors.push(
        ...newValueErrors([value.newQuality], {
          kindName,
          existing: picked.existing,
          label: () => "The new quality",
        }),
      );
    } else if (!value.quality) {
      errors.push("Pick the quality, or type a new one.");
    } else if (kindTaken) {
      const ofKind = [kind, ...picked.kindAncestors];
      if (!picked.qualityKinds.some((k) => ofKind.includes(k))) {
        errors.push(`${nameOf(value.quality)} is not a value of ${kindName}.`);
      }
    }
  } else if (value.mode === "number") {
    const text = value.number;
    if (!text) errors.push("Give the number.");
    else if (!isNumberText(text)) {
      errors.push(
        `"${text}" isn't written as a number: ${howToWriteNumber(text)}.`,
      );
    }
    if (value.unit && !picked.unitAncestors.includes(SCALE)) {
      errors.push(`${nameOf(value.unit)} is not a unit of measure.`);
    }
  }

  return errors;
}

/** The entities an individual form's aspect rows name, for name lookups. */
export const aspectRowPicks = (rows: AspectRow[]): Uid[] =>
  rows
    .flatMap(({ kind, value }) => [
      kind,
      value.mode === "quality" && !value.newQuality ? value.quality : null,
      value.mode === "number" ? value.unit : null,
    ])
    .filter((uid): uid is Uid => !!uid);

/**
 * The facts of an individual form's aspect rows (#1117, #1120): each row
 * is a new aspect the owner has, written as Individual Aspect writes one.
 * Rows with no kind yet are skipped; the checks report them. Each aspect,
 * then its new quality or number, takes the next temporary UID (`take`),
 * and a new value two rows share is added once.
 */
export async function aspectRowFacts(
  fact: FactOf,
  owner: Named,
  rows: AspectRow[],
  {
    named,
    numberKinds,
    kindName,
    take,
  }: {
    named: (uid: Uid) => Named;
    numberKinds: NumberKinds;
    kindName: KindName;
    take: () => Uid;
  },
): Promise<Fact[]> {
  const added = new Map<string, Uid>();
  // a number two rows share is classified once
  const classified = new Set<Uid>();
  const newValueUid: NewValueUid = (kind, name) => {
    const key = `${kind} ${name}`;
    const known = added.get(key);
    if (known !== undefined) return { uid: known, first: false };
    const uid = take();
    added.set(key, uid);
    return { uid, first: true };
  };

  const facts: Fact[] = [];
  for (const row of rows.filter((a) => a.kind)) {
    const aspect: Named = { uid: take(), name: row.name.trim() };
    const value = await resolveAspectValue(row.value, row.kind, {
      named: (uid) => (uid ? named(uid) : null),
      numberKinds,
      kindName,
      newValueUid,
    });
    if (value.mode === "number" && value.classifyAs) {
      if (classified.has(value.number.uid)) value.classifyAs = null;
      else classified.add(value.number.uid);
    }
    facts.push(
      ...individualAspectFacts(fact, {
        aspect,
        kind: named(row.kind),
        possessor: owner,
        value,
      }),
    );
  }
  return facts;
}

/** Each aspect row's picks, looked up as Individual Aspect looks them up. */
export const lookUpAspectRows = (
  rows: AspectRow[],
  visibleCollections: Uid[] | undefined,
  readers: Parameters<typeof lookUpAspectPicks>[2],
): Promise<PickedAspect[]> =>
  Promise.all(
    rows.map((row) => lookUpAspectPicks(row, visibleCollections, readers)),
  );

/**
 * The problems with an individual form's aspect rows, labelled "Aspect
 * <n>": a name, the kind and value as Individual Aspect checks them (the
 * form's individual owns them), and no two rows with the same name.
 */
export function aspectRowErrors(
  rows: AspectRow[],
  picked: PickedAspect[],
): string[] {
  const errors: string[] = [];
  rows.forEach((row, i) => {
    const label = `Aspect ${i + 1}`;
    if (!row.name.trim()) errors.push(`${label}: give it a name.`);
    errors.push(...aspectErrors(row, picked[i]).map((e) => `${label}: ${e}`));
  });
  for (const name of repeats(rows.map((a) => a.name.trim()).filter(Boolean))) {
    errors.push(`Two aspects are called "${name}".`);
  }
  return errors;
}

/**
 * What a writer needs to classify a number (#31): whether the caller sees
 * a classification of it, and its kind's name, both in the caller's
 * collections.
 */
export const numberReaders = (
  archivistService: Pick<ArchivistService, "getValueKinds">,
  nameReader: Pick<NameReader, "resolveNames">,
  scope: Uid[],
): { numberKinds: NumberKinds; kindName: KindName } => ({
  numberKinds: (number) => archivistService.getValueKinds(number, scope),
  kindName: async (kind) =>
    (await nameReader.resolveNames([kind], scope)).get(kind) ?? "",
});
