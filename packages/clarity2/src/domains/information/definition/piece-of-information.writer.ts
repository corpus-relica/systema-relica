import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../../../types/fact-generation.types";
import { PayloadOf } from "@relica/types";
import {
  DEPICTION_RELATION_NAME,
  INFORMATION_MODEL_TYPES,
  PIECE_OF_INFORMATION_RELATIONS,
} from "../shared/information.constants";
import { InformationValidator } from "../shared/information.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { Named } from "../../kind-definition";
import { FactOf, qualificationFact } from "../../qualification";
import { forwardPhrase } from "../../forward-phrase";

type PieceOfInformationPayload = PayloadOf<"piece-of-information">;

/** A model without a payload tag. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Information form's payload (#1121). Clarity2 refuses a model with this
 * tag whose shape doesn't match it before any writer runs, so the tag is
 * enough here.
 */
const isPieceOfInformationPayload = (
  model: unknown,
): model is PieceOfInformationPayload =>
  (model as { modelType?: unknown })?.modelType ===
  INFORMATION_MODEL_TYPES.PIECE_OF_INFORMATION;

const UNTAGGED =
  "A piece of information is written from the Information form's payload (modelType piece-of-information)";

/** The non-zero UIDs of `uids`, each once. */
const picked = (uids: number[]) => [...new Set(uids.filter(Boolean))];

/**
 * Information Writer
 *
 * One piece of information from the Information form (#1121,
 * docs/dev/modelling-expressions.md "Piece of information"). Gellish treats
 * it as a kind of information, not an individual (Semantic Modeling in
 * Formal English §8.3): "Req. 5.1" is a qualitative subtype of
 * information, and the library's "is described in" (5046) and "is presented
 * on" (4996) relate an individual thing to a kind. So it is written as
 * Qualify Information writes a value, through the shared
 * `domains/qualification.ts`:
 *
 * - `info > 1726 "is a qualification of" > kind` for each kind, with the
 *   text split over the definition columns as the library does;
 * - `subject > R > info` for each "about" row, R under 1273 (5046 by
 *   default), read with R's first forward phrase;
 * - `carrier > 4996 "is presenter of" > info` for each carrier.
 *
 * Relica's information methods dispatch through a classification, so they
 * don't apply to information made this way (#1121 consequences).
 */
@Injectable()
export class PieceOfInformationWriter implements FactGenerator {
  private readonly logger = new Logger(PieceOfInformationWriter.name);

  constructor(
    private readonly validator: InformationValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return modelType === INFORMATION_MODEL_TYPES.PIECE_OF_INFORMATION;
  }

  getSupportedTypes(): string[] {
    return [INFORMATION_MODEL_TYPES.PIECE_OF_INFORMATION];
  }

  validateModel(model: unknown): ValidationResult {
    return isPieceOfInformationPayload(model)
      ? { valid: true, errors: [], warnings: [] }
      : { valid: false, errors: [UNTAGGED], warnings: [] };
  }

  /**
   * The Information form's checks (#1121), with the picks' names, natures,
   * categories and ancestors, each kind's values and "is depicted in" from
   * the caller's collections.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isPieceOfInformationPayload(model)) return this.validateModel(model);

    const scope = options.visibleCollections ?? [];
    const kinds = picked(model.kinds);
    const relations = picked(model.about.map((a) => a.relation));
    const uids = picked([
      ...kinds,
      ...model.about.flatMap((a) => [a.subject, a.relation]),
      ...model.carriers,
    ]);
    const names = await this.nameReader.resolveNames(
      uids,
      options.visibleCollections,
    );
    const metadata = uids.length
      ? await this.archivistService.getEntitiesMetadata(uids, scope)
      : new Map<number, { nature: string; category: string }>();
    const ancestors = new Map(
      await Promise.all(
        [...kinds, ...relations]
          .filter((uid) => metadata.get(uid)?.nature === "kind")
          .map(
            async (uid) =>
              [
                uid,
                await this.archivistService.getAncestors(uid, scope),
              ] as const,
          ),
      ),
    );
    const valuesOf = new Map(
      await Promise.all(
        kinds
          .filter((uid) => metadata.get(uid)?.nature === "kind")
          .map(
            async (uid) =>
              [
                uid,
                await this.archivistService.getQualificationNames(uid, scope),
              ] as const,
          ),
      ),
    );
    const depiction = relations.length
      ? await this.archivistService.findSubtypeByName(
          PIECE_OF_INFORMATION_RELATIONS.DESCRIBED_IN.uid,
          DEPICTION_RELATION_NAME,
          scope,
        )
      : null;

    return this.validator.checkPieceOfInformation(model, {
      metadata,
      names,
      ancestors,
      valuesOf,
      depiction,
    });
  }

  /**
   * A piece of information, in this order: its qualifications (one per
   * kind), what it is about (subject first) and what it is presented on
   * (carrier first). Rows with an empty pick are skipped; the form's checks
   * report them.
   */
  async generateFacts(
    model: PieceOfInformationPayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isPieceOfInformationPayload(model)) throw new Error(UNTAGGED);

    const { collection } = model.meta;
    const scope = options?.visibleCollections ?? [];
    const kinds = picked(model.kinds);
    const about = model.about.filter((a) => a.subject && a.relation);
    const carriers = picked(model.carriers);

    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(
            picked([
              ...kinds,
              ...about.flatMap((a) => [a.subject, a.relation]),
              ...carriers,
            ]),
            options?.visibleCollections,
          )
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

    const info: Named = { uid: model.uid, name: model.name.trim() };
    const facts: Fact[] = kinds.map((kind) =>
      qualificationFact(fact, info, named(kind), model.text),
    );

    for (const { subject, relation } of about) {
      const phrase = await forwardPhrase(
        this.archivistService,
        relation,
        named(relation).name,
        scope,
      );
      facts.push(fact(named(subject), { uid: relation, phrase }, info));
    }

    for (const carrier of carriers) {
      facts.push(
        fact(named(carrier), PIECE_OF_INFORMATION_RELATIONS.PRESENTATION, info),
      );
    }

    this.logger.debug(
      `Generated ${facts.length} facts for piece of information: ${info.name}`,
    );
    return facts;
  }
}
