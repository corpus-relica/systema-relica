import { Injectable, Inject } from '@nestjs/common';
import { Socket } from 'socket.io';
import { LinearizationService } from '../../linearization/linearization.service';
import { LineageActions, LineageEvents } from '@relica/websocket-contracts';

@Injectable()
export class LineageHandlers {
  constructor(
    @Inject('LinearizationService')
    private readonly linearizationService: LinearizationService
  ) {}

  // Lineage operation for cache building (ported from Clojure :archivist.lineage/get)
  async handleLineageGet(data: any, client: Socket) {
    const { uid } = data;

    if (!uid) {
      throw new Error('UID is required');
    }

    // Use existing LinearizationService.calculateLineage() method
    return await this.linearizationService.calculateLineage(uid);
  }

  async handleLineageGetCoreSample(data: any, client: Socket) {
    const { uid, relTypeUid } = data;

    if (!uid) {
      throw new Error('UID is required');
    }

    if (!relTypeUid) {
      throw new Error('Relationship type UID is required');
    }

    const result = await this.linearizationService.getCoreSample(
      uid,
      relTypeUid,
    );

    return {
      success: true,
      data: result,
    };
  }
}
