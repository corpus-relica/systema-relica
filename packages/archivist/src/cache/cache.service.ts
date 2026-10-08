import { Injectable, Inject, Logger, forwardRef } from "@nestjs/common";
import { Redis } from "ioredis";
import { InjectRedis } from "@nestjs-modules/ioredis";

import {
  LinearizationService,
  LineageC3Error,
} from "../linearization/linearization.service";
import {
  currentScope,
  deferToCommit,
  TransactionScope,
} from "../graph/transaction-scope";

/** Relations whose facts define the taxonomy the lineage/subtypes caches mirror. */
export const TAXONOMY_REL_TYPES = [1146, 1726];

export function isTaxonomyRel(relTypeUid: unknown): boolean {
  return TAXONOMY_REL_TYPES.includes(Number(relTypeUid));
}

/** The lh of every taxonomy fact among `facts`: what reconcile needs. */
export function taxonomyLhUids(
  facts: { lh_object_uid: unknown; rel_type_uid: unknown }[],
): number[] {
  return facts
    .filter((fact) => isTaxonomyRel(fact.rel_type_uid))
    .map((fact) => Number(fact.lh_object_uid));
}

type FactTriple = {
  lh_object_uid: unknown;
  rel_type_uid: unknown;
  rh_object_uid: unknown;
};

/**
 * What reconcile needs after a fact changed from `before` to `after`: the lh
 * of both sides when the triple changed and either side is taxonomy. Edits
 * that leave the triple alone (names, definitions, collection) need nothing.
 */
export function taxonomyChange(
  before: FactTriple,
  after: FactTriple,
): number[] {
  const same = (key: keyof FactTriple) =>
    Number(before[key]) === Number(after[key]);
  if (same("lh_object_uid") && same("rel_type_uid") && same("rh_object_uid")) {
    return [];
  }
  return taxonomyLhUids([before, after]);
}

export const lineageKey = (uid: number) => `rlc:entity:${uid}:lineage`;
export const subtypesKey = (uid: number) => `rlc:entity:${uid}:subtypes`;

/**
 * A dry run's taxonomy cache changes (#1047). Redis can't roll back, so inside
 * a rolled-back scope reconcile writes here, and reads layer this over Redis.
 * It lives exactly as long as its scope.
 */
interface TaxonomyOverlay {
  /** Lineages written in the scope; an empty array is a deleted key. */
  lineage: Map<number, number[]>;
  subtypes: Map<number, { added: Set<number>; removed: Set<number> }>;
}

export interface ReconcileSummary {
  /** Entities recomputed: the given ones plus everything below them. */
  entities: number;
  /** Entities with no C3 lineage; their lineage key was dropped. */
  c3Errors: number[];
  /** Entities left as they were because recomputing them failed. */
  failed: number[];
}

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);

  private readonly overlays = new WeakMap<TransactionScope, TaxonomyOverlay>();
  /** Per committing scope: the entities to reconcile once it commits. */
  private readonly pendingCommit = new WeakMap<TransactionScope, number[]>();

  constructor(
    @InjectRedis() private readonly redisClient: Redis,
    @Inject(forwardRef(() => LinearizationService))
    private readonly linearizationService: LinearizationService,
  ) {}

  //----------------------------------------------------------------- DESCENDANTS

  async allDescendantsOf(uid: number): Promise<number[]> {
    const descendantsKey = `rlc:entity:${uid}:subtypes`;
    let descendants: any[] = await this.redisClient.smembers(descendantsKey);
    // Convert each member of the set from a string to an integer
    descendants = descendants.map((descendant: string) =>
      parseInt(descendant, 10),
    );

    const changes = this.overlay()?.subtypes.get(Number(uid));
    if (changes) {
      descendants = [...new Set([...descendants, ...changes.added])].filter(
        (d) => !changes.removed.has(d),
      );
    }

    if (descendants && descendants.length > 0) {
      //     this.descendantsCache[uid] = descendants;
      return descendants;
    }

    return [];
  }

  //--------------------------------------------------------------------- LINEAGE

  async lineageOf(uid: number) {
    const overlaid = this.overlay()?.lineage.get(Number(uid));
    if (overlaid) return [...overlaid];
    try {
      const lineageKey = `rlc:entity:${uid}:lineage`;
      let lineage: any[] = await this.redisClient.lrange(lineageKey, 0, -1);
      lineage = lineage.map((uid) => parseInt(uid, 10));
      return lineage;
    } catch (e) {
      console.log(e);

      return [];
    }
  }

  async hasSubtype(ancestorUid: number, uid: number): Promise<boolean> {
    const changes = this.overlay()?.subtypes.get(Number(ancestorUid));
    if (changes?.added.has(Number(uid))) return true;
    if (changes?.removed.has(Number(uid))) return false;
    return (
      (await this.redisClient.sismember(
        subtypesKey(ancestorUid),
        String(uid),
      )) === 1
    );
  }

  //------------------------------------------------------------ RECONCILE (#1047)

  /**
   * Bring the taxonomy caches in line with Postgres for `uids`. Call it after
   * COMMIT with the lh of every 1146/1726 fact a write created, deleted or
   * changed (old and new side).
   *
   * Each given entity's lineage is recomputed from Postgres. Its subtypes
   * membership follows the difference between the stored and the new
   * lineage. Only when its lineage actually changed is everything below it
   * recomputed too: a descendant's lineage depends only on its ancestors'
   * lineages, so an unchanged lineage changes nothing further down. An
   * entity's own subtypes set is never written here: its members maintain it.
   *
   * Never throws: the write it follows has already committed. Failures are
   * logged and reported in the summary.
   *
   * Inside a transaction scope nothing is written to Redis: the changes go to
   * the scope's overlay, so later work in the scope reads them. A committing
   * scope (#1054) also keeps the entities and reconciles them all once more,
   * from committed Postgres, right after its COMMIT; a rollback drops them.
   */
  async reconcile(uids: Iterable<number | string>): Promise<ReconcileSummary> {
    const summary: ReconcileSummary = { entities: 0, c3Errors: [], failed: [] };
    const roots = [...new Set([...uids].map(Number))].filter(
      (uid) => Number.isSafeInteger(uid) && uid > 0,
    );
    if (roots.length === 0) return summary;
    this.reconcileAfterCommit(roots);

    const done = new Set<number>();
    const recompute = async (uid: number): Promise<boolean> => {
      done.add(uid);
      summary.entities++;
      try {
        const { changed, noC3Lineage } = await this.reconcileEntity(uid);
        if (noC3Lineage) summary.c3Errors.push(uid);
        return changed;
      } catch (error) {
        summary.failed.push(uid);
        this.logger.error(`Taxonomy reconcile of entity ${uid} failed`, error);
        return false;
      }
    };

    try {
      // Read the cones before writing anything: reconciling one entity can
      // add it to or remove it from another root's cone.
      const cones = new Map<number, number[]>();
      for (const uid of roots) cones.set(uid, await this.allDescendantsOf(uid));

      for (const uid of roots) {
        if (done.has(uid) || !(await recompute(uid))) continue;
        for (const descendant of cones.get(uid)!) {
          if (!done.has(descendant)) await recompute(descendant);
        }
      }
    } catch (error) {
      this.logger.error(`Taxonomy reconcile of [${roots}] failed`, error);
      summary.failed.push(...roots.filter((uid) => !done.has(uid)));
    }

    if (summary.failed.length > 0) {
      this.logger.error(
        `Taxonomy caches left stale for ${summary.failed.length} entities: [${summary.failed}]`,
      );
    }
    return summary;
  }

  /** Recompute one entity; writes only when its lineage changed. */
  private async reconcileEntity(
    uid: number,
  ): Promise<{ changed: boolean; noC3Lineage: boolean }> {
    let next: number[];
    let noC3Lineage = false;
    try {
      next =
        (await this.linearizationService.calculateLineage(uid, null, {
          strict: true,
        })) ?? [];
    } catch (error) {
      if (!(error instanceof LineageC3Error)) throw error;
      this.logger.warn(error.message);
      next = [];
      noC3Lineage = true;
    }

    const overlay = this.overlay();
    const stored = overlay?.lineage.has(uid)
      ? overlay.lineage.get(uid)!
      : (await this.redisClient.lrange(lineageKey(uid), 0, -1)).map(Number);
    if (stored.join() === next.join()) return { changed: false, noC3Lineage };

    const prevAncestors = new Set(stored.slice(1));
    const nextAncestors = new Set(next.slice(1).filter((a) => a !== uid));
    const gone = [...prevAncestors].filter((a) => !nextAncestors.has(a));
    const added = [...nextAncestors].filter((a) => !prevAncestors.has(a));

    if (overlay) {
      overlay.lineage.set(uid, next);
      this.overlaySubtypes(overlay, uid).removed.add(uid);
      for (const a of gone) {
        this.overlaySubtypes(overlay, a).removed.add(uid);
        this.overlaySubtypes(overlay, a).added.delete(uid);
      }
      for (const a of added) {
        this.overlaySubtypes(overlay, a).added.add(uid);
        this.overlaySubtypes(overlay, a).removed.delete(uid);
      }
      return { changed: true, noC3Lineage };
    }

    const tx = this.redisClient.multi();
    tx.del(lineageKey(uid));
    if (next.length > 0) tx.rpush(lineageKey(uid), ...next.map(String));
    tx.srem(subtypesKey(uid), String(uid)); // never its own subtype
    for (const a of gone) tx.srem(subtypesKey(a), String(uid));
    for (const a of added) tx.sadd(subtypesKey(a), String(uid));
    const results = await tx.exec();
    const failed = results?.find(([error]) => error);
    if (failed) throw failed[0];
    return { changed: true, noC3Lineage };
  }

  /**
   * In a committing scope, remember `roots` for one reconcile after the
   * COMMIT, ahead of the scope's announcements. Lineages are computed from
   * Postgres alone, so one reconcile of everything the scope touched lands
   * where reconciling after each write would have.
   */
  private reconcileAfterCommit(roots: number[]) {
    const scope = currentScope();
    if (scope?.mode !== "commit") return;
    let pending = this.pendingCommit.get(scope);
    if (!pending) {
      const uids: number[] = [];
      pending = uids;
      this.pendingCommit.set(scope, uids);
      deferToCommit(() => this.reconcile(uids), { first: true });
    }
    for (const uid of roots) if (!pending.includes(uid)) pending.push(uid);
  }

  /** The current transaction scope's overlay, created on first use. */
  private overlay(): TaxonomyOverlay | undefined {
    const scope = currentScope();
    if (!scope) return undefined;
    let overlay = this.overlays.get(scope);
    if (!overlay) {
      overlay = { lineage: new Map(), subtypes: new Map() };
      this.overlays.set(scope, overlay);
    }
    return overlay;
  }

  private overlaySubtypes(overlay: TaxonomyOverlay, uid: number) {
    let changes = overlay.subtypes.get(uid);
    if (!changes) {
      changes = { added: new Set(), removed: new Set() };
      overlay.subtypes.set(uid, changes);
    }
    return changes;
  }
}
