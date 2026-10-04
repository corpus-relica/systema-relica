import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { IndividualInformation } from "../shared/information.types";
import {
  INFORMATION_UID,
  INFORMATION_RELATION_UIDS,
} from "../shared/information.constants";
import type { InformationStatus, NamedRef } from "@relica/types";
import { aspectValue } from "../../aspect/individual/aspect-individual.reader";
import {
  ASPECT_VALUE_RELATIONS,
  type ReadingsBook,
  factsPlaying,
  loadReadings,
  otherEnd,
  otherRelations,
  relatedAs,
  relationsIn,
} from "../../one-step";

/** "is included in", piece first: the other way to store an inclusion. */
const INCLUDED_IN = 5630;

const R = INFORMATION_RELATION_UIDS;

/**
 * The relations that say a thing is about something, subject first
 * (subject > R > information): the 1273 cone, whose members aren't all
 * library relations ("is depicted in" was minted by Relica), and 5586
 * (#1233).
 */
export async function aboutRelations(
  archivistService: Pick<ArchivistService, "getConeUids">,
  visibleCollections: number[],
): Promise<Set<number>> {
  const cone = await archivistService.getConeUids(R.ABOUT, visibleCollections);
  cone.add(R.ASSOCIATED_WITH);
  return cone;
}

/**
 * Order versions oldest → newest along their 1393 edges (newer → older),
 * or null when the edges don't make one linear chain through all of them.
 */
export function linearChain(
  versions: number[],
  edges: Array<[number, number]>,
): number[] | null {
  if (versions.length === 0) return [];
  const predecessorOf = new Map<number, number>();
  const superseded = new Set<number>();
  for (const [newer, older] of edges) {
    if (predecessorOf.has(newer) || superseded.has(older)) return null;
    predecessorOf.set(newer, older);
    superseded.add(older);
  }
  const heads = versions.filter((v) => !superseded.has(v));
  if (heads.length !== 1) return null;
  const newestFirst: number[] = [];
  let cursor: number | undefined = heads[0];
  while (cursor !== undefined && newestFirst.length <= versions.length) {
    newestFirst.push(cursor);
    cursor = predecessorOf.get(cursor);
  }
  return newestFirst.length === versions.length ? newestFirst.reverse() : null;
}

/** What includes this piece of information: 5444 with it as role 2. */
function whatIncludes(
  uid: number,
  allRelated: any[],
  book: ReadingsBook,
): NamedRef[] {
  return relatedAs(uid, allRelated, R.INCLUDES, 2, book);
}

/**
 * Physical carriers presenting this information: 4996 with the carrier as
 * role 1 and the information as role 2 (carrier > 4996 > information).
 */
function carriersOf(
  uid: number,
  allRelated: any[],
  book: ReadingsBook,
): NamedRef[] {
  return relatedAs(uid, allRelated, R.PRESENTATION, 2, book);
}

/**
 * Information Individual Reader Service
 *
 * Handles retrieval operations for individual information entities
 * (documents, notes, datasets, ...). Surfaces the information-specific
 * structure established by #863 (version slices) and #865 (carriers):
 *
 * - versions: decided by 1393 "is a next version of" alone (#1156, Gellish
 *   Part 4 §7.1.4): included pieces (self > 5444 > piece) that take part in
 *   a 1393 succession with another included piece (#863's slices), and
 *   anything that is a version of this one (version > 1393 > self, the
 *   library's editions); oldest → newest when they form one chain
 * - current_version: the head of that chain (never superseded); none when
 *   the versions don't form one chain
 * - includes: every other included piece (a finding in a record, an element
 *   of a claim; Part 4 §7.1.3), and included_in: what includes this one
 * - carriers: physical objects presenting this information (carrier > 4996 > self)
 * - status: possessed status aspect (self > 1727 > aspect) and its value's name
 *   (aspect > 5020 > quality), no semantics interpreted; a work's status is
 *   its own, else its current version's (#1156: statuses sit on the slices)
 *
 * Every reference carries its name (#1156), for the details panel.
 */
@Injectable()
export class InformationIndividualReader {
  private readonly logger = new Logger(InformationIndividualReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
  ) {}

  /**
   * Retrieve individual information model
   */
  async retrieveIndividualInformationModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualInformation> {
    try {
      this.logger.debug(
        `Retrieving individual information model for UID: ${uid}`,
      );

      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );

      const [allRelated, aboutRels] = await Promise.all([
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
        aboutRelations(this.archivistService, visibleCollections),
      ]);
      // Which role it plays in each fact (#1248); 1393 and 1727 are read
      // on its versions too, so they are always looked up.
      const book = await loadReadings(
        this.archivistService,
        [
          ...relationsIn(
            allRelated,
            aboutRels,
            [R.INCLUDES, INCLUDED_IN, R.PRESENTATION],
            [R.OUTPUT_OF, R.INPUT_TO, R.METHOD_FOR_INSTANCES],
          ),
          R.SUCCESSION,
          R.POSSESSION,
          ...ASPECT_VALUE_RELATIONS,
        ],
        visibleCollections,
      );
      const { versions, currentVersion, includes } =
        await this.getVersionsAndParts(
          uid,
          allRelated,
          book,
          visibleCollections,
        );
      const includedIn = whatIncludes(uid, allRelated, book);
      const versionStatuses = await Promise.all(
        versions.map(async (version) =>
          this.getStatus(
            version.uid,
            await this.archivistService.getAllRelatedFacts(
              version.uid,
              visibleCollections,
            ),
            book,
            visibleCollections,
          ),
        ),
      );
      const carriers = carriersOf(uid, allRelated, book);
      const ownStatus = await this.getStatus(
        uid,
        allRelated,
        book,
        visibleCollections,
      );
      const currentStatus =
        versionStatuses[
          versions.findIndex((v) => v.uid === currentVersion?.uid)
        ];
      const status = ownStatus ?? currentStatus ?? null;

      return {
        ...baseModel,
        category: "information",
        versions:
          versions.length > 0
            ? versions.map((version, i) => ({
                ...version,
                status: versionStatuses[i],
              }))
            : undefined,
        current_version: currentVersion ?? undefined,
        includes: includes.length > 0 ? includes : undefined,
        included_in: includedIn.length > 0 ? includedIn : undefined,
        carriers: carriers.length > 0 ? carriers : undefined,
        status: status ?? undefined,
        // #1233: what it is about, what it is an output or input of, and
        // for a method definition, the kinds it is mounted on; in each the
        // information plays role 2 (#1248).
        about: relatedAs(uid, allRelated, aboutRels, 2, book),
        output_of: relatedAs(uid, allRelated, R.OUTPUT_OF, 2, book),
        input_to: relatedAs(uid, allRelated, R.INPUT_TO, 2, book),
        method_for_instances_of: relatedAs(
          uid,
          allRelated,
          R.METHOD_FOR_INSTANCES,
          2,
          book,
        ),
        possessed_by: relatedAs(uid, allRelated, R.POSSESSION, 2, book),
        other_relations: otherRelations(
          uid,
          allRelated,
          [
            {
              rels: [R.INCLUDES, INCLUDED_IN, R.SUCCESSION, R.POSSESSION],
              plays: "either",
            },
            { rels: aboutRels, plays: 2 },
            {
              rels: [
                R.PRESENTATION,
                R.OUTPUT_OF,
                R.INPUT_TO,
                R.METHOD_FOR_INSTANCES,
              ],
              plays: 2,
            },
          ],
          new Set(),
          book,
        ),
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual information model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Tell a work's versions from the pieces it includes. Both may be stored
   * with 5444 (self > 5444 > piece), so 1393 decides (#1156): an included
   * piece is a version when it succeeds, or is succeeded by, another
   * included piece (piece > 1393 > olderPiece, successor-first); anything
   * that is a version of this one (version > 1393 > self) is a version too.
   * Every other included piece is a part.
   *
   * Versions are ordered oldest → newest along the 1393 edges between them
   * when those form one linear chain, whose head is the current version.
   * Otherwise (editions not linked to each other, a fork, a cycle) they are
   * listed by UID with no current version, rather than failing the model.
   */
  private async getVersionsAndParts(
    uid: number,
    allRelated: any[],
    book: ReadingsBook,
    visibleCollections: number[],
  ): Promise<{
    versions: NamedRef[];
    currentVersion: NamedRef | null;
    includes: NamedRef[];
  }> {
    const names = new Map<number, string>();
    // what it includes: 5444 with it as role 1 (the includer)
    const included: number[] = [];
    for (const piece of relatedAs(uid, allRelated, R.INCLUDES, 1, book)) {
      names.set(piece.uid, piece.name);
      included.push(piece.uid);
    }
    // versions of this one: 1393 with it as role 2, the original (the
    // library's editions: edition > 1393 > standard)
    const versionsOfSelf: number[] = [];
    for (const version of relatedAs(uid, allRelated, R.SUCCESSION, 2, book)) {
      if (version.uid === uid || versionsOfSelf.includes(version.uid)) {
        continue;
      }
      names.set(version.uid, version.name);
      versionsOfSelf.push(version.uid);
    }

    // newer → older edges among the candidates: the version (role 1) and
    // the one it is a next version of (role 2). Each candidate's own
    // succession facts are read, so a fact between two candidates is met
    // whichever of them it is stored under.
    const candidates = new Set([...included, ...versionsOfSelf]);
    const edges: Array<[number, number]> = [];
    const successionFacts = await Promise.all(
      [...candidates].map((piece) =>
        this.archivistService.getRelatedFacts(
          piece,
          INFORMATION_RELATION_UIDS.SUCCESSION,
          visibleCollections,
        ),
      ),
    );
    for (const facts of successionFacts) {
      for (const f of facts) {
        if (Number(f.rel_type_uid) !== INFORMATION_RELATION_UIDS.SUCCESSION) {
          continue;
        }
        const { role1: newer, role2: older } = book.orientationOf(f);
        if (newer === older) continue;
        if (!candidates.has(newer) || !candidates.has(older)) continue;
        if (edges.some(([n, o]) => n === newer && o === older)) continue;
        edges.push([newer, older]);
      }
    }

    const inChain = new Set(edges.flat());
    const versionUids = [...candidates].filter(
      (piece) => inChain.has(piece) || versionsOfSelf.includes(piece),
    );
    const named = (piece: number): NamedRef => ({
      uid: piece,
      name: names.get(piece) ?? "",
    });
    const includes = included
      .filter((piece) => !versionUids.includes(piece))
      .map(named);

    const chain = linearChain(versionUids, edges);
    if (chain === null && versionUids.length > 0) {
      this.logger.warn(
        `Versions of ${uid} don't form one 1393 chain; listing them by UID`,
      );
    }
    return {
      versions: (chain ?? [...versionUids].sort((a, b) => a - b)).map(named),
      currentVersion:
        chain && chain.length > 0 ? named(chain[chain.length - 1]) : null,
      includes,
    };
  }

  /**
   * Status aspect possessed by this entity: exactly 1727 (its cone holds
   * the temporal anchors) with the entity as role 1, the possessor, read
   * from the entity's facts; the lowest fact UID if there are several, with
   * its value's name (aspect > 5020 > quality). Status semantics stay
   * uninterpreted (#885).
   */
  private async getStatus(
    uid: number,
    facts: any[],
    book: ReadingsBook,
    visibleCollections: number[],
  ): Promise<InformationStatus | null> {
    const statusFact = factsPlaying(uid, facts, R.POSSESSION, 1, book)[0];
    if (!statusFact) return null;

    const aspect = otherEnd(uid, statusFact);
    const value = aspectValue(
      aspect.uid,
      await this.archivistService.getAllRelatedFacts(
        aspect.uid,
        visibleCollections,
      ),
      book,
    );
    return {
      uid: aspect.uid,
      name: aspect.name,
      value: value ? { uid: value.uid, name: value.name } : null,
    };
  }

  /**
   * List all individual information entities of a specific kind
   */
  async listIndividualInformationOfKind(
    kindUid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualInformation[]> {
    try {
      this.logger.debug(`Listing individual information of kind: ${kindUid}`);

      const individuals =
        await this.individualBaseService.listIndividualsOfKind(
          kindUid,
          visibleCollections,
        );

      return await Promise.all(
        individuals.map((ind) =>
          this.retrieveIndividualInformationModel(ind.uid, visibleCollections),
        ),
      );
    } catch (error) {
      this.logger.error(
        `Failed to list individual information of kind ${kindUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Check if an entity is an individual information entity
   * (its kind has information 970002 as a supertype)
   */
  async isIndividualInformation(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<boolean> {
    try {
      const isIndividual = await this.individualBaseService.isIndividual(
        uid,
        visibleCollections,
      );
      if (!isIndividual) {
        return false;
      }

      const kind = await this.individualBaseService.retrieveIndividualKind(
        uid,
        visibleCollections,
      );
      if (!kind) {
        return false;
      }

      const supertypes = await this.archivistService.getSupertypes(
        kind.kindUid,
        visibleCollections,
      );

      // orientation-policy: 1146/1225 (spine), the specific thing first.
      return supertypes.some((st: any) => st.rh_object_uid === INFORMATION_UID);
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual information entity`,
        error,
      );
      throw error;
    }
  }
}
