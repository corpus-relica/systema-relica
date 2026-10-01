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
import { Named } from "../../kind-definition";
import { lookUpQualifiedKind, newValueFacts } from "../../qualification";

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

    const picked = await lookUpQualifiedKind(
      model.aspect,
      { category: "aspect" },
      options.visibleCollections,
      { nameReader: this.nameReader, archivistService: this.archivistService },
    );
    return this.validator.checkQualifyAspect(model, picked);
  }

  async generateFacts(
    model: QualifyAspectPayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isQualifyAspectPayload(model)) throw new Error(UNTAGGED);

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
    const facts = newValueFacts(model, aspect);
    this.logger.debug(
      `Generated ${facts.length} new values of aspect ${aspect.name}`,
    );
    return facts;
  }
}
