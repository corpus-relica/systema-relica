import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "socket.io";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import {
  SpecializationFactGetRequest,
  SpecializationHierarchyGetRequest,
} from "@relica/websocket-contracts";

@Injectable()
export class SpecializationHandlers {
  private readonly logger = new Logger(SpecializationHandlers.name);

  constructor(private readonly gellishBaseService: GellishBaseService) {}

  async handleSpecializationFactGet(
    data: SpecializationFactGetRequest & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationFact(data.uid, vc);
  }

  async handleSpecializationHierarchyGet(
    data: SpecializationHierarchyGetRequest,
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationHierarchy(
      data.uid,
      vc,
    );
  }
}
