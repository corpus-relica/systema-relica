import { Injectable } from "@nestjs/common";
import { PayloadOf } from "@relica/types";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../../../../types/fact-generation.types";
import { FactGenerator } from "../../../../types/interfaces/fact-generator.interface";
import { ArchivistService } from "../../../core/archivist/archivist.service";

type DatePayload = PayloadOf<"date">;

/** A model without a payload tag. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Create Date form's payload (#1125). Clarity2 refuses a model with
 * this tag whose shape doesn't match it before any writer runs, so the tag
 * is enough here.
 */
const isDatePayload = (model: unknown): model is DatePayload =>
  (model as { modelType?: unknown })?.modelType === ModelType.DATE;

const UNTAGGED =
  "A date is written from the Create Date form's payload (modelType date)";

const CLASSIFICATION = { uid: 1225, phrase: "is classified as a" };
export const DATE_KIND = { uid: 550571, name: "date" };

/**
 * Dates have UIDs by rule, `YYYYMMDD`, in Archivist's date range
 * 15,000,000–30,000,000 (*Formal English* §7.5.3): the years 1500–2999.
 */
const FIRST_YEAR = 1500;
const LAST_YEAR = 2999;

/** A date that can be written: its UID and its name. */
export interface DayDate {
  uid: number;
  name: string;
}

/**
 * `2026-10-01` → 20261001 named "10/01/2026", or null when the text isn't
 * a real `YYYY-MM-DD` date.
 */
export function dayDate(text: string): DayDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const [, yyyy, mm, dd] = match;
  const year = Number(yyyy);
  const month = Number(mm);
  const day = Number(dd);
  const at = new Date(Date.UTC(year, month - 1, day));
  if (
    at.getUTCFullYear() !== year ||
    at.getUTCMonth() !== month - 1 ||
    at.getUTCDate() !== day
  ) {
    return null;
  }
  return { uid: Number(`${yyyy}${mm}${dd}`), name: `${mm}/${dd}/${yyyy}` };
}

/** A visible classification of the date's UID, as stored. */
export interface ExistingDate {
  name: string;
  kinds: string[];
}

/**
 * The problems with the date, one message each, and the date itself if the
 * caller can already see it classified: writing it again would add a
 * second classification, so it is refused, naming it (#1125).
 */
export function dateErrors(
  text: string,
  existing: (ExistingDate & { uid: number }) | null,
): string[] {
  if (!text.trim()) return ["Give the date."];
  const date = dayDate(text);
  if (!date) return [`There is no date ${text.trim()}.`];
  const year = Math.floor(date.uid / 10000);
  if (year < FIRST_YEAR || year > LAST_YEAR) {
    return [`A date's year is from ${FIRST_YEAR} to ${LAST_YEAR}.`];
  }
  return existing
    ? [
        `${existing.name} (${existing.uid}) already exists, as a ${existing.kinds.join(", ")}.`,
      ]
    : [];
}

/**
 * Create Date Writer
 *
 * One calendar date (#1125, docs/dev/modelling-expressions.md "Date"): a
 * period of one day whose UID is the date itself, `YYYYMMDD > 1225 >
 * 550571 date`, named `MM/DD/YYYY`, both definition columns empty. A date
 * the caller can already see is refused; nothing ties a date to the
 * millisecond points.
 */
@Injectable()
export class DateWriter implements FactGenerator {
  constructor(private readonly archivistService: ArchivistService) {}

  canHandle(modelType: string): boolean {
    return modelType === ModelType.DATE;
  }

  getSupportedTypes(): string[] {
    return [ModelType.DATE];
  }

  validateModel(model: unknown): ValidationResult {
    return isDatePayload(model)
      ? { valid: true, errors: [], warnings: [] }
      : { valid: false, errors: [UNTAGGED], warnings: [] };
  }

  /**
   * The date's checks, and whether the caller can already see its UID
   * classified (as anything: the library classifies its days as day in
   * time). Archivist errors are reported, not taken for "not there".
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isDatePayload(model)) return this.validateModel(model);

    const date = dayDate(model.date);
    let existing: (ExistingDate & { uid: number }) | null = null;
    if (date) {
      try {
        const found = await this.findDate(
          date.uid,
          options.visibleCollections ?? [],
        );
        existing = found && { uid: date.uid, ...found };
      } catch (error) {
        return { valid: false, errors: [error.message], warnings: [] };
      }
    }
    const errors = dateErrors(model.date, existing);
    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * The date's one fact. Nothing is written for a missing or unreal date;
   * the checks report it, and refuse a date that exists already.
   */
  async generateFacts(
    model: DatePayload | UntaggedModel,
    _options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isDatePayload(model)) throw new Error(UNTAGGED);

    const date = dayDate(model.date);
    if (!date) return [];

    const { collection } = model.meta;
    return [
      {
        lh_object_uid: date.uid,
        lh_object_name: date.name,
        rel_type_uid: CLASSIFICATION.uid,
        rel_type_name: CLASSIFICATION.phrase,
        rh_object_uid: DATE_KIND.uid,
        rh_object_name: DATE_KIND.name,
        partial_definition: "",
        full_definition: "",
        collection_uid: collection.uid,
        collection_name: collection.name,
      },
    ];
  }

  /** The UID's visible classifications: its stored name and kinds. */
  private async findDate(
    uid: number,
    scope: number[],
  ): Promise<ExistingDate | null> {
    const facts = await this.archivistService.getDefinitiveFacts(uid, scope);
    const classifications = (Array.isArray(facts) ? facts : []).filter(
      (fact: any) =>
        Number(fact.rel_type_uid) === CLASSIFICATION.uid &&
        Number(fact.lh_object_uid) === uid,
    );
    if (!classifications.length) return null;
    return {
      name: classifications[0].lh_object_name,
      kinds: [
        ...new Set<string>(
          classifications.map((fact: any) => fact.rh_object_name),
        ),
      ],
    };
  }
}
