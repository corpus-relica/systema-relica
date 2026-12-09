import { Injectable, Inject } from "@nestjs/common";
import { Socket } from "socket.io";
import { LinearizationService } from "../../linearization/linearization.service";
import { Uid } from "@relica/types";

@Injectable()
export class LineageHandlers {
  constructor(
    @Inject("LinearizationService")
    private readonly linearizationService: LinearizationService,
  ) {}

  // Lineage operation for cache building (ported from Clojure :archivist.lineage/get)
  async handleLineageGet(data: any, client: Socket) {
    const { uid } = data;

    if (!uid) {
      throw new Error("UID is required");
    }

    const visibleCollections = data.visibleCollections || null;
    return await this.linearizationService.calculateLineage(
      uid,
      visibleCollections,
    );
  }

  async handleLineageGetCoreSample(data: any, client: Socket) {
    const { uid, relTypeUid } = data;

    if (!uid) {
      throw new Error("UID is required");
    }

    if (!relTypeUid) {
      throw new Error("Relationship type UID is required");
    }

    // The caller's collections; none sees nothing (#1173). Never null:
    // that turns the collection filter off.
    const visibleCollections: Uid[] = data.visibleCollections || [];
    const result = await this.linearizationService.getCoreSample(
      uid,
      relTypeUid,
      visibleCollections,
    );

    return {
      success: true,
      data: result,
    };
  }
}
