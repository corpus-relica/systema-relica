import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../../../types/fact-generation.types";
import { PayloadOf } from "@relica/types";
import {
  KIND_OF_INFORMATION_ALT_NAME_RELATIONS,
  KIND_OF_INFORMATION_RELATIONS,
  INFORMATION_MODEL_TYPES,
  INFORMATION_DEFAULTS,
} from "../shared/information.constants";
import { InformationValidator } from "../shared/information.validator";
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

type KindOfInformationPayload = PayloadOf<"kind-of-information">;

/** A model without a payload tag (detected as a kind of information). */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Kind of Information form's payload (#1116). Clarity2 refuses a model
 * with this tag whose shape doesn't match it before any writer runs, so the
 * tag is enough here.
 */
const isKindOfInformationPayload = (
  model: unknown,
): model is KindOfInformationPayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-information";

/** The existing entities a payload names; the new kind is not one of them. */
export const pickedEntities = (payload: KindOfInformationPayload): number[] => [
  ...new Set(
    [
      ...payload.supertypes,
      ...payload.about,
      ...aspectEntities(payload.defining_aspects),
    ].filter(Boolean),
  ),
];

/**
 * Kind of Information Writer
 *
 * A kind of information is written from the Kind of Information form's
 * payload (#1116, docs/dev/modelling-expressions.md):
 * - its specializations (1146), with the library's definition split;
 * - its defining aspects, as Kind of Physical Object writes them (#1110);
 * - its synonyms, abbreviations and codes;
 * - what it is about by definition (5620), information first, the way the
 *   library stores it.
 * A piece of information is a kind of information too, written by the
 * Information form's `PieceOfInformationWriter` (#1121).
 */
@Injectable()
export class KindOfInformationWriter implements FactGenerator {
  private readonly logger = new Logger(KindOfInformationWriter.name);

  constructor(
    private readonly validator: InformationValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return modelType === INFORMATION_MODEL_TYPES.KIND_OF_INFORMATION;
  }

  getSupportedTypes(): string[] {
    return [INFORMATION_MODEL_TYPES.KIND_OF_INFORMATION];
  }

  validateModel(model: unknown): ValidationResult {
    return this.validator.validateModel(model);
  }

  /**
   * The Kind of Information checks (#1116), with each picked entity's
   * nature, category and name from the caller's collections. Untagged models
   * are refused by validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isKindOfInformationPayload(model)) return this.validateModel(model);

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
    return this.validator.checkKindOfInformation(model, {
      metadata,
      names,
      valuesOf,
    });
  }

  async generateFacts(
    model: KindOfInformationPayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isKindOfInformationPayload(model)) {
      throw new Error(
        "A kind of information is written from the Kind of Information form's payload (modelType kind-of-information)",
      );
    }
    const facts = await this.kindOfInformationFacts(model, options);
    this.logger.debug(
      `Generated ${facts.length} facts for kind of information: ${model.name}`,
    );
    return facts;
  }

  /**
   * A new kind of information, in Kind of Occurrence's order: its
   * specializations, the supertypes' discriminating aspects, its alternative
   * names, its defining aspects and what it is about. Rows left empty are
   * skipped; the form's checks report them.
   */
  private async kindOfInformationFacts(
    payload: KindOfInformationPayload,
    options: FactGenerationOptions | undefined,
  ): Promise<Fact[]> {
    const { collection } = payload.meta;
    const R = DEFINING_ASPECT_RELATIONS;

    const supertypes = payload.supertypes
      .map((uid, i) => ({ uid, clause: payload.definitions[i] ?? "" }))
      .filter((s) => s.uid);
    const subjects = [...new Set(payload.about.filter(Boolean))];
    const aspects = writtenAspects(payload.defining_aspects);

    assertTempUidsLeft(payload.uid, aspects);

    const uidsToResolve = [
      ...supertypes.map((s) => s.uid),
      ...subjects,
      ...aspectEntities(aspects),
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
      KIND_OF_INFORMATION_ALT_NAME_RELATIONS,
    )) {
      for (const altName of payload.alt_names[
        key as keyof typeof KIND_OF_INFORMATION_ALT_NAME_RELATIONS
      ]) {
        const alias = altName.trim();
        if (!alias) continue;
        facts.push(
          fact({ uid: kind.uid, name: alias }, rel, kind, {
            approval_status: INFORMATION_DEFAULTS.APPROVAL_STATUS,
          }),
        );
      }
    }

    facts.push(...possessedAspectFacts(kind, aspects, named, fact));

    for (const subject of subjects) {
      facts.push(
        fact(kind, KIND_OF_INFORMATION_RELATIONS.ABOUT, named(subject)),
      );
    }

    return facts;
  }
}
