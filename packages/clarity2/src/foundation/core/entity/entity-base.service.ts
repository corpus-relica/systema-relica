import { Injectable, Logger } from "@nestjs/common";
import {
  ArchivistService,
  KIND_VALUES_SHOWN,
} from "../archivist/archivist.service";
import { KindOfEntity, IndividualEntity } from "../../../types/base-entity";

// Port from entity_model_service.clj
@Injectable()
export class EntityBaseService {
  private readonly logger = new Logger(EntityBaseService.name);

  constructor(private readonly archivistService: ArchivistService) {}

  // Port from retrieve-supertypes-and-definitions
  private async retrieveSupertypesAndDefinitions(
    uid: number,
    visibleCollections: number[],
  ): Promise<{
    names: string[];
    supertypes: number[];
    definitions: string[];
  }> {
    try {
      // TODO: Implement actual archivist API calls
      // For now, use the basic archivist service methods
      const name = await this.archivistService.getEntityName(
        uid,
        visibleCollections,
      );
      const supertypes = await this.archivistService.getSupertypes(
        uid,
        visibleCollections,
      );
      const definitions = await this.archivistService.getDefinitions(
        uid,
        visibleCollections,
      );

      return {
        names: [name],
        supertypes,
        definitions,
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve supertypes and definitions for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  // Port from retrieve-classifiers
  private async retrieveClassifiers(
    uid: number,
    visibleCollections: number[],
  ): Promise<number[]> {
    try {
      return await this.archivistService.getClassifiers(
        uid,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(
        `Failed to retrieve classifiers for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  // Port from retrieve-stuff - get additional entity facts
  private async retrieveStuff(uid: number): Promise<{
    classifications: any[];
    specializations: any[];
    qualifications: any[];
    synonyms: string[];
  }> {
    try {
      // TODO: Implement actual related facts retrieval
      // This is a simplified version for now
      return {
        classifications: [],
        specializations: [],
        qualifications: [],
        synonyms: [],
      };
    } catch (error) {
      this.logger.error(`Failed to retrieve stuff for UID: ${uid}`, error);
      throw error;
    }
  }

  // Port from retrieve-kind-of-entity-model
  async retrieveKindOfEntityModel(
    uid: number,
    visibleCollections: number[],
  ): Promise<KindOfEntity> {
    try {
      this.logger.debug(`Retrieving kind of entity model for UID: ${uid}`);

      const [{ names, supertypes, definitions }, { values, total, valueOf }] =
        await Promise.all([
          this.retrieveSupertypesAndDefinitions(uid, visibleCollections),
          // Every kind's values, and what it is a value of (#1156, #1226).
          this.archivistService.getKindValues(
            uid,
            visibleCollections,
            KIND_VALUES_SHOWN,
          ),
        ]);
      const _stuff = await this.retrieveStuff(uid);

      // console.log("WHAT IS STUFF:", stuff);

      this.logger.debug(`Supertypes: ${supertypes.length}`);
      this.logger.debug(`Definitions: ${definitions.length}`);
      this.logger.debug(`Names: ${names.length}, First name: ${names[0]}`);

      return {
        uid,
        name: names[0] || `Entity ${uid}`,
        nature: "kind",
        category: "anything", // Default category
        definitions,
        supertypes,
        values,
        values_total: total,
        value_of: valueOf,
        // Note: Clojure version includes synonyms from stuff, but we'll keep it simple for now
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
  async retrieveIndividualEntityModel(
    uid: number,
    visibleCollections: number[],
  ): Promise<IndividualEntity> {
    try {
      this.logger.debug(`Retrieving individual entity model for UID: ${uid}`);

      const classifiers = await this.retrieveClassifiers(
        uid,
        visibleCollections,
      );
      const name = await this.archivistService.getEntityName(
        uid,
        visibleCollections,
      );

      this.logger.debug(
        `Classifiers: ${classifiers.length}, Name: ${name || "Unnamed"}`,
      );

      return {
        uid,
        name: name || `Individual ${uid}`,
        nature: "individual",
        category: "anything", // Default category
        classifiers,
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
