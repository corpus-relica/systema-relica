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

  async fetchPull(rootUid: Uid, spec: any, visibleCollections: Uid[]) {
    try {
      this.logger.debug(`Fetching pull result for UID ${rootUid}`);

      // Get the pull result from Clarity
      const result = await this.clarityClient.fetchPull(
        rootUid,
        spec,
        visibleCollections,
      );

      // Add _taxonomy to the result by default (using specialization hierarchy)
      try {
        const hierarchy = await this.archivistClient.getSpecializationHierarchy(
          rootUid,
          visibleCollections,
        );

        // Extract UIDs from entities array (already ordered specific → general)
        const taxonomy = hierarchy?.entities?.map((c) => c.uid) || [];

        if (taxonomy.length > 0) {
          // Add _taxonomy to the result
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
        // If taxonomy fetch fails, log warning but don't fail the whole request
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
   * Preview, check and write one payload on Clarity2 (#1261). Refused,
   * written and uncertain are all answers; a denial of the caller is thrown.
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
