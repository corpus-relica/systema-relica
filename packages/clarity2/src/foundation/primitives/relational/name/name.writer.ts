import { Injectable } from "@nestjs/common";
import { PayloadOf, Uid, compareUids } from "@relica/types";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../../../../types/fact-generation.types";
import { FactGenerator } from "../../../../types/interfaces/fact-generator.interface";
import { ArchivistService } from "../../../core/archivist/archivist.service";
import { resolveEntityNames } from "../../../../orchestration/definition/readers/entity-names";

type NamePayload = PayloadOf<"name">;

/** A model without a payload tag. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Add Name form's payload (#1194). Clarity2 refuses a model with this
 * tag whose shape doesn't match it before any writer runs, so the tag is
 * enough here.
 */
const isNamePayload = (model: unknown): model is NamePayload =>
  (model as { modelType?: unknown })?.modelType === ModelType.NAME;

const UNTAGGED =
  "A name is written from the Add Name form's payload (modelType name)";

/** What a naming relation may name. */
type Names = "anything" | "kind of relation" | "kind of occurrence";

/**
 * The naming relations Add Name offers (#1194): the 8 under 1980 "alias for
 * a term for an object" that the library uses, 6066 (a relation's forward
 * phrase on Gellish 2020) among them since #17. Each is written with the
 * phrase the library's facts use, so 1985 takes its swapped "is an active
 * form of" (as Kind of Occurrence writes it, #1114), 1986 Gellish 2020's
 * "is an inverse phrase for", and 5523 its forward phrase: the typed name
 * is the symbol ("kg" for kilogram), while the library's own 5523 facts
 * give a unit named by its symbol its long name.
 */
export const NAME_RELATIONS: ReadonlyMap<
  Uid,
  { label: string; phrase: string; names: Names }
> = new Map([
  [
    "1981",
    { label: "a synonym", phrase: "is a synonym of", names: "anything" },
  ],
  [
    "1982",
    {
      label: "an abbreviation",
      phrase: "is an abbreviation of",
      names: "anything",
    },
  ],
  ["1983", { label: "a code", phrase: "is a code for", names: "anything" }],
  [
    "1984",
    {
      label: "a noun form",
      phrase: "is a noun form of",
      names: "kind of occurrence",
    },
  ],
  [
    "1985",
    {
      label: "an active form",
      phrase: "is an active form of",
      names: "kind of occurrence",
    },
  ],
  [
    "6066",
    {
      label: "a forward phrase",
      phrase: "is a base phrase for",
      names: "kind of relation",
    },
  ],
  [
    "1986",
    {
      label: "an inverse",
      phrase: "is an inverse phrase for",
      names: "kind of relation",
    },
  ],
  ["5523", { label: "a symbol", phrase: "is a symbol for", names: "anything" }],
]);

/** 910035 "natural language": its values are the languages (`French > 1726 > 910035`). */
const NATURAL_LANGUAGE = "910035";
/** 589211 "international": the library's codes are in it. */
const INTERNATIONAL = "589211";
const QUALIFICATION = "1726";

/** What the checks know about the payload's picks. */
export interface NameLookup {
  names: Map<Uid, string>;
  /** The thing's nature and category, as Archivist reports them. */
  thing: { nature: string; category: string } | undefined;
  /** The thing's names with this relation already: text and fact. */
  existing: { name: string; fact_uid: Uid }[];
  /** The picked language is a natural language or "international". */
  isLanguage: boolean;
}

const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The problems with the name, one message each (#1194): the picks, the
 * relation (one of the 7, applying to the thing), the name (not the thing's
 * own, not one it already has with that relation, ignoring case) and the
 * language.
 */
export function nameErrors(
  model: NamePayload,
  lookup: NameLookup | null,
): string[] {
  const name = model.name.trim();
  const missing = [
    !model.thing && "Pick the thing to name.",
    !model.relation && "Pick the kind of name.",
    !name && "Type the name.",
  ].filter((m): m is string => !!m);
  if (missing.length) return missing;
  if (!lookup) return [];

  const errors: string[] = [];
  const thingName = lookup.names.get(model.thing) ?? `${model.thing}`;
  const relation = NAME_RELATIONS.get(model.relation);
  if (!relation) {
    const relationName =
      lookup.names.get(model.relation) ?? `${model.relation}`;
    errors.push(
      `${relationName} (${model.relation}) isn't one of the names this form adds: a synonym, an abbreviation, a code, a noun form, an active form, a forward phrase, an inverse or a symbol.`,
    );
  } else {
    const { nature, category } = lookup.thing ?? {};
    if (
      relation.names === "kind of relation" &&
      !(nature === "kind" && category === "relation")
    ) {
      errors.push(
        `${capitalized(relation.label)} is a name for a kind of relation, and ${thingName} isn't one.`,
      );
    }
    if (
      relation.names === "kind of occurrence" &&
      !(nature === "kind" && category === "occurrence")
    ) {
      errors.push(
        `${capitalized(relation.label)} is a name for a kind of occurrence, and ${thingName} isn't one.`,
      );
    }
    const had = lookup.existing.find((e) => same(e.name, name));
    if (had) {
      errors.push(
        `${thingName} already has "${had.name}" as ${relation.label} (fact ${had.fact_uid}).`,
      );
    }
  }
  if (same(thingName, name)) {
    errors.push(`"${name}" is already ${thingName}'s name.`);
  }
  if (model.language && !lookup.isLanguage) {
    const languageName =
      lookup.names.get(model.language) ?? `${model.language}`;
    errors.push(`${languageName} (${model.language}) isn't a language.`);
  }
  return errors;
}

/**
 * Add Name Writer
 *
 * One more name for a thing that already exists (#1194,
 * docs/dev/modelling-expressions.md "Alternative names"): the thing on both
 * sides, the name as the left-hand text, `'R&D' (K) > 1982 "is an
 * abbreviation of" > research and development (K)`, the way the kind and
 * individual forms write names. Both definition columns stay empty, the
 * approval is `proposed`, and a picked language goes on the fact (a
 * translation is a name in another language, the library's way); otherwise
 * Archivist writes English.
 */
@Injectable()
export class NameWriter implements FactGenerator {
  constructor(private readonly archivistService: ArchivistService) {}

  canHandle(modelType: string): boolean {
    return modelType === ModelType.NAME;
  }

  getSupportedTypes(): string[] {
    return [ModelType.NAME];
  }

  validateModel(model: unknown): ValidationResult {
    return isNamePayload(model)
      ? { valid: true, errors: [], warnings: [] }
      : { valid: false, errors: [UNTAGGED], warnings: [] };
  }

  /**
   * The name's checks, from the picks as the caller can see them.
   * Archivist errors are reported, not taken for "not there".
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: Uid[] },
  ): Promise<ValidationResult> {
    if (!isNamePayload(model)) return this.validateModel(model);

    let lookup: NameLookup | null = null;
    if (nameErrors(model, null).length === 0) {
      try {
        lookup = await this.lookUp(model, options.visibleCollections);
      } catch (error) {
        return { valid: false, errors: [error.message], warnings: [] };
      }
    }
    const errors = nameErrors(model, lookup);
    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * The name fact. Nothing is written until the thing, one of the 7
   * relations and a name are given; the checks report the rest.
   */
  async generateFacts(
    model: NamePayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isNamePayload(model)) throw new Error(UNTAGGED);
    const { thing, relation, language, meta } = model;
    const name = model.name.trim();
    const reading = NAME_RELATIONS.get(relation);
    if (!thing || !reading || !name) return [];

    const names = await resolveEntityNames(
      this.archivistService,
      language ? [thing, language] : [thing],
      options?.visibleCollections,
    );
    return [
      {
        lh_object_uid: thing,
        lh_object_name: name,
        rel_type_uid: relation,
        rel_type_name: reading.phrase,
        rh_object_uid: thing,
        rh_object_name: names.get(thing),
        partial_definition: "",
        full_definition: "",
        approval_status: "proposed",
        ...(language
          ? { language_uid: language, language: names.get(language) }
          : {}),
        collection_uid: meta.collection.uid,
        collection_name: meta.collection.name,
      },
    ];
  }

  /** The picks' names, what the thing is, its names, and the language. */
  private async lookUp(
    model: NamePayload,
    scope: Uid[] | undefined,
  ): Promise<NameLookup> {
    const { thing, relation, language } = model;
    const names = await resolveEntityNames(
      this.archivistService,
      [thing, relation, ...(language ? [language] : [])],
      scope,
    );
    const metadata = await this.archivistService.getEntitiesMetadata(
      [thing],
      scope,
    );
    const existing = (
      await this.archivistService.getFactsWithExactRelation(
        thing,
        relation,
        scope,
      )
    )
      .filter((f) => f.rh_object_uid === thing)
      .map((f) => ({
        name: `${f.lh_object_name ?? ""}`,
        fact_uid: f.fact_uid,
      }))
      .sort((a, b) => compareUids(a.fact_uid, b.fact_uid));
    return {
      names,
      thing: metadata.get(thing),
      existing,
      isLanguage:
        !language ||
        language === INTERNATIONAL ||
        (
          await this.archivistService.getFactsWithExactRelation(
            language,
            QUALIFICATION,
            scope,
          )
        ).some((f) => f.rh_object_uid === NATURAL_LANGUAGE),
    };
  }
}
