import { Injectable, Inject } from "@nestjs/common";
import type { EntityRef, ReadContext } from "@relica/types";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import type { KGQueryDelegate } from "./semantic-query.service";
import { Uid } from "@relica/types";

/**
 * Runs a session's GEL lookups on Archivist, in the caller's collections
 * (#990). No collections means no query and no results: an empty scope is
 * never passed on as "no filter", which the SQL would read as the internal
 * bypass and answer with everything.
 */
@Injectable()
export class ArchivistKGDelegate implements KGQueryDelegate {
  constructor(
    @Inject("ARCHIVIST_CLIENT")
    private readonly archivistClient: ArchivistSocketClient,
  ) {}

  async executeGEL(
    patterns: string[],
    /** The GEL placeholder's number (the N of ?N): not a UID. */
    placeholder: number,
    readContext: ReadContext,
  ): Promise<EntityRef[]> {
    const visibleCollections = readContext?.visibleCollections ?? [];
    if (visibleCollections.length === 0) return [];

    const result = await this.archivistClient.executeQuery(
      patterns.join("\n"),
      visibleCollections as any,
    );
    const resolvedVar = result?.vars?.find(
      (v: { uid: number }) => v.uid === placeholder,
    );
    if (!resolvedVar?.possibleValues) return [];

    // possibleValues are UIDs (text, #31) or {uid, name}; name the bare UIDs
    // from the facts.
    const names = new Map<Uid, string>();
    for (const f of result.facts ?? []) {
      names.set(f.lh_object_uid, f.lh_object_name);
      names.set(f.rh_object_uid, f.rh_object_name);
    }
    return resolvedVar.possibleValues.map(
      (pv: Uid | { uid: Uid; name: string }) =>
        typeof pv === "string"
          ? { uid: pv, name: names.get(pv) ?? `entity-${pv}`, isDraft: false }
          : { uid: pv.uid, name: pv.name, isDraft: false },
    );
  }
}
