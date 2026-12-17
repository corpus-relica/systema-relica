import {
  ORIENTATION_EXCEPTIONS,
  type OrientationExceptionKind,
} from "./exceptions";
import type { Uid } from "../uid";

/**
 * A relation's readings: its name and its phrases, sorted by which role
 * each reads first (#1124, #1248). The same table decides how a fact is
 * stored (Create Binary Fact and Archivist's write path, #1109) and how a
 * stored fact is read (Clarity2's readers), so they can't disagree. Pure:
 * each service looks the phrases up itself.
 *
 * Gellish 2020 (#17) records a relation's phrases as names of the relation
 * itself (`rel > R > rel`, the phrase on the left): 6066 "is a base phrase
 * for" reads role 1 first, 1986 "is an inverse phrase for" role 2 first.
 * Both are kinds of 1981 "synonym", which a relation keeps for its other
 * names ("part-whole relation"): those read in no direction.
 */

/** 6066 "is a base phrase for": a relation's forward phrases (#17). */
export const FORWARD_PHRASE: Uid = "6066";
/** 1986 "is an inverse phrase for": a relation's backward phrases. */
export const BACKWARD_PHRASE: Uid = "1986";
/**
 * 1981 "is a synonym of": on a relation, another name for it, not a
 * reading (#17). Accepted where its formal name is, and stored the same
 * way: replaced by the relation's preferred phrase.
 */
export const ALTERNATIVE_NAME: Uid = "1981";

/**
 * Relations whose library tags are swapped (#1124): role 1 is the
 * occurrence, but the phrase that reads occurrence first is tagged inverse
 * (1986), and the base phrase (6066) reads it last. From the one exception
 * list; #1146 fixes the tags.
 */
export const SWAPPED_TAGS = new Set(
  ORIENTATION_EXCEPTIONS.filter((e) => e.kind === "tags-swapped").map(
    (e) => e.relation,
  ),
);

/** A relation's expressions, by which role each reads first. */
export interface RelationReadings {
  relation: Uid;
  /** The relation's name ("" when unknown). */
  name: string;
  /** Read role 1 first (usually the name and the 6066 phrases). */
  role1First: string[];
  /** Read role 2 first (usually the 1986 phrases). */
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
  relation: Uid,
): OrientationExceptionKind | undefined =>
  ORIENTATION_EXCEPTIONS.find((e) => e.relation === relation)?.kind;

/**
 * Sorts a relation's name and phrases (each list in fact UID order) by
 * which role they read first. Usually the name and the 6066 phrases read
 * role 1 first and the 1986 ones role 2 first, and facts are stored role 1
 * first. The exceptions:
 * - `tags-swapped`: the 1986 phrases read role 1 first, the 6066 ones
 *   role 2 first;
 * - `stored-role-2-first` (5138): facts are stored role 2 first, so the
 *   name reads role 2 first and the preferred phrase is the first 1986 one;
 * - `stored-role-2-first-tags-swapped` (4692, 5880 …, 5630): stored role 2
 *   first, and the library tagged the phrases the other way: the 6066
 *   phrases read role 2 first, the 1986 ones role 1 first.
 * `kind` defaults to the relation's own entry; pass it for a subtype of a
 * listed relation.
 */
export function relationReadings(
  relation: Uid,
  name: string,
  forward: string[],
  backward: string[],
  kind: OrientationExceptionKind | undefined = exceptionKindOf(relation),
): RelationReadings {
  if (
    kind === "stored-role-2-first" ||
    kind === "stored-role-2-first-tags-swapped"
  ) {
    const [role1, role2] =
      kind === "stored-role-2-first"
        ? [forward, backward]
        : [backward, forward];
    return {
      relation,
      name,
      role1First: role1,
      role2First: [name, ...role2],
      stored: 2,
      preferred: role2[0] ?? name,
    };
  }
  const [role1, role2] =
    kind === "tags-swapped" ? [backward, forward] : [forward, backward];
  return {
    relation,
    name,
    role1First: [name, ...role1],
    role2First: role2,
    stored: 1,
    preferred: role1[0] ?? name,
  };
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
