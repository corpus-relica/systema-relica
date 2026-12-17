import { Injectable, Inject, Optional } from "@nestjs/common";

import { UIDService } from "../uid/uid.service";
import { FactService } from "../fact/fact.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import { GellishBaseService } from "../gellish-base/gellish-base.service";

import { parsePullSpec } from "./pull.parse";
import { DeleteScope } from "@relica/websocket-contracts";
import { isStoredUid, isTempUid, isUid, tempUid, Uid } from "@relica/types";
import { assertCreateAccess } from "../fact/create-access";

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
  fact_uid: Uid; // Required
  // isNew can be derived from fact_uid (a temp UID "1"-"99" = new, any other = existing)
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
    @Optional()
    @Inject(GellishBaseService)
    private readonly gellishBaseService?: GellishBaseService,
  ) {}

  /**
   * Resolve temporary UIDs (1-99) to real UIDs
   * Must be called before persist() if drafts contain temp UIDs
   * @param drafts Array of fact drafts with potential temp UIDs
   * @returns Array of drafts with resolved UIDs
   */
  async resolveTempUids(drafts: PushFactDraft[]): Promise<PushFactDraft[]> {
    // Collect all temp UIDs (1-99 range)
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
      // No temp UIDs to resolve
      return drafts;
    }

    // Allocate real entity UIDs for each temp UID (one batch round trip)
    const uidMap = new Map<Uid, Uid>();
    const tempUidList = Array.from(tempUids);
    const realUids = await this.uidService.reserveEntityUID(tempUidList.length);
    tempUidList.forEach((tempUid, i) => {
      uidMap.set(tempUid, realUids[i]);
    });

    // Replace temp UIDs with real UIDs in all drafts
    return drafts.map((draft) => ({
      ...draft,
      fact_uid: uidMap.get(draft.fact_uid) || draft.fact_uid,
      lh_object_uid: uidMap.get(draft.lh_object_uid) || draft.lh_object_uid,
      rh_object_uid: uidMap.get(draft.rh_object_uid) || draft.rh_object_uid,
    }));
  }

  /**
   * Persist fact drafts using UPSERT operations
   * @param drafts Array of fact drafts from scaffold() - must have isNew flag attached before UID resolution
   * @returns Results with successful and failed operations
   */
  async persist(
    draftsWithFlags: Array<PushFactDraft & { isNew: boolean }>,
    scope: DeleteScope | null,
  ): Promise<{
    created: any[];
    updated: any[];
    failed: Array<{ fact: PushFactDraft; error: string }>;
  }> {
    if (!this.factService) {
      throw new Error("FactService not available - cannot persist drafts");
    }

    // Validate no temp UIDs (1-99) are being persisted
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

    // Every fact is checked before any is written, new ones as creates
    // (#1102) and existing ones as updates (#1051); a denial throws instead
    // of landing in `failed` next to partial writes.
    assertCreateAccess(
      draftsWithFlags.filter((draft) => draft.isNew),
      scope,
    );
    const updates = draftsWithFlags
      .filter((draft) => !draft.isNew)
      .map(({ isNew, ...draft }) => draft);
    await this.factService.assertUpdatesAllowed(updates, scope);
    // ...and judged together, the new facts beside the updates, so no
    // update cuts a thing off from the root (#1073).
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
          // New fact - use create
          const result = await this.factService.submitBinaryFact(
            draft as FactRow,
            scope,
          );
          created.push(result);
        } else {
          // Existing fact - use upsert (update-only)
          const { fact_uid, ...updates } = draft;
          const result = await this.factService.upsertFact(
            fact_uid,
            updates,
            scope,
            change,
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

  /**
   * Fetch entity name from database
   * @param uid Entity UID to lookup
   * @returns Entity name or undefined if not found
   */
  private async fetchEntityName(uid: Uid): Promise<string | undefined> {
    if (!this.graphService || !isStoredUid(uid)) {
      // Don't lookup placeholder UIDs or if no graph service
      return undefined;
    }

    try {
      const result = await this.graphService.execQuery<{
        uid: Uid;
        name: string;
      }>("entity", [uid]);
      if (result && result.length > 0 && result[0].name) {
        return result[0].name;
      }
    } catch (error) {
      // Log but don't fail - classification fact will work without name
      console.warn(`Failed to fetch name for entity ${uid}:`, error);
    }
    return undefined;
  }

  /**
   * Batch resolve entity names from database
   * @param uids Array of entity UIDs to lookup
   * @returns Map of UID to entity name
   */
  private async batchResolveEntityNames(
    uids: Uid[],
  ): Promise<Map<Uid, string>> {
    const nameMap = new Map<Uid, string>();

    if (!this.graphService || uids.length === 0) {
      return nameMap;
    }

    // Only existing things: a temp UID names nothing yet
    const existingUIDs = [...new Set(uids.filter((uid) => isStoredUid(uid)))];

    if (existingUIDs.length === 0) {
      return nameMap;
    }

    try {
      // Batch query all entity names at once
      for (const uid of existingUIDs) {
        const result = await this.graphService.execQuery<{
          uid: Uid;
          name: string;
        }>("entity", [uid]);
        if (result && result.length > 0 && result[0].name) {
          nameMap.set(uid, result[0].name);
        }
      }
    } catch (error) {
      console.warn(`Failed to batch resolve entity names:`, error);
    }

    return nameMap;
  }

  /**
   * Prepare drafts for persistence by capturing isNew state and resolving UIDs
   * @param drafts Array of fact drafts from scaffold()
   * @returns Array of drafts with isNew flag and resolved UIDs
   */
  async prepareDraftsForPersist(
    drafts: PushFactDraft[],
  ): Promise<Array<PushFactDraft & { isNew: boolean }>> {
    // Step 0: Snapshot new/existing state BEFORE mutating fact UIDs
    const draftsWithFlags = drafts.map((draft) => ({
      ...draft,
      isNew: isTempUid(draft.fact_uid),
    }));

    // Step 1: Collect all temp UIDs (1-99 range)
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
      // No temp UIDs to resolve
      return draftsWithFlags;
    }

    // Step 2: Allocate real entity UIDs for each temp UID
    // Note: Temp UIDs (1-99) consistently represent entities across all uses in input facts
    // See: docs/dev/uid-service-ambiguous-cases-analysis.md
    const uidMap = new Map<Uid, Uid>();
    const tempUidList = Array.from(tempUids);
    const realUids = await this.uidService.reserveEntityUID(tempUidList.length);
    tempUidList.forEach((tempUid, i) => {
      uidMap.set(tempUid, realUids[i]);
    });

    // Step 3: Replace temp UIDs with real UIDs (mutates draftsWithFlags in place)
    draftsWithFlags.forEach((draft) => {
      draft.fact_uid = uidMap.get(draft.fact_uid) || draft.fact_uid;
      draft.lh_object_uid =
        uidMap.get(draft.lh_object_uid) || draft.lh_object_uid;
      draft.rh_object_uid =
        uidMap.get(draft.rh_object_uid) || draft.rh_object_uid;
    });

    return draftsWithFlags;
  }

  async scaffold(
    spec: PullSpec,
    payload: Record<string, any>,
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
    const factMetadata = await this.loadFactMetadata(input);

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

    // Check if root entity is new
    const isRootNew = isTempUid(rootUid);

    // Extract root entity's _factUid if provided
    const rootFactUid = payloadUid(input._factUid, "The root's _factUid");

    // Handle root-level _type for classification (read by the parser, as text)
    const rootType = parsed.rootType;
    let rootClassificationDraft: PushFactDraft | undefined;
    if (rootType && isRootNew) {
      const [relationUid, typeUid] = rootType;
      const classificationFactUid = allocator.next();

      // Fetch the name of the type we're classifying as
      const typeName = await this.fetchEntityName(typeUid);

      const classificationDraft: PushFactDraft = {
        fact_uid: classificationFactUid,
        lh_object_uid: rootUid,
        rel_type_uid: relationUid,
        rh_object_uid: typeUid,
      };

      // Add type name if we found it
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

    // Process root fields (fields without _via)
    for (const field of parsed.root.fields) {
      const value = (input as any)[field.key];
      if (value === undefined || value === null) {
        continue;
      }

      result[field.key] = await this.processRootField({
        field,
        value,
        rootUid,
        rootFactUid, // Pass the root entity's _factUid
        pathSegments: [field.key],
        factRefs,
        facts,
        entityNames,
        classificationDraft: rootClassificationDraft,
        factMetadata,
      });
    }

    // Process child nodes (entities with _via)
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
      });
    }

    // Batch resolve entity names for all existing entities referenced in facts
    const uidsToResolve = new Set<Uid>();
    for (const fact of facts) {
      // Collect lh_object_uid if it's an existing entity and name not already set
      if (isStoredUid(fact.lh_object_uid)) {
        const cachedName = entityNames.get(fact.lh_object_uid);
        // Resolve if name is not set AND (not in cache OR cache has empty value)
        if (!fact.lh_object_name && (!cachedName || cachedName === "")) {
          uidsToResolve.add(fact.lh_object_uid);
        }
      }
      // Collect rh_object_uid if it's an existing entity and name not already set
      if (isStoredUid(fact.rh_object_uid)) {
        const cachedName = entityNames.get(fact.rh_object_uid);
        // Resolve if name is not set AND (not in cache OR cache has empty value)
        if (!fact.rh_object_name && (!cachedName || cachedName === "")) {
          uidsToResolve.add(fact.rh_object_uid);
        }
      }
    }

    // Batch lookup all entity names
    if (uidsToResolve.size > 0) {
      const resolvedNames = await this.batchResolveEntityNames(
        Array.from(uidsToResolve),
      );

      // Update entityNames cache with resolved names
      for (const [uid, name] of resolvedNames.entries()) {
        entityNames.set(uid, name);
      }

      // Update all facts with resolved names
      for (const fact of facts) {
        // Populate lh_object_name if not already set
        if (isStoredUid(fact.lh_object_uid) && !fact.lh_object_name) {
          const name = entityNames.get(fact.lh_object_uid);
          if (name) {
            fact.lh_object_name = name;
          }
        }
        // Populate rh_object_name if not already set
        if (isStoredUid(fact.rh_object_uid) && !fact.rh_object_name) {
          const name = entityNames.get(fact.rh_object_uid);
          if (name) {
            fact.rh_object_name = name;
          }
        }
      }
    }

    // Batch resolve rel_type_name for all facts with missing relation type names
    const relTypeUidsToResolve = new Set<Uid>();
    for (const fact of facts) {
      if (isStoredUid(fact.rel_type_uid) && !fact.rel_type_name) {
        relTypeUidsToResolve.add(fact.rel_type_uid);
      }
    }

    if (relTypeUidsToResolve.size > 0) {
      const resolvedRelTypeNames = await this.batchResolveEntityNames(
        Array.from(relTypeUidsToResolve),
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

    // Collapse drafts with same fact_uid
    const collapsedFacts = this.collapseDrafts(facts);

    return {
      object: result,
      facts: collapsedFacts,
    };
  }

  private async loadFactMetadata(
    input: Record<string, any>,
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
        WHERE fact_uid = ANY($1::text[])`,
        [factIds],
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
   * Process a root entity field (field without _via)
   * These fields come from facts where the root entity is the subject (lh_object)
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
    } = params;

    const normalized = normalizeScalarInput(value);

    let draft: PushFactDraft;
    let factUid: Uid;

    if (classificationDraft) {
      // Root is new - use the classification draft created earlier
      draft = classificationDraft;
      factUid = classificationDraft.fact_uid;
      draft.lh_object_uid = rootUid;
    } else {
      // Root is existing - need to find the classification fact
      // Root fields are metadata on the classification fact (e.g., lh_object_name on "entity is classified as type" fact)

      // Only look up classification fact for existing entities
      // New entities (temp UIDs "1"-"99") don't have classification facts yet
      const isRootNew = isTempUid(rootUid);

      if (isRootNew) {
        // This shouldn't happen - new entities should have classificationDraft
        throw new Error(
          `Cannot process root field '${field.column}' for new entity ${rootUid} - no classification draft provided. ` +
            `This indicates a bug in the scaffold logic.`,
        );
      }

      // Try to find the classification fact for the existing entity
      let classificationFact: { fact_uid: Uid; rh_object_uid: Uid } | undefined;

      if (this.graphService) {
        classificationFact =
          await this.graphService.findClassificationFact(rootUid);

        if (!classificationFact) {
          throw new Error(
            `Cannot update root field '${field.column}' - no classification fact found for entity ${rootUid}. ` +
              `Entity may not exist or has not been classified.`,
          );
        }
      }

      // Use the provided factUid if available, otherwise use the found classification fact
      const providedFactUid = rootFactUid || normalized.factUid;

      if (classificationFact) {
        // Full auto-detection with database lookup
        factUid = providedFactUid || classificationFact.fact_uid;
        draft = {
          fact_uid: factUid,
          lh_object_uid: rootUid,
          rel_type_uid: "1225",
          rh_object_uid: classificationFact.rh_object_uid,
        };
      } else {
        // Fallback for unit tests without database - require explicit factUid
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

  /**
   * Collapse fact drafts with the same fact_uid
   * Merges field assignments from multiple drafts into single draft
   */
  private collapseDrafts(drafts: PushFactDraft[]): PushFactDraft[] {
    const factMap = new Map<Uid, PushFactDraft>();

    for (const draft of drafts) {
      const existing = factMap.get(draft.fact_uid);
      if (existing) {
        // Merge fields from draft into existing
        Object.keys(draft).forEach((key) => {
          if (key !== "fact_uid" && draft[key] !== undefined) {
            if (existing[key] !== undefined && existing[key] !== draft[key]) {
              // Conflict detection - fields should match or be undefined
              console.warn(
                `Conflicting values for field ${key} in fact ${draft.fact_uid}: ${existing[key]} vs ${draft[key]}`,
              );
            }
            existing[key] = draft[key];
          }
        });
      } else {
        // First occurrence of this fact_uid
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

    // Always add the fact draft (new or existing)
    facts.push(draft);
    this.applyFactMetadata(factUid, draft, factMetadata);

    // Generate classification fact if _type is present and entity is new
    let classificationDraft: PushFactDraft | undefined;
    if (node.type && isNewEntity) {
      const [relationUid, typeUid] = node.type;
      const classificationFactUid = allocator.next();

      // Fetch the name of the type we're classifying as
      const typeName = await this.fetchEntityName(typeUid);

      classificationDraft = {
        fact_uid: classificationFactUid,
        lh_object_uid: childUid,
        rel_type_uid: relationUid,
        rh_object_uid: typeUid,
      };

      // Add type name if we found it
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

    // Extract scalar value for use in field lookup and assignment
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

      // For SINGULAR (non-array) relationships, we can look up by (lh, rel) only
      // since there can only be ONE fact. This handles value changes correctly.
      // For ARRAY relationships, we need field-based lookup to distinguish items.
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
        // Singular relationship - look up by (lh_object_uid, rel_type_uid) only
        const existingFact = await this.graphService.findFactByRelationship(
          parentUid,
          node.via,
        );

        if (existingFact) {
          // Found existing fact - check if value changed
          // Use field-based lookup to see if a fact with the NEW value already exists
          const factWithNewValue =
            await this.graphService.findFactByTripletAndField(
              parentUid,
              node.via,
              node.fieldColumn,
              scalarStringValue,
            );

          const providedFactUid = normalized.factUid;
          factUid = providedFactUid || existingFact.fact_uid;
          wasExisting = true;

          if (
            factWithNewValue &&
            factWithNewValue.fact_uid === existingFact.fact_uid
          ) {
            // Value hasn't changed - reuse existing rh_object_uid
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
            // Value changed - check if entity with new value already exists before allocating new UID
            let newRhUid: Uid;

            // Try to find existing entity if type specification is provided
            if (node.type && this.gellishBaseService) {
              const [relationUid, typeUid] = node.type;
              const existingEntityUid =
                await this.gellishBaseService.findEntityByClassificationAndName(
                  relationUid,
                  typeUid,
                  scalarStringValue,
                );

              if (existingEntityUid) {
                // Reuse existing classified entity
                newRhUid = existingEntityUid;
              } else {
                // No existing entity found - allocate new UID
                newRhUid = allocator.next();
              }
            } else {
              // No type specification or service unavailable - allocate new UID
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
          // No existing fact - CREATE new one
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
        // Array relationship OR no field directive - use field-based/triplet lookup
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
        });
        factUid = resolved.factUid;
        wasExisting = resolved.wasExisting;

        draft = {
          fact_uid: factUid,
          lh_object_uid: parentUid,
          rel_type_uid: node.via,
        };

        // If we found an existing fact via field lookup, use its rh_object_uid
        if (resolved.rh_object_uid) {
          draft.rh_object_uid = resolved.rh_object_uid;
        } else if (!wasExisting) {
          // New fact - allocate new rh_object_uid for the scalar entity
          draft.rh_object_uid = allocator.next();
        }
      }

      scalarCache.set(cacheKey, draft);
      // Always add the fact draft
      facts.push(draft);
      // Generate classification fact if the rh_object entity is new (placeholder UID)
      // regardless of whether the fact itself was existing or new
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

    // scalarValue already extracted above for field lookup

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

      // Check if classification fact already exists for this entity
      // Only do database lookup if the target entity already exists (not a placeholder)
      const classificationFactUid = await resolveFactUid({
        factRefs,
        pathSegments: [...pathSegments, "_classification"],
        allocator,
        lh_object_uid: classificationTargetUid,
        rel_type_uid: relationUid,
        rh_object_uid: typeUid,
        graphService: this.graphService,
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
      // TODO: This should be type-aware (fact vs entity UIDs)
      // Currently uses deprecated reserveUID() which defaults to entity UIDs
      // Making this properly async would require refactoring the entire scaffold pipeline
      // See: docs/dev/uid-service-ambiguous-cases-analysis.md
      return {
        next: () => {
          // Synchronous wrapper - uses deprecated reserveUID for now
          // This is a temporary solution until scaffold can be made fully async
          // We'll need to batch-allocate or refactor this in the future
          throw new Error(
            "Synchronous UID allocation via useUidService is deprecated. Use placeholder mode instead.",
          );
        },
        reserve: () => {
          /* noop */
        },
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

/**
 * Hands out temp UIDs ("1" to "99", #1263) for things and facts a push will
 * create. The counter is a number; what leaves here is a UID, through tempUid.
 */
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

  /** Which of this allocator's counters hands out `uid`, if any. */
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
 * A UID a payload carries (`_uid`, `_factUid`): text, or absent. Anything else
 * (a JSON number from an older caller, say) is refused: read as absent, the
 * push would quietly make a NEW thing or fact where an existing one was meant.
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
  } = params;

  // If _factUid explicitly provided, use it (backward compatibility)
  if (providedFactUid !== undefined) {
    // A temp UID ("1"-"99") is a placeholder for a new fact;
    // any other UID is an existing fact
    const isNew = isTempUid(providedFactUid);
    if (isNew) {
      allocator.reserve(providedFactUid);
    }
    return { factUid: providedFactUid, wasExisting: !isNew };
  }

  // Check if we already resolved this path
  const key = composePathKey(pathSegments);
  const existing = factRefs.get(key);
  if (existing) {
    const isNew = isTempUid(existing);
    return { factUid: existing, wasExisting: !isNew };
  }

  // NEW: Auto-detect UPDATE vs CREATE by checking if fact exists
  // Try field-based lookup first (for _field specs where we have the value but not rh_uid)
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
    );

    if (result) {
      // Found existing fact for this triplet+field - UPDATE
      factRefs.set(key, result.fact_uid);
      return {
        factUid: result.fact_uid,
        wasExisting: true,
        rh_object_uid: result.rh_object_uid,
      };
    }
  }
  // Try triplet-based lookup (for entity relationships where we know all UIDs)
  else if (
    graphService &&
    isStoredUid(lh_object_uid) &&
    isStoredUid(rel_type_uid) &&
    isStoredUid(rh_object_uid)
  ) {
    const existingFactUid = await graphService.findFactByTriplet(
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
    );

    if (existingFactUid) {
      // Found existing fact for this triplet - UPDATE
      factRefs.set(key, existingFactUid);
      return { factUid: existingFactUid, wasExisting: true };
    }
  }

  // No existing fact found - allocate new placeholder for CREATE
  const next = allocator.next();
  allocator.reserve(next);
  factRefs.set(key, next);
  // Allocator should be providing UIDs in 1-99 range for new facts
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
  // Check if this is a PullScalar object (has _factUid or value property)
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
