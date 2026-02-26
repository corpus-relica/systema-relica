import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";

@Injectable()
export class PullReader {
  private readonly logger = new Logger(PullReader.name);

  constructor(private readonly archivistService: ArchivistService) {}

  async fetchPull(rootUid: number, spec: any, visibleCollections: number[]) {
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
