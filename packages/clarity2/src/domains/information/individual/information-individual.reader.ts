import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { IndividualInformation } from "../shared/information.types";
import {
  INFORMATION_UID,
  INFORMATION_RELATION_UIDS,
} from "../shared/information.constants";

/**
 * Information Individual Reader Service
 *
 * Handles retrieval operations for individual information entities
 * (documents, notes, datasets, ...). Surfaces the information-specific
 * structure established by #863 (version slices) and #865 (carriers):
 *
 * - versions: slices included via 5444 (work > 5444 > slice), returned
 *   chain-ordered oldest → newest using the 1393 succession edges
 * - current_version: the 1393-head slice (never superseded by a newer one)
 * - carriers: physical objects presenting this information (carrier > 4996 > self)
 * - status: possessed status aspect (self > 1727 > aspect), no semantics interpreted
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

      const { versions, currentVersion } = await this.getVersionChain(
        uid,
        visibleCollections,
      );
      const carriers = await this.getCarriers(uid, visibleCollections);
      const status = await this.getStatus(uid, visibleCollections);

      return {
        ...baseModel,
        category: "information",
        versions: versions.length > 0 ? versions : undefined,
        current_version: currentVersion ?? undefined,
        carriers: carriers.length > 0 ? carriers : undefined,
        status: status ?? undefined,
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
   * Resolve the version-slice chain of a work.
   *
   * Slices come from 5444 (work > 5444 > slice); succession from 1393
   * (slice > 1393 > olderSlice, successor-first). The head is the slice
   * that never appears on the RH side of a 1393 edge within the slice set
   * (i.e. was never superseded). Ordering walks head → predecessors and
   * reverses, so callers get oldest → newest.
   *
   * Throws when slices exist but the 1393 edges don't form a single
   * linear chain (forked chain or cycle) — data-integrity problems must
   * surface, not be silently papered over.
   */
  private async getVersionChain(
    uid: number,
    visibleCollections: number[],
  ): Promise<{ versions: number[]; currentVersion: number | null }> {
    const sliceFacts = await this.archivistService.getRelatedFacts(
      uid,
      INFORMATION_RELATION_UIDS.INCLUDES,
      visibleCollections,
    );
    const slices: number[] = sliceFacts.map((f: any) => f.rh_object_uid);

    if (slices.length === 0) {
      return { versions: [], currentVersion: null };
    }

    const sliceSet = new Set(slices);

    // Outgoing 1393 edges per slice, restricted to edges between slices of
    // THIS work (1393 is generic succession — foreign edges are ignored).
    const successionFactsPerSlice = await Promise.all(
      slices.map((slice) =>
        this.archivistService.getRelatedFacts(
          slice,
          INFORMATION_RELATION_UIDS.SUCCESSION,
          visibleCollections,
        ),
      ),
    );

    // newer → older within the slice set
    const predecessorOf = new Map<number, number>();
    const superseded = new Set<number>();
    for (let i = 0; i < slices.length; i++) {
      for (const fact of successionFactsPerSlice[i]) {
        const older = (fact as any).rh_object_uid;
        if (!sliceSet.has(older)) continue;
        predecessorOf.set(slices[i], older);
        superseded.add(older);
      }
    }

    const heads = slices.filter((s) => !superseded.has(s));
    if (heads.length !== 1) {
      throw new Error(
        `Malformed version chain for ${uid}: ${heads.length} head slices among ${slices.length} (expected exactly 1)`,
      );
    }

    // Walk head → oldest, then reverse to oldest → newest. The walk is
    // bounded by the slice count so a 1393 cycle can't loop forever.
    const newestFirst: number[] = [];
    let cursor: number | undefined = heads[0];
    while (cursor !== undefined && newestFirst.length <= slices.length) {
      newestFirst.push(cursor);
      cursor = predecessorOf.get(cursor);
    }
    if (newestFirst.length !== slices.length) {
      throw new Error(
        `Malformed version chain for ${uid}: chain walk covered ${newestFirst.length} of ${slices.length} slices`,
      );
    }

    return {
      versions: newestFirst.reverse(),
      currentVersion: heads[0],
    };
  }

  /**
   * Physical carriers presenting this information.
   * 4996 is carrier-first (carrier > 4996 > information), so from this
   * entity's perspective the facts sit on the RH side — requires the
   * bidirectional getAllRelatedFacts, then filtering for rh === uid.
   */
  private async getCarriers(
    uid: number,
    visibleCollections: number[],
  ): Promise<number[]> {
    const allRelated = await this.archivistService.getAllRelatedFacts(
      uid,
      visibleCollections,
    );

    return allRelated
      .filter(
        (f: any) =>
          Number(f.rel_type_uid) === INFORMATION_RELATION_UIDS.PRESENTATION &&
          Number(f.rh_object_uid) === uid,
      )
      .map((f: any) => f.lh_object_uid);
  }

  /**
   * Status aspect possessed by this entity (self > 1727 > aspect).
   * Returns the bare aspect UID; status semantics stay uninterpreted (#885).
   */
  private async getStatus(
    uid: number,
    visibleCollections: number[],
  ): Promise<number | null> {
    const statusFacts = await this.archivistService.getRelatedFacts(
      uid,
      INFORMATION_RELATION_UIDS.POSSESSION,
      visibleCollections,
    );

    return statusFacts.length > 0 ? statusFacts[0].rh_object_uid : null;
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

      return supertypes.some(
        (st: any) => st.rh_object_uid === INFORMATION_UID,
      );
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual information entity`,
        error,
      );
      throw error;
    }
  }
}
