import {
  ORIENTATION_EXCEPTIONS,
  type OrientationExceptionKind,
} from "@relica/types";
import type { ArchivistService } from "../archivist/archivist.service";

/**
 * A relation's readings: its name and its phrases, sorted by which role
 * each reads first (#1124, #1248). The same table decides how a fact is
 * stored (Create Binary Fact, write time) and how a stored fact is read
 * (the readers, read time), so the two can't disagree.
 */

/** 1981 "is a synonym of": a relation's forward phrases (#1113). */
export const FORWARD_PHRASE = 1981;
/** 1986 "is an inverse of": a relation's backward phrases (#1113). */
export const BACKWARD_PHRASE = 1986;

/**
 * Relations whose library tags are swapped (#1124): role 1 is the
 * occurrence, but the phrase that reads occurrence first is tagged inverse
 * (1986). They are written the library's way: occurrence first, with the
 * inverse-tagged phrase. From the one exception list (`@relica/types`
 * `ORIENTATION_EXCEPTIONS`, #1248); #1146 fixes the tags.
 */
export const SWAPPED_TAGS = new Set(
  ORIENTATION_EXCEPTIONS.filter((e) => e.kind === "tags-swapped").map(
    (e) => e.relation,
  ),
);

/** A relation's expressions, by which role each reads first. */
export interface RelationReadings {
  relation: number;
  /** The relation's name ("" when unknown). */
  name: string;
  /** Read role 1 first (usually the name and the forward phrases). */
  role1First: string[];
  /** Read role 2 first (usually the backward phrases). */
  role2First: string[];
  /**
   * Which role its facts are stored with on the left: 1 (#1124), or 2 for
   * a `stored-role-2-first` exception (5138 and its subtypes).
   */
  stored: 1 | 2;
  /**
   * What a reading against that order is stored with: the first phrase
   * that reads the stored role first (lowest fact UID), else the relation's
   * name, as `forwardPhrase` picks.
   */
  preferred: string;
}

/** How the exception list treats `relation` itself (not its subtypes). */
export const exceptionKindOf = (
  relation: number,
): OrientationExceptionKind | undefined =>
  ORIENTATION_EXCEPTIONS.find((e) => e.relation === relation)?.kind;

/**
 * Sorts a relation's name and phrases (each list in fact UID order) by
 * which role they read first. Usually the name and the 1981 phrases read
 * role 1 first and the 1986 ones role 2 first. For a swapped-tag relation
 * the 1986 phrases read role 1 first and the 1981 ones role 2 first. For a
 * `stored-role-2-first` relation (5138) the name and the 1981 phrases read
 * role 2 first, the stored order. `kind` defaults to the relation's own
 * entry; pass it for a subtype of a listed relation.
 */
export function relationReadings(
  relation: number,
  name: string,
  synonyms: string[],
  inverses: string[],
  kind: OrientationExceptionKind | undefined = exceptionKindOf(relation),
): RelationReadings {
  if (kind === "stored-role-2-first") {
    return {
      relation,
      name,
      role1First: inverses,
      role2First: [name, ...synonyms],
      stored: 2,
      preferred: synonyms[0] ?? name,
    };
  }
  const [forward, backward] =
    kind === "tags-swapped" ? [inverses, synonyms] : [synonyms, inverses];
  return {
    relation,
    name,
    role1First: [name, ...forward],
    role2First: backward,
    stored: 1,
    preferred: forward[0] ?? name,
  };
}

/**
 * The relation's readings, its phrases looked up in the caller's
 * collections (trimmed), each list in fact UID order.
 */
export async function readingsOf(
  archivistService: Pick<ArchivistService, "getFactsWithExactRelation">,
  relation: number,
  name: string | undefined,
  scope: number[],
  kind?: OrientationExceptionKind,
): Promise<RelationReadings> {
  const phrases = async (rel: number) =>
    (await archivistService.getFactsWithExactRelation(relation, rel, scope))
      .filter((f) => Number(f.rh_object_uid) === relation)
      .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid))
      .map((f) => String(f.lh_object_name ?? "").trim())
      .filter((phrase) => !!phrase);
  return relationReadings(
    relation,
    name ?? "",
    await phrases(FORWARD_PHRASE),
    await phrases(BACKWARD_PHRASE),
    kind ?? exceptionKindOf(relation),
  );
}

/**
 * How a fact of the relation reads from the thing playing `role`: the first
 * phrase that reads that role first, else the relation's name, e.g. 5644
 * from the occurrence "has as participant", from the participant "is
 * participant in"; 5530 (swapped tags) from the occurrence "is by
 * definition concerning a".
 */
export const phraseFrom = (readings: RelationReadings, role: 1 | 2): string =>
  (role === 1 ? readings.role1First : readings.role2First).find(
    (phrase) => phrase && phrase !== readings.name,
  ) ?? readings.name;
