import { Injectable, Logger, Optional } from "@nestjs/common";
import { Fact, isTempUid, Uid } from "@relica/types";
import { UIDService } from "../uid/uid.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import type { StoredFactRow } from "../graph/fact-row";
import { QueryService } from "../query/query.service";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import { ThingChangeBus } from "../events/thing-change-bus.service";
import { EntityService } from "../entity/entity.service";

import {
  subtypes,
  supertypes,
  classified,
  classifiedMultiple,
  factsAboutIndividual,
  allRelatedFactsQuery,
  allRelatedFactsQueryb,
  allRelatedFactsQueryc,
  allRelatedFactsQueryd,
  deleteFactQuery,
  getFactsBatch,
  getFactsBatchOnRelationType,
  getFactsCount,
  createFact,
  factsByRelationTypeQuery,
  countFactsByRelationTypeQuery,
} from "../graph/queries.pg";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import {
  CacheService,
  taxonomyChange,
  taxonomyLhUids,
} from "../cache/cache.service";
import {
  DeleteScope,
  FactValidateBatchResult,
  unavailableMessage,
} from "@relica/websocket-contracts";
import { classifyDeleteAccess, DeleteDeniedError } from "./delete-access";
import {
  assertValueUnused,
  isQualification,
  valueUsesQuery,
  ValueInUseError,
  ValueUse,
} from "./value-in-use";
import {
  assertCreateAccess,
  CreateDeniedError,
  DEFAULT_LANGUAGE,
} from "./create-access";
import { libraryDenial } from "./library";
import {
  classifyUpdateAccess,
  columnsToWrite,
  UpdateDeniedError,
} from "./update-access";
import { assertNoDuplicates, findDuplicates, Readings } from "./duplicates";
import {
  AddedTriple,
  assertNoneCutOff,
  assertStaysDefined,
  CutOffError,
  definingRelations,
  GraphChange,
  GROUNDING_RELATIONS,
  LastDefinitionError,
  RunQuery,
  StaysDefined,
  staysDefinedQuery,
  TouchedFact,
} from "./grounding";
import { FactNames } from "./fact-names";
import { universalNameOf } from "./universal-names";
import {
  assertThingsAvailable,
  NEW_IN_BATCH,
  newlyNamed,
  ThingUnavailableError,
  unavailableThings,
  WriteNews,
} from "./visibility-access";
import {
  assertPublicationAllowed,
  PublicationFact,
} from "./publication-access";
import {
  assertDefinitionsAllowed,
  definitionMadeBy,
  WrittenFact,
} from "./definition-access";
import { startOfValidity, statedTimestamp } from "./start-of-validity";
import { relationTreeOf } from "./relation-tree";
import { ValidationService } from "../validation/validation.service";
import { byFactUid } from "../graph/uid-order";

export interface ExportFilterCriteria {
  collections?: Uid[];
  dateRange?: {
    start?: string;
    end?: string;
  };
  creators?: string[];
  factTypes?: Uid[];
  maxRecords?: number;
}

export interface FactExportData {
  fact_uid: Uid;
  lh_object_uid: Uid;
  lh_object_name: string;
  rel_type_uid: Uid;
  rel_type_name: string;
  rh_object_uid: Uid;
  rh_object_name: string;
  created_at: string;
  author?: string;
  collection_uid?: Uid;
  collection_name?: string;
}

const DATE_COLUMNS = ["effective_from", "latest_update"] as const;

@Injectable()
export class FactService {
  private readonly logger = new Logger(FactService.name);

  private normalizeFactResult(fact: any): any {
    if (!fact) return fact;

    const normalized = { ...fact };

    const undefinedFields = [
      "collection_uid",
      "uom_uid",
      "uom_name",
      "validity_context_uid",
      "successor_uid",
      "author",
      "reference",
    ];

    undefinedFields.forEach((field) => {
      if (normalized[field] === null) {
        normalized[field] = undefined;
      }
    });

    const emptyStringFields = [
      "partial_definition",
      "full_definition",
      "lh_object_name",
      "rh_object_name",
      "rel_type_name",
      "collection_name",
    ];

    emptyStringFields.forEach((field) => {
      if (normalized[field] === null || normalized[field] === undefined) {
        normalized[field] = "";
      }
    });

    if (
      normalized.approval_status === null ||
      normalized.approval_status === "accepted"
    ) {
      normalized.approval_status = undefined;
    }

    if (normalized.language_uid === null) {
      normalized.language_uid = DEFAULT_LANGUAGE.uid;
    }
    if (normalized.language === null) {
      normalized.language = undefined;
    }

    return normalized;
  }

  private normalizeFactResults(facts: any[]): any[] {
    return facts.map((fact) => this.normalizeFactResult(fact));
  }

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly gellishBaseService: GellishBaseService,
    private readonly cacheService: CacheService,
    private readonly entityService: EntityService,
    private readonly uidService: UIDService,
    private readonly validationService: ValidationService,
    private readonly queryService: QueryService,
    @Optional() private readonly deletionEvents?: DeletionEventBus,
    @Optional() private readonly thingChanges?: ThingChangeBus,
  ) {}

  /** Runs one SQL statement, inside the open transaction if there is one. */
  private readonly run: RunQuery = (sql, params) =>
    this.graphService.execQuery(sql, params);

  private factNamesInstance?: FactNames;
  private get factNames(): FactNames {
    this.factNamesInstance ??= new FactNames(
      this.graphService,
      this.gellishBaseService,
      this.cacheService,
    );
    return this.factNamesInstance;
  }

  getSupertypes = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    const result = await this.graphService.execQuery<Fact>(supertypes, [
      uid,
      visibleCollections,
    ]);
    const facts = result.map((item) => {
      return this.normalizeFactResult(item);
    });
    return facts;
  };

  getSubtypes = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    const result = await this.graphService.execQuery<Fact>(subtypes, [
      uid,
      visibleCollections,
    ]);
    const facts = result.map((item) => {
      return this.normalizeFactResult(item);
    });
    return facts;
  };

  getSubtypesCone = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    const subtypes = await this.cacheService.allDescendantsOf(uid);
    const facts = await Promise.all(
      subtypes.map(async (subtype) => {
        const result = await this.graphService.execQuery<Fact>(supertypes, [
          subtype,
          visibleCollections,
        ]);
        return result.map((item) => {
          return this.normalizeFactResult(item);
        });
      }),
    );

    const flattenedFacts = facts.flat();
    return flattenedFacts;
  };

  getClassified = async (
    uid: Uid,
    recursive: boolean = false,
    visibleCollections: Uid[],
  ) => {
    if (visibleCollections.length === 0) return [];

    if (!recursive) {
      const result = await this.graphService.execQuery<Fact>(classified, [
        uid,
        visibleCollections,
      ]);
      if (result.length === 0) return [];
      const transformed = this.graphService.transformResults(result);
      return this.normalizeFactResults(transformed);
    } else {
      const subtypes = await this.cacheService.allDescendantsOf(uid);
      const allTypeUids = [uid, ...subtypes];

      const result = await this.graphService.execQuery<Fact>(
        classifiedMultiple,
        [allTypeUids, visibleCollections],
      );

      if (result.length === 0) return [];

      const transformed = this.graphService.transformResults(result);
      return this.normalizeFactResults(transformed);
    }
  };

  getFactsAboutRole = async (uid: Uid, visibleCollections: Uid[]) => {
    const possRolePlayers =
      await this.gellishBaseService.getPossibleRolePlayers(
        uid,
        visibleCollections,
      );
    const requiringRels =
      await this.gellishBaseService.getRequiringRelations(uid);

    return { possRolePlayers, requiringRels };
  };

  getFactsAboutQuality = async (uid) => {
    return {};
  };

  getFactsAboutAspect = async (uid) => {
    return {};
  };

  getFactsAboutOccurrence = async (uid) => {
    const role1 = await this.gellishBaseService.getRequiredRole1(uid);
    const role2 = await this.gellishBaseService.getRequiredRole2(uid);

    return { reqRoles: [role1, role2] };
  };

  getFactsAboutPhysicalObject = async (uid) => {
    return {};
  };

  getFactsAboutRelation = async (uid) => {
    const role1 = await this.gellishBaseService.getRequiredRole1(uid);
    const role2 = await this.gellishBaseService.getRequiredRole2(uid);

    return { reqRoles: [role1, role2] };
  };

  getFactsAboutKind = async (uid: Uid, visibleCollections: Uid[]) => {
    if (uid === "730000") return {};

    const category = await this.gellishBaseService.getCategory(
      uid,
      visibleCollections,
    );
    const specH = await this.gellishBaseService.getSpecializationHierarchy(
      uid,
      visibleCollections,
    );
    const syn = await this.gellishBaseService.getSynonyms(
      uid,
      visibleCollections,
    );
    const inv = await this.gellishBaseService.getInverses(
      uid,
      visibleCollections,
    );
    const partialDefs = await this.gellishBaseService.getPartialDefs(uid);
    const possRoles = await this.gellishBaseService.getPossibleRoles(uid);

    const commonComponents = {
      category,
      specH,
      syn,
      inv,
      partialDefs,
      possRoles,
    };

    switch (category) {
      case "occurrence":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutOccurrence(uid),
        );
      case "physical object":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutPhysicalObject(uid),
        );
      case "role":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutRole(uid, visibleCollections),
        );
      case "aspect":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutAspect(uid),
        );
      case "relation":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutRelation(uid),
        );
      default:
        return commonComponents;
    }
  };

  getAllRelatedFacts = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    return this.getAllRelatedFactsImpl(uid, visibleCollections);
  };

  /**
   * Answers the facts that relate this thing to others, supertypes and subtypes
   * left out. A null `scope` answers facts of every collection, and is for
   * internal checks only.
   */
  private getAllRelatedFactsImpl = async (uid: Uid, scope: Uid[] | null) => {
    const subtypes1146 = await this.cacheService.allDescendantsOf("1146");
    const subtypes2850 = await this.cacheService.allDescendantsOf("2850");

    const rel_type_uids = subtypes2850.filter(
      (item) => !subtypes1146.includes(item) && item !== "1146",
    );

    const results2850 = await this.graphService.execQuery<Fact>(
      allRelatedFactsQueryc,
      [uid, rel_type_uids, scope],
    );
    const results2850b = await this.graphService.execQuery<Fact>(
      allRelatedFactsQueryd,
      [uid, rel_type_uids, scope],
    );

    const combined = results2850.concat(results2850b);
    return combined.map((item) => {
      return this.normalizeFactResult(item);
    });
  };

  getAllRelatedFactsRecursive = async (
    uid: Uid,
    depth = 1,
    visibleCollections: Uid[],
  ) => {
    const maxDepth = 3;
    const actualDepth = Math.min(depth, maxDepth);

    const recurse = async (
      currentUid: Uid,
      currDepth: number,
    ): Promise<Fact[]> => {
      if (currDepth < actualDepth) {
        const result = await this.getAllRelatedFacts(
          currentUid,
          visibleCollections,
        );
        const nextUids = result
          .map((item) => item.lh_object_uid)
          .filter((uid, index, self) => self.indexOf(uid) === index);

        const recursiveResults = await Promise.all(
          nextUids.map((nextUid) => recurse(nextUid, currDepth + 1)),
        );
        return [...result, ...recursiveResults.flat()];
      } else {
        return await this.getAllRelatedFacts(currentUid, visibleCollections);
      }
    };

    const prelimResult: Fact[] = await recurse(uid, 0);
    const uniqueResults: Fact[] = prelimResult.filter((item, index) => {
      const indexOfFirstOccurence = prelimResult.findIndex(
        (item2: Fact) => item2.fact_uid === item.fact_uid,
      );
      return indexOfFirstOccurence === index;
    });

    return uniqueResults;
  };

  getFactsAboutIndividual = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return { factsAboutIndividual: [] };
    const result = await this.graphService.execQuery<Fact>(
      factsAboutIndividual,
      [uid, visibleCollections],
    );
    return { factsAboutIndividual: result };
  };

  /**
   * Updates one stored fact and answers it as it now reads; a change of nothing
   * answers it unchanged. `introduced` lists the things the same write has just
   * made. A null `scope` is for internal callers.
   * @throws if the fact doesn't exist or the caller can't see it, if no field
   * is given, or if the caller may not make the change
   */
  async upsertFact(
    factUid: Uid,
    updates: Partial<Fact> | Record<string, unknown>,
    scope: DeleteScope | null,
    batch?: GraphChange,
    introduced: readonly Uid[] = [],
  ): Promise<Fact> {
    const { fact_uid, ...changes } = updates as Record<string, unknown>;
    if (Object.keys(changes).length === 0) {
      throw new Error("No fields to update");
    }

    const storedFact = await this.gellishBaseService._getFactInternal(factUid);
    const access = storedFact
      ? classifyUpdateAccess(storedFact, changes, scope)
      : "unseen";
    if (access === "unseen") {
      throw new Error(`Fact ${factUid} not found`);
    }
    if (access === "forbidden") {
      this.logger.warn(`Update of fact ${factUid} denied by caller scope`);
      throw (
        libraryDenial(storedFact, scope, `Fact ${factUid}`) ??
        libraryDenial(
          { collection_uid: changes.collection_uid as Uid | null },
          scope,
          `Moving fact ${factUid}: its target`,
        ) ??
        new UpdateDeniedError()
      );
    }

    const set = columnsToWrite(storedFact, changes);
    for (const column of DATE_COLUMNS) {
      if (!(column in set)) continue;
      const value = set[column];
      if (value === null || value === "") {
        set[column] = null;
      } else {
        const stated = statedTimestamp(value);
        if (stated) set[column] = stated;
        else delete set[column];
      }
    }
    if ("collection_uid" in set) {
      set.collection_name = await this.collectionNameOf(
        set.collection_uid as Uid | null,
        scope,
      );
    }
    await this.assertUpdateAllowed(storedFact, set, scope, introduced);
    const columns = Object.keys(set);
    if (columns.length === 0) {
      return this.normalizeFactResult(storedFact);
    }

    const moved = movedTriple(storedFact, set);
    if (moved) {
      await assertNoneCutOff(
        this.run,
        [storedFact],
        batch ?? { removing: [factUid], adding: [moved] },
        scope,
        () => new UpdateDeniedError(),
      );
    }

    const setClause = columns
      .map((column, index) => `${column} = $${index + 2}`)
      .join(", ");
    const query = `
      UPDATE facts
      SET ${setClause}, updated_at = NOW()
      WHERE fact_uid = $1
      RETURNING *
    `;
    const result = await this.graphService.execQuery<StoredFactRow>(query, [
      factUid,
      ...columns.map((column) => set[column]),
    ]);

    if (result.length === 0) {
      throw new Error(`Fact ${factUid} not found`);
    }

    await this.cacheService.reconcile(taxonomyChange(storedFact, result[0]));
    this.thingChanges?.factChanged(storedFact, result[0]);
    return this.normalizeFactResult(result[0]);
  }

  /**
   * Throws unless the caller may make this change to a fact they may edit: it
   * publishes nothing they may not publish, defines nothing they may not
   * define, and names nothing new that they can't see. If it makes a
   * definition, they must see both its ends. `creating` lists the new facts of
   * the same write.
   */
  private async assertUpdateAllowed(
    storedFact: StoredFactRow,
    set: Record<string, unknown>,
    scope: DeleteScope | null,
    introduced: readonly Uid[],
    creating: readonly WrittenFact[] = [],
  ): Promise<void> {
    await assertPublicationAllowed(
      this.run,
      [{ ...storedFact, ...set }],
      scope,
      () => new UpdateDeniedError(),
    );
    const news = { introduced, newIn: [] };
    const definition = definitionMadeBy(storedFact as Record<string, any>, set);
    await assertDefinitionsAllowed(
      this.run,
      definition ? [definition] : [],
      scope,
      () => new UpdateDeniedError(),
      { ...news, alongside: creating },
    );
    await assertThingsAvailable(
      this.run,
      [
        {
          ...newlyNamed(storedFact as Record<string, any>, set),
          ...(definition && {
            lh_object_uid: definition.lh_object_uid,
            rh_object_uid: definition.rh_object_uid,
          }),
        },
      ],
      scope,
      news,
    );
  }

  /**
   * Throws if the caller may not make one of these updates. Facts they can't
   * see are passed over. `introduced` lists the entities the same write has
   * just made, and `creating` its new facts.
   */
  async assertUpdatesAllowed(
    updates: Array<{ fact_uid: Uid } & Record<string, unknown>>,
    scope: DeleteScope | null,
    introduced: readonly Uid[] = [],
    creating: readonly WrittenFact[] = [],
  ): Promise<void> {
    if (scope === null) return;
    for (const { fact_uid, ...changes } of updates) {
      const storedFact =
        await this.gellishBaseService._getFactInternal(fact_uid);
      if (!storedFact) continue;
      const access = classifyUpdateAccess(storedFact, changes, scope);
      if (access === "forbidden") {
        throw (
          libraryDenial(storedFact, scope, `Fact ${fact_uid}`) ??
          new UpdateDeniedError()
        );
      }
      if (access !== "allowed") continue;
      await this.assertUpdateAllowed(
        storedFact,
        columnsToWrite(storedFact, changes),
        scope,
        introduced,
        creating,
      );
    }
  }

  /**
   * Throws if these updates, together with the facts in `creating`, would cut
   * anything off from "anything" (730000). Answers the change they make as a
   * whole.
   */
  async assertUpdatesKeepGrounded(
    updates: Array<{ fact_uid: Uid } & Record<string, unknown>>,
    scope: DeleteScope | null,
    creating: AddedTriple[] = [],
  ): Promise<GraphChange> {
    const touched: TouchedFact[] = [];
    const change: GraphChange = { removing: [], adding: [...creating] };
    for (const { fact_uid, ...changes } of updates) {
      const storedFact =
        await this.gellishBaseService._getFactInternal(fact_uid);
      const moved =
        storedFact &&
        movedTriple(storedFact, columnsToWrite(storedFact, changes));
      if (!moved) continue;
      touched.push(storedFact);
      change.removing.push(fact_uid);
      change.adding.push(moved);
    }
    if (touched.length) {
      await assertNoneCutOff(
        this.run,
        touched,
        change,
        scope,
        () => new UpdateDeniedError(),
      );
    }
    return change;
  }

  /**
   * Updates several facts, and answers which succeeded and which failed.
   * Nothing is written when the caller may not make one of the updates.
   */
  async upsertFactsBatch(
    updates: Array<{ fact_uid: Uid } & Partial<Fact>>,
    scope: DeleteScope | null,
  ): Promise<{
    successful: Fact[];
    failed: Array<{ fact_uid: Uid; error: string }>;
  }> {
    await this.assertUpdatesAllowed(updates, scope);
    const change = await this.assertUpdatesKeepGrounded(updates, scope);

    const successful: Fact[] = [];
    const failed: Array<{ fact_uid: Uid; error: string }> = [];

    for (const update of updates) {
      try {
        const { fact_uid, ...fields } = update;
        const updatedFact = await this.upsertFact(
          fact_uid,
          fields,
          scope,
          change,
        );
        successful.push(updatedFact);
      } catch (error) {
        failed.push({
          fact_uid: update.fact_uid,
          error: error.message || "Update failed",
        });
      }
    }

    return { successful, failed };
  }

  getRelatedOnUIDSubtypeCone = async (
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    visibleCollections: Uid[],
  ) => {
    if (visibleCollections.length === 0) return [];

    const subtypesOfRelType = (
      await this.cacheService.allDescendantsOf(rel_type_uid)
    ).concat([rel_type_uid]);

    this.logger.debug(
      `getRelatedOnUIDSubtypeCone: lh_uid=${lh_object_uid}, rel_type=${rel_type_uid}, subtypes=${JSON.stringify(subtypesOfRelType)}`,
    );

    const results = await this.graphService.execQuery<Fact>(
      allRelatedFactsQueryc,
      [lh_object_uid, subtypesOfRelType, visibleCollections],
    );

    this.logger.debug(
      `getRelatedOnUIDSubtypeCone: query returned ${results.length} results`,
    );
    if (results.length > 0) {
      this.logger.debug(`First result: ${JSON.stringify(results[0])}`);
    }

    const uniqueResults = results.filter((item: Fact, index: number) => {
      const indexOfFirstOccurence = results.findIndex(
        (item2: Fact) => item2.fact_uid === item.fact_uid,
      );
      return indexOfFirstOccurence === index;
    });

    if (uniqueResults.length === 1 && !uniqueResults[0].fact_uid) {
      this.logger.warn(
        "getRelatedOnUIDSubtypeCone: Returning empty array due to invalid result",
      );
      return [];
    }

    return uniqueResults;
  };

  /**
   * Answers a page of the facts that use a relation or, unless left out, one of its
   * subtypes, in the caller's collections.
   */
  getFactInstancesOfRelation = async (
    relTypeUid: Uid,
    visibleCollections: Uid[],
    options: { includeCone?: boolean; page?: number; pageSize?: number } = {},
  ): Promise<{ facts: Fact[]; totalCount: number }> => {
    if (visibleCollections.length === 0) return { facts: [], totalCount: 0 };

    const { includeCone = true, page = 1, pageSize = 25 } = options;

    const relTypeUids = includeCone
      ? (await this.cacheService.allDescendantsOf(relTypeUid)).concat([
          relTypeUid,
        ])
      : [relTypeUid];

    const skip = (Math.max(1, page) - 1) * pageSize;

    const facts = await this.graphService.execQuery<Fact>(
      factsByRelationTypeQuery,
      [relTypeUids, visibleCollections, skip, pageSize],
    );

    const countResult = await this.graphService.execQuery<{ total: number }>(
      countFactsByRelationTypeQuery,
      [relTypeUids, visibleCollections],
    );
    const totalCount = Number(countResult[0]?.total ?? 0);

    return { facts: this.normalizeFactResults(facts), totalCount };
  };

  getFactsRelatingEntities = async (
    uid1: Uid,
    uid2: Uid,
    visibleCollections: Uid[],
  ) => {
    if (visibleCollections.length === 0) return [];

    const results = await this.graphService.execQuery<Fact>(
      allRelatedFactsQuery,
      [uid1, uid2, visibleCollections],
    );

    const resultsb = await this.graphService.execQuery<Fact>(
      allRelatedFactsQueryb,
      [uid1, uid2, visibleCollections],
    );

    const possiblyReduntResults = results.concat(resultsb);
    const uniqueResults = possiblyReduntResults.filter((item, index) => {
      const indexOfFirstOccurence = possiblyReduntResults.findIndex(
        (item2) => item2.fact_uid === item.fact_uid,
      );
      return indexOfFirstOccurence === index;
    });

    return uniqueResults;
  };

  confirmFact = async (fact: Fact): Promise<Fact | null> => {
    try {
      const query = `
        SELECT *
        FROM facts
        WHERE lh_object_uid = $1
          AND rh_object_uid = $2
          AND rel_type_uid = $3
        LIMIT 1
      `;
      const result = await this.graphService.execQuery<Fact>(query, [
        fact.lh_object_uid,
        fact.rh_object_uid,
        fact.rel_type_uid,
      ]);
      if (result.length === 0) {
        return null;
      }
      return result[0];
    } catch (error) {
      this.logger.error("Error while finding fact:", error);
    }
    return null;
  };

  async confirmFactInRelationCone(
    lh_object_uids: Uid[] | null,
    rel_type_uids: Uid[] | null,
    rh_object_uids: Uid[] | null,
  ): Promise<Fact[] | null> {
    if (
      lh_object_uids === null &&
      rel_type_uids === null &&
      rh_object_uids === null
    ) {
      throw new Error(
        "At least one of lh_object_uid, rel_type_uid, or rh_object_uid must be non-null",
      );
    }

    const conditions: string[] = [];
    const params: any[] = [];
    let paramIndex = 1;

    if (lh_object_uids !== null) {
      conditions.push(`lh_object_uid = ANY($${paramIndex}::text[])`);
      params.push(lh_object_uids);
      paramIndex++;
    }

    if (rh_object_uids !== null) {
      conditions.push(`rh_object_uid = ANY($${paramIndex}::text[])`);
      params.push(rh_object_uids);
      paramIndex++;
    }

    if (rel_type_uids !== null) {
      const relSubtypes = [];
      for (let i = 0; i < rel_type_uids.length; i++) {
        const tempSubtypes = await this.cacheService.allDescendantsOf(
          rel_type_uids[i],
        );
        relSubtypes.push(rel_type_uids[i]);
        relSubtypes.push(...tempSubtypes);
      }
      conditions.push(`rel_type_uid = ANY($${paramIndex}::text[])`);
      params.push(relSubtypes);
    }

    const query = `
      SELECT *
      FROM facts
      WHERE ${conditions.join(" AND ")}
    `;

    try {
      const results = await this.graphService.execQuery<Fact>(query, params);

      if (results.length === 0) {
        return [];
      }

      return results;
    } catch (error) {
      this.logger.error("Error while finding facts:", error);
      return null;
    }
  }

  /**
   * Deletes one fact. Answers false when it doesn't exist or the caller can't
   * see it. A null `scope` is for internal callers.
   * @throws if the caller may not delete it, or if the delete would leave a
   * value in use without its kind, a mentioned thing undefined, or anything cut
   * off from "anything" (730000); facts in `alsoDeleting` count as gone
   */
  deleteFact = async (
    uid: Uid,
    scope: DeleteScope | null,
    alsoDeleting: Uid[] = [],
  ) => {
    const client = await this.graphService.getClient();
    let fact;

    try {
      await client.query("BEGIN");

      fact = await this.gellishBaseService._getFactInternal(uid);

      if (!fact) {
        await client.query("ROLLBACK");
        this.logger.warn(`Fact ${uid} not found for deletion`);
        return false;
      }

      const access = classifyDeleteAccess(fact.collection_uid, scope);
      if (access === "unseen") {
        await client.query("ROLLBACK");
        this.logger.warn(`Fact ${uid} not found for deletion`);
        return false;
      }
      if (access === "forbidden") {
        throw (
          libraryDenial(fact, scope, `Fact ${uid}`) ?? new DeleteDeniedError()
        );
      }
      if (isQualification(fact)) {
        const { rows: uses } = await client.query(valueUsesQuery, [
          fact.lh_object_uid,
          [fact.fact_uid, ...alsoDeleting],
        ]);
        assertValueUnused(fact.lh_object_name, uses, scope);
      }
      const defining = await definingRelations(this.cacheService);
      if (defining.includes(fact.rel_type_uid)) {
        const { rows } = await client.query(staysDefinedQuery, [
          fact.lh_object_uid,
          defining,
          [fact.fact_uid, ...alsoDeleting],
        ]);
        assertStaysDefined(fact.lh_object_name, rows[0]);
      }
      if (GROUNDING_RELATIONS.includes(fact.rel_type_uid)) {
        await assertNoneCutOff(
          async (sql, params) => (await client.query(sql, params)).rows,
          [fact],
          { removing: [fact.fact_uid, ...alsoDeleting], adding: [] },
          scope,
          () => new DeleteDeniedError(),
        );
      }

      await client.query(deleteFactQuery, [fact.fact_uid]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof DeleteDeniedError) {
        this.logger.warn(`Delete of fact ${uid} denied by caller scope`);
      } else if (
        error instanceof ValueInUseError ||
        error instanceof LastDefinitionError ||
        error instanceof CutOffError
      ) {
        this.logger.warn(`Delete of fact ${uid} refused: ${error.message}`);
      } else {
        this.logger.error(`Error deleting fact ${uid}:`, error);
      }
      throw error;
    } finally {
      client.release();
    }

    await this.cacheService.reconcile(taxonomyLhUids([fact]));
    this.deletionEvents?.factsDeleted([fact]);
    return { result: "success", uid: uid, deletedFact: fact };
  };

  /**
   * Deletes several facts, and answers for each whether it was deleted. Refuses
   * under the same rules as `deleteFact`, judging the batch as a whole, and
   * then deletes none.
   */
  deleteFacts = async (uids: Uid[], scope: DeleteScope | null) => {
    const facts = await Promise.all(
      uids.map((uid) => this.gellishBaseService._getFactInternal(uid)),
    );
    if (scope !== null) {
      const denied = facts.find(
        (fact) =>
          fact &&
          classifyDeleteAccess(fact.collection_uid, scope) === "forbidden",
      );
      if (denied) {
        throw (
          libraryDenial(denied, scope, `Fact ${denied.fact_uid}`) ??
          new DeleteDeniedError()
        );
      }
    }
    const batch: Uid[] = [...uids];
    for (const fact of facts) {
      if (!fact || !isQualification(fact)) continue;
      if (classifyDeleteAccess(fact.collection_uid, scope) === "unseen") {
        continue;
      }
      const uses = await this.graphService.execQuery<ValueUse>(valueUsesQuery, [
        fact.lh_object_uid,
        batch,
      ]);
      assertValueUnused(fact.lh_object_name, uses, scope);
    }
    const defining = await definingRelations(this.cacheService);
    for (const fact of facts) {
      if (!fact || !defining.includes(fact.rel_type_uid)) continue;
      if (classifyDeleteAccess(fact.collection_uid, scope) === "unseen") {
        continue;
      }
      const [state] = await this.graphService.execQuery<StaysDefined>(
        staysDefinedQuery,
        [fact.lh_object_uid, defining, batch],
      );
      assertStaysDefined(fact.lh_object_name, state);
    }
    await assertNoneCutOff(
      this.run,
      facts.filter(
        (fact) =>
          fact && classifyDeleteAccess(fact.collection_uid, scope) !== "unseen",
      ),
      { removing: batch, adding: [] },
      scope,
      () => new DeleteDeniedError(),
    );

    const results = await Promise.all(
      uids.map(async (uid) => {
        try {
          return await this.deleteFact(uid, scope, batch);
        } catch (error) {
          this.logger.error(`Error deleting fact ${uid}:`, error.message);
          return false;
        }
      }),
    );

    return results;
  };

  /**
   * Throws unless the caller may write every one of these facts into its
   * collection, may make public any collection they publish, and may define any
   * entity they define. `news` says what the write itself makes. A null `scope`
   * always passes.
   */
  async assertMayStore(
    facts: Array<PublicationFact & { collection_uid?: Uid | null }>,
    scope: DeleteScope | null,
    news: WriteNews = {},
  ): Promise<void> {
    assertCreateAccess(facts, scope);
    await assertPublicationAllowed(
      this.run,
      facts,
      scope,
      () => new CreateDeniedError(),
    );
    await assertDefinitionsAllowed(
      this.run,
      facts,
      scope,
      () => new CreateDeniedError(),
      news,
    );
  }

  /**
   * The check every new fact goes through. Throws unless the caller may store
   * each of these facts (assertMayStore) and can see everything they name. `news` says what the write itself makes. A null `scope` always
   * passes.
   */
  async assertCreatesAllowed(
    facts: Array<PublicationFact & { collection_uid?: Uid | null }>,
    scope: DeleteScope | null,
    news: WriteNews = {},
  ): Promise<void> {
    await this.assertMayStore(facts, scope, news);
    await assertThingsAvailable(
      this.run,
      facts as Array<Record<string, unknown>>,
      scope,
      news,
    );
  }

  /**
   * Writes one new fact and answers it as stored. Temporary UIDs become new
   * things; `introduced` lists the things the same write has just made. A null
   * `scope` is for internal callers.
   * @throws if the caller may not write it, or if the fact already exists where
   * they can see it
   */
  submitBinaryFact = async (
    fact,
    scope: DeleteScope | null,
    introduced: readonly Uid[] = [],
  ) => {
    await this.assertCreatesAllowed([fact], scope, { introduced });

    const [lh_object_uid, rh_object_uid] =
      await this.uidService.reserveEntityUID(2);
    const [fact_uid] = await this.uidService.reserveFactUID(1);

    let finalFact = Object.assign({}, fact, { fact_uid });
    finalFact.collection_name = await this.collectionNameOf(
      finalFact.collection_uid,
      scope,
    );
    Object.assign(finalFact, this.languageOf(finalFact));

    if (isTempUid(fact.lh_object_uid)) {
      finalFact = Object.assign({}, finalFact, {
        lh_object_uid,
      });
    }

    if (isTempUid(fact.rh_object_uid)) {
      finalFact = Object.assign({}, finalFact, {
        rh_object_uid,
      });
    }

    await this.factNames.complete(
      [finalFact],
      scope?.visibleCollections ?? null,
    );
    await this.refuseDuplicates([finalFact], scope?.visibleCollections ?? null);

    const params = [
      finalFact.fact_uid,
      finalFact.lh_object_uid,
      finalFact.rh_object_uid,
      finalFact.rel_type_uid,
      finalFact.lh_object_name || "",
      finalFact.rh_object_name || "",
      finalFact.rel_type_name || "",
      finalFact.partial_definition || "",
      finalFact.full_definition || "",
      finalFact.collection_uid || null,
      finalFact.collection_name || "",
      finalFact.language_uid || null,
      finalFact.language || "",
      finalFact.approval_status || "accepted",
      finalFact.author || null,
      finalFact.reference || null,
      finalFact.sequence || null,
      finalFact.lh_context_uid || null,
      finalFact.lh_context_name || "",
      finalFact.lh_role_uid || null,
      finalFact.lh_role_name || "",
      finalFact.lh_cardinalities || "",
      finalFact.rh_role_uid || null,
      finalFact.rh_role_name || "",
      finalFact.rh_cardinalities || "",
      finalFact.uom_uid || null,
      finalFact.uom_name || "",
      finalFact.remarks || "",
      finalFact.successor_uid || null,
      startOfValidity(finalFact, new Date().toISOString()),
      statedTimestamp(finalFact.latest_update) ?? new Date().toISOString(),
      finalFact.validity_context_uid || null,
      finalFact.validity_context_name || "",
      finalFact.intention || "",
      finalFact.creator_uid ?? null,
      finalFact.author_uid ?? null,
    ];

    const result = await this.graphService.execWriteQuery<StoredFactRow>(
      createFact,
      params,
    );

    if (!result || result.length == 0) {
      throw new Error("Execution of createFact failed");
    }

    const returnFact = result[0];
    await this.cacheService.reconcile(taxonomyLhUids([returnFact]));
    this.thingChanges?.factsCreated([returnFact]);

    return returnFact;
  };

  /**
   * Writes several new facts, all or none, and answers them as stored. A
   * temporary UID is the same new thing throughout the batch; `introduced` lists
   * the things the same write has just made. A null `scope` is for internal
   * callers.
   * @throws if the caller may not write one of them, or if one already exists
   * where they can see it
   */
  submitBinaryFacts = async (
    facts,
    scope: DeleteScope | null,
    introduced: readonly Uid[] = [],
  ) => {
    await this.assertCreatesAllowed(facts, scope, {
      introduced,
      newIn: NEW_IN_BATCH,
    });

    this.logger.log(`/////  submitBinaryFacts  /////`);
    this.logger.log(facts);

    const tempUIDs = Array.from(
      facts
        .reduce((acc, fact) => {
          if (isTempUid(fact.lh_object_uid)) acc.add(fact.lh_object_uid);
          if (isTempUid(fact.rh_object_uid)) acc.add(fact.rh_object_uid);
          if (isTempUid(fact.rel_type_uid)) acc.add(fact.rel_type_uid);
          return acc;
        }, new Set<Uid>())
        .values(),
    );

    const newUIDMap = new Map<Uid, Uid>();
    if (tempUIDs.length > 0) {
      const entityUids = await this.uidService.reserveEntityUID(
        tempUIDs.length,
      );
      (tempUIDs as Uid[]).forEach((tempUID, i) => {
        newUIDMap.set(tempUID, entityUids[i]);
      });
    }

    const factUids =
      facts.length > 0
        ? await this.uidService.reserveFactUID(facts.length)
        : [];
    const resolvedFacts = [];
    for (const [i, fact] of facts.entries()) {
      const { lh_object_uid, rel_type_uid, rh_object_uid } = fact;
      const fact_uid = factUids[i];

      resolvedFacts.push(
        Object.assign({}, fact, {
          fact_uid,
          lh_object_uid: isTempUid(lh_object_uid)
            ? newUIDMap.get(lh_object_uid)
            : lh_object_uid,
          rh_object_uid: isTempUid(rh_object_uid)
            ? newUIDMap.get(rh_object_uid)
            : rh_object_uid,
          rel_type_uid: isTempUid(rel_type_uid)
            ? newUIDMap.get(rel_type_uid)
            : rel_type_uid,
        }),
      );
    }

    await this.factNames.complete(
      resolvedFacts,
      scope?.visibleCollections ?? null,
    );
    await this.refuseDuplicates(
      resolvedFacts,
      scope?.visibleCollections ?? null,
    );

    console.log("$$$$$$$$$$$$$$$$$ -- Updating cache with new facts...");
    console.log(resolvedFacts);

    const collectionNames = new Map<Uid | null, string>();
    for (const uid of new Set<Uid | null>(
      resolvedFacts.map((fact) => fact.collection_uid || null),
    )) {
      collectionNames.set(uid, await this.collectionNameOf(uid, scope));
    }
    const factsWithCollectionNames = resolvedFacts.map((fact) =>
      Object.assign({}, fact, this.languageOf(fact), {
        collection_name: collectionNames.get(fact.collection_uid || null),
      }),
    );

    const client = await this.graphService.getClient();

    try {
      await client.query("BEGIN");

      const COLS_PER_FACT = 36;
      const insertQuery = `
        INSERT INTO facts (
          fact_uid, lh_object_uid, rh_object_uid, rel_type_uid,
          lh_object_name, rh_object_name, rel_type_name,
          partial_definition, full_definition,
          collection_uid, collection_name,
          language_uid, language,
          approval_status, author, reference,
          sequence,
          lh_context_uid, lh_context_name, lh_role_uid, lh_role_name, lh_cardinalities,
          rh_role_uid, rh_role_name, rh_cardinalities,
          uom_uid, uom_name,
          remarks, successor_uid,
          effective_from, latest_update,
          validity_context_uid, validity_context_name,
          intention,
          creator_uid, author_uid,
          created_at, updated_at
        ) VALUES ${factsWithCollectionNames
          .map((_, index) => {
            const base = index * COLS_PER_FACT;
            const placeholders = Array.from(
              { length: COLS_PER_FACT },
              (__, i) => `$${base + i + 1}`,
            ).join(", ");
            return `(${placeholders}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`;
          })
          .join(", ")}
        RETURNING *
      `;

      const now = new Date().toISOString();
      const params = factsWithCollectionNames.flatMap((fact) => [
        fact.fact_uid,
        fact.lh_object_uid,
        fact.rh_object_uid,
        fact.rel_type_uid,
        fact.lh_object_name || "",
        fact.rh_object_name || "",
        fact.rel_type_name || "",
        fact.partial_definition || "",
        fact.full_definition || "",
        fact.collection_uid || null,
        fact.collection_name || "",
        fact.language_uid || null,
        fact.language || "",
        fact.approval_status || "accepted",
        fact.author || null,
        fact.reference || null,
        fact.sequence || null,
        fact.lh_context_uid || null,
        fact.lh_context_name || "",
        fact.lh_role_uid || null,
        fact.lh_role_name || "",
        fact.lh_cardinalities || "",
        fact.rh_role_uid || null,
        fact.rh_role_name || "",
        fact.rh_cardinalities || "",
        fact.uom_uid || null,
        fact.uom_name || "",
        fact.remarks || "",
        fact.successor_uid || null,
        startOfValidity(fact, now),
        statedTimestamp(fact.latest_update) ?? now,
        fact.validity_context_uid || null,
        fact.validity_context_name || "",
        fact.intention || "",
        fact.creator_uid ?? null,
        fact.author_uid ?? null,
      ]);

      const result = await client.query(insertQuery, params);

      await client.query("COMMIT");

      const returnFacts = result.rows;

      await this.cacheService.reconcile(taxonomyLhUids(returnFacts));
      this.thingChanges?.factsCreated(returnFacts);

      return { facts: returnFacts };
    } catch (error) {
      await client.query("ROLLBACK");
      this.logger.error(
        `Error in submitBinaryFacts: ${error.message}`,
        error.stack,
      );
      throw error;
    } finally {
      client.release();
    }
  };

  /**
   * Answers the name a fact's collection has for the caller, or nothing for a
   * global fact.
   */
  private async collectionNameOf(
    collectionUid: Uid | null | undefined,
    scope: DeleteScope | null,
  ): Promise<string> {
    const uid = collectionUid;
    if (!uid) return "";
    try {
      const names = await this.gellishBaseService.getNames(
        uid,
        scope?.visibleCollections ?? null,
      );
      return names?.[0] ?? "";
    } catch (error) {
      this.logger.warn(
        `Failed to resolve collection_name for collection_uid ${uid}: ${error.message}`,
      );
      return "";
    }
  }

  /**
   * Answers the language a fact is stored with: the one it names, else English.
   */
  private languageOf(fact: any): { language_uid: Uid; language: string } {
    return fact.language_uid
      ? { language_uid: fact.language_uid, language: fact.language || "" }
      : { language_uid: DEFAULT_LANGUAGE.uid, language: DEFAULT_LANGUAGE.name };
  }

  /**
   * Answers whether Submit would accept one new fact from a caller who sees
   * these collections, and why not.
   */
  validateFact = async (
    fact: any,
    visible: Uid[],
  ): Promise<{ valid: boolean; message?: string }> => {
    try {
      const [unavailable] = await unavailableThings(this.run, [fact], visible);
      if (unavailable) throw new ThingUnavailableError(unavailable.uid);
      const result = await this.validationService.simpleValidateBinaryFact(
        fact,
        visible,
      );
      return { valid: result.isValid, message: result.message };
    } catch (error) {
      if (error instanceof ThingUnavailableError) {
        return { valid: false, message: error.message };
      }
      this.logger.error(`Fact validation failed: ${error.message}`);
      return { valid: false, message: `Validation error: ${error.message}` };
    }
  };

  /**
   * Answers whether each of these facts is well formed, with a reason for each
   * that isn't. Names count only from facts seen in `visible`; null counts every
   * collection.
   */
  validateFacts = async (
    facts: any[],
    visible: Uid[] | null,
  ): Promise<{
    valid: boolean;
    message?: string;
    errors?: Array<{
      index: number;
      lh_object_uid?: Uid;
      lh_object_name?: string;
      rel_type_uid?: Uid;
      rel_type_name?: string;
      rh_object_uid?: Uid;
      rh_object_name?: string;
      field?: string;
      expected?: string;
      actual?: string;
      message: string;
    }>;
  }> => {
    try {
      const validationResults = await Promise.all(
        facts.map(async (fact, index) => {
          try {
            const result =
              await this.validationService.simpleValidateBinaryFact(
                fact,
                visible,
              );
            return { fact, index, ...result };
          } catch (error) {
            return {
              fact,
              index,
              isValid: false,
              field: "general",
              expected: undefined,
              actual: undefined,
              message: `Validation error: ${error.message}`,
            };
          }
        }),
      );

      const invalidFacts = validationResults.filter((r) => !r.isValid);
      if (invalidFacts.length > 0) {
        const errors = invalidFacts.map((r) => ({
          index: r.index,
          lh_object_uid: r.fact.lh_object_uid,
          lh_object_name: r.fact.lh_object_name,
          rel_type_uid: r.fact.rel_type_uid,
          rel_type_name: r.fact.rel_type_name,
          rh_object_uid: r.fact.rh_object_uid,
          rh_object_name: r.fact.rh_object_name,
          field: r.field,
          expected: r.expected,
          actual: r.actual,
          message: r.message,
        }));
        return {
          valid: false,
          message: `${invalidFacts.length} of ${facts.length} facts failed validation`,
          errors,
        };
      }

      return { valid: true };
    } catch (error) {
      this.logger.error(`Facts validation failed: ${error.message}`);
      return { valid: false, message: `Validation error: ${error.message}` };
    }
  };

  /**
   * Answers whether Submit would accept these facts from a caller who sees
   * `visible`, with a reason for each it would refuse. A fact that names a thing
   * they can't see is refused for that alone. Fills in missing names on the
   * other facts given. With `duplicatesIn`, a fact that already exists in those
   * collections is refused too. A null `visible` is for internal callers.
   */
  checkBatch = async (
    facts: any[],
    visible: Uid[] | null,
    duplicatesIn?: Uid[],
  ): Promise<FactValidateBatchResult> => {
    const unavailable = (
      visible
        ? await unavailableThings(this.run, facts, visible, {
            newIn: NEW_IN_BATCH,
          })
        : []
    ).filter(({ index }, i, all) => all[i - 1]?.index !== index);
    const refused = new Set(unavailable.map(({ index }) => index));
    const places = facts.map((_, i) => i).filter((i) => !refused.has(i));
    const checked = places.map((i) => facts[i]);

    await this.factNames.complete(checked, visible);
    const validation = await this.validateFacts(checked, visible);
    const duplicates = duplicatesIn
      ? await this.duplicatesOf(checked, duplicatesIn)
      : [];
    if (validation.valid && !duplicates.length && !unavailable.length) {
      return { valid: true, validationErrors: [] };
    }
    const errors = [
      ...(validation.errors ?? []).map((error) => ({
        ...error,
        index: places[error.index],
      })),
      ...[
        ...unavailable.map(({ index, field, uid }) => ({
          index,
          field,
          message: unavailableMessage(uid),
        })),
        ...duplicates.map(({ index, message }) => ({
          index: places[index],
          field: "general",
          message,
        })),
      ].map(({ index, field, message }) => {
        const fact = facts[index];
        return {
          index,
          lh_object_uid: fact.lh_object_uid,
          lh_object_name: fact.lh_object_name,
          rel_type_uid: fact.rel_type_uid,
          rel_type_name: fact.rel_type_name,
          rh_object_uid: fact.rh_object_uid,
          rh_object_name: fact.rh_object_name,
          field,
          message,
        };
      }),
    ].sort((a, b) => a.index - b.index);
    const crashed = !validation.valid && !validation.errors?.length;
    const failed = new Set(errors.map((e) => e.index)).size;
    return {
      valid: false,
      message: `Batch validation failed: ${
        crashed
          ? validation.message
          : `${failed} of ${facts.length} facts failed validation`
      }`,
      validationErrors: errors as FactValidateBatchResult["validationErrors"],
    };
  };

  /**
   * Answers which of these facts already exist in the `visible` collections, or
   * are given twice. Their names must be filled in.
   */
  duplicatesOf = async (facts: any[], visible: Uid[] | null) =>
    findDuplicates(
      facts,
      visible,
      this.lookUp,
      await this.readingsOf(facts, visible),
    );

  /**
   * Throws if any of these facts already exists in the `visible` collections,
   * or is given twice, naming each.
   */
  private refuseDuplicates = async (facts: any[], visible: Uid[] | null) =>
    assertNoDuplicates(
      facts,
      visible,
      this.lookUp,
      await this.readingsOf(facts, visible),
    );

  /**
   * Answers how the phrases of these facts' relations read: which role each
   * puts first.
   */
  readingsOf = async (
    facts: any[],
    visible: Uid[] | null,
  ): Promise<Readings> => {
    const wordings = await this.factNames.relationWordings(facts, visible);
    return new Map(
      [...wordings].map(([relation, wording]) => [relation, wording.readings]),
    );
  };

  private lookUp = (sql: string, params: unknown[]) =>
    this.graphService.execQuery<any>(sql, params);

  /**
   * Answers the tree of things that `uid` belongs to along one relation, in the
   * caller's collections.
   */
  relationTree = (uid: Uid, relationUid: Uid, visible: Uid[]) =>
    relationTreeOf(this.lookUp, this.readingsOf, uid, relationUid, visible);

  /**
   * Answers whether an individual could still play its roles as a `newKindUid`.
   * `violations` lists the visible facts it could no longer take part in;
   * `restricted` says that a fact the caller can't see stands in the way, and
   * must be reported without any detail.
   */
  validateReclassification = async (
    individualUid: Uid,
    newKindUid: Uid,
    visibleCollections: Uid[],
  ): Promise<{
    valid: boolean;
    restricted: boolean;
    violations: Array<{
      factUid: Uid;
      relTypeUid: Uid;
      relTypeName?: string;
      lhObjectUid: Uid;
      rhObjectUid: Uid;
      field?: string;
      message?: string;
    }>;
  }> => {
    const EXCLUDED_REL_TYPES = new Set<Uid>(["1146", "1225", "1726"]);

    const relationCone = await this.cacheService.allDescendantsOf("2850");
    if (!relationCone || relationCone.length === 0) {
      throw new Error(
        "reclassification validation unavailable: the relation cone cache " +
          "(allDescendantsOf 2850) is empty, so participation facts cannot be " +
          "enumerated — rebuild the Redis cone cache and retry",
      );
    }

    const facts = await this.getAllRelatedFactsImpl(individualUid, null);
    const lateral = facts.filter(
      (f: any) => !EXCLUDED_REL_TYPES.has(f.rel_type_uid),
    );

    const kindOverride = new Map<Uid, Uid>([[individualUid, newKindUid]]);

    const violations = [];
    let restricted = false;
    for (const fact of lateral) {
      const asNewKind = await this.validationService.simpleValidateBinaryFact(
        fact,
        null,
        kindOverride,
      );
      if (asNewKind.isValid) continue;

      const asCurrentKind =
        await this.validationService.simpleValidateBinaryFact(fact, null);
      if (!asCurrentKind.isValid) continue;

      const isVisible =
        fact.collection_uid == null ||
        visibleCollections.includes(fact.collection_uid);
      if (!isVisible) {
        restricted = true;
        continue;
      }

      violations.push({
        factUid: fact.fact_uid,
        relTypeUid: fact.rel_type_uid,
        relTypeName: fact.rel_type_name,
        lhObjectUid: fact.lh_object_uid,
        rhObjectUid: fact.rh_object_uid,
        field: asNewKind.field,
        message: asNewKind.message,
      });
    }

    return {
      valid: violations.length === 0 && !restricted,
      restricted,
      violations,
    };
  };

  async getBatchFacts(
    skip: number,
    range: number,
    relTypeUids?: Uid[],
  ): Promise<{ facts: any[] }> {
    try {
      let query = getFactsBatch;
      let params: any[] = [skip, range];

      if (relTypeUids && relTypeUids.length > 0) {
        query = getFactsBatchOnRelationType;
        params = [relTypeUids, skip, range];
      }

      const result = await this.graphService.execQuery<Fact>(query, params);

      return { facts: result };
    } catch (error) {
      this.logger.error("Error getting batch facts:", error);
      return { facts: [] };
    }
  }

  async getFactsCount(): Promise<number> {
    try {
      const result = await this.graphService.execQuery<{
        count?: number;
        total?: number;
        COUNT?: number;
      }>(getFactsCount, []);
      if (result && result.length > 0) {
        const count = result[0].count || result[0].total || result[0].COUNT;
        const parsedCount = count ? Number(count) : 0;
        this.logger.debug(
          `getFactsCount: raw result=${JSON.stringify(result[0])}, parsed=${parsedCount}`,
        );
        return parsedCount;
      }
      this.logger.warn("getFactsCount: No results returned from query");
      return 0;
    } catch (error) {
      this.logger.error("Error getting facts count:", error);
      return 0;
    }
  }

  async getFilteredFactsCount(criteria: ExportFilterCriteria): Promise<number> {
    this.logger.log("Getting filtered facts count", {
      hasGelQuery: !!criteria["customGelQuery"],
    });

    if (
      !Array.isArray(criteria.collections) ||
      criteria.collections.length === 0
    ) {
      return 0;
    }

    if (criteria["customGelQuery"] && criteria["customGelQuery"].trim()) {
      try {
        const filterOptions = {
          collections: criteria.collections,
          dateRange: criteria.dateRange,
          creators: criteria.creators,
          factTypes: criteria.factTypes,
          maxRecords: criteria.maxRecords,
        };

        const result = await this.queryService.execute(
          criteria["customGelQuery"],
          filterOptions,
        );

        this.logger.log(
          `Unified GEL query with filters returned ${result.facts.length} facts`,
        );
        return result.facts.length;
      } catch (error) {
        this.logger.error("Unified GEL query execution failed:", error);
      }
    }

    const { query, parameters } = this.buildFilteredExportQuery(criteria);

    const countQuery = query
      .replace(/SELECT[\s\S]*?FROM/, "SELECT COUNT(*)::int as total FROM")
      .replace(/ORDER BY[\s\S]*$/, "")
      .replace(/LIMIT\s+\$\d+/, "");

    const countParameters = parameters.slice(0, -1);

    try {
      const result = await this.graphService.execQuery<{ total: number }>(
        countQuery,
        countParameters,
      );

      if (!result || result.length === 0) {
        this.logger.warn("Count query returned no results, defaulting to 0");
        return 0;
      }

      const count = Number(result[0].total) || 0;
      this.logger.log(`Traditional filtering returned count: ${count}`);
      return count;
    } catch (error) {
      this.logger.error("Error executing count query:", error);
      return 0;
    }
  }

  /**
   * Answers the distinct values of a fact field in the caller's collections and
   * global facts: text, or a UID and name for a field stored as a pair. No
   * collections answers nothing.
   */
  async getUniqueFactValues(
    fieldKey: string,
    visibleCollections: Uid[],
  ): Promise<string[] | { uid: Uid; name: string }[]> {
    if (!Array.isArray(visibleCollections) || visibleCollections.length === 0) {
      return [];
    }

    try {
      const hasUidNamePair = await this.checkForUidNamePair(fieldKey);

      this.logger.debug(
        `getUniqueFactValues for '${fieldKey}': hasUidNamePair=${hasUidNamePair}`,
      );

      if (!hasUidNamePair) {
        const schemaQuery = `
          SELECT column_name
          FROM information_schema.columns
          WHERE table_name = 'facts'
            AND column_name = $1
        `;

        const fieldExists = await this.graphService.execQuery<{
          column_name: string;
        }>(schemaQuery, [fieldKey]);

        if (!fieldExists || fieldExists.length === 0) {
          this.logger.warn(
            `Field '${fieldKey}' does not exist in facts table, returning empty array`,
          );
          return [];
        }
      }

      if (hasUidNamePair) {
        const query = `
          SELECT DISTINCT ${fieldKey}_uid as uid, ${fieldKey}_name as name
          FROM facts
          WHERE ${fieldKey}_uid IS NOT NULL
            AND ${fieldKey}_name IS NOT NULL
            AND ${fieldKey}_name != ''
            AND (collection_uid = ANY($1::text[]) OR collection_uid IS NULL)
          ORDER BY ${fieldKey}_name
        `;

        const result = await this.graphService.execQuery<{
          uid: Uid;
          name: string;
        }>(query, [visibleCollections]);

        return result.map((record) => {
          return {
            uid: record.uid,
            name: record.name,
          };
        });
      } else {
        const query = `
          SELECT DISTINCT ${fieldKey} as value
          FROM facts
          WHERE ${fieldKey} IS NOT NULL AND ${fieldKey} != ''
            AND (collection_uid = ANY($1::text[]) OR collection_uid IS NULL)
          ORDER BY ${fieldKey}
        `;

        const result = await this.graphService.execQuery<{ value: string }>(
          query,
          [visibleCollections],
        );

        return result.map((record) => record.value);
      }
    } catch (error) {
      this.logger.error(
        `Error getting unique values for field '${fieldKey}':`,
        error,
      );
      return [];
    }
  }

  /** Whether a fact field is stored as a UID and a name. */
  private async checkForUidNamePair(fieldKey: string): Promise<boolean> {
    const schemaQuery = `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'facts'
        AND (column_name = $1 OR column_name = $2 OR column_name = $3)
    `;

    try {
      const schemaResult = await this.graphService.execQuery<{
        column_name: string;
      }>(schemaQuery, [fieldKey, `${fieldKey}_uid`, `${fieldKey}_name`]);

      const hasUid = schemaResult.some(
        (r) => r.column_name === `${fieldKey}_uid`,
      );
      const hasName = schemaResult.some(
        (r) => r.column_name === `${fieldKey}_name`,
      );

      return hasUid && hasName;
    } catch (error) {
      this.logger.error(
        `Error checking field existence for '${fieldKey}':`,
        error,
      );
      return false;
    }
  }

  private buildFilteredExportQuery(criteria: ExportFilterCriteria): {
    query: string;
    parameters: any;
  } {
    const whereClauses = [];
    const parameters: any[] = [];
    let paramIndex = 1;

    if (criteria.collections && criteria.collections.length > 0) {
      whereClauses.push(
        `(collection_uid = ANY($${paramIndex}::text[]) OR collection_uid IS NULL)`,
      );
      parameters.push(criteria.collections);
      paramIndex++;
    }

    if (criteria.dateRange) {
      if (criteria.dateRange.start) {
        whereClauses.push(`created_at >= $${paramIndex}`);
        parameters.push(criteria.dateRange.start);
        paramIndex++;
      }
      if (criteria.dateRange.end) {
        whereClauses.push(`created_at <= $${paramIndex}`);
        parameters.push(criteria.dateRange.end);
        paramIndex++;
      }
    }

    if (criteria.creators && criteria.creators.length > 0) {
      whereClauses.push(`author = ANY($${paramIndex}::text[])`);
      parameters.push(criteria.creators);
      paramIndex++;
    }

    if (criteria.factTypes && criteria.factTypes.length > 0) {
      whereClauses.push(`rel_type_uid = ANY($${paramIndex}::text[])`);
      parameters.push(criteria.factTypes);
      paramIndex++;
    }

    const whereClause =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const query = `
      SELECT
        fact_uid,
        lh_object_uid,
        lh_object_name,
        rel_type_uid,
        rel_type_name,
        rh_object_uid,
        rh_object_name,
        created_at,
        author as created_by,
        collection_name
      FROM facts
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${paramIndex}
    `;

    parameters.push(criteria.maxRecords || 10000);

    return { query, parameters };
  }

  /**
   * Answers the name of a thing that is being related, as the caller sees it.
   * @throws for an internal caller, if the thing has no definition
   */
  private async relatedName(
    uid: Uid,
    what: string,
    scope: DeleteScope | null,
  ): Promise<string> {
    if (scope !== null) {
      const names = await this.gellishBaseService.getNames(
        uid,
        scope.visibleCollections,
      );
      return names[0] || (universalNameOf(uid) ?? "");
    }
    const [definition] =
      await this.gellishBaseService._getDefinitiveFactsInternal(uid);
    if (!definition)
      throw new Error(`${what} ${uid} not found or not grounded`);
    return definition.lh_object_name || "";
  }

  /**
   * Relates two defined things, and answers the fact; an existing fact the
   * caller can see is answered instead of written again. A null `scope` is for
   * internal callers.
   * @throws if the caller may not write it or can't see what it names; for an
   * internal caller, if either thing or the relation has no definition
   */
  async relateByTriple(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    rh_object_uid: Uid,
    additionalFields: Partial<Fact> | undefined,
    scope: DeleteScope | null,
  ): Promise<Fact> {
    await this.assertCreatesAllowed(
      [
        {
          ...additionalFields,
          lh_object_uid,
          rel_type_uid,
          rh_object_uid,
        },
      ],
      scope,
      { newIn: [] },
    );

    const existingFactQuery = `
      SELECT *
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
        AND rh_object_uid = $3
        AND ($4::text[] IS NULL
          OR collection_uid = ANY($4)
          OR collection_uid IS NULL)
      LIMIT 1
    `;

    const existingFact = await this.graphService.execQuery<Fact>(
      existingFactQuery,
      [
        lh_object_uid,
        rel_type_uid,
        rh_object_uid,
        scope ? scope.visibleCollections : null,
      ],
    );

    if (existingFact && existingFact.length > 0) {
      return this.normalizeFactResult(existingFact[0]);
    }

    const lh_object_name = await this.relatedName(
      lh_object_uid,
      "Left-hand entity",
      scope,
    );
    const rh_object_name = await this.relatedName(
      rh_object_uid,
      "Right-hand entity",
      scope,
    );
    const rel_type_name = await this.relatedName(
      rel_type_uid,
      "Relation type",
      scope,
    );

    const [fact_uid] = await this.uidService.reserveFactUID(1);

    const finalFact = {
      fact_uid,
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      lh_object_name,
      rh_object_name,
      rel_type_name,
      partial_definition: "",
      full_definition: "",
      collection_uid: null,
      collection_name: "",
      language_uid: null,
      language: "",
      approval_status: "accepted",
      author: null,
      reference: null,
      sequence: null,
      lh_context_uid: null,
      lh_context_name: "",
      lh_role_uid: null,
      lh_role_name: "",
      lh_cardinalities: "",
      rh_role_uid: null,
      rh_role_name: "",
      rh_cardinalities: "",
      uom_uid: null,
      uom_name: "",
      remarks: "",
      successor_uid: null,
      effective_from: null,
      latest_update: "",
      validity_context_uid: null,
      validity_context_name: "",
      intention: "",
      creator_uid: null as Uid | null,
      author_uid: null as Uid | null,
      ...additionalFields,
    };

    finalFact.collection_name = await this.collectionNameOf(
      finalFact.collection_uid,
      scope,
    );
    Object.assign(finalFact, this.languageOf(finalFact));

    const writtenAt = new Date().toISOString();
    finalFact.effective_from = startOfValidity(finalFact, writtenAt);
    finalFact.latest_update =
      statedTimestamp(finalFact.latest_update) ?? writtenAt;

    await this.factNames.complete(
      [finalFact],
      scope?.visibleCollections ?? null,
    );
    await this.refuseDuplicates([finalFact], scope?.visibleCollections ?? null);

    const params = [
      finalFact.fact_uid,
      finalFact.lh_object_uid,
      finalFact.rh_object_uid,
      finalFact.rel_type_uid,
      finalFact.lh_object_name,
      finalFact.rh_object_name,
      finalFact.rel_type_name,
      finalFact.partial_definition,
      finalFact.full_definition,
      finalFact.collection_uid,
      finalFact.collection_name,
      finalFact.language_uid,
      finalFact.language,
      finalFact.approval_status,
      finalFact.author,
      finalFact.reference,
      finalFact.sequence,
      finalFact.lh_context_uid,
      finalFact.lh_context_name,
      finalFact.lh_role_uid,
      finalFact.lh_role_name,
      finalFact.lh_cardinalities,
      finalFact.rh_role_uid,
      finalFact.rh_role_name,
      finalFact.rh_cardinalities,
      finalFact.uom_uid,
      finalFact.uom_name,
      finalFact.remarks,
      finalFact.successor_uid,
      finalFact.effective_from,
      finalFact.latest_update,
      finalFact.validity_context_uid,
      finalFact.validity_context_name,
      finalFact.intention,
      finalFact.creator_uid ?? null,
      finalFact.author_uid ?? null,
    ];

    const result = await this.graphService.execWriteQuery<StoredFactRow>(
      createFact,
      params,
    );

    if (!result || result.length === 0) {
      throw new Error("Failed to create relationship fact");
    }

    const newFact = result[0];
    await this.cacheService.reconcile(taxonomyLhUids([newFact]));
    this.thingChanges?.factsCreated([newFact]);

    return this.normalizeFactResult(newFact);
  }

  /**
   * Deletes the fact that relates two things this way. When several visible
   * facts match, deletes none and answers them as `matches`.
   */
  async unrelateByTriple(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    rh_object_uid: Uid,
    scope: DeleteScope | null,
  ): Promise<{
    success: boolean;
    fact_uid?: Uid;
    message: string;
    matches?: Array<{
      fact_uid: Uid;
      lh_object_name: string;
      rel_type_name: string;
      rh_object_name: string;
    }>;
  }> {
    const query = `
      SELECT fact_uid, lh_object_name, rel_type_name, rh_object_name
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
        AND rh_object_uid = $3
        AND ($4::text[] IS NULL
             OR collection_uid = ANY($4)
             OR collection_uid IS NULL)
      ORDER BY ${byFactUid()}
    `;

    const result = await this.graphService.execQuery<
      Pick<
        Fact,
        "fact_uid" | "lh_object_name" | "rel_type_name" | "rh_object_name"
      >
    >(query, [
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      scope === null ? null : scope.visibleCollections,
    ]);

    const notFound = {
      success: false,
      message: `No fact found with triple (${lh_object_uid}, ${rel_type_uid}, ${rh_object_uid})`,
    };

    if (!result || result.length === 0) {
      return notFound;
    }

    if (result.length > 1) {
      const matches = result.map((row: any) => ({
        fact_uid: row.fact_uid,
        lh_object_name: row.lh_object_name ?? "",
        rel_type_name: row.rel_type_name ?? "",
        rh_object_name: row.rh_object_name ?? "",
      }));
      return {
        success: false,
        message:
          `${matches.length} facts match (${lh_object_uid}, ${rel_type_uid}, ${rh_object_uid}); ` +
          `delete the one you mean by its fact UID: ` +
          matches
            .map(
              (m) =>
                `${m.fact_uid} (${m.lh_object_name} ${m.rel_type_name} ${m.rh_object_name})`,
            )
            .join(", "),
        matches,
      };
    }

    const fact_uid = result[0].fact_uid;

    const deleted = await this.deleteFact(fact_uid, scope);
    if (!deleted) {
      return notFound;
    }

    return {
      success: true,
      fact_uid,
      message: `Successfully deleted fact ${fact_uid}`,
    };
  }
}

/**
 * Answers the triple an update would leave, or null when it doesn't change the
 * triple.
 */
function movedTriple(
  storedFact: Record<string, unknown>,
  set: Record<string, unknown>,
): AddedTriple | null {
  const columns = ["lh_object_uid", "rel_type_uid", "rh_object_uid"] as const;
  const changed = columns.some(
    (column) => column in set && set[column] !== storedFact[column],
  );
  if (!changed) return null;
  const value = (column: (typeof columns)[number]) =>
    (column in set ? set[column] : storedFact[column]) as Uid;
  return {
    lh_object_uid: value("lh_object_uid"),
    rel_type_uid: value("rel_type_uid"),
    rh_object_uid: value("rh_object_uid"),
  };
}
