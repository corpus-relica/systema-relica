import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../../../types/fact-generation.types";
import { PayloadOf } from "@relica/types";
import { ASPECT_MODEL_TYPES } from "../shared/aspect.constants";
import { AspectValidator } from "../shared/aspect.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { MAX_TEMP_UID, Named, Relation } from "../../kind-definition";
import { qualificationFact } from "../../qualification";

type QualifyAspectPayload = PayloadOf<"qualify-aspect">;

/** A model without a payload tag. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Qualify Aspect form's payload (#1122). Clarity2 refuses a model with
 * this tag whose shape doesn't match it before any writer runs, so the tag
 * is enough here.
 */
const isQualifyAspectPayload = (
  model: unknown,
): model is QualifyAspectPayload =>
  (model as { modelType?: unknown })?.modelType ===
  ASPECT_MODEL_TYPES.QUALIFY_ASPECT;

const UNTAGGED =
  "New values of an aspect are written from the Qualify Aspect form's payload (modelType qualify-aspect)";

/**
 * Qualify Aspect Writer
 *
 * New values of an existing aspect kind, from the Qualify Aspect form's
 * payload (#1122, docs/dev/modelling-expressions.md "Qualitative
 * subtype"): each value is `value > 1726 > aspect`, "teal is a
 * qualification of colour", with the library's definition split, written by
 * the shared `domains/qualification.ts`. The form lists and deletes the
 * aspect's values itself; Archivist refuses deleting a value that is still
 * in use.
 */
@Injectable()
export class QualifyAspectWriter implements FactGenerator {
  private readonly logger = new Logger(QualifyAspectWriter.name);

  constructor(
    private readonly validator: AspectValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return modelType === ASPECT_MODEL_TYPES.QUALIFY_ASPECT;
  }

  getSupportedTypes(): string[] {
    return [ASPECT_MODEL_TYPES.QUALIFY_ASPECT];
  }

  validateModel(model: unknown): ValidationResult {
    return isQualifyAspectPayload(model)
      ? { valid: true, errors: [], warnings: [] }
      : { valid: false, errors: [UNTAGGED], warnings: [] };
  }

  /**
   * The Qualify Aspect checks (#1122), with the picked aspect's nature,
   * category, name and values from the caller's collections.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isQualifyAspectPayload(model)) return this.validateModel(model);

    const scope = options.visibleCollections ?? [];
    const picked = model.aspect ? [model.aspect] : [];
    const names = await this.nameReader.resolveNames(
      picked,
      options.visibleCollections,
    );
    const metadata = picked.length
      ? await this.archivistService.getEntitiesMetadata(picked, scope)
      : new Map<number, { nature: string; category: string }>();
    const m = metadata.get(model.aspect);
    const existing =
      m?.nature === "kind" && m.category === "aspect"
        ? await this.archivistService.getQualificationNames(model.aspect, scope)
        : [];
    return this.validator.checkQualifyAspect(model, {
      metadata,
      names,
      existing,
    });
  }

  async generateFacts(
    model: QualifyAspectPayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isQualifyAspectPayload(model)) throw new Error(UNTAGGED);

    const { collection } = model.meta;
    // Rows left empty are skipped; the form's checks report them.
    const values = model.values.filter((v) => v.name.trim());
    if (model.uid + values.length - 1 > MAX_TEMP_UID) {
      throw new Error(
        `At most ${MAX_TEMP_UID - model.uid + 1} new values in one submit`,
      );
    }

    const nameMap =
      options?.resolveNames !== false && model.aspect
        ? await this.nameReader.resolveNames(
            [model.aspect],
            options?.visibleCollections,
          )
        : new Map<number, string>();
    const aspect: Named = {
      uid: model.aspect,
      name: nameMap.get(model.aspect) || `Entity ${model.aspect}`,
    };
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

    const facts = values.map((v, i) =>
      qualificationFact(
        fact,
        { uid: model.uid + i, name: v.name.trim() },
        aspect,
        v.definition,
      ),
    );
    this.logger.debug(
      `Generated ${facts.length} new values of aspect ${aspect.name}`,
    );
    return facts;
  }
}
