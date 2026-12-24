import { Injectable, Inject, Optional } from "@nestjs/common";

import { UIDService } from "../uid/uid.service";
import { FactService } from "../fact/fact.service";
import { GraphServicePg } from "../graph/graph.service.pg";

import { parsePullSpec } from "./pull.parse";
import { DeleteScope } from "@relica/websocket-contracts";
import { isStoredUid, isTempUid, isUid, tempUid, Uid } from "@relica/types";

import {
  FactRow,
  ParsedField,
  ParsedNode,
  PullEntity,
  PullNode,
  PullResult,
  PullScalar,
  PullSpec,
  ScalarPrimitive,
  SpecType,
} from "./pull.types";

interface PushOptions {
  useUidService?: boolean;
  placeholderStart?: number;
  placeholderEnd?: number;
  rootUid?: Uid;
}

export interface PushFactDraft extends Partial<FactRow> {
  fact_uid: Uid;
}

export interface PushResult {
  object: PullResult;
  facts: PushFactDraft[];
}

@Injectable()
export class PushService {
  constructor(
    private readonly uidService: UIDService,
    @Optional() @Inject(FactService) private readonly factService?: FactService,
    @Optional()
    @Inject(GraphServicePg)
    private readonly graphService?: GraphServicePg,
  ) {}

  /** Answers the drafts with every temporary UID replaced by a new real one. */
  async resolveTempUids(drafts: PushFactDraft[]): Promise<PushFactDraft[]> {
    const tempUids = new Set<Uid>();

    for (const draft of drafts) {
      if (isTempUid(draft.fact_uid)) {
        tempUids.add(draft.fact_uid);
      }
      if (isTempUid(draft.lh_object_uid)) {
        tempUids.add(draft.lh_object_uid);
      }
      if (isTempUid(draft.rh_object_uid)) {
        tempUids.add(draft.rh_object_uid);
      }
    }

    if (tempUids.size === 0) {
      return drafts;
    }

    const uidMap = new Map<Uid, Uid>();
    const tempUidList = Array.from(tempUids);
    const realUids = await this.uidService.reserveEntityUID(tempUidList.length);
    tempUidList.forEach((tempUid, i) => {
      uidMap.set(tempUid, realUids[i]);
    });

    return drafts.map((draft) => ({
      ...draft,
      fact_uid: uidMap.get(draft.fact_uid) || draft.fact_uid,
      lh_object_uid: uidMap.get(draft.lh_object_uid) || draft.lh_object_uid,
      rh_object_uid: uidMap.get(draft.rh_object_uid) || draft.rh_object_uid,
    }));
  }

  /**
   * Writes the drafts, new facts and changed ones, and answers which were
   * created, updated or failed. Drafts must carry real UIDs.
   * @throws before writing anything if the caller may not make one of the
   * changes, or if together they would cut anything off from "anything"
   * (730000)
   */
  async persist(
    draftsWithFlags: Array<PushFactDraft & { isNew: boolean }>,
    scope: DeleteScope | null,
    introduced: readonly Uid[] = [],
  ): Promise<{
    created: any[];
    updated: any[];
    failed: Array<{ fact: PushFactDraft; error: string }>;
  }> {
    if (!this.factService) {
      throw new Error("FactService not available - cannot persist drafts");
    }

    for (const { isNew, ...draft } of draftsWithFlags) {
      if (isTempUid(draft.fact_uid)) {
        throw new Error(
          `Cannot persist temp fact_uid ${draft.fact_uid}. Call resolveTempUids() first.`,
        );
      }
      if (isTempUid(draft.lh_object_uid)) {
        throw new Error(
          `Cannot persist temp lh_object_uid ${draft.lh_object_uid}. Call resolveTempUids() first.`,
        );
      }
      if (isTempUid(draft.rh_object_uid)) {
        throw new Error(
          `Cannot persist temp rh_object_uid ${draft.rh_object_uid}. Call resolveTempUids() first.`,
        );
      }
    }

    const creating = draftsWithFlags.filter((draft) => draft.isNew);
    await this.factService.assertCreatesAllowed(creating, scope, {
      introduced,
    });
    const updates = draftsWithFlags
      .filter((draft) => !draft.isNew)
      .map(({ isNew, ...draft }) => draft);
    await this.factService.assertUpdatesAllowed(
      updates,
      scope,
      introduced,
      creating,
    );
    const change = await this.factService.assertUpdatesKeepGrounded(
      updates,
      scope,
      draftsWithFlags
        .filter(
          (draft) =>
            draft.isNew &&
            draft.lh_object_uid != null &&
            draft.rel_type_uid != null &&
            draft.rh_object_uid != null,
        )
        .map((draft) => ({
          lh_object_uid: draft.lh_object_uid,
          rel_type_uid: draft.rel_type_uid,
          rh_object_uid: draft.rh_object_uid,
        })),
    );

    const created: any[] = [];
    const updated: any[] = [];
    const failed: Array<{ fact: PushFactDraft; error: string }> = [];

    for (const { isNew, ...draft } of draftsWithFlags) {
      try {
        if (isNew) {
          const result = await this.factService.submitBinaryFact(
            draft as FactRow,
            scope,
            introduced,
          );
          created.push(result);
        } else {
          const { fact_uid, ...updates } = draft;
          const result = await this.factService.upsertFact(
            fact_uid,
            updates,
            scope,
            change,
            introduced,
          );
          updated.push(result);
        }
      } catch (error) {
        failed.push({
          fact: draft,
          error: error.message || "Operation failed",
        });
      }
    }

    return { created, updated, failed };
  }

  /** Answers a thing's name in the caller's collections, or undefined. */
  private async fetchEntityName(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<string | undefined> {
    if (!this.graphService || !isStoredUid(uid)) {
      return undefined;
    }

    try {
      return await this.graphService.findNameOf(uid, visibleCollections);
    } catch (error) {
      console.warn(`Failed to fetch name for entity ${uid}:`, error);
      return undefined;
    }
  }

  /**
   * Answers the names these things have in the caller's collections, by UID; a
   * thing without one is left out.
   */
  private async batchResolveEntityNames(
    uids: Uid[],
    visibleCollections: Uid[],
  ): Promise<Map<Uid, string>> {
    const nameMap = new Map<Uid, string>();
    for (const uid of new Set(uids)) {
      const name = await this.fetchEntityName(uid, visibleCollections);
      if (name) {
        nameMap.set(uid, name);
      }
    }
    return nameMap;
  }

  /**
   * Answers the drafts ready to persist: real UIDs, each marked as a new fact
   * or a change of a stored one. `introduced` lists the UIDs just given to new
   * things.
   */
  async prepareDraftsForPersist(drafts: PushFactDraft[]): Promise<{
    drafts: Array<PushFactDraft & { isNew: boolean }>;
    introduced: Uid[];
  }> {
    const draftsWithFlags = drafts.map((draft) => ({
      ...draft,
      isNew: isTempUid(draft.fact_uid),
    }));

    const tempUids = new Set<Uid>();

    for (const draft of draftsWithFlags) {
      if (isTempUid(draft.fact_uid)) {
        tempUids.add(draft.fact_uid);
      }
      if (isTempUid(draft.lh_object_uid)) {
        tempUids.add(draft.lh_object_uid);
      }
      if (isTempUid(draft.rh_object_uid)) {
        tempUids.add(draft.rh_object_uid);
      }
    }

    if (tempUids.size === 0) {
      return { drafts: draftsWithFlags, introduced: [] };
    }

    const uidMap = new Map<Uid, Uid>();
    const tempUidList = Array.from(tempUids);
    const realUids = await this.uidService.reserveEntityUID(tempUidList.length);
    tempUidList.forEach((tempUid, i) => {
      uidMap.set(tempUid, realUids[i]);
    });

    draftsWithFlags.forEach((draft) => {
      draft.fact_uid = uidMap.get(draft.fact_uid) || draft.fact_uid;
      draft.lh_object_uid =
        uidMap.get(draft.lh_object_uid) || draft.lh_object_uid;
      draft.rh_object_uid =
        uidMap.get(draft.rh_object_uid) || draft.rh_object_uid;
    });

    return { drafts: draftsWithFlags, introduced: realUids };
  }

  /**
   * Answers the facts an edited object would mean, as drafts, and the object
   * with their UIDs. Writes nothing. Stored facts and names come only from
   * global facts and the caller's collections: one the caller can't see is
   * answered like one that doesn't exist.
   * @throws if the spec recurses or goes against a relation, or if the root is
   * a stored thing with no classification the caller can see
   */
  async scaffold(
    spec: PullSpec,
    payload: Record<string, any>,
    visibleCollections: Uid[],
    options: PushOptions = {},
  ): Promise<PushResult> {
    console.log("PushService: Starting scaffold process...");
    console.log("Spec:", JSON.stringify(spec, null, 2));
    console.log("Payload:", JSON.stringify(payload, null, 2));
    console.log("Options:", JSON.stringify(options, null, 2));

    const parsed = parsePullSpec(spec);
    if (parsed.recursive) {
      throw new Error(
        "_recurse is for pull only: a push writes the tree it is given.",
      );
    }

    const input = payload ?? {};
    const allocator = this.createAllocator(options);
    const facts: PushFactDraft[] = [];
    const factRefs = new Map<string, Uid>();
    const scalarCache = new Map<string, PushFactDraft>();
    const entityNames = new Map<Uid, string>();
    const factMetadata = await this.loadFactMetadata(input, visibleCollections);

    this.reserveProvidedPlaceholders(input, allocator);

    const rootUid =
      options.rootUid ?? payloadUid(input._uid, "The root's _uid");
    if (!isUid(rootUid)) {
      throw new Error(
        "Root object must include a `_uid` (a UID, as text) or be provided via options.",
      );
    }

    if (isPlaceholder(rootUid)) {
      allocator.reserve(rootUid);
    }

    const isRootNew = isTempUid(rootUid);

    const rootFactUid = payloadUid(input._factUid, "The root's _factUid");

    const rootType = parsed.rootType;
    let rootClassificationDraft: PushFactDraft | undefined;
    if (rootType && isRootNew) {
      const [relationUid, typeUid] = rootType;
      const classificationFactUid = allocator.next();

      const typeName = await this.fetchEntityName(typeUid, visibleCollections);

      const classificationDraft: PushFactDraft = {
        fact_uid: classificationFactUid,
        lh_object_uid: rootUid,
        rel_type_uid: relationUid,
        rh_object_uid: typeUid,
      };

      if (typeName) {
        classificationDraft.rh_object_name = typeName;
      }

      facts.push(classificationDraft);
      rootClassificationDraft = classificationDraft;
    }

    const result: PullResult = { _uid: rootUid };
    if (rootFactUid !== undefined) {
      result._factUid = rootFactUid;
      factRefs.set(composePathKey([]), rootFactUid);
    }

    for (const field of parsed.root.fields) {
      const value = (input as any)[field.key];
      if (value === undefined || value === null) {
        continue;
      }

      result[field.key] = await this.processRootField({
        field,
        value,
        rootUid,
        rootFactUid,
        pathSegments: [field.key],
        factRefs,
        facts,
        entityNames,
        classificationDraft: rootClassificationDraft,
        factMetadata,
        visibleCollections,
      });
    }

    for (const node of parsed.root.children) {
      const value = (input as any)[node.key];
      if (value === undefined || value === null) {
        continue;
      }

      result[node.key] = await this.processNode({
        node,
        value,
        parentUid: rootUid,
        pathSegments: [node.key],
        factRefs,
        facts,
        allocator,
        scalarCache,
        entityNames,
        factMetadata,
        visibleCollections,
      });
    }

    const uidsToResolve = new Set<Uid>();
    for (const fact of facts) {
      if (isStoredUid(fact.lh_object_uid)) {
        const cachedName = entityNames.get(fact.lh_object_uid);
        if (!fact.lh_object_name && (!cachedName || cachedName === "")) {
          uidsToResolve.add(fact.lh_object_uid);
        }
      }
      if (isStoredUid(fact.rh_object_uid)) {
        const cachedName = entityNames.get(fact.rh_object_uid);
        if (!fact.rh_object_name && (!cachedName || cachedName === "")) {
          uidsToResolve.add(fact.rh_object_uid);
        }
      }
    }

    if (uidsToResolve.size > 0) {
      const resolvedNames = await this.batchResolveEntityNames(
        Array.from(uidsToResolve),
        visibleCollections,
      );

      for (const [uid, name] of resolvedNames.entries()) {
        entityNames.set(uid, name);
      }

      for (const fact of facts) {
        if (isStoredUid(fact.lh_object_uid) && !fact.lh_object_name) {
          const name = entityNames.get(fact.lh_object_uid);
          if (name) {
            fact.lh_object_name = name;
          }
        }
        if (isStoredUid(fact.rh_object_uid) && !fact.rh_object_name) {
          const name = entityNames.get(fact.rh_object_uid);
          if (name) {
            fact.rh_object_name = name;
          }
        }
      }
    }

    const relTypeUidsToResolve = new Set<Uid>();
    for (const fact of facts) {
      if (isStoredUid(fact.rel_type_uid) && !fact.rel_type_name) {
        relTypeUidsToResolve.add(fact.rel_type_uid);
      }
    }

    if (relTypeUidsToResolve.size > 0) {
      const resolvedRelTypeNames = await this.batchResolveEntityNames(
        Array.from(relTypeUidsToResolve),
        visibleCollections,
      );

      for (const fact of facts) {
        if (isStoredUid(fact.rel_type_uid) && !fact.rel_type_name) {
          const name = resolvedRelTypeNames.get(fact.rel_type_uid);
          if (name) {
            fact.rel_type_name = name;
          }
        }
      }
    }

    const collapsedFacts = this.collapseDrafts(facts);

    return {
      object: result,
      facts: collapsedFacts,
    };
  }

  /** Answers the stored facts the payload names that the caller can see, by UID. */
  private async loadFactMetadata(
    input: Record<string, any>,
    visibleCollections: Uid[],
  ): Promise<Map<Uid, FactRow>> {
    const metadataMap = new Map<Uid, FactRow>();

    if (!this.graphService) {
      return metadataMap;
    }

    const factIds = Array.from(this.collectFactUids(input));
    if (factIds.length === 0) {
      return metadataMap;
    }

    try {
      const rows = (await this.graphService.execQuery(
        `SELECT
          fact_uid,
          lh_object_uid,
          lh_object_name,
          rel_type_uid,
          rel_type_name,
          rh_object_uid,
          rh_object_name,
          rh_role_uid,
          rh_role_name,
          uom_uid,
          uom_name,
          partial_definition,
          full_definition,
          collection_uid,
          collection_name,
          language_uid,
          language
        FROM facts
        WHERE fact_uid = ANY($1::text[])
          AND (collection_uid = ANY($2::text[]) OR collection_uid IS NULL)`,
        [factIds, visibleCollections],
      )) as FactRow[];

      for (const row of rows ?? []) {
        metadataMap.set(row.fact_uid, row);
      }
    } catch (error) {
      console.warn(
        "PushService: Failed to load fact metadata for scaffold",
        error,
      );
    }

    return metadataMap;
  }

  private collectFactUids(
    value: any,
    accumulator: Set<Uid> = new Set(),
  ): Set<Uid> {
    if (value === null || value === undefined) {
      return accumulator;
    }

    if (typeof value === "number") {
      return accumulator;
    }

    if (Array.isArray(value)) {
      value.forEach((entry) => this.collectFactUids(entry, accumulator));
      return accumulator;
    }

    if (typeof value === "object") {
      const factUid = (value as { _factUid?: unknown })._factUid;
      if (isUid(factUid)) {
        accumulator.add(factUid);
      }

      Object.values(value).forEach((entry) =>
        this.collectFactUids(entry, accumulator),
      );
      return accumulator;
    }

    return accumulator;
  }

  private applyFactMetadata(
    factUid: Uid,
    draft: PushFactDraft,
    factMetadata: Map<Uid, FactRow>,
  ): void {
    if (!factMetadata.size) {
      return;
    }

    const metadata = factMetadata.get(factUid);
    if (!metadata) {
      return;
    }

    const columns: Array<keyof FactRow> = [
      "rel_type_uid",
      "rel_type_name",
      "rh_object_uid",
      "rh_object_name",
      "rh_role_uid",
      "rh_role_name",
      "lh_object_name",
      "uom_uid",
      "uom_name",
      "partial_definition",
      "full_definition",
      "collection_uid",
      "collection_name",
      "language_uid",
      "language",
    ];

    for (const column of columns) {
      if (draft[column] === undefined && metadata[column] !== undefined) {
        (draft as any)[column] = metadata[column];
      }
    }
  }

  /**
   * Answers the draft that sets a field on the root thing's own classification
   * fact.
   */
  private async processRootField(
    params: ProcessRootFieldParams,
  ): Promise<PullScalar> {
    const {
      field,
      value,
      rootUid,
      rootFactUid,
      pathSegments,
      factRefs,
      facts,
      classificationDraft,
      entityNames,
      factMetadata,
      visibleCollections,
    } = params;

    const normalized = normalizeScalarInput(value);

    let draft: PushFactDraft;
    let factUid: Uid;

    if (classificationDraft) {
      draft = classificationDraft;
      factUid = classificationDraft.fact_uid;
      draft.lh_object_uid = rootUid;
    } else {
      const isRootNew = isTempUid(rootUid);

      if (isRootNew) {
        throw new Error(
          `Cannot process root field '${field.column}' for new entity ${rootUid} - no classification draft provided. ` +
            `This indicates a bug in the scaffold logic.`,
        );
      }

      let classificationFact: { fact_uid: Uid; rh_object_uid: Uid } | undefined;

      if (this.graphService) {
        classificationFact = await this.graphService.findClassificationFact(
          rootUid,
          visibleCollections,
        );

        if (!classificationFact) {
          throw new Error(
            `Cannot update root field '${field.column}' - no classification fact found for entity ${rootUid}. ` +
              `Entity may not exist or has not been classified.`,
          );
        }
      }

      const providedFactUid = rootFactUid || normalized.factUid;

      if (classificationFact) {
        factUid = providedFactUid || classificationFact.fact_uid;
        draft = {
          fact_uid: factUid,
          lh_object_uid: rootUid,
          rel_type_uid: "1225",
          rh_object_uid: classificationFact.rh_object_uid,
        };
      } else {
        if (!providedFactUid) {
          throw new Error(
            `Root field '${field.column}' for existing entity ${rootUid} requires either a graphService for auto-detection or an explicit _factUid.`,
          );
        }
        factUid = providedFactUid;
        draft = {
          fact_uid: factUid,
          lh_object_uid: rootUid,
        };
      }

      facts.push(draft);
    }

    assignColumn(draft, field.column, normalized.value);

    this.applyFactMetadata(factUid, draft, factMetadata);

    if (
      field.column === "lh_object_name" ||
      field.column === "rh_object_name"
    ) {
      entityNames.set(rootUid, coerceScalarToString(normalized.value));
    }

    if (
      classificationDraft &&
      classificationDraft.lh_object_name === undefined &&
      (field.column === "lh_object_name" || field.column === "rh_object_name")
    ) {
      classificationDraft.lh_object_name = coerceScalarToString(
        normalized.value,
      );
    }

    factRefs.set(composePathKey(pathSegments), factUid);

    return {
      _factUid: factUid,
      value: normalized.value,
    };
  }

  /** Answers the drafts with those of the same fact merged into one. */
  private collapseDrafts(drafts: PushFactDraft[]): PushFactDraft[] {
    const factMap = new Map<Uid, PushFactDraft>();

    for (const draft of drafts) {
      const existing = factMap.get(draft.fact_uid);
      if (existing) {
        Object.keys(draft).forEach((key) => {
          if (key !== "fact_uid" && draft[key] !== undefined) {
            if (existing[key] !== undefined && existing[key] !== draft[key]) {
              console.warn(
                `Conflicting values for field ${key} in fact ${draft.fact_uid}: ${existing[key]} vs ${draft[key]}`,
              );
            }
            existing[key] = draft[key];
          }
        });
      } else {
        factMap.set(draft.fact_uid, { ...draft });
      }
    }

    return Array.from(factMap.values());
  }

  private async processNode(params: ProcessNodeParams): Promise<PullNode> {
    const { node, value } = params;

    if (node.reverse) {
      throw new Error(
        `PushService scaffold does not yet support _reverse traversals (node '${node.key}').`,
      );
    }

    if (node.array) {
      const entries = Array.isArray(value) ? value : [];
      return await Promise.all(
        entries.map(async (entry, index) =>
          node.scalar
            ? await this.processScalarNode({
                ...params,
                value: entry,
                arrayIndex: index,
              })
            : await this.processEntityNode({
                ...params,
                value: entry,
                arrayIndex: index,
              }),
        ),
      );
    }

    if (node.scalar) {
      return await this.processScalarNode(params as ScalarNodeParams);
    }

    return await this.processEntityNode(params as EntityNodeParams);
  }

  private async processEntityNode(
    params: EntityNodeParams,
  ): Promise<PullEntity> {
    const {
      node,
      value,
      parentUid,
      pathSegments,
      factRefs,
      facts,
      allocator,
      scalarCache,
      arrayIndex,
      entityNames,
      factMetadata,
      visibleCollections,
    } = params;

    if (node.via === undefined) {
      throw new Error(`Node '${node.key}' is missing _via definition.`);
    }

    const source = isRecord(value) ? value : {};
    const entry: PullEntity = { ...source };

    const childUid =
      payloadUid(source._uid, `Node '${node.key}': _uid`) ?? allocator.next();
    if (isPlaceholder(childUid)) {
      allocator.reserve(childUid);
    }
    const isNewEntity = isTempUid(childUid);
    const entrySegments =
      typeof arrayIndex === "number"
        ? adjustSegmentsForArray(pathSegments, childUid, arrayIndex)
        : [...pathSegments];

    const providedFactUid = payloadUid(
      source._factUid,
      `Node '${node.key}': _factUid`,
    );
    const { factUid } = await resolveFactUid({
      providedFactUid,
      factRefs,
      pathSegments: entrySegments,
      allocator,
      lh_object_uid: parentUid,
      rel_type_uid: node.via,
      rh_object_uid: childUid,
      graphService: this.graphService,
      visibleCollections,
    });

    entry._uid = childUid;
    entry._factUid = factUid;

    factRefs.set(composePathKey(entrySegments), factUid);

    const draft: PushFactDraft = {
      fact_uid: factUid,
      lh_object_uid: parentUid,
      rel_type_uid: node.via,
      rh_object_uid: childUid,
    };

    const parentName = entityNames.get(parentUid);
    if (parentName && draft.lh_object_name === undefined) {
      draft.lh_object_name = parentName;
    }

    facts.push(draft);
    this.applyFactMetadata(factUid, draft, factMetadata);

    let classificationDraft: PushFactDraft | undefined;
    if (node.type && isNewEntity) {
      const [relationUid, typeUid] = node.type;
      const classificationFactUid = allocator.next();

      const typeName = await this.fetchEntityName(typeUid, visibleCollections);

      classificationDraft = {
        fact_uid: classificationFactUid,
        lh_object_uid: childUid,
        rel_type_uid: relationUid,
        rh_object_uid: typeUid,
      };

      if (typeName) {
        classificationDraft.rh_object_name = typeName;
      }

      facts.push(classificationDraft);
    }

    node.fields.forEach((field) => {
      const fieldValue = (source as any)[field.key];
      const scalar = this.applyField({
        field,
        value: fieldValue,
        draft,
        factUid,
        factRefs,
        pathSegments: [...entrySegments, field.key],
        entityNames,
        targetUid: childUid,
        classificationDraft,
      });
      entry[field.key] = scalar;
    });

    for (const child of node.children) {
      const childValue = (source as any)[child.key];
      if (childValue === undefined || childValue === null) {
        continue;
      }

      entry[child.key] = await this.processNode({
        node: child,
        value: childValue,
        parentUid: childUid,
        pathSegments: [...entrySegments, child.key],
        factRefs,
        facts,
        allocator,
        scalarCache,
        entityNames,
        factMetadata,
        visibleCollections,
      });
    }

    return entry;
  }

  private async processScalarNode(
    params: ScalarNodeParams,
  ): Promise<PullScalar> {
    const {
      node,
      value,
      parentUid,
      pathSegments,
      factRefs,
      facts,
      allocator,
      scalarCache,
      arrayIndex,
      entityNames,
      factMetadata,
      visibleCollections,
    } = params;

    if (node.via === undefined) {
      throw new Error(`Node '${node.key}' is missing _via definition.`);
    }

    const cacheKey = buildScalarCacheKey(pathSegments, node.via);
    const cachedDraft = scalarCache.get(cacheKey);

    const normalized = normalizeScalarInput(value);

    let factUid: Uid;
    let draft: PushFactDraft;

    let wasExisting = false;
    let classificationSpec: SpecType | undefined;
    let classificationTargetUid: Uid | undefined;

    const scalarValue = normalized.value;
    const scalarStringValue = coerceScalarToString(scalarValue);

    if (cachedDraft) {
      factUid = cachedDraft.fact_uid;
      draft = cachedDraft;
    } else {
      const scalarSegments =
        typeof arrayIndex === "number"
          ? adjustSegmentsForArray(pathSegments, undefined, arrayIndex)
          : [...pathSegments];

      let resolved: {
        factUid: Uid;
        wasExisting: boolean;
        rh_object_uid?: Uid;
      };

      if (
        !node.array &&
        node.fieldColumn &&
        this.graphService &&
        isStoredUid(parentUid)
      ) {
        const existingFact = await this.graphService.findFactByRelationship(
          parentUid,
          node.via,
          visibleCollections,
        );

        if (existingFact) {
          const factWithNewValue =
            await this.graphService.findFactByTripletAndField(
              parentUid,
              node.via,
              node.fieldColumn,
              scalarStringValue,
              visibleCollections,
            );

          const providedFactUid = normalized.factUid;
          factUid = providedFactUid || existingFact.fact_uid;
          wasExisting = true;

          if (
            factWithNewValue &&
            factWithNewValue.fact_uid === existingFact.fact_uid
          ) {
            draft = {
              fact_uid: factUid,
              lh_object_uid: parentUid,
              rel_type_uid: node.via,
              rh_object_uid: existingFact.rh_object_uid,
            };
            resolved = {
              factUid,
              wasExisting: true,
              rh_object_uid: existingFact.rh_object_uid,
            };
          } else {
            let newRhUid: Uid;

            if (node.type) {
              const [relationUid, typeUid] = node.type;
              const existingEntityUid =
                await this.graphService.findClassifiedEntityByName(
                  relationUid,
                  typeUid,
                  scalarStringValue,
                  visibleCollections,
                );

              if (existingEntityUid) {
                newRhUid = existingEntityUid;
              } else {
                newRhUid = allocator.next();
              }
            } else {
              newRhUid = allocator.next();
            }

            draft = {
              fact_uid: factUid,
              lh_object_uid: parentUid,
              rel_type_uid: node.via,
              rh_object_uid: newRhUid,
            };
            resolved = { factUid, wasExisting: true, rh_object_uid: newRhUid };
          }
        } else {
          resolved = await resolveFactUid({
            providedFactUid: normalized.factUid,
            factRefs,
            pathSegments: scalarSegments,
            allocator,
            lh_object_uid: parentUid,
            rel_type_uid: node.via,
            field_name: node.fieldColumn,
            field_value: scalarStringValue,
            graphService: this.graphService,
            visibleCollections,
          });
          factUid = resolved.factUid;
          wasExisting = resolved.wasExisting;

          draft = {
            fact_uid: factUid,
            lh_object_uid: parentUid,
            rel_type_uid: node.via,
          };

          if (resolved.rh_object_uid) {
            draft.rh_object_uid = resolved.rh_object_uid;
          } else if (!wasExisting) {
            draft.rh_object_uid = allocator.next();
          }
        }
      } else {
        resolved = await resolveFactUid({
          providedFactUid: normalized.factUid,
          factRefs,
          pathSegments: scalarSegments,
          allocator,
          lh_object_uid: parentUid,
          rel_type_uid: node.via,
          field_name: node.fieldColumn,
          field_value: scalarStringValue,
          graphService: this.graphService,
          visibleCollections,
        });
        factUid = resolved.factUid;
        wasExisting = resolved.wasExisting;

        draft = {
          fact_uid: factUid,
          lh_object_uid: parentUid,
          rel_type_uid: node.via,
        };

        if (resolved.rh_object_uid) {
          draft.rh_object_uid = resolved.rh_object_uid;
        } else if (!wasExisting) {
          draft.rh_object_uid = allocator.next();
        }
      }

      scalarCache.set(cacheKey, draft);
      facts.push(draft);
      const isNewEntity =
        draft.rh_object_uid !== undefined && isTempUid(draft.rh_object_uid);
      if (node.type && isNewEntity) {
        classificationSpec = node.type;
        classificationTargetUid = draft.rh_object_uid;
      }
    }

    if (draft.lh_object_name === undefined) {
      const parentName = entityNames.get(parentUid);
      if (parentName) {
        draft.lh_object_name = parentName;
      }
    }

    if (node.fieldColumn) {
      assignColumn(draft, node.fieldColumn, scalarValue);
    } else {
      draft.rh_object_name = coerceScalarToString(scalarValue);
    }

    if (
      draft.rh_object_uid !== undefined &&
      (node.fieldColumn === "rh_object_name" || !node.fieldColumn)
    ) {
      entityNames.set(draft.rh_object_uid, coerceScalarToString(scalarValue));
    }

    if (classificationSpec && classificationTargetUid !== undefined) {
      const [relationUid, typeUid] = classificationSpec;
      const lhName =
        draft.rh_object_name ??
        draft.lh_object_name ??
        coerceScalarToString(scalarValue);

      const classificationFactUid = await resolveFactUid({
        factRefs,
        pathSegments: [...pathSegments, "_classification"],
        allocator,
        lh_object_uid: classificationTargetUid,
        rel_type_uid: relationUid,
        rh_object_uid: typeUid,
        graphService: this.graphService,
        visibleCollections,
      });

      const classificationDraft: PushFactDraft = {
        fact_uid: classificationFactUid.factUid,
        lh_object_uid: classificationTargetUid,
        lh_object_name: lhName,
        rel_type_uid: relationUid,
        rh_object_uid: typeUid,
      };
      facts.push(classificationDraft);
      entityNames.set(classificationTargetUid, lhName);
    }

    this.applyFactMetadata(factUid, draft, factMetadata);

    const segmentsForPath =
      typeof arrayIndex === "number"
        ? adjustSegmentsForArray(pathSegments, draft.rh_object_uid, arrayIndex)
        : [...pathSegments];
    factRefs.set(composePathKey(segmentsForPath), factUid);

    return {
      _factUid: factUid,
      value: scalarValue,
    };
  }

  private applyField(params: ApplyFieldParams): PullScalar {
    const {
      field,
      value,
      draft,
      factUid,
      factRefs,
      pathSegments,
      classificationDraft,
      entityNames,
      targetUid,
    } = params;
    const normalized = normalizeScalarInput(value);

    const columnValue = normalized.value;
    assignColumn(draft, field.column, columnValue);

    if (
      field.column === "lh_object_name" ||
      field.column === "rh_object_name"
    ) {
      entityNames.set(targetUid, coerceScalarToString(columnValue));
    }

    if (
      classificationDraft &&
      classificationDraft.lh_object_name === undefined &&
      (field.column === "rh_object_name" || field.column === "lh_object_name")
    ) {
      classificationDraft.lh_object_name = coerceScalarToString(columnValue);
    }

    factRefs.set(composePathKey(pathSegments), factUid);

    return {
      _factUid: factUid,
      value: columnValue,
    };
  }

  private reserveProvidedPlaceholders(
    value: any,
    allocator: IdAllocator,
  ): void {
    if (!value || typeof value !== "object") {
      return;
    }

    if (Array.isArray(value)) {
      value.forEach((item) =>
        this.reserveProvidedPlaceholders(item, allocator),
      );
      return;
    }

    const record = value as Record<string, any>;

    if (isPlaceholder(record._uid)) {
      allocator.reserve(record._uid);
    }
    if (isPlaceholder(record._factUid)) {
      allocator.reserve(record._factUid);
    }

    Object.entries(record).forEach(([key, child]) => {
      if (key === "_type") {
        return;
      }
      this.reserveProvidedPlaceholders(child, allocator);
    });
  }

  private createAllocator(options: PushOptions): IdAllocator {
    if (options.useUidService) {
      return {
        next: () => {
          throw new Error(
            "Synchronous UID allocation via useUidService is deprecated. Use placeholder mode instead.",
          );
        },
        reserve: () => {},
      };
    }

    const start = options.placeholderStart ?? 1;
    const end = options.placeholderEnd ?? 99;
    return new PlaceholderAllocator(start, end);
  }
}

interface ProcessNodeBase {
  node: ParsedNode;
  value: any;
  parentUid: Uid;
  pathSegments: string[];
  factRefs: Map<string, Uid>;
  facts: PushFactDraft[];
  allocator: IdAllocator;
  scalarCache: Map<string, PushFactDraft>;
  arrayIndex?: number;
  entityNames: Map<Uid, string>;
  classificationDraft?: PushFactDraft;
  factMetadata: Map<Uid, FactRow>;
  visibleCollections: Uid[];
}

interface ProcessNodeParams extends ProcessNodeBase {}
interface EntityNodeParams extends ProcessNodeBase {}
interface ScalarNodeParams extends ProcessNodeBase {}

interface ProcessRootFieldParams {
  field: ParsedField;
  value: any;
  rootUid: Uid;
  rootFactUid?: Uid;
  pathSegments: string[];
  factRefs: Map<string, Uid>;
  facts: PushFactDraft[];
  entityNames: Map<Uid, string>;
  classificationDraft?: PushFactDraft;
  factMetadata: Map<Uid, FactRow>;
  visibleCollections: Uid[];
}

interface ApplyFieldParams {
  field: ParsedField;
  value: any;
  draft: PushFactDraft;
  factUid: Uid;
  factRefs: Map<string, Uid>;
  pathSegments: string[];
  entityNames: Map<Uid, string>;
  targetUid: Uid;
  classificationDraft?: PushFactDraft;
}

interface IdAllocator {
  next(): Uid;
  reserve(uid: Uid): void;
}

class PlaceholderAllocator implements IdAllocator {
  private current: number;
  private readonly used = new Set<Uid>();

  constructor(
    private readonly start: number,
    private readonly end: number,
  ) {
    this.current = this.start;
  }

  next(): Uid {
    let candidate = this.current;
    while (candidate <= this.end && this.used.has(tempUid(candidate))) {
      candidate += 1;
    }
    if (candidate > this.end) {
      throw new Error("Placeholder UID range exhausted.");
    }
    const uid = tempUid(candidate);
    this.used.add(uid);
    this.current = candidate + 1;
    return uid;
  }

  reserve(uid: Uid): void {
    const slot = this.slotOf(uid);
    if (slot === undefined) {
      return;
    }
    this.used.add(uid);
    if (slot >= this.current) {
      this.current = slot + 1;
    }
  }

  /** Answers which counter hands out this UID, if any. */
  private slotOf(uid: Uid): number | undefined {
    for (let n = this.start; n <= this.end; n += 1) {
      if (tempUid(n) === uid) {
        return n;
      }
    }
    return undefined;
  }
}

function isPlaceholder(uid: unknown): uid is Uid {
  return typeof uid === "string" && isTempUid(uid);
}

/**
 * Answers the UID a payload carries, or undefined when it carries none.
 * @throws if it is anything but a UID as text
 */
function payloadUid(value: unknown, what: string): Uid | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isUid(value)) {
    throw new Error(
      `${what} must be a UID as text ("730000"), not ${JSON.stringify(value)}.`,
    );
  }
  return value;
}

async function resolveFactUid(params: {
  providedFactUid?: Uid;
  factRefs: Map<string, Uid>;
  pathSegments: string[];
  allocator: IdAllocator;
  lh_object_uid?: Uid;
  rel_type_uid?: Uid;
  rh_object_uid?: Uid;
  field_name?: string;
  field_value?: string;
  graphService?: GraphServicePg;
  visibleCollections: Uid[];
}): Promise<{ factUid: Uid; wasExisting: boolean; rh_object_uid?: Uid }> {
  const {
    providedFactUid,
    factRefs,
    pathSegments,
    allocator,
    lh_object_uid,
    rel_type_uid,
    rh_object_uid,
    field_name,
    field_value,
    graphService,
    visibleCollections,
  } = params;

  if (providedFactUid !== undefined) {
    const isNew = isTempUid(providedFactUid);
    if (isNew) {
      allocator.reserve(providedFactUid);
    }
    return { factUid: providedFactUid, wasExisting: !isNew };
  }

  const key = composePathKey(pathSegments);
  const existing = factRefs.get(key);
  if (existing) {
    const isNew = isTempUid(existing);
    return { factUid: existing, wasExisting: !isNew };
  }

  if (
    graphService &&
    isStoredUid(lh_object_uid) &&
    isStoredUid(rel_type_uid) &&
    field_name &&
    field_value
  ) {
    const result = await graphService.findFactByTripletAndField(
      lh_object_uid,
      rel_type_uid,
      field_name,
      field_value,
      visibleCollections,
    );

    if (result) {
      factRefs.set(key, result.fact_uid);
      return {
        factUid: result.fact_uid,
        wasExisting: true,
        rh_object_uid: result.rh_object_uid,
      };
    }
  } else if (
    graphService &&
    isStoredUid(lh_object_uid) &&
    isStoredUid(rel_type_uid) &&
    isStoredUid(rh_object_uid)
  ) {
    const existingFactUid = await graphService.findFactByTriplet(
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      visibleCollections,
    );

    if (existingFactUid) {
      factRefs.set(key, existingFactUid);
      return { factUid: existingFactUid, wasExisting: true };
    }
  }

  const next = allocator.next();
  allocator.reserve(next);
  factRefs.set(key, next);
  return { factUid: next, wasExisting: false };
}

function composePathKey(pathSegments: string[]): string {
  if (!pathSegments.length) {
    return "";
  }
  return `.${pathSegments.join(".")}`;
}

function adjustSegmentsForArray(
  pathSegments: string[],
  uid: Uid | undefined,
  index: number,
): string[] {
  if (!pathSegments.length) {
    return [];
  }
  const updated = [...pathSegments];
  const last = updated[updated.length - 1];
  const marker = uid !== undefined ? `uid=${uid}` : `idx=${index}`;
  updated[updated.length - 1] = `${last}[${marker}]`;
  return updated;
}

function assignColumn(
  draft: PushFactDraft,
  column: string,
  value: ScalarPrimitive,
) {
  if (column === "rh_object_name") {
    draft.rh_object_name = coerceScalarToString(value);
    return;
  }
  (draft as any)[column] = value;
}

function normalizeScalarInput(value: any): {
  factUid?: Uid;
  value: ScalarPrimitive;
} {
  if (
    value &&
    typeof value === "object" &&
    ("_factUid" in value || "value" in value)
  ) {
    const scalar = value as PullScalar;
    return {
      factUid: payloadUid(scalar._factUid, "A value's _factUid"),
      value: coerceScalar(scalar.value),
    };
  }

  return {
    value: coerceScalar(value),
  };
}

function coerceScalar(value: any): ScalarPrimitive {
  if (value === null || value === undefined) {
    return null;
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return String(value);
}

function coerceScalarToString(value: ScalarPrimitive): string {
  if (value === null || value === undefined) {
    return "";
  }
  return typeof value === "string" ? value : String(value);
}

function buildScalarCacheKey(pathSegments: string[], relTypeUid: Uid): string {
  const parentSegments = pathSegments.slice(0, -1);
  const base = composePathKey(parentSegments);
  return `${base}::${relTypeUid}`;
}

function isRecord(value: any): value is Record<string, any> {
  return !!value && typeof value === "object";
}
