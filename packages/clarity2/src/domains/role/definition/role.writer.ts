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
    this.logger.debug("Generating role facts", { modelName: model.name, nature: model.nature });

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

    // Extract collection from model.meta (form sends { uid, name } object)
    const metaCollection = (model as any).meta?.collection;
    const collectionUid: number =
      typeof metaCollection === 'object' ? metaCollection?.uid :
      typeof metaCollection === 'number' ? metaCollection :
      options?.collection?.uid || ROLE_DEFAULTS.COLLECTION_UID;
    const collectionName: string =
      typeof metaCollection === 'object' ? metaCollection?.name :
      options?.collection?.name || ROLE_DEFAULTS.COLLECTION_NAME;

    // Use passed-in names from form when available
    const supertypeNames = (model as any).supertypeNames || [];

    // Generate specialization facts for each supertype
    if (model.supertypes?.length) {
      for (let i = 0; i < model.supertypes.length; i++) {
        const supertypeUid = model.supertypes[i];
        const supertypeName =
          supertypeNames[i] || nameMap.get(supertypeUid) || `Entity ${supertypeUid}`;

        for (const definition of model.definitions || []) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: model.name,
            rel_type_uid: ROLE_RELATION_UIDS.SPECIALIZATION_UID,
            rel_type_name: "is a specialization of",
            rh_object_uid: supertypeUid,
            rh_object_name: supertypeName,
            collection_uid: collectionUid,
            collection_name: collectionName,
            partial_definition: definition,
            full_definition: definition,
            language_uid: ROLE_DEFAULTS.LANGUAGE_UID,
            approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    // Generate defined role player facts (5343: can by definition have a role as a)
    const definedRolePlayers = (model as any).defined_role_players || [];
    const definedRolePlayersNames = (model as any).defined_role_players_names || [];
    for (let i = 0; i < definedRolePlayers.length; i++) {
      const playerUid = definedRolePlayers[i];
      if (!playerUid) continue;
      const playerName =
        definedRolePlayersNames[i] || nameMap.get(playerUid) || `Entity ${playerUid}`;

      facts.push({
        lh_object_uid: playerUid,
        lh_object_name: playerName,
        rel_type_uid: ROLE_RELATION_UIDS.CAN_BY_DEFINITION_HAVE_ROLE_AS_A_UID,
        rel_type_name: "can by definition have a role as a",
        rh_object_uid: model.uid,
        rh_object_name: model.name,
        partial_definition: `${playerName} can by definition have a role as a ${model.name}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: ROLE_DEFAULTS.LANGUAGE_UID,
        approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // Generate possible role player facts (4714: can have a role as a)
    const possibleRolePlayers = (model as any).possible_role_players || [];
    const possibleRolePlayersNames = (model as any).possible_role_players_names || [];
    for (let i = 0; i < possibleRolePlayers.length; i++) {
      const playerUid = possibleRolePlayers[i];
      if (!playerUid) continue;
      const playerName =
        possibleRolePlayersNames[i] || nameMap.get(playerUid) || `Entity ${playerUid}`;

      facts.push({
        lh_object_uid: playerUid,
        lh_object_name: playerName,
        rel_type_uid: ROLE_RELATION_UIDS.CAN_HAVE_ROLE_AS_A_UID,
        rel_type_name: "can have a role as a",
        rh_object_uid: model.uid,
        rh_object_name: model.name,
        partial_definition: `${playerName} can have a role as a ${model.name}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: ROLE_DEFAULTS.LANGUAGE_UID,
        approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // Generate requiring relation facts (4731: requires a role-1 as a / 4733: requires a role-2 as a)
    const requiringRelations = (model as any).requiring_relations || [];
    const requiringRelationsNames = (model as any).requiring_relations_names || [];
    const requiringRelationsPositions = (model as any).requiring_relations_positions || [];
    for (let i = 0; i < requiringRelations.length; i++) {
      const relationUid = requiringRelations[i];
      if (!relationUid) continue;
      const relationName =
        requiringRelationsNames[i] || nameMap.get(relationUid) || `Entity ${relationUid}`;
      const isRole2 = requiringRelationsPositions[i] === "role-2";
      const relTypeUid = isRole2
        ? ROLE_RELATION_UIDS.REQUIRES_ROLE_2_AS_A_UID
        : ROLE_RELATION_UIDS.REQUIRES_ROLE_1_AS_A_UID;
      const relTypeName = isRole2
        ? "requires a role-2 as a"
        : "requires a role-1 as a";

      facts.push({
        lh_object_uid: relationUid,
        lh_object_name: relationName,
        rel_type_uid: relTypeUid,
        rel_type_name: relTypeName,
        rh_object_uid: model.uid,
        rh_object_name: model.name,
        partial_definition: `${relationName} ${relTypeName} ${model.name}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: ROLE_DEFAULTS.LANGUAGE_UID,
        approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // Generate alternative name facts
    facts.push(...this.generateAlternativeNameFacts(model, collectionUid, collectionName));

    this.logger.debug(
      `Generated ${facts.length} facts for role: ${model.name}`,
    );
    return facts;
  }

  /**
   * Generate facts for alternative names (synonyms, abbreviations, codes, inverses)
   */
  private generateAlternativeNameFacts(
    model: KindOfRole,
    collectionUid: number,
    collectionName: string,
  ): Fact[] {
    const facts: Fact[] = [];
    const alt_names = model.alt_names;

    if (!model.uid || !model.name || !alt_names) {
      return facts;
    }

    if (alt_names.synonyms?.length) {
      for (const synonym of alt_names.synonyms) {
        if (synonym.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: synonym,
            rel_type_uid: 1981,
            rel_type_name: "is a synonym of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: `'${synonym}' is a synonym of '${model.name}'`,
            collection_uid: collectionUid,
            collection_name: collectionName,
            language_uid: ROLE_DEFAULTS.LANGUAGE_UID,
            approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    if (alt_names.abbrevs?.length) {
      for (const abbreviation of alt_names.abbrevs) {
        if (abbreviation.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: abbreviation,
            rel_type_uid: 1982,
            rel_type_name: "is an abbreviation of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: `'${abbreviation}' is an abbreviation of '${model.name}'`,
            collection_uid: collectionUid,
            collection_name: collectionName,
            language_uid: ROLE_DEFAULTS.LANGUAGE_UID,
            approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    if (alt_names.codes?.length) {
      for (const code of alt_names.codes) {
        if (code.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: code,
            rel_type_uid: 1983,
            rel_type_name: "is a code for",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: `'${code}' is a code for '${model.name}'`,
            collection_uid: collectionUid,
            collection_name: collectionName,
            language_uid: ROLE_DEFAULTS.LANGUAGE_UID,
            approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    if (alt_names.inverses?.length) {
      for (const inverse of alt_names.inverses) {
        if (inverse.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: inverse,
            rel_type_uid: 1986,
            rel_type_name: "is an inverse of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: `'${inverse}' is an inverse of '${model.name}'`,
            collection_uid: collectionUid,
            collection_name: collectionName,
            language_uid: ROLE_DEFAULTS.LANGUAGE_UID,
            approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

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

    // Collect from role players and requiring relations
    const extended = model as any;
    if (extended.defined_role_players?.length) {
      uids.push(...extended.defined_role_players.filter((u: any) => typeof u === 'number' && u > 0));
    }
    if (extended.possible_role_players?.length) {
      uids.push(...extended.possible_role_players.filter((u: any) => typeof u === 'number' && u > 0));
    }
    if (extended.requiring_relations?.length) {
      uids.push(...extended.requiring_relations.filter((u: any) => typeof u === 'number' && u > 0));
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
