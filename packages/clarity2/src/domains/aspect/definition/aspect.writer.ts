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
    this.logger.debug("Generating aspect facts", { model, options });

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options?.resolveNames !== false
        ? await this.resolveNames(uidsToResolve)
        : new Map<number, string>();

    const facts: Fact[] = [];

    // Handle KindOfAspect
    if (model.nature === "kind") {
      const kindModel = model as KindOfAspect;

      // Generate specialization facts for each supertype
      if (kindModel.supertypes?.length) {
        for (const supertypeUid of kindModel.supertypes) {
          const supertypeName =
            nameMap.get(supertypeUid) || `entity_${supertypeUid}`;
          const collectionUid: number =
            (kindModel.meta?.collection as number) ||
            ASPECT_DEFAULTS.COLLECTION_UID;
          const collectionName =
            nameMap.get(collectionUid) || `collection_${collectionUid}`;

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
    }
    // Handle IndividualAspect
    else if (model.nature === "individual") {
      // Cast to any to handle extended properties that might be present
      const individualModel = model as IndividualAspect & {
        qualification_value?: number | string;
      };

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
              options?.collection?.uid || ASPECT_DEFAULTS.COLLECTION_UID,
            collection_name:
              options?.collection?.name || ASPECT_DEFAULTS.COLLECTION_NAME,
            language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
            approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }

      // Generate possession facts
      if (individualModel.possessed_by?.length) {
        for (const possessor of individualModel.possessed_by) {
          // Handle both number and object formats
          const possessorUid =
            typeof possessor === "number" ? possessor : possessor.uid;
          const possessorName =
            typeof possessor === "number"
              ? nameMap.get(possessorUid) || `entity_${possessorUid}`
              : possessor.name;

          facts.push({
            lh_object_uid: possessorUid,
            lh_object_name: possessorName,
            rel_type_uid: 1727, // has as aspect
            rel_type_name: "has as aspect",
            rh_object_uid: individualModel.uid,
            rh_object_name: individualModel.name,
            partial_definition: `${possessorName} has as aspect ${individualModel.name}`,
            collection_uid:
              options?.collection?.uid || ASPECT_DEFAULTS.COLLECTION_UID,
            collection_name:
              options?.collection?.name || ASPECT_DEFAULTS.COLLECTION_NAME,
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
          collection_uid:
            options?.collection?.uid || ASPECT_DEFAULTS.COLLECTION_UID,
          collection_name:
            options?.collection?.name || ASPECT_DEFAULTS.COLLECTION_NAME,
          language_uid: ASPECT_DEFAULTS.LANGUAGE_UID,
          approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    this.logger.debug(
      `Generated ${facts.length} facts for aspect: ${model.name}`,
    );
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
