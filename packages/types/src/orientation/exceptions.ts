/**
 * Fact orientation exceptions (#1248): the relations whose stored facts
 * can't be read by the usual rule. The usual rule: a relation's name and
 * its base phrases (6066, #17) read role 1 first, its inverse phrases
 * (1986) role 2 first, so a fact's stored phrase says which end plays
 * role 1.
 * Relica stores every fact it writes with role 1 on the left (#1124).
 *
 * Not listed, on purpose: relations whose library facts are stored in the
 * backward reading but carry the backward phrase, e.g. 5620 "is by
 * definition information about a" (all 1,941 facts), 5343 and 5738. Their
 * phrase already says which end is which.
 *
 * Each entry names the issue that retires it; that change deletes the entry.
 */

/**
 * How a listed relation departs from the usual rule.
 * - `tags-swapped`: the facts agree with the roles, but the library tagged
 *   the phrases the wrong way round: its 1986 phrases read role 1 first and
 *   its 6066 phrases role 2 first. The name still reads role 1 first.
 * - `stored-role-2-first`: the facts are stored with role 2 on the left, on
 *   purpose; the phrases are tagged by the roles (6066 reads role 1 first,
 *   1986 role 2 first), and Relica writes the first 1986 one. The name reads
 *   in the stored order. A stored fact's phrase is ignored: role 2 is
 *   always on the left.
 * - `stored-role-2-first-tags-swapped`: stored like `stored-role-2-first`,
 *   but the library tagged the phrases the other way (the 2012 way, #17):
 *   its 6066 phrases read role 2 first, and Relica writes the first one.
 */
import type { Uid } from "../uid";

export type OrientationExceptionKind =
  | "tags-swapped"
  | "stored-role-2-first"
  | "stored-role-2-first-tags-swapped";

export interface OrientationException {
  relation: Uid;
  kind: OrientationExceptionKind;
  /**
   * The relation's subtypes follow it too, unless a subtype has an entry of
   * its own.
   */
  subtypes: boolean;
  reason: string;
  /** The issue that retires the entry. */
  retiredBy: string;
}

const SWAPPED_TAG_REASON =
  "Role 1 is the occurrence, but the library tagged the occurrence-first phrase 1986 (checked one by one against the roles and the library's facts in #1124), e.g. 'charging a battery is by definition concerning a battery' (5530).";

const swappedTags = (relation: Uid): OrientationException => ({
  relation,
  kind: "tags-swapped",
  subtypes: false,
  reason: SWAPPED_TAG_REASON,
  retiredBy: "#1146",
});

export const ORIENTATION_EXCEPTIONS: OrientationException[] = [
  ...[
    "5017",
    "5019",
    "5171",
    "5418",
    "5530",
    "5531",
    "5536",
    "5651",
    "5670",
    "5750",
    "5758",
    "5759",
    "5795",
  ].map(swappedTags),
  {
    relation: "5138",
    kind: "stored-role-2-first",
    subtypes: true,
    reason:
      "'being located in a physical object' inherits its roles from 4668 (role 1 reference location, role 2 located), but its facts are stored located first ('Marc's computer is located in Marc's desk'), as the library's 26 facts are, under its 1986 phrase 'is located in'; kept by the 2026-07-18 convention, since flipping the facts breaks client applications' location reads and swapping 4668's roles breaks 'having as landmark'. Gellish 2020 tags its phrases by the roles (6066 'is a location that includes'). Its subtypes, e.g. 'residing in a place', follow it.",
    retiredBy: "#969",
  },
  ...[
    // containment: role 1 container, role 2 content; 6066 'is contained by'
    "4692",
    // moving through, inward into, outward out of (roles from 4668): 6066
    // 'is moving through', 'is flowing into', 'is exported from'
    "5880",
    "5895",
    "5896",
  ].map(
    (relation): OrientationException => ({
      relation,
      kind: "stored-role-2-first-tags-swapped",
      subtypes: false,
      reason:
        "A subtype of 5138, stored located first like it, whose Gellish 2020 base phrase (6066) reads the located thing first, against its roles: the library kept 2012's tags here and fixed them on 5138 (#17).",
      retiredBy: "#969",
    }),
  ),
  {
    // inclusion of information: role 1 included (the part), role 2 includer
    // (the whole); 6066 'includes as information'
    relation: "5630",
    kind: "stored-role-2-first-tags-swapped",
    subtypes: false,
    reason:
      "Gellish 2020 gives 5630 role 1 'included' (the part) and role 2 'includer' (the whole), 2012's order reversed, but keeps its base phrase (6066) 'includes as information', which reads the whole first. Relica stores these facts whole first with that phrase, as MDR-002 and the information methods write them (#1186), so they are stored role 2 first (#21).",
    retiredBy: "#1146",
  },
];
