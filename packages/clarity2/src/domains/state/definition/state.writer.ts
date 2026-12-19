import { tempTaker } from "../../temp-uids";
import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../../../types/fact-generation.types";
import { PayloadOf, Uid } from "@relica/types";
import {
  BEING_IN_STATE,
  KIND_OF_STATE_ALT_NAME_RELATIONS,
  STATE_MODEL_TYPES,
  STATE_DEFAULTS,
} from "../shared/state.constants";
import { StateValidator } from "../shared/state.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { Named, Relation, definitionOf } from "../../kind-definition";
import { classificationFact } from "../../individual";
import type { FactOf } from "../../qualification";
import {
  numberReaders,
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

type UntaggedModel = { modelType?: never; [key: string]: unknown };

const isKindOfStatePayload = (model: unknown): model is KindOfStatePayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-state";

const isIndividualStatePayload = (
  model: unknown,
): model is IndividualStatePayload =>
  (model as { modelType?: unknown })?.modelType ===
  STATE_MODEL_TYPES.INDIVIDUAL_STATE;

const UNTAGGED_INDIVIDUAL =
  "An individual state is written from the Individual State form's payload (modelType individual-state)";

export const pickedEntities = (payload: KindOfStatePayload): Uid[] => [
  ...new Set(
    [...payload.supertypes, ...aspectEntities(payload.defining_aspects)].filter(
      Boolean,
    ),
  ),
];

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

  async checkModel(
    model: unknown,
    options: { visibleCollections?: Uid[] },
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
        : new Map<Uid, { nature: string; category: string }>();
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
      : new Map<Uid, { nature: string; category: string }>();
    const valuesOf = new Map<Uid, string[]>();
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
        : new Map<Uid, string>();
    const named = (uid: Uid): Named => ({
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

    const take = tempTaker(payload.uid, "The state's aspects and new values");
    facts.push(
      ...(await aspectRowFacts(fact, state, payload.aspects, {
        named,
        ...numberReaders(this.archivistService, this.nameReader, scope),
        take,
      })),
    );
    return facts;
  }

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
        : new Map<Uid, string>();
    const named = (uid: Uid): Named => ({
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
