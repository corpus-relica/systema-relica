import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../../../types/fact-generation.types";
import { PayloadOf } from "@relica/types";
import {
  KIND_OF_STATE_ALT_NAME_RELATIONS,
  STATE_MODEL_TYPES,
  STATE_DEFAULTS,
} from "../shared/state.constants";
import { StateValidator } from "../shared/state.validator";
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

type KindOfStatePayload = PayloadOf<"kind-of-state">;

/** A model without a payload tag (detected as a kind of state). */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Kind of State form's payload (#1115). Clarity2 refuses a model with
 * this tag whose shape doesn't match it before any writer runs, so the tag
 * is enough here.
 */
const isKindOfStatePayload = (model: unknown): model is KindOfStatePayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-state";

/** The existing entities a payload names; the new kind is not one of them. */
export const pickedEntities = (payload: KindOfStatePayload): number[] => [
  ...new Set(
    [...payload.supertypes, ...aspectEntities(payload.defining_aspects)].filter(
      Boolean,
    ),
  ),
];

/**
 * State Writer
 *
 * A kind of state is written from the Kind of State form's payload (#1115,
 * docs/dev/modelling-expressions.md), with the new kind on the LH of its
 * definition facts:
 * - its specializations (1146), with the library's definition split;
 * - its defining aspects, as Kind of Physical Object writes them (#1110);
 * - its synonyms, abbreviations and codes.
 * The Kind of State form is the only source of state models. An individual
 * state is what `enterState` writes (#1120).
 */
@Injectable()
export class StateWriter implements FactGenerator {
  private readonly logger = new Logger(StateWriter.name);

  constructor(
    private readonly validator: StateValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return modelType === STATE_MODEL_TYPES.KIND_OF_STATE;
  }

  getSupportedTypes(): string[] {
    return [STATE_MODEL_TYPES.KIND_OF_STATE];
  }

  validateModel(model: unknown): ValidationResult {
    return this.validator.validateModel(model);
  }

  /**
   * The Kind of State checks (#1115), with each picked entity's nature,
   * category and name from the caller's collections. Untagged models are
   * refused by validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isKindOfStatePayload(model)) return this.validateModel(model);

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
    return this.validator.checkKindOfState(model, {
      metadata,
      names,
      valuesOf,
    });
  }

  async generateFacts(
    model: KindOfStatePayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isKindOfStatePayload(model)) {
      throw new Error(
        "A kind of state is written from the Kind of State form's payload (modelType kind-of-state)",
      );
    }
    const facts = await this.kindOfStateFacts(model, options);
    this.logger.debug(
      `Generated ${facts.length} facts for kind of state: ${model.name}`,
    );
    return facts;
  }

  /**
   * A new kind of state, in this order: its specializations, the
   * supertypes' discriminating aspects, its alternative names and its
   * defining aspects. Rows left empty are skipped; the form's checks report
   * them.
   */
  private async kindOfStateFacts(
    payload: KindOfStatePayload,
    options: FactGenerationOptions | undefined,
  ): Promise<Fact[]> {
    const { collection } = payload.meta;
    const R = DEFINING_ASPECT_RELATIONS;

    const supertypes = payload.supertypes
      .map((uid, i) => ({ uid, clause: payload.definitions[i] ?? "" }))
      .filter((s) => s.uid);
    const aspects = writtenAspects(payload.defining_aspects);

    assertTempUidsLeft(payload.uid, aspects);

    const uidsToResolve = [
      ...supertypes.map((s) => s.uid),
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

    for (const [key, rel] of Object.entries(KIND_OF_STATE_ALT_NAME_RELATIONS)) {
      for (const altName of payload.alt_names[
        key as keyof typeof KIND_OF_STATE_ALT_NAME_RELATIONS
      ]) {
        const alias = altName.trim();
        if (!alias) continue;
        facts.push(
          fact({ uid: kind.uid, name: alias }, rel, kind, {
            approval_status: STATE_DEFAULTS.APPROVAL_STATUS,
          }),
        );
      }
    }

    facts.push(...possessedAspectFacts(kind, aspects, named, fact));

    return facts;
  }
}
