import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { Uid } from "@relica/types";

@Injectable()
export class PullReader {
  private readonly logger = new Logger(PullReader.name);

  constructor(private readonly archivistService: ArchivistService) {}

  async fetchPull(rootUid: Uid, spec: any, visibleCollections: Uid[]) {
    this.logger.debug(`Fetching pull result for UID: ${rootUid}`);
    const response = await this.archivistService.executePull(
      rootUid,
      spec,
      visibleCollections,
    );
    return response?.result ?? response;
  }

  async scaffoldFacts(spec: any, payload: any, options?: any) {
    this.logger.debug(`Scaffolding facts from domain object`);
    const response = await this.archivistService.scaffoldFacts(
      spec,
      payload,
      options,
    );
    return response;
  }
}
