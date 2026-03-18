import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../shared/physical-object.types";
import { KindOfPhysicalObject, IndividualPhysicalObject } from "@relica/types";
import {
  PHYSICAL_OBJECT_RELATION_UIDS,
  PHYSICAL_OBJECT_MODEL_TYPES,
  PHYSICAL_OBJECT_DEFAULTS,
  TEMP_UID_START,
} from "../shared/physical-object.constants";
import { PhysicalObjectValidator } from "../shared/physical-object.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

/**
 * Physical Object Writer
 * Handles fact generation for physical object models (kinds and individuals)
 * Renamed from PhysicalObjectGenerationService as part of domains-first refactoring
 *
 * Supports the most complex fact generation patterns including:
 * - Core definition facts (1146: specialization)
 * - Alternative names (synonyms, abbreviations, codes)
 * - Intrinsic aspects with complex nested relationships
 * - Composition relationships
 * - Intended functions
 */
@Injectable()
export class PhysicalObjectWriter implements FactGenerator {
  private readonly logger = new Logger(PhysicalObjectWriter.name);
  private tempUidCounter = TEMP_UID_START;

  constructor(
    private readonly validator: PhysicalObjectValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return (
      modelType === ModelType.KIND_OF_PHYSICAL_OBJECT ||
      modelType === ModelType.INDIVIDUAL_PHYSICAL_OBJECT ||
      modelType === PHYSICAL_OBJECT_MODEL_TYPES.KIND_OF_PHYSICAL_OBJECT ||
      modelType === PHYSICAL_OBJECT_MODEL_TYPES.INDIVIDUAL_PHYSICAL_OBJECT ||
      modelType === PHYSICAL_OBJECT_MODEL_TYPES.PHYSICAL_OBJECT
    );
  }

  getSupportedTypes(): string[] {
    return [
      ModelType.KIND_OF_PHYSICAL_OBJECT,
      ModelType.INDIVIDUAL_PHYSICAL_OBJECT,
      PHYSICAL_OBJECT_MODEL_TYPES.KIND_OF_PHYSICAL_OBJECT,
      PHYSICAL_OBJECT_MODEL_TYPES.INDIVIDUAL_PHYSICAL_OBJECT,
      PHYSICAL_OBJECT_MODEL_TYPES.PHYSICAL_OBJECT,
    ];
  }

  validateModel(model: unknown): ValidationResult {
    return this.validator.validateModel(model);
  }

  /**
   * Generate comprehensive facts for physical object model
   */
  async generateFacts(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
    options: FactGenerationOptions = { preview: true, allowPartial: true },
  ): Promise<Fact[]> {
    this.logger.debug("Generating physical object facts", {
      preview: options.preview,
      allowPartial: options.allowPartial,
      modelName: model.name,
    });

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options.resolveNames !== false
        ? await this.resolveNames(uidsToResolve)
        : new Map<number, string>();

    const facts: Fact[] = [];

    // Generate core definition facts
    facts.push(
      ...(await this.generateDefinitionFacts(model, options, nameMap)),
    );

    // Generate alternative name facts
    facts.push(
      ...(await this.generateAlternativeNameFacts(model, options, nameMap)),
    );

    // Generate intrinsic aspect facts (most complex)
    facts.push(
      ...(await this.generateIntrinsicAspectFacts(model, options, nameMap)),
    );

    // Generate composition facts
    facts.push(
      ...(await this.generateCompositionFacts(model, options, nameMap)),
    );

    // Generate involvement facts
    facts.push(
      ...(await this.generateInvolvementFacts(model, options, nameMap)),
    );

    // Generate role facts
    facts.push(...(await this.generateRolesFacts(model, options, nameMap)));

    // Generate intended function facts
    facts.push(
      ...(await this.generateIntendedFunctionFacts(model, options, nameMap)),
    );

    // Generate possible characteristic facts
    facts.push(
      ...(await this.generatePossibleFacts(model, options, nameMap)),
    );

    this.logger.debug(
      `Generated ${facts.length} facts for physical object: ${model.name}`,
    );

    return facts;
  }

  /**
   * Collect all UIDs that need name resolution from the model
   */
  private collectUidsForResolution(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
  ): number[] {
    const uids: number[] = [];

    if (model.nature === "kind") {
      const kindModel = model as KindOfPhysicalObject;

      // Collect from supertypes
      uids.push(...(kindModel.supertypes || []));

      // Collect from aspects (handle both number and object references)
      kindModel.defining_qualitative_aspects?.forEach((ref) => {
        if (typeof ref === "number") uids.push(ref);
        else if (ref?.uid) uids.push(ref.uid);
      });

      // Collect from components
      kindModel.defining_components?.forEach((ref) => {
        if (typeof ref === "number") uids.push(ref);
        else if (ref?.uid) uids.push(ref.uid);
      });

      // Collect from roles
      kindModel.defining_roles?.forEach((ref) => {
        if (typeof ref === "number") uids.push(ref);
        else if (ref?.uid) uids.push(ref.uid);
      });

      // Collect from roles
      kindModel.defining_involvements?.forEach((ref) => {
        if (typeof ref === "number") uids.push(ref);
        else if (ref?.uid) uids.push(ref.uid);
      });

      // Collect from possible characteristics
      const possibleArrays = [
        (kindModel as any).possible_aspects,
        (kindModel as any).possible_components,
        (kindModel as any).possible_connections,
        (kindModel as any).possible_involvements,
        (kindModel as any).possible_roles,
      ];
      for (const arr of possibleArrays) {
        arr?.forEach((ref: any) => {
          if (typeof ref === "number") uids.push(ref);
          else if (ref?.uid) uids.push(ref.uid);
        });
      }

    } else if (model.nature === "individual") {
      const individualModel = model as IndividualPhysicalObject;

      // Collect from classifiers
      uids.push(...(individualModel.classifiers || []));

      // Collect from aspects
      individualModel.aspects?.forEach((ref) => {
        if (typeof ref === "number") uids.push(ref);
        else if (ref?.uid) uids.push(ref.uid);
      });

      // Collect from involvements
      individualModel.involvements?.forEach((ref) => {
        if (typeof ref === "number") uids.push(ref);
        else if (ref?.uid) uids.push(ref.uid);
      });

      // Collect from roles
      individualModel.roles?.forEach((ref) => {
        if (typeof ref === "number") uids.push(ref);
        else if (ref?.uid) uids.push(ref.uid);
      });
    }

    // Return deduplicated array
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
      this.logger.debug(`Resolving names for ${uids.length} UIDs`);
      const response = await this.nameReader.getNameBatch(uids, []);
      const nameMap = new Map<number, string>();

      response.names.forEach((item) => {
        nameMap.set(item.uid, item.name);
      });

      this.logger.debug(`Successfully resolved ${nameMap.size} names`);
      return nameMap;
    } catch (error) {
      this.logger.warn("Failed to resolve names, using placeholders", error);
      return new Map();
    }
  }

  /**
   * Generate core definition facts (specialization relationship)
   */
  private async generateDefinitionFacts(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];

    // For KindOfPhysicalObject, generate specialization facts
    if (model.nature === "kind") {
      const kindModel = model as KindOfPhysicalObject;

      if (
        !kindModel.uid ||
        !kindModel.name ||
        !kindModel.supertypes?.length ||
        !kindModel.definitions?.length
      ) {
        return facts;
      }

      // Generate facts for each supertype
      const supertypeNames = (model as any).supertypeNames || [];
      for (let i = 0; i < kindModel.supertypes.length; i++) {
        const supertypeUid = kindModel.supertypes[i];
        const supertypeName =
          supertypeNames[i] || nameMap.get(supertypeUid) || `Entity ${supertypeUid}`;

        // For each definition, create a specialization fact
        for (const definition of kindModel.definitions) {
          facts.push({
            lh_object_uid: kindModel.uid,
            lh_object_name: kindModel.name,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.SPECIALIZATION_UID,
            rel_type_name: "is a specialization of",
            rh_object_uid: supertypeUid,
            rh_object_name: supertypeName,
            full_definition: definition,
            partial_definition: definition,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
          });
        }
      }
    }
    // For IndividualPhysicalObject, generate classification facts
    else if (model.nature === "individual") {
      const individualModel = model as IndividualPhysicalObject;

      if (
        !individualModel.uid ||
        !individualModel.name ||
        !individualModel.classifiers?.length
      ) {
        return facts;
      }

      // Generate classification facts
      const classifierNames = (model as any).classifierNames || [];
      for (let i = 0; i < individualModel.classifiers.length; i++) {
        const classifierUid = individualModel.classifiers[i];
        const classifierName =
          classifierNames[i] || nameMap.get(classifierUid) || `Entity ${classifierUid}`;

        facts.push({
          lh_object_uid: individualModel.uid,
          lh_object_name: individualModel.name,
          rel_type_uid:
            PHYSICAL_OBJECT_RELATION_UIDS.CLASSIFICATION_UID || 1225, // is classified as a
          rel_type_name: "is classified as a",
          rh_object_uid: classifierUid,
          rh_object_name: classifierName,
          partial_definition: `${individualModel.name} is classified as a ${classifierName}`,
          collection_uid: options.collection?.uid,
          collection_name: options.collection?.name,
        });
      }
    }

    return facts;
  }

  /**
   * Generate facts for alternative names (synonyms, abbreviations, codes, inverses)
   */
  private async generateAlternativeNameFacts(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const alt_names = model.alt_names;

    if (!model.uid || !model.name || !alt_names) {
      return facts;
    }

    // Generate synonym facts
    if (alt_names.synonyms?.length) {
      for (const synonym of alt_names.synonyms) {
        if (synonym.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: synonym,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.SYNONYM_UID,
            rel_type_name: "is a synonym of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: `'${synonym}' is a synonym of '${model.name}'`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            language_uid: PHYSICAL_OBJECT_DEFAULTS.LANGUAGE_UID,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    // Generate abbreviation facts
    if (alt_names.abbrevs?.length) {
      for (const abbreviation of alt_names.abbrevs) {
        if (abbreviation.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: abbreviation,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.ABBREVIATION_UID,
            rel_type_name: "is an abbreviation of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: `'${abbreviation}' is an abbreviation of '${model.name}'`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            language_uid: PHYSICAL_OBJECT_DEFAULTS.LANGUAGE_UID,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    // Generate code facts
    if (alt_names.codes?.length) {
      for (const code of alt_names.codes) {
        if (code.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: code,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.CODE_UID,
            rel_type_name: "is a code for",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: `'${code}' is a code for '${model.name}'`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            language_uid: PHYSICAL_OBJECT_DEFAULTS.LANGUAGE_UID,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    // Generate inverse facts
    if (alt_names.inverses?.length) {
      for (const inverse of alt_names.inverses) {
        if (inverse.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: inverse,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.INVERSE_UID,
            rel_type_name: "is an inverse of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: `'${inverse}' is an inverse of '${model.name}'`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            language_uid: PHYSICAL_OBJECT_DEFAULTS.LANGUAGE_UID,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }

  /**
   * Generate complex intrinsic aspect facts
   * This is the most complex part with nested relationships
   */
  private async generateIntrinsicAspectFacts(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];

    // Handle KindOfPhysicalObject aspects
    if (model.nature === "kind") {
      const kindModel = model as KindOfPhysicalObject;

      // Generate facts for definitive kinds of aspects
      if (kindModel.defining_qualitative_aspects?.length) {
        const aspectNames = (model as any).defining_qualitative_aspects_names || [];
        const supertypeNames = (model as any).supertypeNames || [];

        for (let i = 0; i < kindModel.defining_qualitative_aspects.length; i++) {
          const aspectRef = kindModel.defining_qualitative_aspects[i];
          const aspectUid =
            typeof aspectRef === "number" ? aspectRef : aspectRef.uid;
          const aspectName =
            aspectNames[i] ||
            (typeof aspectRef === "number"
              ? nameMap.get(aspectRef) || `Entity ${aspectRef}`
              : aspectRef.name);

          const superName =
            supertypeNames[0] ||
            nameMap.get(kindModel.supertypes?.[0]) ||
            `Entity ${kindModel.supertypes?.[0]}`;

          facts.push({
            lh_object_uid: kindModel.uid,
            lh_object_name: kindModel.name,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.QUALIFIED_AS_UID,
            rel_type_name: "is by definition qualified as",
            rh_object_uid: aspectUid,
            rh_object_name: aspectName,
            partial_definition: `${kindModel.name} is by definition qualified as ${aspectName}`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
          });

          // Try to look up the conceptual aspect this qualifies — skip if not found
          try {
            const qualifierResult =
              await this.archivistService.getQualificationFact(aspectUid);
            if (qualifierResult?.[0]) {
              const qualifier = qualifierResult[0] as any;
              facts.push({
                lh_object_uid: kindModel.supertypes?.[0] || null,
                lh_object_name: superName,
                rel_type_uid: 5652,
                rel_type_name: "has subtypes that have as discriminating aspect a",
                rh_object_uid: qualifier.rh_object_uid || 0,
                rh_object_name: qualifier.rh_object_name || "unknown",
                partial_definition: `${superName} has subtypes discriminated by ${qualifier.rh_object_name || "unknown"}`,
                collection_uid: options.collection?.uid,
                collection_name: options.collection?.name,
              });
            }
          } catch (err) {
            this.logger.warn(`Could not resolve qualification for aspect ${aspectUid}: ${err.message}`);
          }
        }
      }

      // Generate facts for possible kinds of aspects
      // if (kindModel.possible_kinds_of_aspects?.length) {
      //   for (const aspectRef of kindModel.possible_kinds_of_aspects) {
      //     const aspectUid =
      //       typeof aspectRef === "number" ? aspectRef : aspectRef.uid;
      //     const aspectName =
      //       typeof aspectRef === "number"
      //         ? nameMap.get(aspectRef) || `aspect_${aspectRef}`
      //         : aspectRef.name;

      //     facts.push({
      //       lh_object_uid: kindModel.uid,
      //       lh_object_name: kindModel.name,
      //       rel_type_uid:
      //         PHYSICAL_OBJECT_RELATION_UIDS.POSSIBLE_ASPECT_UID || 1727,
      //       rel_type_name: "can have as aspect a",
      //       rh_object_uid: aspectUid,
      //       rh_object_name: aspectName,
      //       partial_definition: `${kindModel.name} can have as aspect a ${aspectName}`,
      //       collection_uid: options.collection?.uid,
      //       collection_name: options.collection?.name,
      //     });
      //   }
      // }

      // Generate facts for required kinds of aspects
      // if (kindModel.required_kinds_of_aspects?.length) {
      //   for (const aspectRef of kindModel.required_kinds_of_aspects) {
      //     const aspectUid =
      //       typeof aspectRef === "number" ? aspectRef : aspectRef.uid;
      //     const aspectName =
      //       typeof aspectRef === "number"
      //         ? nameMap.get(aspectRef) || `aspect_${aspectRef}`
      //         : aspectRef.name;

      //     facts.push({
      //       lh_object_uid: kindModel.uid,
      //       lh_object_name: kindModel.name,
      //       rel_type_uid:
      //         PHYSICAL_OBJECT_RELATION_UIDS.REQUIRED_ASPECT_UID || 4931,
      //       rel_type_name: "shall have as aspect a",
      //       rh_object_uid: aspectUid,
      //       rh_object_name: aspectName,
      //       partial_definition: `${kindModel.name} shall have as aspect a ${aspectName}`,
      //       collection_uid: options.collection?.uid,
      //       collection_name: options.collection?.name,
      //     });
      //   }
      // }
    }
    // Handle IndividualPhysicalObject aspects
    else if (model.nature === "individual") {
      const individualModel = model as IndividualPhysicalObject;
      const aspectNames = (model as any).aspectNames || [];

      if (individualModel.aspects?.length) {
        for (let i = 0; i < individualModel.aspects.length; i++) {
          const aspectRef = individualModel.aspects[i];
          const aspectUid =
            typeof aspectRef === "number" ? aspectRef : (aspectRef as any)?.uid;
          if (!aspectUid) continue;
          const aspectName =
            aspectNames[i] ||
            (typeof aspectRef === "number"
              ? nameMap.get(aspectRef) || `aspect-${aspectRef}`
              : (aspectRef as any).name);

          facts.push({
            lh_object_uid: individualModel.uid,
            lh_object_name: individualModel.name,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.HAS_ASPECT_UID,
            rel_type_name: "has as aspect",
            rh_object_uid: aspectUid,
            rh_object_name: aspectName,
            partial_definition: `${individualModel.name} has as aspect ${aspectName}`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            language_uid: PHYSICAL_OBJECT_DEFAULTS.LANGUAGE_UID,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }

  /**
   * Generate composition facts (part-whole relationships)
   */
  private async generateCompositionFacts(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];

    const kindModel = model as KindOfPhysicalObject;

    if (kindModel.defining_components?.length) {
      const compNames = (model as any).defining_components_names || [];
      for (let i = 0; i < kindModel.defining_components.length; i++) {
        const compRef = kindModel.defining_components[i];
        const compUid = typeof compRef === "number" ? compRef : compRef.uid;
        const compName =
          compNames[i] ||
          (typeof compRef === "number"
            ? nameMap.get(compRef) || `Entity ${compRef}`
            : compRef.name);

        facts.push({
          lh_object_uid: compUid,
          lh_object_name: compName,
          rel_type_uid: 5519, //PHYSICAL_OBJECT_RELATION_UIDS.IS_BY_DEFINITION_UID,
          rel_type_name: "is by definition a possible part of a",
          rh_object_uid: kindModel.uid,
          rh_object_name: kindModel.name,
          partial_definition: `${compName} is by definition a possible part of a ${kindModel.name}`,
          collection_uid: options.collection?.uid,
          collection_name: options.collection?.name,
        });
      }
    }
    return facts;
  }

  /**
   * Generate involvement facts (participation in occurrences)
   */
  private async generateInvolvementFacts(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];

    if (model.nature === "individual") {
      const individualModel = model as IndividualPhysicalObject;
      const involvementNames = (model as any).involvementNames || [];

      if (individualModel.involvements?.length) {
        for (let i = 0; i < individualModel.involvements.length; i++) {
          const invRef = individualModel.involvements[i];
          const invUid =
            typeof invRef === "number" ? invRef : (invRef as any)?.uid;
          if (!invUid) continue;
          const invName =
            involvementNames[i] ||
            (typeof invRef === "number"
              ? nameMap.get(invRef) || `occurrence-${invRef}`
              : (invRef as any).name);

          facts.push({
            lh_object_uid: individualModel.uid,
            lh_object_name: individualModel.name,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.IS_INVOLVED_IN_UID,
            rel_type_name: "is involved in",
            rh_object_uid: invUid,
            rh_object_name: invName,
            partial_definition: `${individualModel.name} is involved in ${invName}`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            language_uid: PHYSICAL_OBJECT_DEFAULTS.LANGUAGE_UID,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }

  private async generateRolesFacts(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];

    if (model.nature === "kind") {
      const kindModel = model as KindOfPhysicalObject;

      if (kindModel.defining_roles?.length) {
        const roleNames = (model as any).defining_roles_names || [];
        for (let i = 0; i < kindModel.defining_roles.length; i++) {
          const roleRef = kindModel.defining_roles[i];
          const roleUid = typeof roleRef === "number" ? roleRef : roleRef.uid;
          const roleName =
            roleNames[i] ||
            (typeof roleRef === "number"
              ? nameMap.get(roleRef) || `Entity ${roleRef}`
              : roleRef.name);

          facts.push({
            lh_object_uid: kindModel.uid,
            lh_object_name: kindModel.name,
            rel_type_uid: 5343,
            rel_type_name: "can by definition have a role as a",
            rh_object_uid: roleUid,
            rh_object_name: roleName,
            partial_definition: `${kindModel.name} can by definition have a role as a ${roleName}`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
          });
        }
      }
    } else if (model.nature === "individual") {
      const individualModel = model as IndividualPhysicalObject;
      const roleNames = (model as any).roleNames || [];

      if (individualModel.roles?.length) {
        for (let i = 0; i < individualModel.roles.length; i++) {
          const roleRef = individualModel.roles[i];
          const roleUid =
            typeof roleRef === "number" ? roleRef : (roleRef as any)?.uid;
          if (!roleUid) continue;
          const roleName =
            roleNames[i] ||
            (typeof roleRef === "number"
              ? nameMap.get(roleRef) || `role-${roleRef}`
              : (roleRef as any).name);

          facts.push({
            lh_object_uid: individualModel.uid,
            lh_object_name: individualModel.name,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.CAN_HAVE_ROLE_REL_TYPE_UID,
            rel_type_name: "can have a role as a",
            rh_object_uid: roleUid,
            rh_object_name: roleName,
            partial_definition: `${individualModel.name} can have a role as a ${roleName}`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            language_uid: PHYSICAL_OBJECT_DEFAULTS.LANGUAGE_UID,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }

  /**
   * Generate intended function facts
   */
  private async generateIntendedFunctionFacts(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];

    // Handle involvements for KindOfPhysicalObject
    if (model.nature === "kind") {
      const kindModel = model as KindOfPhysicalObject;

      // Generate facts for defining involvements (intended functions)
      if (kindModel.defining_involvements?.length) {
        const involvementNames = (model as any).defining_involvements_names || [];
        for (let i = 0; i < kindModel.defining_involvements.length; i++) {
          const involvementRef = kindModel.defining_involvements[i];
          const involvementUid =
            typeof involvementRef === "number"
              ? involvementRef
              : involvementRef.uid;
          const involvementName =
            involvementNames[i] ||
            (typeof involvementRef === "number"
              ? nameMap.get(involvementRef) || `Entity ${involvementRef}`
              : involvementRef.name);

          facts.push({
            lh_object_uid: kindModel.uid,
            lh_object_name: kindModel.name,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.INTENDED_FUNCTION_UID,
            rel_type_name: "has by definition as intended function a",
            rh_object_uid: involvementUid,
            rh_object_name: involvementName,
            partial_definition: `${kindModel.name} has by definition as intended function a ${involvementName}`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
          });
        }
      }
    }
    // Individual involvements are handled by generateInvolvementFacts()

    return facts;
  }

  /**
   * Generate facts for "possible" characteristics (non-defining associations)
   * These express what CAN be true of members of this kind, not what IS true by definition.
   */
  private async generatePossibleFacts(
    model: KindOfPhysicalObject | IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    if (model.nature !== "kind") return [];

    const facts: Fact[] = [];
    const kindModel = model as any; // possible_* fields are not on the strict type

    const possibleCategories: Array<{
      field: string;
      namesField: string;
      relTypeUid: number;
      relTypeName: string;
      lhIsKind: boolean; // true = kind is LH, false = item is LH
    }> = [
      {
        field: "possible_aspects",
        namesField: "possible_aspects_names",
        relTypeUid: 2069,
        relTypeName: "can have as aspect a",
        lhIsKind: true,
      },
      {
        field: "possible_components",
        namesField: "possible_components_names",
        relTypeUid: 1261,
        relTypeName: "can be a component of a",
        lhIsKind: false, // component is LH, kind is RH
      },
      {
        field: "possible_connections",
        namesField: "possible_connections_names",
        relTypeUid: 1407,
        relTypeName: "can be connected to a",
        lhIsKind: true,
      },
      {
        field: "possible_involvements",
        namesField: "possible_involvements_names",
        relTypeUid: 4648,
        relTypeName: "can involve a",
        lhIsKind: false, // occurrence is LH, kind is RH
      },
      {
        field: "possible_roles",
        namesField: "possible_roles_names",
        relTypeUid: 4714,
        relTypeName: "can have a role as a",
        lhIsKind: true,
      },
    ];

    for (const cat of possibleCategories) {
      const items = kindModel[cat.field] as number[] | undefined;
      const names = kindModel[cat.namesField] as string[] | undefined;

      if (!items?.length) continue;

      for (let i = 0; i < items.length; i++) {
        const itemRef = items[i];
        const itemUid = typeof itemRef === "number" ? itemRef : (itemRef as any).uid;
        const itemName =
          names?.[i] ||
          (typeof itemRef === "number"
            ? nameMap.get(itemRef) || `Entity ${itemRef}`
            : (itemRef as any).name);

        const lhUid = cat.lhIsKind ? kindModel.uid : itemUid;
        const lhName = cat.lhIsKind ? kindModel.name : itemName;
        const rhUid = cat.lhIsKind ? itemUid : kindModel.uid;
        const rhName = cat.lhIsKind ? itemName : kindModel.name;

        facts.push({
          lh_object_uid: lhUid,
          lh_object_name: lhName,
          rel_type_uid: cat.relTypeUid,
          rel_type_name: cat.relTypeName,
          rh_object_uid: rhUid,
          rh_object_name: rhName,
          partial_definition: `${lhName} ${cat.relTypeName} ${rhName}`,
          collection_uid: options.collection?.uid,
          collection_name: options.collection?.name,
        });
      }
    }

    return facts;
  }
}
