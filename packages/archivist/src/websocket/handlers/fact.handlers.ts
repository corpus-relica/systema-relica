import { Logger, Injectable } from "@nestjs/common";
import { Socket } from "socket.io";
import { FactService } from "../../fact/fact.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { FactCreateMessage, FactQueryMessage } from "../types/websocket.types";
import {
  FactUidQueryMessage,
  FactMultiUidQueryMessage,
  FactEntityRelationQueryMessage,
  FactRelatedSubtypesConeQueryMessage,
  FactBatchDeleteMessage,
  FactDeleteMessage,
  FactValidateBatchResult,
  FactGetPossibleRolePlayersMessageSchema,
  FactGetRelationTreeMessageSchema,
} from "@relica/websocket-contracts";
import { Fact } from "@relica/types";
import {
  requireCallerScope,
  requireDeleteScope,
} from "../../fact/delete-access";
import { assertCreateAccess } from "../../fact/create-access";
import { forWireCreate, forWireEdit } from "../../fact/wire-columns";

@Injectable()
export class FactHandlers {
  private readonly logger = new Logger(FactHandlers.name);

  constructor(
    private readonly factService: FactService,
    private readonly gellishBaseService: GellishBaseService,
  ) {}

  // Every wire create and edit goes through fact/wire-columns.ts (#1452):
  // the history columns a client sends are ignored, and a history status
  // is refused. In-process writers (method steps …) don't pass through here.
  async handleFactCreate(data: FactCreateMessage, client: Socket) {
    const scope = requireCallerScope(data);
    const { callerScope, ...sent } = data as any;
    const fact = forWireCreate(sent);

    // Service returns the raw fact row directly (throws on failure)
    const result = await this.factService.submitBinaryFact(fact, scope);

    return result;
  }

  /**
   * Updates (#1051) are decided by Archivist from the caller description:
   * every wire update carries one, and it is never written as a column.
   * `fact:update` and `fact:upsert` are one update; a fact the caller can't
   * see answers as not found.
   */
  async handleFactUpdate(data: any, client: Socket) {
    const updatedFact = await this.updateOne(data);
    return { success: true, updatedFact };
  }

  async handleFactUpsert(data: any, client: Socket) {
    const updatedFact = await this.updateOne(data);
    return { success: true, updatedFact };
  }

  private updateOne(data: any) {
    const scope = requireCallerScope(data);
    const { callerScope, fact_uid, ...changes } = data;
    return this.factService.upsertFact(fact_uid, forWireEdit(changes), scope);
  }

  async handleFactUpsertBatch(data: any, client: Socket) {
    const scope = requireCallerScope(data);
    const updates = (Array.isArray(data?.updates) ? data.updates : []).map(
      ({ fact_uid, ...changes }: any) => ({
        fact_uid,
        ...forWireEdit(changes),
      }),
    );

    const result = await this.factService.upsertFactsBatch(updates, scope);

    return {
      success: true,
      successful: result.successful,
      failed: result.failed,
      summary: {
        total: updates.length,
        succeeded: result.successful.length,
        failed: result.failed.length,
      },
    };
  }

  async handleFactDelete(data: FactDeleteMessage, client: Socket) {
    console.log("HANDLE FACT DELETE");
    console.log(data);

    // FactService announces the deletion after COMMIT (#1050).
    const deleteResult = await this.factService.deleteFact(
      data.fact_uid,
      requireDeleteScope(data),
    );

    return { fact_uid: data.fact_uid, success: deleteResult };
  }

  async handleFactGet(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    const dbFact = await this.gellishBaseService.getFact(data.uid, vc);
    return dbFact;
  }

  async handleFactGetDefinitive(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    this.logger.log("🔍 Getting entity definitive facts");
    const vc = data.visibleCollections || [];
    const facts = await this.gellishBaseService.getDefinitiveFacts(
      data.uid,
      vc,
    );
    this.logger.log(`✅ Successfully retrieved ${facts?.length} facts`);
    return facts;
  }

  async handleFactGetDefinitiveBatch(
    data: { uids: number[]; visibleCollections?: number[] },
    client: Socket,
  ) {
    this.logger.log(
      `🔍 Getting batch definitive facts for ${data.uids?.length} UIDs`,
    );

    if (!Array.isArray(data.uids) || data.uids.length === 0) {
      throw new Error("UIDs array is required and must not be empty");
    }

    // Validate UIDs are numbers
    const validUIDs = data.uids.filter(
      (uid) => typeof uid === "number" && !isNaN(uid),
    );
    if (validUIDs.length !== data.uids.length) {
      throw new Error("All UIDs must be valid numbers");
    }

    const vc = data.visibleCollections || [];
    const results = await this.gellishBaseService.getDefinitiveFactsBatch(
      validUIDs,
      vc,
    );
    console.log(results[0]);
    this.logger.log(
      `✅ Successfully retrieved batch facts for ${results.length} entities`,
    );
    return results;
  }

  async handleGetAllRelated(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getAllRelatedFacts(data.uid, vc);
  }

  async handleFactGetSubtypes(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getSubtypes(data.uid, vc);
  }

  async handleFactGetSubtypesCone(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getSubtypesCone(data.uid, vc);
  }

  async handleFactGetSupertypes(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getSupertypes(data.uid, vc);
  }

  async handleFactGetClassified(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getClassified(
      data.uid,
      data.recursive || false,
      vc,
    );
  }

  async handleFactValidate(data: FactCreateMessage, client: Socket) {
    return await this.factService.validateFact(data);
  }

  // Batch operations for cache building (ported from Clojure :archivist.fact/batch-get)
  async handleFactBatchGet(data: any, client: Socket) {
    const { skip, range, relTypeUids } = data;
    const result = await this.factService.getBatchFacts(
      skip,
      range,
      relTypeUids,
    );
    return result.facts;
  }

  // Count operation for cache building (ported from Clojure :archivist.fact/count)
  async handleFactCount(data: any, client: Socket) {
    const count = await this.factService.getFactsCount();
    return { count };
  }

  // Single fact submission with validation
  async handleFactSubmitFact(data: Fact, client: Socket) {
    const scope = requireCallerScope(data);
    const { callerScope, ...sent } = data as any;
    const fact = forWireCreate(sent);
    assertCreateAccess([fact], scope);

    // Validate the fact before submission
    const validation = await this.factService.validateFact(fact);
    if (!validation.valid) {
      throw new Error(`Fact validation failed: ${validation.message}`);
    }

    const result = await this.factService.submitBinaryFact(fact, scope);

    return result;
  }

  // Batch fact submission with validation
  // async handleFactSubmitBatch(data: FactSubmitBatchMessage, client: Socket) {
  async handleFactSubmitBatch(data: any, client: Socket) {
    // `{facts, callerScope}`: a bare array carries no caller, so it is refused.
    const scope = requireCallerScope(data);
    if (!Array.isArray(data?.facts)) {
      throw new Error("Invalid batch data format");
    }
    // A history status in any fact refuses the whole batch: a client bug,
    // not a verdict on a fact, so it throws rather than answering as data.
    const facts = data.facts.map((fact: any) => forWireCreate(fact));
    // Refused before validation, which would otherwise describe the facts.
    assertCreateAccess(facts, scope);

    const check = await this.factService.checkBatch(
      facts,
      scope.visibleCollections,
      scope.visibleCollections,
    );
    this.logger.log(
      `🔍 Validating batch of ${facts.length} facts before submission`,
    );
    if (!check.valid) {
      if (check.validationErrors.length > 0) {
        this.logger.warn(
          `Batch validation failed: ${check.validationErrors.length} errors:\n` +
            check.validationErrors
              .map(
                (e) =>
                  `  [${e.index}] lh: "${e.lh_object_name}" (${e.lh_object_uid}) → rel: ${e.rel_type_uid} "${e.rel_type_name}" → rh: "${e.rh_object_name}" (${e.rh_object_uid})\n      Error: ${e.message}`,
              )
              .join("\n"),
        );
      }
      return {
        success: false,
        message: check.message,
        validationErrors: check.validationErrors,
      };
    }

    const result = await this.factService.submitBinaryFacts(facts, scope);

    return result;
  }

  // Dry run of fact:submitBatch's check (#1105): the same name fill-in and
  // validation, on copies of the facts. Nothing is written and no UID is
  // reserved; temporary UIDs are fine. No caller scope: who may write where
  // is decided at submit. With `visibleCollections`, a fact that already
  // exists there is reported as Submit would refuse it (#810). A rejection
  // is data, like submitBatch's.
  async handleFactValidateBatch(
    data: any,
    client: Socket,
  ): Promise<FactValidateBatchResult> {
    const facts = data?.facts;
    if (!Array.isArray(facts)) {
      throw new Error("Invalid batch data format");
    }
    const visible = Array.isArray(data?.visibleCollections)
      ? data.visibleCollections.map(Number)
      : undefined;
    return this.factService.checkBatch(
      facts.map((fact) => ({ ...fact })),
      null,
      visible,
    );
  }

  // Export filtering methods
  async handleGetUniqueFactValues(data: any, client: Socket) {
    const { field } = data;
    // The caller describes whose lists these are (#1381): without
    // visibleCollections the values would come from every collection.
    if (!Array.isArray(data?.visibleCollections)) {
      throw new Error("visibleCollections is required");
    }
    const result = await this.factService.getUniqueFactValues(
      field,
      data.visibleCollections.map(Number).filter(Number.isFinite),
    );
    return result;
  }

  async handleGetExportPreview(data: any, client: Socket) {
    const { criteria } = data;
    // Extract the actual filter criteria from the nested structure
    const filterCriteria = criteria.criteria || criteria;
    const recordCount =
      await this.factService.getFilteredFactsCount(filterCriteria);
    return { recordCount };
  }

  // =====================================================
  // NEW HANDLERS (from FactController migration)
  // =====================================================

  async handleGetClassificationFact(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getClassificationFact(data.uid, vc);
  }

  async handleGetClassificationFacts(
    data: FactUidQueryMessage,
    client: Socket,
  ) {
    // getClassificationFacts uses _internal (multi-uid batch for internal resolution)
    return await this.gellishBaseService.getClassificationFacts([data.uid]);
  }

  async handleGetSpecializationHierarchy(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationHierarchy(
      data.uid,
      vc,
    );
  }

  async handleGetSH(data: FactUidQueryMessage, client: Socket) {
    // getSH is internal-only (uses _getSpecializationHierarchyInternal)
    return await this.gellishBaseService.getSH(data.uid);
  }

  async handleGetSpecializationFact(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationFact(data.uid, vc);
  }

  async handleGetSpecializationFacts(
    data: FactMultiUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationFacts(data.uids, vc);
  }

  async handleGetQualificationFact(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getQualificationFact(data.uid, vc);
  }

  async handleGetQualifications(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getQualifications(data.uid, vc);
  }

  async handleGetSynonyms(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSynonyms(data.uid, vc);
  }

  async handleGetInverses(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getInverses(data.uid, vc);
  }

  /**
   * Relation-names read (#832): returns a relation KIND's surface forms as a
   * stable, de-duplicated ordered list — canonical + synonyms (forward) then
   * inverse phrases — for the edge-name cycling UI.
   *
   * Sourced from `getNamesWithInverses`, which resolves the canonical name from
   * the kind's 1146/1225 definitional facts (plus 1981 synonyms and 1986 inverse
   * phrases). This is the ontological name resolver (collection-global), so the
   * list always includes the canonical form regardless of the fact's current
   * (possibly re-expressed) rel_type_name.
   */
  async handleGetRelationNames(
    data: { uid: number; visibleCollections?: number[] },
    _client: Socket,
  ) {
    const uid = Number(data.uid);
    const { allNames, inverseNames } =
      await this.gellishBaseService.getNamesWithInverses(uid);

    const seen = new Set<string>();
    const forms: { label: string; isInverse: boolean }[] = [];
    for (const label of allNames || []) {
      if (label && !seen.has(label)) {
        seen.add(label);
        forms.push({ label, isInverse: inverseNames.has(label) });
      }
    }

    return { forms };
  }

  async handleGetFactsAboutKind(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactsAboutKind(data.uid, vc);
  }

  async handleGetFactsAboutIndividual(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactsAboutIndividual(data.uid, vc);
  }

  async handleGetFactsAboutRelation(data: FactUidQueryMessage, client: Socket) {
    // getFactsAboutRelation only calls getRequiredRole which uses _internal
    return await this.factService.getFactsAboutRelation(data.uid);
  }

  // #841: resolve a relation kind's effective required role-1/role-2 (inherited
  // up the 1146 hierarchy). Unscoped — required roles are ontological invariants
  // on relation kinds, not user-collection data.
  async handleGetRequiredRoles(data: FactUidQueryMessage, client: Socket) {
    return await this.gellishBaseService.getRequiredRoles(data.uid);
  }

  // #1246: a role's possible players, from grants in the caller's
  // collections; a payload without `visibleCollections` is refused.
  async handleGetPossibleRolePlayers(data: unknown, client: Socket) {
    const { uid, visibleCollections } =
      FactGetPossibleRolePlayersMessageSchema.parse(data);
    return await this.gellishBaseService.getPossibleRolePlayers(
      uid,
      visibleCollections,
    );
  }

  // #1358: the tree a thing belongs to along one relation, read by role in
  // the caller's collections (Clarity2's value model reads 1393 with it, as
  // getVersions/getCurrentVersions do). An empty scope answers nothing.
  async handleGetRelationTree(data: unknown, client: Socket) {
    const { uid, relationUid, visibleCollections } =
      FactGetRelationTreeMessageSchema.parse(data);
    return await this.factService.relationTree(
      uid,
      relationUid,
      visibleCollections,
    );
  }

  // #948: fact instances of a relation kind (exact or subtype cone),
  // collection-scoped and paginated.
  async handleGetFactInstances(
    data: FactUidQueryMessage & {
      includeCone?: boolean;
      page?: number;
      pageSize?: number;
      visibleCollections?: number[];
    },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactInstancesOfRelation(data.uid, vc, {
      includeCone: data.includeCone,
      page: data.page,
      pageSize: data.pageSize,
    });
  }

  async handleGetFactsRelatingEntities(
    data: FactEntityRelationQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactsRelatingEntities(
      data.uid1,
      data.uid2,
      vc,
    );
  }

  async handleDeleteBatch(data: FactBatchDeleteMessage, client: Socket) {
    this.logger.log(`🗑️ Deleting batch of ${data.uids.length} facts`);
    const result = await this.factService.deleteFacts(
      data.uids,
      requireDeleteScope(data),
    );

    this.logger.log(`✅ Successfully deleted ${data.uids.length} facts`);
    return result;
  }

  async handleGetRelatedSubtypesCone(
    data: FactRelatedSubtypesConeQueryMessage & {
      visibleCollections?: number[];
    },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getRelatedOnUIDSubtypeCone(
      data.lh_object_uid,
      data.rel_type_uid,
      vc,
    );
  }

  async handleRelateByTriple(payload: any, client: Socket) {
    const scope = requireCallerScope(payload);
    const {
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      callerScope,
      ...additionalFields
    } = payload;

    const fact = await this.factService.relateByTriple(
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      forWireCreate(additionalFields),
      scope,
    );

    return { success: true, fact };
  }

  async handleUnrelateByTriple(payload: any, client: Socket) {
    const { lh_object_uid, rel_type_uid, rh_object_uid } = payload;

    const result = await this.factService.unrelateByTriple(
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      requireDeleteScope(payload),
    );

    return result;
  }
}
