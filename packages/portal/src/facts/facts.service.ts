import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import type { Uid } from "@relica/types";

@Injectable()
export class FactsService {
  private readonly logger = new Logger(FactsService.name);

  constructor(private readonly archivistClient: ArchivistSocketClient) {}

  async getClassified(
    uid: Uid,
    recursive: boolean = false,
    visibleCollections: Uid[],
  ) {
    try {
      if (recursive) {
        return await this.archivistClient.getClassifiedRecursive(
          uid,
          visibleCollections,
        );
      } else {
        return await this.archivistClient.getClassified(
          uid,
          visibleCollections,
        );
      }
    } catch (error) {
      this.logger.error(
        `Failed to get classified facts for uid ${uid} (recursive: ${recursive}):`,
        error,
      );
      throw error;
    }
  }

  async getQualifications(uid: Uid, visibleCollections: Uid[]) {
    try {
      return await this.archivistClient.getQualifications(
        uid,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(`Failed to get qualifications for uid ${uid}:`, error);
      throw error;
    }
  }

  async getSubtypes(uid: Uid, visibleCollections: Uid[]) {
    try {
      return await this.archivistClient.getSubtypes(uid, visibleCollections);
    } catch (error) {
      this.logger.error(`Failed to get subtypes for uid ${uid}:`, error);
      throw error;
    }
  }

  async getSubtypesCone(uid: Uid, visibleCollections: Uid[]) {
    try {
      return await this.archivistClient.getSubtypesCone(
        uid,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(`Failed to get subtypes cone for uid ${uid}:`, error);
      throw error;
    }
  }

  async getRelatedOnUIDSubtypeCone(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    visibleCollections: Uid[],
  ) {
    try {
      return await this.archivistClient.getRelatedOnUIDSubtypeCone(
        lh_object_uid,
        rel_type_uid,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(
        `Failed to get related facts on UID subtypes cone for lh_uid ${lh_object_uid}, rel_type_uid ${rel_type_uid}:`,
        error,
      );
      throw error;
    }
  }

  async getAllRelated(uid: Uid, visibleCollections: Uid[]) {
    try {
      return await this.archivistClient.getAllRelated(uid, visibleCollections);
    } catch (error) {
      this.logger.error(
        `Failed to get all related facts for uid ${uid}:`,
        error,
      );
      throw error;
    }
  }

  async getFactInstancesOfRelation(
    relTypeUid: Uid,
    visibleCollections: Uid[],
    options: { includeCone?: boolean; page?: number; pageSize?: number } = {},
  ) {
    try {
      return await this.archivistClient.getFactInstancesOfRelation(
        relTypeUid,
        visibleCollections,
        options,
      );
    } catch (error) {
      this.logger.error(
        `Failed to get fact instances for relation ${relTypeUid}:`,
        error,
      );
      throw error;
    }
  }

  async getRequiredRoles(relTypeUid: Uid) {
    try {
      return await this.archivistClient.getRequiredRoles(relTypeUid);
    } catch (error) {
      this.logger.error(
        `Failed to get required roles for relation ${relTypeUid}:`,
        error,
      );
      throw error;
    }
  }

  async getFactsRelatingEntities(
    uid1: Uid,
    uid2: Uid,
    visibleCollections: Uid[],
  ) {
    try {
      return await this.archivistClient.getFactsRelatingEntities(
        uid1,
        uid2,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(
        `Failed to get facts relating entities uid1=${uid1}, uid2=${uid2}:`,
        error,
      );
      throw error;
    }
  }
}
