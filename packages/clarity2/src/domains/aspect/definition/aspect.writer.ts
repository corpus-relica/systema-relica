import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../shared/aspect.types";
import { KindOfAspect, IndividualAspect } from "@relica/types";
import {
  ASPECT_RELATION_UIDS,
  ASPECT_MODEL_TYPES,
  ASPECT_DEFAULTS,
  TEMP_UID_START,
} from "../shared/aspect.constants";
import { AspectValidator } from "../shared/aspect.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

/**
 * Aspect Writer
 * Handles fact generation for aspect models
 * Renamed from AspectGenerationService as part of domains-first refactoring
 *
 * Generates facts for aspects including:
 * - Specialization facts (1146): aspect -> is specialization of -> supertype
 * - Qualification facts (1726): qualification -> is qualification of -> aspect
 * - Possessor facts (2069): possessor -> can have as aspect a -> aspect
 */
@Injectable()
export class AspectWriter implements FactGenerator {
  private readonly logger = new Logger(AspectWriter.name);
  private tempUidCounter = 1;

  constructor(
    private readonly validator: AspectValidator,
    private readonly nameReader: NameReader,
  ) {}

  canHandle(modelType: string): boolean {
    return (
      modelType === ModelType.ASPECT ||
      modelType === ASPECT_MODEL_TYPES.ASPECT ||
      modelType === ASPECT_MODEL_TYPES.KIND_OF_ASPECT ||
      modelType === ASPECT_MODEL_TYPES.INDIVIDUAL_ASPECT
    );
  }

  getSupportedTypes(): string[] {
    return [
      ModelType.ASPECT,
      ASPECT_MODEL_TYPES.ASPECT,
      ASPECT_MODEL_TYPES.KIND_OF_ASPECT,
      ASPECT_MODEL_TYPES.INDIVIDUAL_ASPECT,
    ];
  }

  validateModel(model: unknown): ValidationResult {
    return this.validator.validateModel(model);
  }

  async generateFacts(
    model: KindOfAspect | IndividualAspect,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating aspect facts", { modelName: model.name, nature: model.nature });

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options?.resolveNames !== false
        ? await this.resolveNames(uidsToResolve)
        : new Map<number, string>();

    const facts: Fact[] = [];

    // Assign temp UID if model has placeholder uid (form sends uid=1)
    if (model.uid <= 1) {
      (model as any).uid = TEMP_UID_START + this.tempUidCounter++;
    }

    // Extract collection from model.meta (form sends { uid, name } object)
    const metaCollection = (model as any).meta?.collection;
    const collectionUid: number =
      typeof metaCollection === 'object' ? metaCollection?.uid :
      typeof metaCollection === 'number' ? metaCollection :
      options?.collection?.uid || ASPECT_DEFAULTS.COLLECTION_UID;
    const collectionName: string =
      typeof metaCollection === 'object' ? metaCollection?.name :
      options?.collection?.name || ASPECT_DEFAULTS.COLLECTION_NAME;

    // Handle KindOfAspect
    if (model.nature === "kind") {
      const kindModel = model as KindOfAspect;
      const supertypeNames = (model as any).supertypeNames || [];

      // Generate specialization facts for each supertype
      if (kindModel.supertypes?.length) {
        for (let i = 0; i < kindModel.supertypes.length; i++) {
          const supertypeUid = kindModel.supertypes[i];
          const supertypeName =
            supertypeNames[i] || nameMap.get(supertypeUid) || `Entity ${supertypeUid}`;

          for (const definition of kindModel.definitions || []) {
            //@ts-ignore
            if (kindModel.type === "qualitative") {
              facts.push({
                lh_object_uid: kindModel.uid,
                lh_object_name: kindModel.name,
                rel_type_uid: 1726,
                rel_type_name: "is a qualification of",
                rh_object_uid: supertypeUid,
                rh_object_name: supertypeName,
                collection_uid: collectionUid,
                collection_name: collectionName,
                partial_definition: definition,
                full_definition: definition,
                language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
                approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
              });
            } else {
              facts.push({
                lh_object_uid: kindModel.uid,
                lh_object_name: kindModel.name,
                rel_type_uid: ASPECT_RELATION_UIDS.SPECIALIZATION_UID,
                rel_type_name: "is a specialization of",
                rh_object_uid: supertypeUid,
                rh_object_name: supertypeName,
                collection_uid: collectionUid,
                collection_name: collectionName,
                partial_definition: definition,
                full_definition: definition,
                language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
                approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
              });
            }
          }
        }
      }

      // Generate alternative name facts
      facts.push(...this.generateAlternativeNameFacts(kindModel, collectionUid, collectionName));
    }
    // Handle IndividualAspect
    else if (model.nature === "individual") {
      // Cast to any to handle extended properties that might be present
      const individualModel = model as IndividualAspect & {
        qualification_value?: number | string;
      };
      const classifierNames = (model as any).classifierNames || [];

      // Generate classification facts
      if (individualModel.classifiers?.length) {
        for (let i = 0; i < individualModel.classifiers.length; i++) {
          const classifierUid = individualModel.classifiers[i];
          const classifierName =
            classifierNames[i] || nameMap.get(classifierUid) || `Entity ${classifierUid}`;

          facts.push({
            lh_object_uid: individualModel.uid,
            lh_object_name: individualModel.name,
            rel_type_uid: 1225, // is classified as a
            rel_type_name: "is classified as a",
            rh_object_uid: classifierUid,
            rh_object_name: classifierName,
            partial_definition: `${individualModel.name} is classified as a ${classifierName}`,
            collection_uid: collectionUid,
            collection_name: collectionName,
            language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
            approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }

      // Generate possession facts
      if (individualModel.possessed_by?.length) {
        const possessedByNames = (model as any).possessed_by_names || [];
        for (let i = 0; i < individualModel.possessed_by.length; i++) {
          const possessor = individualModel.possessed_by[i];
          // Handle both number and object formats
          const possessorUid =
            typeof possessor === "number" ? possessor : possessor.uid;
          const possessorName =
            possessedByNames[i] ||
            (typeof possessor === "number"
              ? nameMap.get(possessorUid) || `Entity ${possessorUid}`
              : possessor.name);

          facts.push({
            lh_object_uid: possessorUid,
            lh_object_name: possessorName,
            rel_type_uid: 1727, // has as aspect
            rel_type_name: "has as aspect",
            rh_object_uid: individualModel.uid,
            rh_object_name: individualModel.name,
            partial_definition: `${possessorName} has as aspect ${individualModel.name}`,
            collection_uid: collectionUid,
            collection_name: collectionName,
            language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
            approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }

      // Generate quantification fact if value is present
      if (
        individualModel.qualification_value !== null &&
        individualModel.qualification_value !== undefined
      ) {
        facts.push({
          lh_object_uid: individualModel.uid,
          lh_object_name: individualModel.name,
          rel_type_uid: ASPECT_RELATION_UIDS.QUANTIFIED_AS_UID,
          rel_type_name: "is quantified as",
          rh_object_uid: null,
          rh_object_name: individualModel.qualification_value.toString(),
          partial_definition: `${individualModel.name} is quantified as ${individualModel.qualification_value}`,
          collection_uid: collectionUid,
          collection_name: collectionName,
          language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
          approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
        });
      }

      // Generate alternative name facts
      facts.push(...this.generateAlternativeNameFacts(individualModel, collectionUid, collectionName));
    }

    this.logger.debug(
      `Generated ${facts.length} facts for aspect: ${model.name}`,
    );
    return facts;
  }

  /**
   * Generate facts for alternative names (synonyms, abbreviations, codes, inverses)
   */
  private generateAlternativeNameFacts(
    model: KindOfAspect | IndividualAspect,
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
            language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
            approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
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
            language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
            approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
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
            language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
            approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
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
            language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
            approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }

  /**
   * Collect all UIDs that need name resolution from the model
   */
  private collectUidsForResolution(
    model: KindOfAspect | IndividualAspect,
  ): number[] {
    const uids: number[] = [];

    if (model.nature === "kind") {
      const kindModel = model as KindOfAspect;
      // Collect from supertypes
      uids.push(...(kindModel.supertypes || []));
    } else if (model.nature === "individual") {
      const individualModel = model as IndividualAspect;
      // Collect from classifiers
      uids.push(...(individualModel.classifiers || []));
      // Collect from possessed_by (extract UIDs if objects)
      const possessedByUids = (individualModel.possessed_by || []).map((p) =>
        typeof p === "number" ? p : p.uid,
      );
      uids.push(...possessedByUids);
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
