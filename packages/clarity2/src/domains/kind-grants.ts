/**
 * What a kind has by being that kind, granted on the kind itself or on a
 * supertype: its possible roles (4714) and its defining aspects (#1201).
 * Read here for every kind reader that shows them (physical object, state
 * #1155), so the grants are named, ordered and valued one way. The facts
 * are written by `defining-aspect.ts`.
 */
import { ArchivistService } from "../foundation/core/archivist/archivist.service";
import type { DefiningAspectGrant, KindGrant } from "@relica/types";
import { ASPECT_RELATION_UIDS } from "../constants";

/**
 * The relations a kind has an aspect by definition with, kind first: 2070
 * qualitative, 5848 qualitative intrinsic, 5738 intrinsic.
 */
export const DEFINING_ASPECT_REL_UIDS = [
  ASPECT_RELATION_UIDS.QUALITATIVE_ASPECT,
  ASPECT_RELATION_UIDS.QUANTITATIVE_ASPECT,
  ASPECT_RELATION_UIDS.INTRINSIC_ASPECT,
] as const;

/** "is by definition qualified as", aspect first: `aspect > 5283 > value`. */
export const QUALIFIED_BY_DEFINITION_UID = 5283;

/**
 * The kind, then its supertypes, nearest first: the order grants are listed
 * in. Several core samples joined lose the sample's own top-first order, as
 * a grantor may appear in one sample and not another.
 */
export async function nearestFirstOf(
  archivistService: ArchivistService,
  uid: number,
  visibleCollections: number[],
): Promise<number[]> {
  return [
    uid,
    ...(await archivistService.getAncestors(uid, visibleCollections)),
  ];
}

/**
 * Core-sample facts as grants (roles, or defining aspects), with names.
 * Archivist's core sample answers facts with the granting kind on the left
 * and the granted thing on the right, so that is how they are read; a grant
 * stored the other way (the library's aspect-first 5738 facts) isn't
 * sampled at all until #1251.
 * They are ordered by their grantor in `nearestFirst` (the kind, then its supertypes
 * up to "anything"), and by name within one grantor.
 */
export function grantsOf(
  facts: any[],
  kindUid: number,
  nearestFirst: number[],
): KindGrant[] {
  const nearness = (grantor: number) => {
    const rank = nearestFirst.indexOf(grantor);
    return rank === -1 ? nearestFirst.length : rank;
  };

  // orientation-policy: the core sample's rows, granting kind on the left.
  return facts
    .filter((fact) => fact.rh_object_uid)
    .map((fact) => ({
      uid: Number(fact.rh_object_uid),
      name: fact.rh_object_name ?? "",
      grantedBy: {
        uid: Number(fact.lh_object_uid),
        name: fact.lh_object_name ?? "",
      },
      own: Number(fact.lh_object_uid) === Number(kindUid),
      factUid: Number(fact.fact_uid),
    }))
    .sort(
      (a, b) =>
        nearness(a.grantedBy.uid) - nearness(b.grantedBy.uid) ||
        a.name.localeCompare(b.name),
    );
}

/**
 * A kind's defining aspects, its own and its supertypes', each with the value
 * it is by definition qualified as (`aspect > 5283 > value`: "colour of a red
 * car" is red), or null.
 */
export async function definingAspectsOf(
  archivistService: ArchivistService,
  uid: number,
  nearestFirst: number[],
  visibleCollections: number[],
): Promise<DefiningAspectGrant[]> {
  const samples = await Promise.all(
    DEFINING_ASPECT_REL_UIDS.map((rel) =>
      archivistService.getCoreSample(uid, rel, visibleCollections),
    ),
  );
  const aspects = grantsOf(samples.flat(), uid, nearestFirst);

  // aspect > 5283 > value, read as stored; with the samples in #1251.
  const values = new Map<number, { uid: number; name: string } | null>();
  await Promise.all(
    [...new Set(aspects.map((aspect) => aspect.uid))].map(async (aspectUid) => {
      const [fact] = await archivistService.getRelatedFacts(
        aspectUid,
        QUALIFIED_BY_DEFINITION_UID,
        visibleCollections,
      );
      values.set(
        aspectUid,
        // orientation-policy: 5283 read as stored, with the samples (#1251).
        fact
          ? { uid: Number(fact.rh_object_uid), name: fact.rh_object_name ?? "" }
          : null,
      );
    }),
  );
  return aspects.map((aspect) => ({
    ...aspect,
    value: values.get(aspect.uid) ?? null,
  }));
}
