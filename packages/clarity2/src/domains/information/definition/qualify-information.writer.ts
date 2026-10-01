import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../../../types/fact-generation.types";
import { PayloadOf } from "@relica/types";
import {
  INFORMATION_MODEL_TYPES,
  INFORMATION_UID,
} from "../shared/information.constants";
import { InformationValidator } from "../shared/information.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { Named } from "../../kind-definition";
import { lookUpQualifiedKind, newValueFacts } from "../../qualification";

type QualifyInformationPayload = PayloadOf<"qualify-information">;

/** A model without a payload tag. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Qualify Information form's payload (#1123). Clarity2 refuses a model
 * with this tag whose shape doesn't match it before any writer runs, so the
 * tag is enough here.
 */
const isQualifyInformationPayload = (
  model: unknown,
): model is QualifyInformationPayload =>
  (model as { modelType?: unknown })?.modelType ===
  INFORMATION_MODEL_TYPES.QUALIFY_INFORMATION;

const UNTAGGED =
  "New values of a kind of information are written from the Qualify Information form's payload (modelType qualify-information)";

/**
 * Qualify Information Writer
 *
 * New values of an existing kind of information, from the Qualify
 * Information form's payload (#1123, docs/dev/modelling-expressions.md
 * "Qualification of an information kind"): each value is
 * `value > 1726 > information kind`, "API 9999 is a qualification of API
 * standard", with the library's definition split, written by the shared
 * `domains/qualification.ts` like Qualify Aspect's (#1122). The form lists
 * and deletes the kind's values itself; Archivist refuses deleting a value
 * that is still in use.
 */
@Injectable()
export class QualifyInformationWriter implements FactGenerator {
  private readonly logger = new Logger(QualifyInformationWriter.name);

  constructor(
    private readonly validator: InformationValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return modelType === INFORMATION_MODEL_TYPES.QUALIFY_INFORMATION;
  }

  getSupportedTypes(): string[] {
    return [INFORMATION_MODEL_TYPES.QUALIFY_INFORMATION];
  }

  validateModel(model: unknown): ValidationResult {
    return isQualifyInformationPayload(model)
      ? { valid: true, errors: [], warnings: [] }
      : { valid: false, errors: [UNTAGGED], warnings: [] };
  }

  /**
   * The Qualify Information checks (#1123), with the picked kind's nature,
   * category, name and values from the caller's collections.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isQualifyInformationPayload(model)) return this.validateModel(model);

    const picked = await lookUpQualifiedKind(
      model.information,
      { root: INFORMATION_UID },
      options.visibleCollections,
      { nameReader: this.nameReader, archivistService: this.archivistService },
    );
    return this.validator.checkQualifyInformation(model, picked);
  }

  async generateFacts(
    model: QualifyInformationPayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isQualifyInformationPayload(model)) throw new Error(UNTAGGED);

    const nameMap =
      options?.resolveNames !== false && model.information
        ? await this.nameReader.resolveNames(
            [model.information],
            options?.visibleCollections,
          )
        : new Map<number, string>();
    const kind: Named = {
      uid: model.information,
      name: nameMap.get(model.information) || `Entity ${model.information}`,
    };
    const facts = newValueFacts(model, kind);
    this.logger.debug(
      `Generated ${facts.length} new values of information ${kind.name}`,
    );
    return facts;
  }
}
