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
    // Pass undefined instead of [] to avoid default-deny collection scoping
    const collections = visibleCollections.length > 0 ? visibleCollections : undefined;
    const result = await this.archivistClient.executeQuery(
      query,
      collections as any,
    );

    // Find the resolved variable matching matchVar
    const resolvedVar = result?.vars?.find(
      (v: { uid: number }) => v.uid === matchVar,
    );

    if (!resolvedVar?.possibleValues) {
      return [];
    }

    // possibleValues may be raw UIDs or {uid,name} objects — build a
    // uid→name lookup from returned facts to cover the raw-UID case.
    const nameMap = new Map<number, string>();
    for (const f of result.facts ?? []) {
      nameMap.set(f.lh_object_uid, f.lh_object_name);
      nameMap.set(f.rh_object_uid, f.rh_object_name);
    }

    return resolvedVar.possibleValues.map((pv: number | { uid: number; name: string }) => {
      if (typeof pv === 'number') {
        return { uid: pv, name: nameMap.get(pv) ?? `entity-${pv}`, isDraft: false };
      }
      return { uid: pv.uid, name: pv.name, isDraft: false };
    });
  }
}
