/**
 * What a kind has by being that kind, granted on the kind itself or on a
 * supertype: its possible roles (5343 and its subtypes, Gellish 2020, #16)
 * and its defining aspects (#1201).
 * Read here for every kind reader that shows them (physical object, state
 * #1155, occurrence #1230), so the grants are named, ordered and valued one
 * way. The facts are written by `defining-aspect.ts`.
 *
 * A grant is read by role (#1248, #1251): the granting kind plays role 1,
 * the granted thing role 2, whichever side each is stored on. Archivist's
 * core sample answers every fact touching a kind of the hierarchy, so the
 * library's aspect-first 5738 facts ("system architecture is by definition
 * an intrinsic aspect of a system") are grants, and a fact in which the kind
 * plays role 2 ("coal can have a role as a fuel", sampled for fuel) is not.
 */
import { ArchivistService } from "../foundation/core/archivist/archivist.service";
import type { DefiningAspectGrant, KindGrant, NamedRef } from "@relica/types";
import { ASPECT_RELATION_UIDS } from "../constants";
import {
  type ReadingsBook,
  endRef,
  firstRelatedAs,
  loadReadings,
  relationsIn,
} from "./one-step";
import { ROLE_GRANT, Uid, compareUids } from "@relica/types";

/**
 * The relations a kind has an aspect by definition with, the kind as role
 * 1: 2070 qualitative, 5848 qualitative intrinsic, 5738 intrinsic.
 */
export const DEFINING_ASPECT_REL_UIDS = [
  ASPECT_RELATION_UIDS.QUALITATIVE_ASPECT,
  ASPECT_RELATION_UIDS.QUANTITATIVE_ASPECT,
  ASPECT_RELATION_UIDS.INTRINSIC_ASPECT,
] as const;

/** "is by definition qualified as": the aspect (role 1) and its value. */
export const QUALIFIED_BY_DEFINITION_UID = "5283";

/**
 * The kind, then its supertypes, nearest first: the order grants are listed
 * in. Several core samples joined lose the sample's own top-first order, as
 * a grantor may appear in one sample and not another.
 */
export async function nearestFirstOf(
  archivistService: ArchivistService,
  uid: Uid,
  visibleCollections: Uid[],
): Promise<Uid[]> {
  return [
    uid,
    ...(await archivistService.getAncestors(uid, visibleCollections)),
  ];
}

/**
 * Core-sample facts as grants (roles, or defining aspects), with names: the
 * role-1 end of each fact grants its role-2 end. A fact whose role-2 end is
 * the kind or a supertype, and whose role-1 end isn't, says what the
 * hierarchy is granted TO, so it is left out. Each fact counts once. They
 * are ordered by their grantor in `nearestFirst` (the kind, then its
 * supertypes up to "anything"), and by name within one grantor.
 */
export function grantsOf(
  facts: any[],
  kindUid: Uid,
  nearestFirst: Uid[],
  book: ReadingsBook,
): KindGrant[] {
  const hierarchy = new Set<Uid>(nearestFirst);
  const nearness = (grantor: Uid) => {
    const rank = nearestFirst.indexOf(grantor);
    return rank === -1 ? nearestFirst.length : rank;
  };

  const seen = new Set<Uid>();
  const grants: KindGrant[] = [];
  for (const fact of facts) {
    const factUid = fact.fact_uid;
    if (seen.has(factUid)) continue;
    seen.add(factUid);

    const { role1, role2 } = book.orientationOf(fact);
    if (!role1 || !role2) continue;
    if (hierarchy.has(role2) && !hierarchy.has(role1)) continue;
    const granted: NamedRef = endRef(fact, role2);
    grants.push({
      uid: granted.uid,
      name: granted.name,
      grantedBy: endRef(fact, role1),
      own: role1 === kindUid,
      factUid,
    });
  }
  return grants.sort(
    (a, b) =>
      nearness(a.grantedBy.uid) - nearness(b.grantedBy.uid) ||
      a.name.localeCompare(b.name),
  );
}

/**
 * A kind's possible roles, its own and its supertypes': the grants of 5343
 * and its subtypes (#16), the player kind role 1 and the role role 2. The
 * library stores them role first, Relica player first; the book reads each
 * by its phrase.
 */
export async function possibleRolesOf(
  archivistService: ArchivistService,
  uid: Uid,
  nearestFirst: Uid[],
  visibleCollections: Uid[],
): Promise<KindGrant[]> {
  const grantRelations = [
    ...(await archivistService.getConeUids(ROLE_GRANT, visibleCollections)),
  ];
  const sample = (
    await Promise.all(
      grantRelations.map((rel) =>
        archivistService.getCoreSample(uid, rel, visibleCollections),
      ),
    )
  ).flat();
  const book = await loadReadings(
    archivistService,
    relationsIn(sample, grantRelations),
    visibleCollections,
  );
  return grantsOf(sample, uid, nearestFirst, book);
}

/**
 * A kind's defining aspects, its own and its supertypes', each with the value
 * it is by definition qualified as (`aspect > 5283 > value`, the aspect as
 * role 1: "colour of a red car" is red), or null.
 */
export async function definingAspectsOf(
  archivistService: ArchivistService,
  uid: Uid,
  nearestFirst: Uid[],
  visibleCollections: Uid[],
): Promise<DefiningAspectGrant[]> {
  const samples = (
    await Promise.all(
      DEFINING_ASPECT_REL_UIDS.map((rel) =>
        archivistService.getCoreSample(uid, rel, visibleCollections),
      ),
    )
  ).flat();
  const book = await loadReadings(
    archivistService,
    [
      ...relationsIn(samples, DEFINING_ASPECT_REL_UIDS),
      QUALIFIED_BY_DEFINITION_UID,
    ],
    visibleCollections,
  );
  const aspects = grantsOf(samples, uid, nearestFirst, book);

  // Each aspect's value, read from the aspect's own facts on both sides.
  const values = new Map<Uid, NamedRef | null>();
  await Promise.all(
    [...new Set(aspects.map((aspect) => aspect.uid))].map(async (aspectUid) => {
      const facts = await archivistService.getAllRelatedFacts(
        aspectUid,
        visibleCollections,
      );
      values.set(
        aspectUid,
        firstRelatedAs(
          aspectUid,
          [...facts].sort((a, b) => compareUids(a.fact_uid, b.fact_uid)),
          QUALIFIED_BY_DEFINITION_UID,
          1,
          book,
        ),
      );
    }),
  );
  return aspects.map((aspect) => ({
    ...aspect,
    value: values.get(aspect.uid) ?? null,
  }));
}
