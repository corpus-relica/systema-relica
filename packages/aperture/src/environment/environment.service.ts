import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Environment } from "./entities/environment.entity";
import { ArchivistSocketClient } from "@relica/websocket-clients";

@Injectable()
export class EnvironmentService {
  constructor(
    @InjectRepository(Environment)
    private environmentRepository: Repository<Environment>,
    private readonly archivistClient: ArchivistSocketClient,
  ) {}

  async create(data: { name: string; userId: string }): Promise<Environment> {
    const environment = this.environmentRepository.create({
      ...data,
      facts: [],
    });
    return this.environmentRepository.save(environment);
  }

  async findAll(userId: string): Promise<Environment[]> {
    return this.environmentRepository.find({
      where: { userId },
      order: { updatedAt: "DESC" },
    });
  }

  async findOne(id: string, userId: string): Promise<Environment> {
    const environment = await this.environmentRepository.findOne({
      where: { id, userId },
    });

    if (!environment) {
      throw new NotFoundException("Environment not found");
    }

    return environment;
  }

  async findDefaultForUser(userId: string): Promise<Environment> {
    const environments = await this.findAll(userId);

    if (environments.length === 0) {
      return this.create({
        name: "Default Environment",
        userId,
      });
    }

    return environments[0];
  }

  async update(
    id: string,
    userId: string,
    updateData: Partial<Environment>,
  ): Promise<Environment> {
    const environment = await this.findOne(id, userId);

    Object.assign(environment, updateData);

    return this.environmentRepository.save(environment);
  }

  async remove(id: string, userId: string): Promise<void> {
    const environment = await this.findOne(id, userId);
    await this.environmentRepository.remove(environment);
  }

  async selectEntity(
    id: string,
    userId: string,
    entityId: string,
  ): Promise<Environment> {
    return this.update(id, userId, { selectedEntityId: entityId });
  }

  async deselectEntity(id: string, userId: string): Promise<Environment> {
    return this.update(id, userId, { selectedEntityId: null });
  }

  async selectFact(
    id: string,
    userId: string,
    factUid: string,
  ): Promise<Environment> {
    return this.update(id, userId, { selectedFactId: factUid });
  }

  async deselectFact(id: string, userId: string): Promise<Environment> {
    return this.update(id, userId, { selectedFactId: null });
  }

  async addFacts(
    id: string,
    userId: string,
    facts: any[],
  ): Promise<Environment> {
    const environment = await this.findOne(id, userId);

    const existingFactUids = new Set(
      environment.facts.map((fact) => fact.fact_uid),
    );

    const newFacts = facts.filter(
      (fact) => !existingFactUids.has(fact.fact_uid),
    );

    const updatedFacts = [...environment.facts, ...newFacts];

    return this.update(id, userId, { facts: updatedFacts });
  }

  async removeFacts(
    id: string,
    userId: string,
    factUids: string[],
  ): Promise<Environment> {
    const environment = await this.findOne(id, userId);

    const factUidsToRemove = new Set(factUids);
    const remainingFacts = environment.facts.filter(
      (fact) => !factUidsToRemove.has(fact.fact_uid),
    );

    return this.update(id, userId, { facts: remainingFacts });
  }

  async clearFacts(id: string, userId: string): Promise<Environment> {
    return this.update(id, userId, { facts: [] });
  }

  async clearAllEnvironments(): Promise<void> {
    await this.environmentRepository.clear();
  }

  async loadSpecializationHierarchy(
    userId: number,
    uid: number,
    environmentId?: number,
    visibleCollections: number[] = [],
  ): Promise<{
    success: boolean;
    facts?: any[];
    environment?: Environment;
    error?: string;
  }> {
    try {
      // Get or create the environment
      let environment: Environment;
      if (environmentId) {
        environment = await this.findOne(
          environmentId.toString(),
          userId.toString(),
        );
      } else {
        environment = await this.findDefaultForUser(userId.toString());
      }

      // Call Archivist to get specialization hierarchy facts
      // This would typically call a method like getSubtypesCone or similar
      // For now, we'll use a placeholder that matches the expected pattern
      const facts = await this.archivistClient.getSubtypesCone(
        uid,
        visibleCollections,
      );

      // Add the facts to the environment
      const updatedEnvironment = await this.addFacts(
        environment.id,
        userId.toString(),
        Array.isArray(facts) ? facts : [],
      );

      return {
        success: true,
        facts: Array.isArray(facts) ? facts : [],
        environment: updatedEnvironment,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to load specialization hierarchy",
      };
    }
  }

  async loadAllRelatedFacts(
    userId: number,
    environmentId: string,
    uid: number,
    visibleCollections?: number[],
  ): Promise<{
    success: boolean;
    facts?: any[];
    environment?: Environment;
    error?: string;
  }> {
    try {
      console.log("EnvironmentService.loadAllRelatedFacts", uid);
      const result = await this.archivistClient.getAllRelated(
        uid,
        visibleCollections,
      );
      const environment = await this.findOne(environmentId, userId.toString());
      const oldFacts = environment.facts;
      const facts = result;
      const combinedFacts = [...oldFacts, ...facts];
      const newFacts = deduplicateFacts(combinedFacts);
      const updatedEnvironment = await this.addFacts(
        environment.id,
        userId.toString(),
        newFacts,
      );
      return { success: true, facts, environment: updatedEnvironment };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to load all related facts",
      };
    }
  }

  /**
   * Evict deleted facts from every environment holding them (#1050): the given
   * facts, and every fact touching one of the given entities. Returns one
   * entry per environment that changed, with the facts removed and the
   * entities no remaining fact of that environment refers to.
   *
   * Works from each environment's own stored facts: those are what it has
   * loaded, whatever the deletion event carried.
   */
  async evictDeleted(
    factUids: number[],
    entityUids: number[] = [],
  ): Promise<
    {
      environment: Environment;
      removedFactUids: number[];
      orphanedEntityUids: number[];
    }[]
  > {
    const facts = new Set(factUids.map(Number));
    const entities = new Set(entityUids.map(Number));
    const deleted = (fact: any) =>
      facts.has(Number(fact.fact_uid)) ||
      entities.has(Number(fact.lh_object_uid)) ||
      entities.has(Number(fact.rh_object_uid));

    const evicted = [];
    for (const environment of await this.environmentRepository.find()) {
      const removed = environment.facts.filter(deleted);
      if (removed.length === 0) continue;
      const remaining = environment.facts.filter((fact) => !deleted(fact));

      const stillReferenced = new Set<number>();
      for (const fact of remaining) {
        stillReferenced.add(Number(fact.lh_object_uid));
        stillReferenced.add(Number(fact.rh_object_uid));
      }
      const orphaned = new Set<number>();
      for (const fact of removed) {
        for (const uid of [fact.lh_object_uid, fact.rh_object_uid].map(
          Number,
        )) {
          if (!stillReferenced.has(uid)) orphaned.add(uid);
        }
      }

      environment.facts = remaining;
      await this.saveFacts(environment);
      evicted.push({
        environment,
        removedFactUids: removed.map((fact) => Number(fact.fact_uid)),
        orphanedEntityUids: [...orphaned],
      });
    }
    return evicted;
  }

  /**
   * Apply rewrites of existing facts to every environment holding them
   * (#1377), as Archivist announced them: each `patch` sets columns of one
   * fact (a whole row for an edit, the name columns for a rename), and a
   * renamed `collection` sets `collection_name` on every fact in it. Only
   * facts an environment already holds change: an edit never brings back a
   * fact the environment evicted, or adds one it never loaded.
   *
   * Returns one entry per environment that changed, with its changed facts
   * as they now read.
   */
  async applyChanges(
    patches: FactPatch[],
    collection?: { uid: number; name: string },
  ): Promise<{ environment: Environment; facts: any[] }[]> {
    const byFact = new Map<number, Record<string, unknown>>();
    for (const { fact_uid, set } of patches) {
      byFact.set(Number(fact_uid), { ...byFact.get(Number(fact_uid)), ...set });
    }
    const collectionUid = collection ? Number(collection.uid) : null;
    if (byFact.size === 0 && collectionUid === null) return [];

    const changedEnvironments = [];
    for (const environment of await this.environmentRepository.find()) {
      const changed = [];
      const facts = environment.facts.map((fact) => {
        let next = { ...fact, ...byFact.get(Number(fact.fact_uid)) };
        if (
          collectionUid !== null &&
          Number(next.collection_uid) === collectionUid
        ) {
          next = { ...next, collection_name: collection.name };
        }
        const differs = Object.keys(next).some(
          (key) => next[key] !== fact[key],
        );
        if (!differs) return fact;
        changed.push(next);
        return next;
      });
      if (changed.length === 0) continue;

      environment.facts = facts;
      await this.saveFacts(environment);
      changedEnvironments.push({ environment, facts: changed });
    }
    return changedEnvironments;
  }

  /**
   * Store an environment's facts without touching `updated_at`. The newest
   * environment is the one a user opens by default (`findDefaultForUser`), so
   * a write nobody in the environment asked for (an eviction, a rename by
   * someone else) must not make it the newest (#1377).
   */
  private async saveFacts(environment: Environment): Promise<void> {
    await this.environmentRepository.query(
      "UPDATE environments SET facts = $1::jsonb WHERE id = $2",
      [JSON.stringify(environment.facts), environment.id],
    );
  }
}

/** Columns to set on one fact, by its UID. */
export interface FactPatch {
  fact_uid: number;
  set: Record<string, unknown>;
}

const deduplicateFacts = (facts: any[]): any[] => {
  return facts.filter(
    (fact, index, self) =>
      index === self.findIndex((t) => t.fact_uid === fact.fact_uid),
  );
};
