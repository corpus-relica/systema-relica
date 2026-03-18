import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  KindOfOccurrence,
  IndividualOccurrence,
  OccurrenceModel,
} from "../shared/occurrence.types";
import {
  OCCURRENCE_RELATION_UIDS,
  OCCURRENCE_MODEL_TYPES,
  OCCURRENCE_DEFAULTS,
} from "../shared/occurrence.constants";
import { OccurrenceValidator } from "../shared/occurrence.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

/**
 * Occurrence Writer
 * Handles fact generation for occurrence models
 *
 * BREAKING CHANGE: Now accepts KindOfOccurrence from quintessential schemas
 * The involvements concept has been removed from the base schema
 *
 * Handles occurrence definition fact generation including:
 * - Core occurrence definition facts (1146: specialization)
 * - Temporal context facts (1741: occurs during, etc.)
 * - Location context facts (1260: takes place in, etc.)
 */
@Injectable()
export class OccurrenceWriter implements FactGenerator {
  private readonly logger = new Logger(OccurrenceWriter.name);

  constructor(
    private readonly validator: OccurrenceValidator,
    private readonly nameReader: NameReader,
  ) {}

  canHandle(modelType: string): boolean {
    return (
      modelType === OCCURRENCE_MODEL_TYPES.KIND_OF_OCCURRENCE ||
      modelType === OCCURRENCE_MODEL_TYPES.INDIVIDUAL_OCCURRENCE
    );
  }

  getSupportedTypes(): string[] {
    return [
      OCCURRENCE_MODEL_TYPES.KIND_OF_OCCURRENCE,
      OCCURRENCE_MODEL_TYPES.INDIVIDUAL_OCCURRENCE,
    ];
  }

  validateModel(model: unknown): ValidationResult {
    return this.validator.validateModel(model);
  }

  async generateFacts(
    model: OccurrenceModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    // Validate but don't block — form models carry extra fields (modelType, supertypeNames, meta, alt_names)
    // that the strict Zod schema doesn't know about. Log warnings instead of throwing.
    const validation = this.validateModel(model);
    if (!validation.valid) {
      this.logger.warn(
        `Occurrence model validation warnings: ${validation.errors.join(", ")}`,
      );
    }

    this.logger.debug(`Generating facts for occurrence model: ${model.name}`);

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options?.resolveNames !== false
        ? await this.resolveNames(uidsToResolve)
        : new Map<number, string>();

    const facts: Fact[] = [];

    try {
      // Generate core occurrence definition facts based on nature
      if (model.nature === "kind") {
        const kindFacts = await this.generateKindOfOccurrenceFacts(
          model as KindOfOccurrence,
          options,
          nameMap,
        );
        facts.push(...kindFacts);
      } else if (model.nature === "individual") {
        const individualFacts = await this.generateIndividualOccurrenceFacts(
          model as IndividualOccurrence,
          options,
          nameMap,
        );
        facts.push(...individualFacts);
      }

      this.logger.debug(
        `Generated ${facts.length} facts for occurrence: ${model.name}`,
      );
      return facts;
    } catch (error) {
      this.logger.error(
        `Error generating occurrence facts: ${error.message}`,
        error.stack,
      );
      throw new Error(`Occurrence fact generation failed: ${error.message}`);
    }
  }

  /**
   * Generate facts for KindOfOccurrence (specialization relationships)
   */
  private async generateKindOfOccurrenceFacts(
    model: KindOfOccurrence,
    options: FactGenerationOptions | undefined,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const occurrenceUid = model.uid || OCCURRENCE_DEFAULTS.START_UID;

    // Extract collection from model.meta (form sends { uid, name } object)
    const metaCollection = (model as any).meta?.collection;
    const collectionUid: number =
      typeof metaCollection === 'object' ? metaCollection?.uid :
      typeof metaCollection === 'number' ? metaCollection :
      options?.collection?.uid || OCCURRENCE_DEFAULTS.COLLECTION_UID;
    const collectionName: string =
      typeof metaCollection === 'object' ? metaCollection?.name :
      options?.collection?.name || OCCURRENCE_DEFAULTS.COLLECTION_NAME;

    // Use passed-in names from form
    const supertypeNames = (model as any).supertypeNames || [];

    // Generate specialization facts for each supertype
    if (model.supertypes && model.supertypes.length > 0) {
      for (let i = 0; i < model.supertypes.length; i++) {
        const supertypeUid = model.supertypes[i];
        const supertypeName =
          supertypeNames[i] || nameMap.get(supertypeUid) || `Entity ${supertypeUid}`;

        facts.push({
          lh_object_uid: occurrenceUid,
          lh_object_name: model.name,
          rel_type_uid: OCCURRENCE_RELATION_UIDS.SPECIALIZATION_UID,
          rel_type_name: "is a specialization of",
          rh_object_uid: supertypeUid,
          rh_object_name: supertypeName,
          collection_uid: collectionUid,
          collection_name: collectionName,
          partial_definition: model.definitions?.[0] || "",
          full_definition: model.definitions?.[0] || "",
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    // Generate defining qualitative aspect facts
    const defAspects = (model as any).defining_qualitative_aspects || [];
    const defAspectNames = (model as any).defining_qualitative_aspects_names || [];
    for (let i = 0; i < defAspects.length; i++) {
      const aspectUid = defAspects[i];
      if (!aspectUid) continue;
      const aspectName = defAspectNames[i] || nameMap.get(aspectUid) || `Entity ${aspectUid}`;

      facts.push({
        lh_object_uid: occurrenceUid,
        lh_object_name: model.name,
        rel_type_uid: 5283, // is by definition qualified as
        rel_type_name: "is by definition qualified as",
        rh_object_uid: aspectUid,
        rh_object_name: aspectName,
        partial_definition: `${model.name} is by definition qualified as ${aspectName}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
        approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // Generate defining component facts (sub-occurrences)
    const defComps = (model as any).defining_components || [];
    const defCompNames = (model as any).defining_components_names || [];
    for (let i = 0; i < defComps.length; i++) {
      const compUid = defComps[i];
      if (!compUid) continue;
      const compName = defCompNames[i] || nameMap.get(compUid) || `Entity ${compUid}`;

      facts.push({
        lh_object_uid: compUid,
        lh_object_name: compName,
        rel_type_uid: 5519, // is by definition a possible part of a
        rel_type_name: "is by definition a possible part of a",
        rh_object_uid: occurrenceUid,
        rh_object_name: model.name,
        partial_definition: `${compName} is by definition a possible part of a ${model.name}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
        approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // Generate defining involvement facts
    // Storage format: [[[entityUid, relationUid, entityName, relationName], ...], ...] (groups of pairs)
    // Entity is lh_object (the involved thing), occurrence is rh_object (what it's involved in)
    const defInvolvements = (model as any).defining_involvements || [];
    for (const group of defInvolvements) {
      if (!Array.isArray(group)) continue;
      for (const tuple of group) {
        if (!Array.isArray(tuple) || !tuple[0] || !tuple[1]) continue;
        const entityUid = tuple[0];
        const relationUid = tuple[1];
        const entityName = tuple[2] || nameMap.get(entityUid) || `Entity ${entityUid}`;
        const relationName = tuple[3] || nameMap.get(relationUid) || `relation ${relationUid}`;
        facts.push({
          lh_object_uid: entityUid,
          lh_object_name: entityName,
          rel_type_uid: relationUid,
          rel_type_name: relationName,
          rh_object_uid: occurrenceUid,
          rh_object_name: model.name,
          partial_definition: `${entityName} ${relationName} ${model.name}`,
          collection_uid: collectionUid,
          collection_name: collectionName,
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    // Generate possible involvement facts
    const posInvolvements = (model as any).possible_involvements || [];
    for (const group of posInvolvements) {
      if (!Array.isArray(group)) continue;
      for (const tuple of group) {
        if (!Array.isArray(tuple) || !tuple[0] || !tuple[1]) continue;
        const entityUid = tuple[0];
        const relationUid = tuple[1];
        const entityName = tuple[2] || nameMap.get(entityUid) || `Entity ${entityUid}`;
        const relationName = tuple[3] || nameMap.get(relationUid) || `relation ${relationUid}`;
        facts.push({
          lh_object_uid: entityUid,
          lh_object_name: entityName,
          rel_type_uid: relationUid,
          rel_type_name: relationName,
          rh_object_uid: occurrenceUid,
          rh_object_name: model.name,
          partial_definition: `${entityName} ${relationName} ${model.name}`,
          collection_uid: collectionUid,
          collection_name: collectionName,
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    // Generate possible period of occurrence fact
    const possiblePeriodUid = (model as any).possible_period_of_occurrence;
    const possiblePeriodName = (model as any).possible_period_of_occurrence_name;
    if (possiblePeriodUid) {
      facts.push({
        lh_object_uid: occurrenceUid,
        lh_object_name: model.name,
        rel_type_uid: OCCURRENCE_RELATION_UIDS.OCCURS_DURING_UID,
        rel_type_name: "occurs during",
        rh_object_uid: possiblePeriodUid,
        rh_object_name: possiblePeriodName || nameMap.get(possiblePeriodUid) || `Entity ${possiblePeriodUid}`,
        partial_definition: `${model.name} can occur during ${possiblePeriodName || ''}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
        approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // Generate possible place of occurrence fact
    const possiblePlaceUid = (model as any).possible_place_of_occurrence;
    const possiblePlaceName = (model as any).possible_place_of_occurrence_name;
    if (possiblePlaceUid) {
      facts.push({
        lh_object_uid: occurrenceUid,
        lh_object_name: model.name,
        rel_type_uid: OCCURRENCE_RELATION_UIDS.TAKES_PLACE_IN_UID,
        rel_type_name: "takes place in",
        rh_object_uid: possiblePlaceUid,
        rh_object_name: possiblePlaceName || nameMap.get(possiblePlaceUid) || `Entity ${possiblePlaceUid}`,
        partial_definition: `${model.name} can take place in ${possiblePlaceName || ''}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
        approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // Generate alternative name facts
    facts.push(...this.generateAlternativeNameFacts(model, collectionUid, collectionName));

    return facts;
  }

  /**
   * Generate facts for IndividualOccurrence (classification and temporal relationships)
   */
  private async generateIndividualOccurrenceFacts(
    model: IndividualOccurrence,
    options: FactGenerationOptions | undefined,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const occurrenceUid = model.uid || OCCURRENCE_DEFAULTS.START_UID;

    // Extract collection from model.meta (form sends { uid, name } or number)
    const metaCollection = (model as any).meta?.collection;
    const collectionUid: number =
      typeof metaCollection === 'object' ? metaCollection?.uid :
      typeof metaCollection === 'number' ? metaCollection :
      options?.collection?.uid || OCCURRENCE_DEFAULTS.COLLECTION_UID;
    const collectionName: string =
      typeof metaCollection === 'object' ? metaCollection?.name :
      options?.collection?.name || OCCURRENCE_DEFAULTS.COLLECTION_NAME;

    const classifierNames = (model as any).classifierNames || [];

    // Generate classification facts for each classifier
    if (model.classifiers && model.classifiers.length > 0) {
      for (let i = 0; i < model.classifiers.length; i++) {
        const classifierUid = model.classifiers[i];
        const classifierName =
          classifierNames[i] || nameMap.get(classifierUid) || `Entity ${classifierUid}`;

        facts.push({
          lh_object_uid: occurrenceUid,
          lh_object_name: model.name,
          rel_type_uid: 1225, // is classified as a
          rel_type_name: "is classified as a",
          rh_object_uid: classifierUid,
          rh_object_name: classifierName,
          collection_uid: collectionUid,
          collection_name: collectionName,
          partial_definition: `${model.name} is classified as a ${classifierName}`,
          language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
          approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    // Handle temporal context
    const periodUid = (model as any).period_of_occurrence;
    const periodName = (model as any).period_of_occurrence_name;
    if (periodUid) {
      facts.push({
        lh_object_uid: occurrenceUid,
        lh_object_name: model.name,
        rel_type_uid: OCCURRENCE_RELATION_UIDS.OCCURS_DURING_UID,
        rel_type_name: "occurs during",
        rh_object_uid: periodUid,
        rh_object_name: periodName || nameMap.get(periodUid) || `Entity ${periodUid}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        partial_definition: `${model.name} occurs during ${periodName || ''}`,
        language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
        approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // Handle spatial context
    const placeUid = (model as any).place_of_occurrence;
    const placeName = (model as any).place_of_occurrence_name;
    if (placeUid) {
      facts.push({
        lh_object_uid: occurrenceUid,
        lh_object_name: model.name,
        rel_type_uid: OCCURRENCE_RELATION_UIDS.TAKES_PLACE_IN_UID,
        rel_type_name: "takes place in",
        rh_object_uid: placeUid,
        rh_object_name: placeName || nameMap.get(placeUid) || `Entity ${placeUid}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        partial_definition: `${model.name} takes place in ${placeName || ''}`,
        language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
        approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
      });
    }

    // Generate alternative name facts
    facts.push(...this.generateAlternativeNameFacts(model, collectionUid, collectionName));

    return facts;
  }

  /**
   * Generate facts for alternative names (synonyms, abbreviations, codes, inverses)
   */
  private generateAlternativeNameFacts(
    model: KindOfOccurrence | IndividualOccurrence,
    collectionUid: number,
    collectionName: string,
  ): Fact[] {
    const facts: Fact[] = [];
    const alt_names = (model as any).alt_names;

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
            language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
            approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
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
            language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
            approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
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
            language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
            approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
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
            language_uid: OCCURRENCE_DEFAULTS.LANGUAGE_UID,
            approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }

  /**
   * Collect all UIDs that need name resolution from the model
   */
  private collectUidsForResolution(model: OccurrenceModel): number[] {
    const uids: number[] = [];

    if (model.nature === "kind") {
      const kindModel = model as KindOfOccurrence;
      // Collect from supertypes
      if (kindModel.supertypes) {
        uids.push(...kindModel.supertypes);
      }
      // Collect from defining involvements
      const defInv = (kindModel as any).defining_involvements || [];
      for (const group of defInv) {
        if (!Array.isArray(group)) continue;
        for (const tuple of group) {
          if (Array.isArray(tuple)) {
            if (typeof tuple[0] === "number") uids.push(tuple[0]);
            if (typeof tuple[1] === "number") uids.push(tuple[1]);
          }
        }
      }
      // Collect from possible involvements
      const posInv = (kindModel as any).possible_involvements || [];
      for (const group of posInv) {
        if (!Array.isArray(group)) continue;
        for (const tuple of group) {
          if (Array.isArray(tuple)) {
            if (typeof tuple[0] === "number") uids.push(tuple[0]);
            if (typeof tuple[1] === "number") uids.push(tuple[1]);
          }
        }
      }
      // Collect from period/place
      const periodUid = (kindModel as any).possible_period_of_occurrence;
      if (typeof periodUid === "number") uids.push(periodUid);
      const placeUid = (kindModel as any).possible_place_of_occurrence;
      if (typeof placeUid === "number") uids.push(placeUid);
    } else if (model.nature === "individual") {
      const individualModel = model as IndividualOccurrence;
      // Collect from classifiers
      if (individualModel.classifiers) {
        uids.push(...individualModel.classifiers);
      }
      // Collect UIDs from involvements tuples
      if (individualModel.involvements) {
        for (const involvement of individualModel.involvements) {
          const [entity, relation] = involvement;
          // Extract entity UID
          if (typeof entity === "number") {
            uids.push(entity);
          } else if (entity && typeof entity === "object") {
            uids.push((entity as any).uid);
          }
          // Extract relation UID
          if (typeof relation === "number") {
            uids.push(relation);
          } else if (
            relation &&
            typeof relation === "object" &&
            (relation as any).uid
          ) {
            uids.push((relation as any).uid);
          }
        }
      }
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
