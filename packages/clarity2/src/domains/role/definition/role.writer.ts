import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../shared/role.types";
import { KindOfRole } from "@relica/types";
import {
  ROLE_RELATION_UIDS,
  ROLE_MODEL_TYPES,
  ROLE_DEFAULTS,
} from "../shared/role.constants";
import { RoleValidator } from "../shared/role.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

/**
 * Role Writer
 * Handles fact generation for role models
 * Renamed from RoleGenerationService as part of domains-first refactoring
 *
 * Generates facts for roles including:
 * - Specialization facts (1146): role -> is specialization of -> supertype
 * - Definitive role player facts (5343): player -> can by definition have a role as a -> role
 * - Possible role player facts (4714): player -> can have a role as a -> role
 * - Requiring relation facts (4731/4733): relation -> requires a role-1/role-2 as a -> role
 */
@Injectable()
export class RoleWriter implements FactGenerator {
  private readonly logger = new Logger(RoleWriter.name);

  constructor(
    private readonly validator: RoleValidator,
    private readonly nameReader: NameReader,
  ) {}

  canHandle(modelType: string): boolean {
    return (
      modelType === ModelType.ROLE ||
      modelType === ROLE_MODEL_TYPES.ROLE ||
      modelType === ROLE_MODEL_TYPES.KIND_OF_ROLE
    );
  }

  getSupportedTypes(): string[] {
    return [
      ModelType.ROLE,
      ROLE_MODEL_TYPES.ROLE,
      ROLE_MODEL_TYPES.KIND_OF_ROLE,
    ];
  }

  validateModel(model: unknown): ValidationResult {
    return this.validator.validateModel(model);
  }

  async generateFacts(
    model: KindOfRole,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating role facts", { model, options });

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options?.resolveNames !== false
        ? await this.resolveNames(uidsToResolve)
        : new Map<number, string>();

    const facts: Fact[] = [];

    // KindOfRole only has 'kind' nature since there's no IndividualRole in the schema
    if (model.nature !== "kind") {
      this.logger.warn("Role model has unexpected nature:", model.nature);
      return facts;
    }

    // Generate specialization facts for each supertype
    if (model.supertypes?.length) {
      for (const supertypeUid of model.supertypes) {
        const supertypeName =
          nameMap.get(supertypeUid) || `entity_${supertypeUid}`;

        for (const definition of model.definitions || []) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: model.name,
            rel_type_uid: ROLE_RELATION_UIDS.SPECIALIZATION_UID,
            rel_type_name: "is a specialization of",
            rh_object_uid: supertypeUid,
            rh_object_name: supertypeName,
            collection_uid:
              options?.collection?.uid || ROLE_DEFAULTS.COLLECTION_UID,
            collection_name:
              options?.collection?.name || ROLE_DEFAULTS.COLLECTION_NAME,
            partial_definition: definition,
            full_definition: definition,
            language_uid: ROLE_DEFAULTS.LANGUAGE_UID,
            approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    // Note: The quintessential KindOfRole schema doesn't include role players or requiring relations
    // These would need to be modeled through relations or extended properties
    // TODO: Consider how to model role players and requiring relations in the quintessential schema

    this.logger.debug(
      `Generated ${facts.length} facts for role: ${model.name}`,
    );
    return facts;
  }

  /**
   * Collect all UIDs that need name resolution from the model
   */
  private collectUidsForResolution(model: KindOfRole): number[] {
    const uids: number[] = [];

    // Collect from supertypes
    if (model.supertypes) {
      uids.push(...model.supertypes);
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
