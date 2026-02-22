import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";

@Injectable()
export class FactsService {
  private readonly logger = new Logger(FactsService.name);

  constructor(private readonly archivistClient: ArchivistSocketClient) {}

  async getClassified(uid: number, recursive: boolean = false) {
    try {
      if (recursive) {
        return await this.archivistClient.getClassifiedRecursive(uid);
      } else {
        return await this.archivistClient.getClassified(uid);
      }
    } catch (error) {
      this.logger.error(
        `Failed to get classified facts for uid ${uid} (recursive: ${recursive}):`,
        error,
      );
      throw error;
    }
  }

  async getQualifications(uid: number) {
    try {
      return await this.archivistClient.getQualifications(uid);
    } catch (error) {
      this.logger.error(`Failed to get qualifications for uid ${uid}:`, error);
      throw error;
    }
  }

  async getSubtypes(uid: number) {
    try {
      return await this.archivistClient.getSubtypes(uid);
    } catch (error) {
      this.logger.error(`Failed to get subtypes for uid ${uid}:`, error);
      throw error;
    }
  }

  async getSubtypesCone(uid: number) {
    try {
      return await this.archivistClient.getSubtypesCone(uid);
    } catch (error) {
      this.logger.error(`Failed to get subtypes cone for uid ${uid}:`, error);
      throw error;
    }
  }

  async getRelatedOnUIDSubtypeCone(
    lh_object_uid: number,
    rel_type_uid: number,
  ) {
    try {
      return await this.archivistClient.getRelatedOnUIDSubtypeCone(
        lh_object_uid,
        rel_type_uid,
      );
    } catch (error) {
      this.logger.error(
        `Failed to get related facts on UID subtypes cone for lh_uid ${lh_object_uid}, rel_type_uid ${rel_type_uid}:`,
        error,
      );
      throw error;
    }
  }
}
