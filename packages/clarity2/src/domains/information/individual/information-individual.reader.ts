import { Injectable, Logger } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { IndividualInformation } from "../shared/information.types";
import {
  INFORMATION_UID,
  INFORMATION_RELATION_UIDS,
} from "../shared/information.constants";
import type { NamedRef } from "@relica/types";
import {
  ASPECT_VALUE_RELATIONS,
  type ReadingsBook,
  loadReadings,
  otherRelations,
  relatedAs,
  relationsIn,
} from "../../one-step";
import { statusOf } from "../shared/information-reads";
import { Uid } from "@relica/types";

const R = INFORMATION_RELATION_UIDS;

/**
 * The relations that say a thing is about something, subject first
 * (subject > R > information): the 1273 cone, whose members aren't all
 * library relations ("is depicted in" was minted by Relica), and 5586
 * (#1233).
 */
export async function aboutRelations(
  archivistService: Pick<ArchivistService, "getConeUids">,
  visibleCollections: Uid[],
): Promise<Set<Uid>> {
  const cone = await archivistService.getConeUids(R.ABOUT, visibleCollections);
  cone.add(R.ASSOCIATED_WITH);
  return cone;
}

/**
 * Physical carriers presenting this information: 4996 with the carrier as
 * role 1 and the information as role 2 (carrier > 4996 > information).
 */
function carriersOf(
  uid: Uid,
  allRelated: any[],
  book: ReadingsBook,
): NamedRef[] {
  return relatedAs(uid, allRelated, R.PRESENTATION, 2, book);
}

/**
 * Information Individual Reader Service
 *
 * Reads an individual piece of information. Since #1186 a piece of
 * information is a value of its kind (#1121), read by the value model with
 * its versions (1393) and parts (5630); the individuals left are the
 * platform's own, method definitions and image data sets (#863's work and
 * version slices were migrated to values by migration 031). So this reads:
 *
 * - carriers: physical objects presenting this information (carrier > 4996 > self)
 * - status: possessed status aspect (self > 1727 > aspect) and its value's name
 *   (aspect > 5020 > quality), no semantics interpreted
 * - about, output_of, input_to, method_for_instances_of, possessed_by (#1233)
 *
 * A 1393 or 5444 fact on an individual is left to Other relations.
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
    uid: Uid,
    visibleCollections: Uid[] = [],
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
      // Which role it plays in each fact (#1248); 1727 and the aspect value
      // relations are read on its status aspect too.
      const book = await loadReadings(
        this.archivistService,
        [
          ...relationsIn(
            allRelated,
            aboutRels,
            [R.PRESENTATION],
            [R.OUTPUT_OF, R.INPUT_TO, R.METHOD_FOR_INSTANCES],
          ),
          R.POSSESSION,
          ...ASPECT_VALUE_RELATIONS,
        ],
        visibleCollections,
      );
      const carriers = carriersOf(uid, allRelated, book);
      const status = await statusOf(
        this.archivistService,
        uid,
        allRelated,
        book,
        visibleCollections,
      );

      return {
        ...baseModel,
        category: "information",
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
            { rels: [R.POSSESSION], plays: "either" },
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
   * List all individual information entities of a specific kind
   */
  async listIndividualInformationOfKind(
    kindUid: Uid,
    visibleCollections: Uid[] = [],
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
    uid: Uid,
    visibleCollections: Uid[] = [],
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
