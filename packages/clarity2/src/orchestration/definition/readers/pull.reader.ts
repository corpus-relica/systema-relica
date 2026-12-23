import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { Uid } from "@relica/types";

@Injectable()
export class PullReader {
  private readonly logger = new Logger(PullReader.name);

  constructor(private readonly archivistService: ArchivistService) {}

  /** Answers a thing in the shape a spec gives, from the caller's collections. */
  async fetchPull(rootUid: Uid, spec: any, visibleCollections: Uid[]) {
    this.logger.debug(`Fetching pull result for UID: ${rootUid}`);
    const response = await this.archivistService.executePull(
      rootUid,
      spec,
      visibleCollections,
    );
    return response?.result ?? response;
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
    this.logger.debug(`Scaffolding facts from domain object`);
    const response = await this.archivistService.scaffoldFacts(
      spec,
      payload,
      visibleCollections,
      options,
    );
    return response;
  }
}
