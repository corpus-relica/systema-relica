import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  RelationModel, // Import the deprecated type for helper methods
} from "../shared/relation.types";
import { KindOfRelation, IndividualRelation } from "@relica/types";
import {
  RELATION_RELATION_UIDS,
  RELATION_MODEL_TYPES,
  RELATION_DEFAULTS,
} from "../shared/relation.constants";
import { RelationValidator } from "../shared/relation.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

/**
 * Relation Writer
 * Handles fact generation for relation models
 * Renamed from RelationGenerationService as part of domains-first refactoring
 *
 * Handles relation definition fact generation including:
 * - Core relation definition facts (1146: specialization)
 * - Role requirement facts (4731: role-1, 4733: role-2)
 * - Role player assignment facts (4714: can have a role as a)
 * - Realization facts (5091: can be a realization of a)
 * - Conceptual vs realized relation patterns
 */
@Injectable()
export class RelationWriter implements FactGenerator {
  private readonly logger = new Logger(RelationWriter.name);

  constructor(
    private readonly validator: RelationValidator,
    private readonly nameReader: NameReader,
  ) {}

  canHandle(modelType: string): boolean {
    return (
      modelType === RELATION_MODEL_TYPES.KIND_OF_RELATION ||
      modelType === RELATION_MODEL_TYPES.INDIVIDUAL_RELATION
    );
  }

  getSupportedTypes(): string[] {
    return [
      RELATION_MODEL_TYPES.KIND_OF_RELATION,
      RELATION_MODEL_TYPES.INDIVIDUAL_RELATION,
    ];
  }

  validateModel(model: unknown): ValidationResult {
    return this.validator.validateModel(model);
  }

  async generateFacts(
    model: KindOfRelation | IndividualRelation,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug(`Generating facts for relation model: ${model.name}`);

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options?.resolveNames !== false
        ? await this.resolveNames(uidsToResolve)
        : new Map<number, string>();

    const facts: Fact[] = [];

    try {
      // Handle KindOfRelation
      if (model.nature === "kind") {
        const kindModel = model as KindOfRelation;

        // Generate specialization facts for each supertype
        if (kindModel.supertypes?.length) {
          for (const supertypeUid of kindModel.supertypes) {
            const supertypeName =
              nameMap.get(supertypeUid) || `entity_${supertypeUid}`;

            for (const definition of kindModel.definitions || []) {
              facts.push({
                lh_object_uid: kindModel.uid,
                lh_object_name: kindModel.name,
                rel_type_uid: RELATION_RELATION_UIDS.SPECIALIZATION_UID,
                rel_type_name: "is a specialization of",
                rh_object_uid: supertypeUid,
                rh_object_name: supertypeName,
                collection_uid:
                  options?.collection?.uid || RELATION_DEFAULTS.COLLECTION_UID,
                collection_name:
                  options?.collection?.name ||
                  RELATION_DEFAULTS.COLLECTION_NAME,
                partial_definition: definition,
                full_definition: definition,
                language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
                approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
              });
            }
          }
        }
      }
      // Handle IndividualRelation
      else if (model.nature === "individual") {
        const individualModel = model as IndividualRelation;

        // Generate classification facts
        if (individualModel.classifiers?.length) {
          for (const classifierUid of individualModel.classifiers) {
            const classifierName =
              nameMap.get(classifierUid) || `entity_${classifierUid}`;

            facts.push({
              lh_object_uid: individualModel.uid,
              lh_object_name: individualModel.name,
              rel_type_uid: 1225, // is classified as a
              rel_type_name: "is classified as a",
              rh_object_uid: classifierUid,
              rh_object_name: classifierName,
              partial_definition: `${individualModel.name} is classified as a ${classifierName}`,
              collection_uid:
                options?.collection?.uid || RELATION_DEFAULTS.COLLECTION_UID,
              collection_name:
                options?.collection?.name || RELATION_DEFAULTS.COLLECTION_NAME,
              language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
              approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
            });
          }
        }

        // Generate role player facts if present
        // if (individualModel.role_players?.length) {
        //   for (const rolePlayer of individualModel.role_players) {
        //     const roleName = nameMap.get(rolePlayer.roleUid) || `role_${rolePlayer.roleUid}`;

        //     facts.push({
        //       lh_object_uid: rolePlayer.playerUid,
        //       lh_object_name: rolePlayer.playerName,
        //       rel_type_uid: 4714, // can have a role as a
        //       rel_type_name: "can have a role as a",
        //       rh_object_uid: rolePlayer.roleUid,
        //       rh_object_name: roleName,
        //       partial_definition: `${rolePlayer.playerName} can have a role as a ${roleName}`,
        //       collection_uid: options?.collection?.uid || RELATION_DEFAULTS.COLLECTION_UID,
        //       collection_name: options?.collection?.name || RELATION_DEFAULTS.COLLECTION_NAME,
        //       language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
        //       approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
        //     });
        //   }
        // }

        // Generate realization fact if present
        //   if (individualModel.realized_from) {
        //     facts.push({
        //       lh_object_uid: individualModel.uid,
        //       lh_object_name: individualModel.name,
        //       rel_type_uid: 5091, // can be a realization of a
        //       rel_type_name: "can be a realization of a",
        //       rh_object_uid: individualModel.realized_from.uid,
        //       rh_object_name: individualModel.realized_from.name,
        //       partial_definition: `${individualModel.name} can be a realization of a ${individualModel.realized_from.name}`,
        //       collection_uid: options?.collection?.uid || RELATION_DEFAULTS.COLLECTION_UID,
        //       collection_name: options?.collection?.name || RELATION_DEFAULTS.COLLECTION_NAME,
        //       language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
        //       approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
        //     });
        //   }
      }

      this.logger.debug(
        `Generated ${facts.length} facts for relation: ${model.name}`,
      );
      return facts;
    } catch (error) {
      this.logger.error(
        `Error generating relation facts: ${error.message}`,
        error.stack,
      );
      throw new Error(`Relation fact generation failed: ${error.message}`);
    }
  }

  /**
   * Generate core relation definition facts (specialization)
   */
  private async generateRelationDefinitionFacts(
    model: RelationModel,
    options: FactGenerationOptions,
    relationUid: number,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];

    // Core specialization fact
    facts.push({
      lh_object_uid: relationUid,
      lh_object_name: model.name,
      rel_type_uid: RELATION_RELATION_UIDS.SPECIALIZATION_UID,
      rel_type_name: "is a specialization of",
      rh_object_uid: Number(model.supertype.lh_object_uid),
      rh_object_name: model.supertype.lh_object_name,
      collection_uid:
        options?.collection?.uid ||
        model.collection?.uid ||
        RELATION_DEFAULTS.COLLECTION_UID,
      collection_name:
        options?.collection?.name ||
        model.collection?.name ||
        RELATION_DEFAULTS.COLLECTION_NAME,
      partial_definition: model.definition || "",
      full_definition:
        `is a ${model.supertype.lh_object_name} ${model.definition || ""}`.trim(),
      language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
      approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
    });

    return facts;
  }

  /**
   * Generate role requirement facts for realized relations
   */
  private async generateRealizedRoleRequirementFacts(
    model: RelationModel,
    options: FactGenerationOptions,
    startUid: number,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const relationUid = startUid;
    let currentUid = startUid + 1;

    // Handle role-1 requirement
    if (
      model.realizedRequiredRole1 &&
      model.realizedRequiredRole1.lh_object_uid
    ) {
      // Existing role entity
      facts.push(
        this.createRoleRequirementFact(
          relationUid,
          model.name,
          1,
          Number(model.realizedRequiredRole1.lh_object_uid),
          model.realizedRequiredRole1.lh_object_name,
          options,
        ),
      );
    } else if (
      model.realizedRequiredRole1Name &&
      model.realizedRequiredRole1Definition &&
      model.realizedRequiredRole1Supertype
    ) {
      // New role entity - create definition first
      facts.push({
        lh_object_uid: currentUid,
        lh_object_name: model.realizedRequiredRole1Name,
        rel_type_uid: RELATION_RELATION_UIDS.SPECIALIZATION_UID,
        rel_type_name: "is a specialization of",
        rh_object_uid: Number(
          model.realizedRequiredRole1Supertype.lh_object_uid,
        ),
        rh_object_name: model.realizedRequiredRole1Supertype.lh_object_name,
        collection_uid:
          options?.collection?.uid ||
          model.collection?.uid ||
          RELATION_DEFAULTS.COLLECTION_UID,
        collection_name:
          options?.collection?.name ||
          model.collection?.name ||
          RELATION_DEFAULTS.COLLECTION_NAME,
        partial_definition: model.realizedRequiredRole1Definition || "",
        language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
        approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
      });

      // Then create role requirement
      facts.push(
        this.createRoleRequirementFact(
          relationUid,
          model.name,
          1,
          currentUid,
          model.realizedRequiredRole1Name,
          options,
        ),
      );

      // Handle role player if specified
      if (
        model.realizedRequiredRole1RolePlayer &&
        model.realizedRequiredRole1RolePlayer.lh_object_uid
      ) {
        facts.push(
          this.createRolePlayerFact(
            Number(model.realizedRequiredRole1RolePlayer.lh_object_uid),
            model.realizedRequiredRole1RolePlayer.lh_object_name,
            currentUid,
            model.realizedRequiredRole1Name,
            options,
          ),
        );
      }

      currentUid++;
    }

    // Handle role-2 requirement (similar pattern)
    if (
      model.realizedRequiredRole2 &&
      model.realizedRequiredRole2.lh_object_uid
    ) {
      // Existing role entity
      facts.push(
        this.createRoleRequirementFact(
          relationUid,
          model.name,
          2,
          Number(model.realizedRequiredRole2.lh_object_uid),
          model.realizedRequiredRole2.lh_object_name,
          options,
        ),
      );
    } else if (
      model.realizedRequiredRole2Name &&
      model.realizedRequiredRole2Definition &&
      model.realizedRequiredRole2Supertype
    ) {
      // New role entity - create definition first
      facts.push({
        lh_object_uid: currentUid,
        lh_object_name: model.realizedRequiredRole2Name,
        rel_type_uid: RELATION_RELATION_UIDS.SPECIALIZATION_UID,
        rel_type_name: "is a specialization of",
        rh_object_uid: Number(
          model.realizedRequiredRole2Supertype.lh_object_uid,
        ),
        rh_object_name: model.realizedRequiredRole2Supertype.lh_object_name,
        collection_uid:
          options?.collection?.uid ||
          model.collection?.uid ||
          RELATION_DEFAULTS.COLLECTION_UID,
        collection_name:
          options?.collection?.name ||
          model.collection?.name ||
          RELATION_DEFAULTS.COLLECTION_NAME,
        partial_definition: model.realizedRequiredRole2Definition || "",
        language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
        approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
      });

      // Then create role requirement
      facts.push(
        this.createRoleRequirementFact(
          relationUid,
          model.name,
          2,
          currentUid,
          model.realizedRequiredRole2Name,
          options,
        ),
      );

      // Handle role player if specified
      if (
        model.realizedRequiredRole2RolePlayer &&
        model.realizedRequiredRole2RolePlayer.lh_object_uid
      ) {
        facts.push(
          this.createRolePlayerFact(
            Number(model.realizedRequiredRole2RolePlayer.lh_object_uid),
            model.realizedRequiredRole2RolePlayer.lh_object_name,
            currentUid,
            model.realizedRequiredRole2Name,
            options,
          ),
        );
      }

      currentUid++;
    }

    return facts;
  }

  /**
   * Generate role requirement facts for conceptual relations
   */
  private async generateConceptualRoleRequirementFacts(
    model: RelationModel,
    options: FactGenerationOptions,
    startUid: number,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const relationUid = startUid;
    let currentUid = startUid + 1;

    // Handle conceptual role-1 requirement
    if (
      model.conceptualRequiredRole1 &&
      model.conceptualRequiredRole1.lh_object_uid
    ) {
      // Existing role entity
      facts.push(
        this.createRoleRequirementFact(
          relationUid,
          model.name,
          1,
          Number(model.conceptualRequiredRole1.lh_object_uid),
          model.conceptualRequiredRole1.lh_object_name,
          options,
        ),
      );
    } else if (
      model.conceptualRequiredRole1Name &&
      model.conceptualRequiredRole1Definition &&
      model.conceptualRequiredRole1Supertype
    ) {
      // New role entity - create definition first
      facts.push({
        lh_object_uid: currentUid,
        lh_object_name: model.conceptualRequiredRole1Name,
        rel_type_uid: RELATION_RELATION_UIDS.SPECIALIZATION_UID,
        rel_type_name: "is a specialization of",
        rh_object_uid: Number(
          model.conceptualRequiredRole1Supertype.lh_object_uid,
        ),
        rh_object_name: model.conceptualRequiredRole1Supertype.lh_object_name,
        collection_uid:
          options?.collection?.uid ||
          model.collection?.uid ||
          RELATION_DEFAULTS.COLLECTION_UID,
        collection_name:
          options?.collection?.name ||
          model.collection?.name ||
          RELATION_DEFAULTS.COLLECTION_NAME,
        partial_definition: model.conceptualRequiredRole1Definition || "",
        language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
        approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
      });

      // Then create role requirement
      facts.push(
        this.createRoleRequirementFact(
          relationUid,
          model.name,
          1,
          currentUid,
          model.conceptualRequiredRole1Name,
          options,
        ),
      );

      // Handle role player if specified
      if (
        model.conceptualRequiredRole1RolePlayer &&
        model.conceptualRequiredRole1RolePlayer.lh_object_uid
      ) {
        facts.push(
          this.createRolePlayerFact(
            Number(model.conceptualRequiredRole1RolePlayer.lh_object_uid),
            model.conceptualRequiredRole1RolePlayer.lh_object_name,
            currentUid,
            model.conceptualRequiredRole1Name,
            options,
          ),
        );
      }

      currentUid++;
    }

    // Handle conceptual role-2 requirement (similar pattern)
    if (
      model.conceptualRequiredRole2 &&
      model.conceptualRequiredRole2.lh_object_uid
    ) {
      // Existing role entity
      facts.push(
        this.createRoleRequirementFact(
          relationUid,
          model.name,
          2,
          Number(model.conceptualRequiredRole2.lh_object_uid),
          model.conceptualRequiredRole2.lh_object_name,
          options,
        ),
      );
    } else if (
      model.conceptualRequiredRole2Name &&
      model.conceptualRequiredRole2Definition &&
      model.conceptualRequiredRole2Supertype
    ) {
      // New role entity - create definition first
      facts.push({
        lh_object_uid: currentUid,
        lh_object_name: model.conceptualRequiredRole2Name,
        rel_type_uid: RELATION_RELATION_UIDS.SPECIALIZATION_UID,
        rel_type_name: "is a specialization of",
        rh_object_uid: Number(
          model.conceptualRequiredRole2Supertype.lh_object_uid,
        ),
        rh_object_name: model.conceptualRequiredRole2Supertype.lh_object_name,
        collection_uid:
          options?.collection?.uid ||
          model.collection?.uid ||
          RELATION_DEFAULTS.COLLECTION_UID,
        collection_name:
          options?.collection?.name ||
          model.collection?.name ||
          RELATION_DEFAULTS.COLLECTION_NAME,
        partial_definition: model.conceptualRequiredRole2Definition || "",
        language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
        approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
      });

      // Then create role requirement
      facts.push(
        this.createRoleRequirementFact(
          relationUid,
          model.name,
          2,
          currentUid,
          model.conceptualRequiredRole2Name,
          options,
        ),
      );

      // Handle role player if specified
      if (
        model.conceptualRequiredRole2RolePlayer &&
        model.conceptualRequiredRole2RolePlayer.lh_object_uid
      ) {
        facts.push(
          this.createRolePlayerFact(
            Number(model.conceptualRequiredRole2RolePlayer.lh_object_uid),
            model.conceptualRequiredRole2RolePlayer.lh_object_name,
            currentUid,
            model.conceptualRequiredRole2Name,
            options,
          ),
        );
      }

      currentUid++;
    }

    return facts;
  }

  /**
   * Generate realization facts linking conceptual to realized relations
   */
  private async generateRealizationFacts(
    model: RelationModel,
    options: FactGenerationOptions,
    relationUid: number,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];

    if (model.conceptualRelation && model.conceptualRelation.lh_object_uid) {
      facts.push({
        lh_object_uid: relationUid,
        lh_object_name: model.name,
        rel_type_uid: RELATION_RELATION_UIDS.CAN_BE_REALIZATION_OF_A_UID,
        rel_type_name: "can be a realization of a",
        rh_object_uid: Number(model.conceptualRelation.lh_object_uid),
        rh_object_name: model.conceptualRelation.lh_object_name,
        collection_uid:
          options?.collection?.uid ||
          model.collection?.uid ||
          RELATION_DEFAULTS.COLLECTION_UID,
        collection_name:
          options?.collection?.name ||
          model.collection?.name ||
          RELATION_DEFAULTS.COLLECTION_NAME,
        partial_definition: "",
        language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
        approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
      });
    }

    return facts;
  }

  /**
   * Helper method to create role requirement facts
   */
  private createRoleRequirementFact(
    relationUid: number,
    relationName: string,
    roleIndex: 1 | 2,
    roleUid: number | string,
    roleName: string,
    options: FactGenerationOptions,
  ): Fact {
    const roleRelations = {
      1: {
        rel_type_uid: RELATION_RELATION_UIDS.REQUIRES_ROLE_1_AS_A_UID,
        rel_type_name: "requires a role-1 as a",
      },
      2: {
        rel_type_uid: RELATION_RELATION_UIDS.REQUIRES_ROLE_2_AS_A_UID,
        rel_type_name: "requires a role-2 as a",
      },
    };

    return {
      lh_object_uid: relationUid,
      lh_object_name: relationName,
      rel_type_uid: roleRelations[roleIndex].rel_type_uid,
      rel_type_name: roleRelations[roleIndex].rel_type_name,
      rh_object_uid: Number(roleUid),
      rh_object_name: roleName,
      collection_uid:
        options?.collection?.uid || RELATION_DEFAULTS.COLLECTION_UID,
      collection_name:
        options?.collection?.name || RELATION_DEFAULTS.COLLECTION_NAME,
      partial_definition: "",
      language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
      approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
    };
  }

  /**
   * Helper method to create role player facts
   */
  private createRolePlayerFact(
    rolePlayerUid: number | string,
    rolePlayerName: string,
    roleUid: number,
    roleName: string,
    options: FactGenerationOptions,
  ): Fact {
    return {
      lh_object_uid: Number(rolePlayerUid),
      lh_object_name: rolePlayerName,
      rel_type_uid: RELATION_RELATION_UIDS.CAN_HAVE_ROLE_AS_A_UID,
      rel_type_name: "can have a role as a",
      rh_object_uid: Number(roleUid),
      rh_object_name: roleName,
      collection_uid:
        options?.collection?.uid || RELATION_DEFAULTS.COLLECTION_UID,
      collection_name:
        options?.collection?.name || RELATION_DEFAULTS.COLLECTION_NAME,
      partial_definition: "",
      language_uid: RELATION_DEFAULTS.LANGUAGE_UID,
      approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
    };
  }

  /**
   * Collect all UIDs that need name resolution from the model
   */
  private collectUidsForResolution(
    model: KindOfRelation | IndividualRelation,
  ): number[] {
    const uids: number[] = [];

    if (model.nature === "kind") {
      const kindModel = model as KindOfRelation;
      // Collect from supertypes
      uids.push(...(kindModel.supertypes || []));
    } else if (model.nature === "individual") {
      const individualModel = model as IndividualRelation;
      // Collect from classifiers
      uids.push(...(individualModel.classifiers || []));
      // Collect from role players
      // if (individualModel.role_players?.length) {
      //   for (const rolePlayer of individualModel.role_players) {
      //     uids.push(rolePlayer.roleUid);
      //   }
      // }
    }

    // Return unique UIDs
    return [...new Set(uids)];
  }

  /**
   * Batch resolve entity names from UIDs
   */
  private async resolveNames(uids: number[]): Promise<Map<number, string>> {
    if (!uids || uids.length === 0) {
      return new Map();
    }

    try {
      const response = await this.nameReader.getNameBatch(uids, []);
      const nameMap = new Map<number, string>();

      response.names.forEach((item) => {
        nameMap.set(item.uid, item.name);
      });

      return nameMap;
    } catch (error) {
      this.logger.warn("Failed to resolve names, using placeholders", error);
      return new Map();
    }
  }
}
