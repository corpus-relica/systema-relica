import { tempAfter, tempsLeftAfter } from "../../temp-uids";
import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../shared/aspect.types";
import { PayloadOf, Uid } from "@relica/types";
import {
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
import { FactOf, qualificationFact } from "../../qualification";
import {
  numberReaders,
  individualAspectFacts,
  lookUpAspectPicks,
  resolveAspectValue,
} from "../../individual-aspect";

type KindOfAspectPayload = PayloadOf<"kind-of-aspect">;
type IndividualAspectPayload = PayloadOf<"individual-aspect">;

/** A model without a payload tag. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Kind of Aspect form's payload (#1106). Clarity2 refuses a model with
 * this tag whose shape doesn't match it before any writer runs, so the tag
 * is enough here. A model without a tag is refused (#1247).
 */
const isKindOfAspectPayload = (model: unknown): model is KindOfAspectPayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-aspect";

/** The Individual Aspect form's payload (#1118), likewise. */
const isIndividualAspectPayload = (
  model: unknown,
): model is IndividualAspectPayload =>
  (model as { modelType?: unknown })?.modelType ===
  ASPECT_MODEL_TYPES.INDIVIDUAL_ASPECT;

const UNTAGGED_INDIVIDUAL =
  "Aspects of individuals are written from the Individual Aspect form's payload (modelType individual-aspect)";

const UNTAGGED_KIND =
  "A kind of aspect is written from the Kind of Aspect form's payload (modelType kind-of-aspect)";

/**
 * Aspect Writer
 * Handles fact generation for aspect models
 * Renamed from AspectGenerationService as part of domains-first refactoring
 *
 * A kind of aspect is written from the Kind of Aspect form's payload (#1111,
 * docs/dev/modelling-expressions.md): its specializations (1146), its
 * alternative names and the values the form adds (1726). An aspect of an
 * individual is written from the Individual Aspect form's payload (#1118)
 * by the shared `domains/individual-aspect.ts`: its classification, its
 * possession and its value. New values of an existing kind are written by
 * QualifyAspectWriter (#1122) and, for kinds of information, the
 * information domain's QualifyInformationWriter (#1123).
 */
@Injectable()
export class AspectWriter implements FactGenerator {
  private readonly logger = new Logger(AspectWriter.name);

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

  /** Any model that isn't one of the two payloads is refused (#1247). */
  validateModel(model: unknown): ValidationResult {
    if (isIndividualAspectPayload(model) || isKindOfAspectPayload(model)) {
      return { valid: true, errors: [], warnings: [] };
    }
    const untagged =
      (model as { nature?: unknown })?.nature === "individual"
        ? UNTAGGED_INDIVIDUAL
        : UNTAGGED_KIND;
    return { valid: false, errors: [untagged], warnings: [] };
  }

  /**
   * The Kind of Aspect checks (#1111), with each supertype's category and
   * name from the caller's collections, and the Individual Aspect checks
   * (#1118). Any other model is refused by validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: Uid[] },
  ): Promise<ValidationResult> {
    if (isIndividualAspectPayload(model)) {
      const picked = await lookUpAspectPicks(
        model,
        options.visibleCollections,
        {
          nameReader: this.nameReader,
          archivistService: this.archivistService,
        },
      );
      return this.validator.checkIndividualAspect(model, picked);
    }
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
      : new Map<Uid, { nature: string; category: string }>();
    return this.validator.checkKindOfAspect(model, { metadata, names });
  }

  async generateFacts(
    model: KindOfAspectPayload | IndividualAspectPayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating aspect facts", {
      modelName: model.name,
      nature: model.nature,
    });

    if (isIndividualAspectPayload(model)) {
      const facts = await this.individualAspectFacts(model, options);
      this.logger.debug(
        `Generated ${facts.length} facts for individual aspect: ${model.name}`,
      );
      return facts;
    }
    if (model.nature === "individual") throw new Error(UNTAGGED_INDIVIDUAL);

    if (!isKindOfAspectPayload(model)) throw new Error(UNTAGGED_KIND);

    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(
            [...new Set(model.supertypes.filter(Boolean))],
            options?.visibleCollections,
          )
        : new Map<Uid, string>();
    const facts = this.kindOfAspectFacts(model, nameMap);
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
    nameMap: Map<Uid, string>,
  ): Fact[] {
    const { collection } = payload.meta;
    const R = KIND_OF_ASPECT_RELATIONS;

    const supertypes = payload.supertypes
      .map((uid, i) => ({ uid, clause: payload.definitions[i] ?? "" }))
      .filter((s) => s.uid);
    const values = payload.values.filter((v) => v.name.trim());

    if (values.length > tempsLeftAfter(payload.uid)) {
      throw new Error(
        `A kind of aspect can have at most ${tempsLeftAfter(payload.uid)} new values in one submit`,
      );
    }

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
      const value: Named = {
        uid: tempAfter(payload.uid, 1 + i),
        name: v.name.trim(),
      };
      facts.push(qualificationFact(fact, value, aspect, v.definition));
    });

    return facts;
  }

  /**
   * An aspect of an individual (#1118): its classification, its possession
   * and its value, by the shared `domains/individual-aspect.ts`. A number is
   * interned by its text: an existing value of 928234 with that exact text
   * is reused, else it is new. A new quality or number takes the temp UID
   * after the aspect's. Parts not picked yet are left out.
   */
  private async individualAspectFacts(
    payload: IndividualAspectPayload,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    const { collection } = payload.meta;
    const value = payload.value;
    const scope = options?.visibleCollections ?? [];
    const picks = [
      payload.kind,
      payload.possessor,
      value.mode === "quality" && !value.newQuality ? value.quality : 0,
      value.mode === "number" ? value.unit : 0,
    ];
    const uids = [...new Set(picks.filter(Boolean))];
    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(uids, options?.visibleCollections)
        : new Map<Uid, string>();
    const named = (uid: Uid): Named | null =>
      uid ? { uid, name: nameMap.get(uid) || `Entity ${uid}` } : null;

    if (tempsLeftAfter(payload.uid) < 1) {
      throw new Error(
        `The aspect's temporary UID must be below ${MAX_TEMP_UID}`,
      );
    }
    const next = tempAfter(payload.uid, 1);

    const resolved = await resolveAspectValue(value, payload.kind, {
      named,
      ...numberReaders(this.archivistService, this.nameReader, scope),
      newValueUid: () => ({ uid: next, first: true }),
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

    return individualAspectFacts(fact, {
      aspect: { uid: payload.uid, name: payload.name.trim() },
      kind: named(payload.kind),
      possessor: named(payload.possessor),
      value: resolved,
    });
  }

  /**
   * Generate facts for alternative names (synonyms, abbreviations, codes)
   */
  private generateAlternativeNameFacts(
    model: Pick<KindOfAspectPayload, "uid" | "name" | "alt_names">,
    collectionUid: Uid,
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
            rel_type_uid: "1981",
            rel_type_name: "is a synonym of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: "",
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
            rel_type_uid: "1982",
            rel_type_name: "is an abbreviation of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: "",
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
            rel_type_uid: "1983",
            rel_type_name: "is a code for",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: "",
            collection_uid: collectionUid,
            collection_name: collectionName,
            approval_status: ASPECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }
}
