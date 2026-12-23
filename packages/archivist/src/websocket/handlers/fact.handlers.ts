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
import { Fact, isUid, Uid } from "@relica/types";
import {
  requireCallerScope,
  requireDeleteScope,
} from "../../fact/delete-access";
import { forWireCreate, forWireEdit } from "../../fact/wire-columns";

/**
 * Answers the collections a check is made for.
 * @throws when the request lists none, not even an empty list
 */
function callersCollections(visibleCollections: unknown): Uid[] {
  if (!Array.isArray(visibleCollections)) {
    throw new Error("visibleCollections is required");
  }
  return visibleCollections.filter(isUid);
}

@Injectable()
export class FactHandlers {
  private readonly logger = new Logger(FactHandlers.name);

  constructor(
    private readonly factService: FactService,
    private readonly gellishBaseService: GellishBaseService,
  ) {}

  /**
   * Creates one fact for the caller and answers it, without checking its
   * content as Submit does.
   */
  async handleFactCreate(data: FactCreateMessage, client: Socket) {
    const scope = requireCallerScope(data);
    const { callerScope, ...sent } = data as any;
    const fact = forWireCreate(sent);

    const result = await this.factService.submitBinaryFact(fact, scope);

    return result;
  }

  /** Updates one stored fact for the caller and answers it. */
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

    const deleteResult = await this.factService.deleteFact(
      data.fact_uid,
      requireDeleteScope(data),
    );

    return { fact_uid: data.fact_uid, success: deleteResult };
  }

  async handleFactGet(
    data: FactQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    const dbFact = await this.gellishBaseService.getFact(data.uid, vc);
    return dbFact;
  }

  async handleFactGetDefinitive(
    data: FactQueryMessage & { visibleCollections?: Uid[] },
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
    data: { uids: Uid[]; visibleCollections?: Uid[] },
    client: Socket,
  ) {
    this.logger.log(
      `🔍 Getting batch definitive facts for ${data.uids?.length} UIDs`,
    );

    if (!Array.isArray(data.uids) || data.uids.length === 0) {
      throw new Error("UIDs array is required and must not be empty");
    }

    const validUIDs = data.uids.filter((uid) => isUid(uid));
    if (validUIDs.length !== data.uids.length) {
      throw new Error('Every UID must be a UID as text ("730000", "#34E-1")');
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
    data: FactQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getAllRelatedFacts(data.uid, vc);
  }

  async handleFactGetSubtypes(
    data: FactQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getSubtypes(data.uid, vc);
  }

  async handleFactGetSubtypesCone(
    data: FactQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getSubtypesCone(data.uid, vc);
  }

  async handleFactGetSupertypes(
    data: FactQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getSupertypes(data.uid, vc);
  }

  async handleFactGetClassified(
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getClassified(
      data.uid,
      data.recursive || false,
      vc,
    );
  }

  /**
   * Answers whether Submit would accept one new fact from the caller, and writes
   * nothing.
   * @throws without the caller's collections
   */
  async handleFactValidate(data: any, client: Socket) {
    const { visibleCollections, ...fact } = data ?? {};
    return await this.factService.validateFact(
      fact,
      callersCollections(visibleCollections),
    );
  }

  async handleFactBatchGet(data: any, client: Socket) {
    const { skip, range, relTypeUids } = data;
    const result = await this.factService.getBatchFacts(
      skip,
      range,
      relTypeUids,
    );
    return result.facts;
  }

  async handleFactCount(data: any, client: Socket) {
    const count = await this.factService.getFactsCount();
    return { count };
  }

  /**
   * Checks one new fact and writes it for the caller.
   * @throws if the caller may not write it or the check refuses it
   */
  async handleFactSubmitFact(data: Fact, client: Socket) {
    const scope = requireCallerScope(data);
    const { callerScope, ...sent } = data as any;
    const fact = forWireCreate(sent);
    await this.factService.assertCreatesAllowed([fact], scope);

    const validation = await this.factService.validateFact(
      fact,
      scope.visibleCollections,
    );
    if (!validation.valid) {
      throw new Error(`Fact validation failed: ${validation.message}`);
    }

    const result = await this.factService.submitBinaryFact(fact, scope);

    return result;
  }

  /**
   * Checks new facts and writes them for the caller, all or none. A failed
   * check is answered with a reason per fact, not thrown.
   * @throws if the caller may not write one of them
   */
  async handleFactSubmitBatch(data: any, client: Socket) {
    const scope = requireCallerScope(data);
    if (!Array.isArray(data?.facts)) {
      throw new Error("Invalid batch data format");
    }
    const facts = data.facts.map((fact: any) => forWireCreate(fact));
    await this.factService.assertMayStore(facts, scope);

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

  /**
   * Answers what Submit would say about these facts, and writes nothing. A
   * failed check is answered with a reason per fact, not thrown.
   * @throws without the caller's collections
   */
  async handleFactValidateBatch(
    data: any,
    client: Socket,
  ): Promise<FactValidateBatchResult> {
    const facts = data?.facts;
    if (!Array.isArray(facts)) {
      throw new Error("Invalid batch data format");
    }
    const visible = callersCollections(data.visibleCollections);
    return this.factService.checkBatch(
      facts.map((fact) => ({ ...fact })),
      visible,
      visible,
    );
  }

  /**
   * Answers the distinct values of a fact field, from the facts the caller
   * sees.
   * @throws without the caller's collections
   */
  async handleGetUniqueFactValues(data: any, client: Socket) {
    const { field } = data;
    const result = await this.factService.getUniqueFactValues(
      field,
      callersCollections(data?.visibleCollections),
    );
    return result;
  }

  async handleGetExportPreview(data: any, client: Socket) {
    const { criteria } = data;
    const filterCriteria = criteria.criteria || criteria;
    const recordCount =
      await this.factService.getFilteredFactsCount(filterCriteria);
    return { recordCount };
  }

  async handleGetClassificationFact(
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getClassificationFact(data.uid, vc);
  }

  async handleGetClassificationFacts(
    data: FactUidQueryMessage,
    client: Socket,
  ) {
    return await this.gellishBaseService.getClassificationFacts([data.uid]);
  }

  async handleGetSpecializationHierarchy(
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationHierarchy(
      data.uid,
      vc,
    );
  }

  async handleGetSH(data: FactUidQueryMessage, client: Socket) {
    return await this.gellishBaseService.getSH(data.uid);
  }

  async handleGetSpecializationFact(
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationFact(data.uid, vc);
  }

  async handleGetSpecializationFacts(
    data: FactMultiUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationFacts(data.uids, vc);
  }

  async handleGetQualificationFact(
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getQualificationFact(data.uid, vc);
  }

  async handleGetQualifications(
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getQualifications(data.uid, vc);
  }

  async handleGetSynonyms(
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSynonyms(data.uid, vc);
  }

  async handleGetInverses(
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getInverses(data.uid, vc);
  }

  /**
   * Answers the phrases a relation can be read with: its name first, then its
   * other forward phrases, then its inverse ones.
   */
  async handleGetRelationNames(
    data: { uid: Uid; visibleCollections?: Uid[] },
    _client: Socket,
  ) {
    const uid = data.uid;
    const { allNames, inverseNames } =
      await this.gellishBaseService.getNamesWithInverses(uid, null);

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
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactsAboutKind(data.uid, vc);
  }

  async handleGetFactsAboutIndividual(
    data: FactUidQueryMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactsAboutIndividual(data.uid, vc);
  }

  async handleGetFactsAboutRelation(data: FactUidQueryMessage, client: Socket) {
    return await this.factService.getFactsAboutRelation(data.uid);
  }

  async handleGetRequiredRoles(data: FactUidQueryMessage, client: Socket) {
    return await this.gellishBaseService.getRequiredRoles(data.uid);
  }

  async handleGetPossibleRolePlayers(data: unknown, client: Socket) {
    const { uid, visibleCollections } =
      FactGetPossibleRolePlayersMessageSchema.parse(data);
    return await this.gellishBaseService.getPossibleRolePlayers(
      uid,
      visibleCollections,
    );
  }

  async handleGetRelationTree(data: unknown, client: Socket) {
    const { uid, relationUid, visibleCollections } =
      FactGetRelationTreeMessageSchema.parse(data);
    return await this.factService.relationTree(
      uid,
      relationUid,
      visibleCollections,
    );
  }

  async handleGetFactInstances(
    data: FactUidQueryMessage & {
      includeCone?: boolean;
      page?: number;
      pageSize?: number;
      visibleCollections?: Uid[];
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
    data: FactEntityRelationQueryMessage & { visibleCollections?: Uid[] },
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
      visibleCollections?: Uid[];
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
