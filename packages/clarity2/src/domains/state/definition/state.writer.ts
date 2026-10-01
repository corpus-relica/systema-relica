import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../../../types/fact-generation.types";
import { PayloadOf } from "@relica/types";
import {
  BEING_IN_STATE,
  KIND_OF_STATE_ALT_NAME_RELATIONS,
  STATE_MODEL_TYPES,
  STATE_DEFAULTS,
} from "../shared/state.constants";
import { StateValidator } from "../shared/state.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import {
  MAX_TEMP_UID,
  Named,
  Relation,
  definitionOf,
} from "../../kind-definition";
import { classificationFact } from "../../individual";
import type { FactOf } from "../../qualification";
import {
  NUMBER_KIND,
  aspectRowFacts,
  aspectRowPicks,
  lookUpAspectRows,
} from "../../individual-aspect";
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
type IndividualStatePayload = PayloadOf<"individual-state">;

/** A model without a payload tag (detected as a kind of state). */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Kind of State form's payload (#1115). Clarity2 refuses a model with
 * this tag whose shape doesn't match it before any writer runs, so the tag
 * is enough here.
 */
const isKindOfStatePayload = (model: unknown): model is KindOfStatePayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-state";

/** The Individual State form's payload (#1120), likewise. */
const isIndividualStatePayload = (
  model: unknown,
): model is IndividualStatePayload =>
  (model as { modelType?: unknown })?.modelType ===
  STATE_MODEL_TYPES.INDIVIDUAL_STATE;

const UNTAGGED_INDIVIDUAL =
  "An individual state is written from the Individual State form's payload (modelType individual-state)";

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
 * An individual state is written from the Individual State form's payload
 * (#1120) as `enterState` writes one: `state > 1225 > kind` and `object >
 * 5448 "is in state" > state`, and the aspects the state has, as Individual
 * Physical Object writes its aspects. It has no time and no order; how
 * states are timed and ordered is #1191.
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
    return (
      modelType === STATE_MODEL_TYPES.KIND_OF_STATE ||
      modelType === STATE_MODEL_TYPES.INDIVIDUAL_STATE
    );
  }

  getSupportedTypes(): string[] {
    return [
      STATE_MODEL_TYPES.KIND_OF_STATE,
      STATE_MODEL_TYPES.INDIVIDUAL_STATE,
    ];
  }

  validateModel(model: unknown): ValidationResult {
    if (isIndividualStatePayload(model)) {
      return { valid: true, errors: [], warnings: [] };
    }
    if ((model as { nature?: unknown })?.nature === "individual") {
      return { valid: false, errors: [UNTAGGED_INDIVIDUAL], warnings: [] };
    }
    return this.validator.validateModel(model);
  }

  /**
   * The Kind of State checks (#1115) and the Individual State checks
   * (#1120), with each picked entity's nature, category and name, and each
   * aspect row's picks, from the caller's collections. Untagged models are
   * refused by validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (isIndividualStatePayload(model)) {
      const uids = [...new Set([model.object, model.kind].filter(Boolean))];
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
      const aspects = await lookUpAspectRows(
        model.aspects,
        options.visibleCollections,
        {
          nameReader: this.nameReader,
          archivistService: this.archivistService,
        },
      );
      return this.validator.checkIndividualState(
        model,
        { metadata, names },
        aspects,
      );
    }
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
    model: KindOfStatePayload | IndividualStatePayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (isIndividualStatePayload(model)) {
      const facts = await this.individualStateFacts(model, options);
      this.logger.debug(
        `Generated ${facts.length} facts for individual state: ${model.name}`,
      );
      return facts;
    }
    if ((model as { nature?: unknown }).nature === "individual") {
      throw new Error(UNTAGGED_INDIVIDUAL);
    }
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
   * An individual state (#1120), as `enterState` writes it: its
   * classification (the description, if any, in both definition columns),
   * then `object > 5448 "is in state" > state`, then each aspect it has
   * (its classification, possession and value). A fact whose pick is still
   * missing is left out; the form's checks report it. The state has `uid`;
   * each aspect, and a new quality or number, takes the next temporary UID.
   */
  private async individualStateFacts(
    payload: IndividualStatePayload,
    options: FactGenerationOptions | undefined,
  ): Promise<Fact[]> {
    const { collection } = payload.meta;
    const scope = options?.visibleCollections ?? [];
    const uids = [
      ...new Set(
        [
          payload.object,
          payload.kind,
          ...aspectRowPicks(payload.aspects),
        ].filter(Boolean),
      ),
    ];
    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(uids, options?.visibleCollections)
        : new Map<number, string>();
    const named = (uid: number): Named => ({
      uid,
      name: nameMap.get(uid) || `Entity ${uid}`,
    });
    const fact: FactOf = (lh, rel, rh, extra = {}) => ({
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

    const state: Named = { uid: payload.uid, name: payload.name.trim() };
    const facts: Fact[] = [];
    if (payload.kind) {
      facts.push(
        classificationFact(
          fact,
          state,
          named(payload.kind),
          payload.description,
        ),
      );
    }
    if (payload.object) {
      facts.push(fact(named(payload.object), BEING_IN_STATE, state));
    }

    let next = payload.uid + 1;
    const take = () => {
      if (next > MAX_TEMP_UID) {
        throw new Error(
          `The state's aspects and new values need temporary UIDs up to ${MAX_TEMP_UID}; there are too many.`,
        );
      }
      return next++;
    };
    facts.push(
      ...(await aspectRowFacts(fact, state, payload.aspects, {
        named,
        findNumber: (text) =>
          this.archivistService.findValueByName(NUMBER_KIND.uid, text, scope),
        take,
      })),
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
