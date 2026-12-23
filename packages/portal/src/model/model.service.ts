import { Injectable, Logger } from "@nestjs/common";
import {
  ClaritySocketClient,
  ArchivistSocketClient,
} from "@relica/websocket-clients";
import {
  DeleteScope,
  type SubmitModelPayload,
  type SubmitModelResult,
} from "@relica/websocket-contracts";
import type { Uid } from "@relica/types";

@Injectable()
export class ModelService {
  private readonly logger = new Logger(ModelService.name);

  constructor(
    private readonly clarityClient: ClaritySocketClient,
    private readonly archivistClient: ArchivistSocketClient,
  ) {}

  async getModel(uid: Uid, visibleCollections: Uid[]) {
    try {
      return await this.clarityClient.getModel(uid, visibleCollections);
    } catch (error) {
      this.logger.error(`Failed to get model for uid ${uid}:`, error);
      throw error;
    }
  }

  async getKindModel(uid: Uid, visibleCollections: Uid[]) {
    try {
      return await this.clarityClient.getKindModel(uid, visibleCollections);
    } catch (error) {
      this.logger.error(`Failed to get kind model for uid ${uid}:`, error);
      throw error;
    }
  }

  async getIndividualModel(uid: Uid, visibleCollections: Uid[]) {
    try {
      this.logger.debug(`Retrieving individual model for UID: ${uid}`);
      return await this.clarityClient.getIndividualModel(
        uid,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(
        `Failed to get individual model for uid ${uid}:`,
        error,
      );
      throw error;
    }
  }

  async getClassifiedModels(uid: Uid, visibleCollections: Uid[]) {
    try {
      this.logger.debug(`Retrieving classified models for kind UID: ${uid}`);

      const result = await this.clarityClient.getClassifiedModels(
        uid,
        visibleCollections,
      );

      this.logger.debug(
        `Retrieved ${result?.models?.length || 0} classified models for kind ${uid}`,
      );

      return result;
    } catch (error) {
      this.logger.error(
        `Failed to get classified models for uid ${uid}:`,
        error,
      );
      throw error;
    }
  }

  async getLocationInTimeModel(uid: Uid, visibleCollections: Uid[]) {
    try {
      this.logger.debug(
        `Retrieving location-in-time model for individual UID: ${uid}`,
      );

      const result = await this.clarityClient.getLocationInTimeModel(
        uid,
        visibleCollections,
      );

      this.logger.debug(
        `Retrieved location-in-time model for individual ${uid}`,
      );

      return result;
    } catch (error) {
      this.logger.error(
        `Failed to get location-in-time model for uid ${uid}:`,
        error,
      );
      throw error;
    }
  }

  async previewModel(model: any, visibleCollections: Uid[]) {
    try {
      this.logger.debug(`Previewing semantic model`);

      const result = await this.clarityClient.previewModel(
        model,
        visibleCollections,
      );

      this.logger.debug(
        `Preview generated with ${result?.facts?.length || 0} facts`,
      );

      return result;
    } catch (error) {
      this.logger.error(`Failed to preview model:`, error);
      throw error;
    }
  }

  /**
   * Answers a thing in the shape a spec gives, from the caller's collections,
   * with its supertypes as `_taxonomy` when they can be read.
   */
  async fetchPull(rootUid: Uid, spec: any, visibleCollections: Uid[]) {
    try {
      this.logger.debug(`Fetching pull result for UID ${rootUid}`);

      const result = await this.clarityClient.fetchPull(
        rootUid,
        spec,
        visibleCollections,
      );

      try {
        const hierarchy = await this.archivistClient.getSpecializationHierarchy(
          rootUid,
          visibleCollections,
        );

        const taxonomy = hierarchy?.entities?.map((c) => c.uid) || [];

        if (taxonomy.length > 0) {
          if (result?.data?.result) {
            result.data.result._taxonomy = taxonomy;
          } else if (result?.result) {
            result.result._taxonomy = taxonomy;
          }

          this.logger.debug(
            `Added taxonomy to pull result: ${taxonomy.join(" → ")}`,
          );
        }
      } catch (taxonomyError) {
        this.logger.warn(
          `Failed to fetch taxonomy for pull result (uid: ${rootUid}):`,
          taxonomyError,
        );
      }

      return result;
    } catch (error) {
      this.logger.error(
        `Failed to fetch pull result for uid ${rootUid}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Answers the facts an edited object would mean, writing nothing. Stored
   * facts and names are looked up only in the caller's collections and global
   * facts.
   */
  async scaffoldFacts(
    spec: any,
    payload: any,
    visibleCollections: Uid[],
    options?: any,
  ) {
    try {
      this.logger.debug(`Scaffolding facts from domain object`);
      return await this.clarityClient.scaffoldFacts(
        spec,
        payload,
        visibleCollections,
        options,
      );
    } catch (error) {
      this.logger.error(`Failed to scaffold facts:`, error);
      throw error;
    }
  }

  /**
   * Previews, checks and writes one payload. Refused, written and uncertain
   * are all answers.
   * @throws when the caller may not write there
   */
  async submitModel(payload: SubmitModelPayload): Promise<SubmitModelResult> {
    const result = await this.clarityClient.submitModel(payload);
    this.logger.debug(`Submit: ${result.outcome}`);
    return result;
  }

  async persistDrafts(drafts: any[], callerScope: DeleteScope) {
    try {
      this.logger.debug(`Persisting ${drafts.length} fact drafts`);
      return await this.clarityClient.persistDrafts(drafts, callerScope);
    } catch (error) {
      this.logger.error(`Failed to persist drafts:`, error);
      throw error;
    }
  }
}
