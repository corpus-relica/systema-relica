import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  IndividualOccurrence,
} from "../shared/occurrence.types";
import { PayloadOf, definingInvolvement } from "@relica/types";
import {
  KIND_OF_OCCURRENCE_ALT_NAME_RELATIONS,
  OCCURRENCE_RELATION_UIDS,
  OCCURRENCE_MODEL_TYPES,
  OCCURRENCE_DEFAULTS,
} from "../shared/occurrence.constants";
import { OccurrenceValidator } from "../shared/occurrence.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { Named, Relation, definitionOf } from "../../kind-definition";
import {
  DEFINING_ASPECT_RELATIONS,
  INTRINSIC_ASPECT_UID,
  aspectEntities,
  aspectsWithNewValues,
  assertTempUidsLeft,
  discriminatingAspectFacts,
  possessedAspectFacts,
  writtenAspects,
} from "../../defining-aspect";

type KindOfOccurrencePayload = PayloadOf<"kind-of-occurrence">;

/**
 * The Kind of Occurrence form's payload (#1114). Clarity2 refuses a model
 * with this tag whose shape doesn't match it before any writer runs, so the
 * tag is enough here.
 */
const isKindOfOccurrencePayload = (
  model: unknown,
): model is KindOfOccurrencePayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-occurrence";

/**
 * A model without a payload tag: an individual, until its form adopts a
 * payload (#1119). `IndividualOccurrence` is `any`, so this is what keeps a
 * misspelt Kind of Occurrence payload from passing as an untyped model.
 */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/** The existing entities a payload names; the new kind is not one of them. */
export const pickedEntities = (payload: KindOfOccurrencePayload): number[] => [
  ...new Set(
    [
      ...payload.supertypes,
      ...aspectEntities(payload.defining_aspects),
      ...payload.defining_involvements.map((i) => i.kind),
    ].filter(Boolean),
  ),
];

/**
 * Occurrence Writer
 *
 * A kind of occurrence is written from the Kind of Occurrence form's payload
 * (#1114, docs/dev/modelling-expressions.md), with the new kind on the LH of
 * its definition facts:
 * - its specializations (1146), with the library's definition split;
 * - its defining aspects, as Kind of Physical Object writes them (#1110);
 * - its defining involvements, occurrence first (DEFINING_INVOLVEMENTS);
 * - its synonyms, abbreviations, codes, noun forms and active forms.
 *
 * An individual still takes the untyped path until the Individual
 * Occurrence form adopts a payload (#1119): 1225 per classifier, the period
 * (4872) and the place (5083), occurrence first (#1108).
 */
@Injectable()
export class OccurrenceWriter implements FactGenerator {
  private readonly logger = new Logger(OccurrenceWriter.name);

  constructor(
    private readonly validator: OccurrenceValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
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

  /**
   * The Kind of Occurrence checks (#1114), with each picked entity's nature,
   * category and name from the caller's collections. Untagged models keep
   * validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isKindOfOccurrencePayload(model)) return this.validateModel(model);

    const uids = pickedEntities(model);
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
    // A new value must not repeat one of its aspect's values.
    const valuesOf = new Map<number, string[]>();
    for (const aspect of aspectsWithNewValues(model.defining_aspects)) {
      valuesOf.set(
        aspect,
        await this.archivistService.getQualificationNames(
          aspect,
          options.visibleCollections ?? [],
        ),
      );
    }
    return this.validator.checkKindOfOccurrence(model, {
      metadata,
      names,
      valuesOf,
    });
  }

  async generateFacts(
    model: KindOfOccurrencePayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (isKindOfOccurrencePayload(model)) {
      const facts = await this.kindOfOccurrenceFacts(model, options);
      this.logger.debug(
        `Generated ${facts.length} facts for kind of occurrence: ${model.name}`,
      );
      return facts;
    }
    if (model.nature === "kind") {
      throw new Error(
        "A kind of occurrence is written from the Kind of Occurrence form's payload (modelType kind-of-occurrence)",
      );
    }

    // Untyped until the Individual Occurrence form adopts a payload (#1119).
    const untyped: IndividualOccurrence = model;

    // Validate but don't block — form models carry extra fields (modelType, meta, alt_names)
    // that the strict Zod schema doesn't know about. Log warnings instead of throwing.
    const validation = this.validateModel(untyped);
    if (!validation.valid) {
      this.logger.warn(
        `Occurrence model validation warnings: ${validation.errors.join(", ")}`,
      );
    }

    this.logger.debug(`Generating facts for occurrence model: ${untyped.name}`);

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(untyped);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(
            uidsToResolve,
            options?.visibleCollections,
          )
        : new Map<number, string>();

    const facts: Fact[] = [];

    try {
      if (untyped.nature === "individual") {
        const individualFacts = await this.generateIndividualOccurrenceFacts(
          untyped,
          options,
          nameMap,
        );
        facts.push(...individualFacts);
      }

      this.logger.debug(
        `Generated ${facts.length} facts for occurrence: ${untyped.name}`,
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
   * A new kind of occurrence, in this order: its specializations, the
   * supertypes' discriminating aspects, its alternative names, its defining
   * aspects and its defining involvements. Rows left empty are skipped; the
   * form's checks report them.
   */
  private async kindOfOccurrenceFacts(
    payload: KindOfOccurrencePayload,
    options: FactGenerationOptions | undefined,
  ): Promise<Fact[]> {
    const { collection } = payload.meta;
    const R = DEFINING_ASPECT_RELATIONS;

    const supertypes = payload.supertypes
      .map((uid, i) => ({ uid, clause: payload.definitions[i] ?? "" }))
      .filter((s) => s.uid);
    const aspects = writtenAspects(payload.defining_aspects);
    const involvements = payload.defining_involvements.flatMap((row) => {
      const involvement = definingInvolvement(row.relation);
      return involvement && row.kind
        ? [{ ...involvement, kind: row.kind }]
        : [];
    });

    assertTempUidsLeft(payload.uid, aspects);

    const uidsToResolve = [
      ...supertypes.map((s) => s.uid),
      ...aspectEntities(aspects),
      ...involvements.map((i) => i.kind),
      ...(aspects.length ? [INTRINSIC_ASPECT_UID] : []),
    ];
    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(
            [...new Set(uidsToResolve)],
            options?.visibleCollections,
          )
        : new Map<number, string>();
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

    const kind: Named = { uid: payload.uid, name: payload.name.trim() };
    const facts: Fact[] = [];

    for (const { uid, clause } of supertypes) {
      const supertype = named(uid);
      facts.push(
        fact(
          kind,
          R.SPECIALIZATION,
          supertype,
          definitionOf(supertype.name, clause),
        ),
      );
    }

    facts.push(
      ...(await discriminatingAspectFacts(
        supertypes.map((s) => s.uid),
        aspects,
        async (uid) =>
          (
            await this.archivistService.getFactsWithExactRelation(
              uid,
              R.DISCRIMINATING_ASPECT.uid,
              options?.visibleCollections ?? [],
            )
          ).map((f) => f.rh_object_uid),
        named,
        fact,
      )),
    );

    for (const [key, rel] of Object.entries(
      KIND_OF_OCCURRENCE_ALT_NAME_RELATIONS,
    )) {
      for (const altName of payload.alt_names[
        key as keyof typeof KIND_OF_OCCURRENCE_ALT_NAME_RELATIONS
      ]) {
        const alias = altName.trim();
        if (!alias) continue;
        facts.push(
          fact({ uid: kind.uid, name: alias }, rel, kind, {
            approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
          }),
        );
      }
    }

    facts.push(...possessedAspectFacts(kind, aspects, named, fact));

    // Occurrence first, as the roles say (4648: role-1 is the occurrence),
    // with the phrase that reads that way (#1114 D1).
    for (const { relation, phrase, kind: involved } of involvements) {
      facts.push(fact(kind, { uid: relation, phrase }, named(involved)));
    }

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
        rel_type_uid: OCCURRENCE_RELATION_UIDS.PERIOD_OF_OCCURRENCE_UID,
        rel_type_name: "occurs during",
        rh_object_uid: periodUid,
        rh_object_name: periodName || nameMap.get(periodUid) || `Entity ${periodUid}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        partial_definition: `${model.name} occurs during ${periodName || ''}`,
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
        rel_type_uid: OCCURRENCE_RELATION_UIDS.PLACE_OF_OCCURRENCE_UID,
        rel_type_name: "has as place of occurrence",
        rh_object_uid: placeUid,
        rh_object_name: placeName || nameMap.get(placeUid) || `Entity ${placeUid}`,
        collection_uid: collectionUid,
        collection_name: collectionName,
        partial_definition: `${model.name} has as place of occurrence ${placeName || ""}`,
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
    model: IndividualOccurrence,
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
  private collectUidsForResolution(model: IndividualOccurrence): number[] {
    const uids: number[] = [];

    if (model.nature === "individual") {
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

}
