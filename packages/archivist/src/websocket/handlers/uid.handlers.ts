import { Injectable } from "@nestjs/common";
import { Socket } from "socket.io";
import { UIDService } from "../../uid/uid.service";
import { UIDMessage, WsResponse } from "../types/websocket.types";

@Injectable()
export class UIDHandlers {
  constructor(private readonly uidService: UIDService) {}

  async handleUIDGenerate(
    data: UIDMessage,
    client: Socket,
  ): Promise<WsResponse> {
    try {
      // TODO: Add type parameter to allow clients to specify fact vs entity UIDs
      // Currently defaults to entity UIDs (most common use case)
      // See: docs/dev/uid-service-ambiguous-cases-analysis.md
      const result = await this.uidService.reserveEntityUID(1);
      return {
        event: "uid:generated",
        data: result,
      };
    } catch (error) {
      return {
        event: "uid:error",
        data: { message: error.message },
      };
    }
  }

  async handleUIDBatch(data: UIDMessage, client: Socket): Promise<WsResponse> {
    try {
      // TODO: Add type parameter to allow clients to specify fact vs entity UIDs
      // See: docs/dev/uid-service-ambiguous-cases-analysis.md
      const result = await this.uidService.reserveEntityUID(data.count || 1);
      return {
        event: "uid:batch:generated",
        data: result,
      };
    } catch (error) {
      return {
        event: "uid:error",
        data: { message: error.message },
      };
    }
  }

  async handleUIDReserve(
    data: UIDMessage,
    client: Socket,
  ): Promise<WsResponse> {
    try {
      // TODO: Add type parameter to allow clients to specify fact vs entity UIDs
      // See: docs/dev/uid-service-ambiguous-cases-analysis.md
      const result = await this.uidService.reserveEntityUID(data.count || 1);
      return {
        event: "uid:range:reserved",
        data: result,
      };
    } catch (error) {
      return {
        event: "uid:error",
        data: { message: error.message },
      };
    }
  }

  async handleCalibrateTempUIDCounters(data: any, client: Socket) {
    await this.uidService.syncWithDatabase();
    return {
      factUidHighest: await this.uidService.getFactUidHighest(),
      entityUidHighest: await this.uidService.getEntityUidHighest(),
    };
  }
}
