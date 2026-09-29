import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../shared/aspect.types";
import { KindOfAspect, IndividualAspect, PayloadOf } from "@relica/types";
import {
  ASPECT_RELATION_UIDS,
  ASPECT_MODEL_TYPES,
  ASPECT_DEFAULTS,
  KIND_OF_ASPECT_RELATIONS,
} from "../shared/aspect.constants";
import { AspectValidator } from "../shared/aspect.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import {
  MAX_TEMP_UID,
  Named,
  Relation,
  definitionOf,
} from "../../kind-definition";

type KindOfAspectPayload = PayloadOf<"kind-of-aspect">;

/**
 * The Kind of Aspect form's payload (#1106). Clarity2 refuses a model with
 * this tag whose shape doesn't match it before any writer runs, so the tag
 * is enough here. Legacy `aspect` and Qualify Information's
 * `qualitative-aspect` models take the untyped path until they adopt one.
 */
const isKindOfAspectPayload = (model: unknown): model is KindOfAspectPayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-aspect";

/**
 * Aspect Writer
 * Handles fact generation for aspect models
 * Renamed from AspectGenerationService as part of domains-first refactoring
 *
 * A kind of aspect is written from the Kind of Aspect form's payload (#1111,
 * docs/dev/modelling-expressions.md): its specializations (1146), its
 * alternative names and the values the form adds (1726). Untyped models take
 * the legacy path: Individual Aspect (#1118) and Qualify Information, whose
 * `type: "qualitative"` model writes 1726 (#1123).
 */
@Injectable()
export class AspectWriter implements FactGenerator {
  private readonly logger = new Logger(AspectWriter.name);
  private tempUidCounter = 1;

  constructor(
    private readonly validator: AspectValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return (
      modelType === ASPECT_MODEL_TYPES.KIND_OF_ASPECT ||
      modelType === ASPECT_MODEL_TYPES.INDIVIDUAL_ASPECT
    );
  }

  getSupportedTypes(): string[] {
    return [
      ASPECT_MODEL_TYPES.KIND_OF_ASPECT,
      ASPECT_MODEL_TYPES.INDIVIDUAL_ASPECT,
    ];
  }

  validateModel(model: unknown): ValidationResult {
    return this.validator.validateModel(model);
  }

  /**
   * The Kind of Aspect checks (#1111), with each supertype's category and
   * name from the caller's collections. Untyped models keep validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isKindOfAspectPayload(model)) return this.validateModel(model);

    const uids = [...new Set(model.supertypes.filter(Boolean))];
    const names = await this.nameReader.resolveNames(
      uids,
      options.visibleCollections,
    );
    const metadata = uids.length
      ? await this.archivistService.getEntitiesMetadata(
          uids,
          options.visibleCollections ?? [],
        )
      : new Map<number, { nature: string; category: string }>();
    return this.validator.checkKindOfAspect(model, { metadata, names });
  }

  async generateFacts(
    model: KindOfAspectPayload | KindOfAspect | IndividualAspect,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating aspect facts", { modelName: model.name, nature: model.nature });

    if (isKindOfAspectPayload(model)) {
      const nameMap =
        options?.resolveNames !== false
          ? await this.nameReader.resolveNames(
              [...new Set(model.supertypes.filter(Boolean))],
              options?.visibleCollections,
            )
          : new Map<number, string>();
      const facts = this.kindOfAspectFacts(model, nameMap);
      this.logger.debug(
        `Generated ${facts.length} facts for aspect: ${model.name}`,
      );
      return facts;
    }

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(model);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(
            uidsToResolve,
            options?.visibleCollections,
          )
        : new Map<number, string>();

    const facts: Fact[] = [];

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
      facts.push(
        ...this.supertypeFacts(
          kindModel,
          (kindModel.supertypes || []).map((uid, i) => ({
            uid,
            name: supertypeNames[i] || nameMap.get(uid) || `Entity ${uid}`,
          })),
          kindModel.definitions || [],
          (model as any).type === "qualitative",
          collectionUid,
          collectionName,
        ),
      );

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
   * A new kind of aspect (#1111), in this order: its specializations, its
   * alternative names, and the values the form adds, with temp UIDs after
   * the kind's in row order. Rows left empty are skipped; the form's checks
   * report them.
   */
  private kindOfAspectFacts(
    payload: KindOfAspectPayload,
    nameMap: Map<number, string>,
  ): Fact[] {
    const { collection } = payload.meta;
    const R = KIND_OF_ASPECT_RELATIONS;

    const supertypes = payload.supertypes
      .map((uid, i) => ({ uid, clause: payload.definitions[i] ?? "" }))
      .filter((s) => s.uid);
    const values = payload.values.filter((v) => v.name.trim());

    if (payload.uid + values.length > MAX_TEMP_UID) {
      throw new Error(
        `A kind of aspect can have at most ${MAX_TEMP_UID - payload.uid} new values in one submit`,
      );
    }

    const named = (uid: number): Named => ({
      uid,
      name: nameMap.get(uid) || `Entity ${uid}`,
    });
    const fact = (
      lh: Named,
      rel: Relation,
      rh: Named,
      extra: Partial<Fact> = {},
    ): Fact => ({
      lh_object_uid: lh.uid,
      lh_object_name: lh.name,
      rel_type_uid: rel.uid,
      rel_type_name: rel.phrase,
      rh_object_uid: rh.uid,
      rh_object_name: rh.name,
      partial_definition: "",
      collection_uid: collection.uid,
      collection_name: collection.name,
      ...extra,
    });

    const aspect: Named = { uid: payload.uid, name: payload.name };
    const facts: Fact[] = [];

    for (const { uid, clause } of supertypes) {
      const supertype = named(uid);
      facts.push(
        fact(
          aspect,
          R.SPECIALIZATION,
          supertype,
          definitionOf(supertype.name, clause),
        ),
      );
    }

    facts.push(
      ...this.generateAlternativeNameFacts(
        payload,
        collection.uid,
        collection.name,
      ),
    );

    values.forEach((v, i) => {
      const value: Named = { uid: payload.uid + 1 + i, name: v.name.trim() };
      facts.push(
        fact(
          value,
          R.QUALIFICATION,
          aspect,
          definitionOf(aspect.name, v.definition),
        ),
      );
    });

    return facts;
  }

  /**
   * One fact per supertype and definition: 1146 (is a specialization of),
   * or 1726 (is a qualification of) for a qualitative aspect.
   */
  private supertypeFacts(
    subject: { uid: number; name: string },
    supertypes: { uid: number; name: string }[],
    definitions: string[],
    qualitative: boolean,
    collectionUid: number,
    collectionName: string,
  ): Fact[] {
    const facts: Fact[] = [];
    for (const supertype of supertypes) {
      for (const definition of definitions) {
        facts.push({
          lh_object_uid: subject.uid,
          lh_object_name: subject.name,
          rel_type_uid: qualitative
            ? 1726
            : ASPECT_RELATION_UIDS.SPECIALIZATION_UID,
          rel_type_name: qualitative
            ? "is a qualification of"
            : "is a specialization of",
          rh_object_uid: supertype.uid,
          rh_object_name: supertype.name,
          collection_uid: collectionUid,
          collection_name: collectionName,
          partial_definition: definition,
          full_definition: definition,
          approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }
    return facts;
  }

  /**
   * Generate facts for alternative names (synonyms, abbreviations, codes, inverses)
   */
  private generateAlternativeNameFacts(
    model: Pick<KindOfAspect, "uid" | "name" | "alt_names">,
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
    model: KindOfAspectPayload | KindOfAspect | IndividualAspect,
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

}
