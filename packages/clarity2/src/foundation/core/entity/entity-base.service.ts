import { Injectable, Logger } from "@nestjs/common";
import {
  ArchivistService,
  KIND_LIST_SHOWN,
  KIND_VALUES_SHOWN,
} from "../archivist/archivist.service";
import { namesOf } from "./entity-names";
import { otherRelations } from "./other-relations";
import { KindOfEntity, IndividualEntity } from "../../../types/base-entity";

// Port from entity_model_service.clj
@Injectable()
export class EntityBaseService {
  private readonly logger = new Logger(EntityBaseService.name);

  constructor(private readonly archivistService: ArchivistService) {}

  // Port from retrieve-kind-of-entity-model
  /**
   * The common kind model every kind reader spreads: name, definitions,
   * supertypes (UIDs, and named), its values (#1226), and the common part
   * of every kind's panel (#1227): its direct subtypes and individuals, the
   * first 25 and how many, and its names.
   */
  async retrieveKindOfEntityModel(
    uid: number,
    visibleCollections: number[],
  ): Promise<KindOfEntity> {
    try {
      this.logger.debug(`Retrieving kind of entity model for UID: ${uid}`);

      const [
        name,
        supertypeRefs,
        definitions,
        { values, total, valueOf },
        subtypes,
        individuals,
        facts,
      ] = await Promise.all([
        this.archivistService.getEntityName(uid, visibleCollections),
        this.archivistService.getSupertypeRefs(uid, visibleCollections),
        this.archivistService.getDefinitions(uid, visibleCollections),
        this.archivistService.getKindValues(
          uid,
          visibleCollections,
          KIND_VALUES_SHOWN,
        ),
        this.archivistService.getSubtypeRefs(
          uid,
          visibleCollections,
          KIND_LIST_SHOWN,
        ),
        this.archivistService.getIndividualRefs(
          uid,
          visibleCollections,
          KIND_LIST_SHOWN,
        ),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);

      return {
        uid,
        name: name || `Entity ${uid}`,
        nature: "kind",
        category: "anything", // Default category
        definitions,
        supertypes: supertypeRefs.map((ref) => ref.uid),
        supertype_refs: supertypeRefs,
        values,
        values_total: total,
        value_of: valueOf,
        subtypes: subtypes.refs,
        subtypes_total: subtypes.total,
        individuals: individuals.refs,
        individuals_total: individuals.total,
        names: namesOf(uid, facts),
        // A reader that shows more narrows this list (#1228).
        other_relations: otherRelations(uid, facts),
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve kind of entity model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  // Port from retrieve-individual-entity-model
  /**
   * The common individual model every individual reader spreads: name,
   * classifiers (UIDs, and named, #1227) and its names (#1227).
   */
  async retrieveIndividualEntityModel(
    uid: number,
    visibleCollections: number[],
  ): Promise<IndividualEntity> {
    try {
      this.logger.debug(`Retrieving individual entity model for UID: ${uid}`);

      const [classifierRefs, name, facts] = await Promise.all([
        this.archivistService.getClassifierRefs(uid, visibleCollections),
        this.archivistService.getEntityName(uid, visibleCollections),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
      ]);

      return {
        uid,
        name: name || `Individual ${uid}`,
        nature: "individual",
        category: "anything", // Default category
        classifiers: classifierRefs.map((ref) => ref.uid),
        classifier_refs: classifierRefs,
        names: namesOf(uid, facts),
        // A reader that shows more narrows this list (#1228).
        other_relations: otherRelations(uid, facts),
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual entity model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }
}
