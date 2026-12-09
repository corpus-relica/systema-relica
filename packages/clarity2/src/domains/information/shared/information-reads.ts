import type {
  InformationStatus,
  InformationVersionNode,
  NamedRef,
} from "@relica/types";
import type { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { aspectValue } from "../../aspect/individual/aspect-individual.reader";
import { type ReadingsBook, factsPlaying, otherEnd } from "../../one-step";
import { INFORMATION_RELATION_UIDS as R } from "./information.constants";
import { Uid } from "@relica/types";

type RelatedFactsSource = Pick<ArchivistService, "getAllRelatedFacts">;
type TreeSource = Pick<
  ArchivistService,
  "getAllRelatedFacts" | "getRelationTree"
>;

/**
 * Status aspect possessed by this entity: exactly 1727 (its cone holds the
 * temporal anchors) with the entity as role 1, the possessor, read from the
 * entity's facts; the lowest fact UID if there are several, with its value's
 * name (aspect > 5020 > quality). Status semantics stay uninterpreted
 * (#885). The book must hold 1727 and the aspect value relations.
 */
export async function statusOf(
  archivist: RelatedFactsSource,
  uid: Uid,
  facts: any[],
  book: ReadingsBook,
  visibleCollections: Uid[],
): Promise<InformationStatus | null> {
  const statusFact = factsPlaying(uid, facts, R.POSSESSION, 1, book)[0];
  if (!statusFact) return null;

  const aspect = otherEnd(uid, statusFact);
  const value = aspectValue(
    aspect.uid,
    await archivist.getAllRelatedFacts(aspect.uid, visibleCollections),
    book,
  );
  return {
    uid: aspect.uid,
    name: aspect.name,
    value: value ? { uid: value.uid, name: value.name } : null,
  };
}

/**
 * The version tree a piece of information belongs to (#1186; Gellish Part 4
 * §7.1.4): everything linked to it through 1393 "is a next version of"
 * (version > 1393 > older, the version as role 1), either way, each with its
 * status and what it is a next version of.
 *
 * The walk is Archivist's relation tree along 1393 (#1358,
 * `fact:getRelationTree`), the one getVersions/getCurrentVersions read, so
 * the panel and the methods name the same versions in the same order (oldest
 * first, a loop's versions last) and the same current ones: the tree's ends,
 * the versions nothing is a next version of, even one past the cap (0, 1 or
 * more). This adds what the panel shows: names, statuses, `next_of`. Empty
 * when it takes part in no 1393 fact (Archivist's tree of one).
 *
 * `facts` are `uid`'s own; the other versions' facts are read here, for
 * their status. The book must hold 1727 and the aspect value relations.
 */
export async function versionTree(
  archivist: TreeSource,
  uid: Uid,
  facts: any[],
  book: ReadingsBook,
  visibleCollections: Uid[],
): Promise<{ versions: InformationVersionNode[]; current: NamedRef[] }> {
  const tree = await archivist.getRelationTree(
    uid,
    R.SUCCESSION,
    visibleCollections,
  );
  if (tree.links.length === 0) return { versions: [], current: [] };

  const names = new Map<Uid, string>();
  const older = new Map<Uid, Uid[]>(); // version → what it succeeds
  for (const { role1: next, role2: previous } of tree.links) {
    names.set(next.uid, next.name);
    names.set(previous.uid, previous.name);
    older.set(next.uid, [...(older.get(next.uid) ?? []), previous.uid]);
  }
  const position = new Map(tree.members.map((v, i) => [v, i]));
  const named = (v: Uid): NamedRef => ({ uid: v, name: names.get(v) ?? "" });

  const statuses = await Promise.all(
    tree.members.map(async (v) =>
      statusOf(
        archivist,
        v,
        v === uid
          ? facts
          : await archivist.getAllRelatedFacts(v, visibleCollections),
        book,
        visibleCollections,
      ),
    ),
  );
  return {
    versions: tree.members.map((v, i) => ({
      ...named(v),
      status: statuses[i],
      next_of: [...new Set(older.get(v) ?? [])]
        .sort((a, b) => position.get(a)! - position.get(b)!)
        .map(named),
    })),
    current: tree.ends.map(named),
  };
}
