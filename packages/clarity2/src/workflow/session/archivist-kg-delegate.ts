import { Injectable, Inject } from '@nestjs/common';
import type { EntityRef } from '@relica/types';
import { ArchivistSocketClient } from '@relica/websocket-clients';
import type { KGQueryDelegate } from './semantic-query.service';

/**
 * Bridges SemanticQueryService to Archivist's KG query endpoint.
 *
 * Joins GEL patterns into a single query string, executes via the
 * Archivist WebSocket client, and maps the resolved variable to EntityRef[].
 */
@Injectable()
export class ArchivistKGDelegate implements KGQueryDelegate {
  constructor(
    @Inject('ARCHIVIST_CLIENT')
    private readonly archivistClient: ArchivistSocketClient,
  ) {}

  async executeGEL(
    patterns: string[],
    matchVar: number,
    visibleCollections: number[] = [],
  ): Promise<EntityRef[]> {
    const query = patterns.join('\n');
    const result = await this.archivistClient.executeQuery(
      query,
      visibleCollections,
    );

    // Find the resolved variable matching matchVar
    const resolvedVar = result?.vars?.find(
      (v: { varUid: number }) => v.varUid === matchVar,
    );

    if (!resolvedVar?.possibleValues) {
      return [];
    }

    return resolvedVar.possibleValues.map(
      (pv: { uid: number; name: string }) => ({
        uid: pv.uid,
        name: pv.name,
        isDraft: false,
      }),
    );
  }
}
