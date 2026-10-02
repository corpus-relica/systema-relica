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
import { resolveEntityNames } from "../../../../orchestration/definition/readers/entity-names";

type BinaryFactPayload = PayloadOf<"binary-fact">;

/** A model without a payload tag. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Create Binary Fact form's payload (#1124). Clarity2 refuses a model
 * with this tag whose shape doesn't match it before any writer runs, so the
 * tag is enough here.
 */
const isBinaryFactPayload = (model: unknown): model is BinaryFactPayload =>
  (model as { modelType?: unknown })?.modelType === ModelType.BINARY_FACT;

const UNTAGGED =
  "A binary fact is written from the Create Binary Fact form's payload (modelType binary-fact)";

const RELATION = 2850;
/** 1981 "is a synonym of": a relation's forward phrases (#1113). */
const SYNONYM = 1981;
/** 1986 "is an inverse of": a relation's inverse phrases (#1113). */
const INVERSE = 1986;

/**
 * Relations this form refuses, each with all its subtypes, and where they
 * are made instead (#1124). 1726 is itself a subtype of 1146, so it is
 * checked first. The 1980 family (synonym, abbreviation, code, inverse,
 * translation …) relates a thing to itself: names get their own form
 * (#1194).
 */
export const REFUSED_RELATIONS: { uid: number; message: string }[] = [
  {
    uid: 1726,
    message:
      "qualifies a kind with a value: use Qualify Aspect or Qualify Information",
  },
  { uid: 1146, message: "makes a kind: use a Define Kind form" },
  {
    uid: 1225,
    message:
      "classifies an individual: use an individual form (Individual Aspect for a quality)",
  },
  {
    uid: 1980,
    message:
      "gives a thing a name: names are added on the kind and individual forms",
  },
];

/**
 * Relations whose library tags are swapped (#1124, checked one by one
 * against their roles and the library's facts): role 1 is the occurrence,
 * but the phrase that reads occurrence first is tagged inverse (1986), e.g.
 * "charging a battery is by definition concerning a battery" (5530).
 * They are written the library's way: occurrence first, with the
 * inverse-tagged phrase. #1146 fixes the tags.
 */
export const SWAPPED_TAGS = new Set([
  5017, 5019, 5171, 5418, 5530, 5531, 5536, 5651, 5670, 5750, 5758, 5759, 5795,
]);

/** A relation's expressions, by which role each reads first. */
export interface RelationReadings {
  /** Read role 1 first: the name and the forward phrases. */
  role1First: string[];
  /** Read role 2 first: the inverse phrases. */
  role2First: string[];
  /**
   * What an inverse reading is stored with: the first role-1-first phrase
   * (lowest fact UID), else the relation's name, as `forwardPhrase` picks.
   */
  preferred: string;
}

/**
 * Sorts a relation's name and phrases (each list in fact UID order) by
 * which role they read first. The name reads role 1 first; for the
 * swapped-tag relations so do the 1986 phrases, and the 1981 ones read
 * role 2 first.
 */
export function relationReadings(
  relation: number,
  name: string,
  synonyms: string[],
  inverses: string[],
): RelationReadings {
  const [forward, backward] = SWAPPED_TAGS.has(relation)
    ? [inverses, synonyms]
    : [synonyms, inverses];
  return {
    role1First: [name, ...forward],
    role2First: backward,
    preferred: forward[0] ?? name,
  };
}

/** The fact as stored: oriented, role 1 on the left. */
export interface OrientedFact {
  lh: number;
  phrase: string;
  rh: number;
}

/**
 * How the author's fact is stored (#1124, oriented at ingestion): a
 * role-1-first expression as written, keeping the author's wording; a
 * role-2-first one with the sides swapped and the preferred phrase (the
 * first forward phrase, else the relation's name). Null when
 * the expression isn't one of the relation's.
 */
export function orient(
  left: number,
  expression: string,
  right: number,
  readings: RelationReadings,
): OrientedFact | null {
  if (readings.role1First.includes(expression)) {
    return { lh: left, phrase: expression, rh: right };
  }
  if (readings.role2First.includes(expression)) {
    return { lh: right, phrase: readings.preferred, rh: left };
  }
  return null;
}

/** An existing fact with the same relation and the same two things. */
export interface ExistingFact {
  fact_uid: number;
  lh_object_name: string;
  rel_type_name: string;
  rh_object_name: string;
}

/** What the checks know about the payload's picks. */
export interface BinaryFactLookup {
  names: Map<number, string>;
  /** The relation and its ancestors. */
  lineage: number[];
  readings: RelationReadings;
  existing: ExistingFact | null;
}

/**
 * The problems with the fact, one message each (#1124): the picks, the
 * relation (a relation, and not one this form refuses), the expression,
 * and an existing fact with the same relation and the same two things,
 * either way round.
 */
export function binaryFactErrors(
  model: BinaryFactPayload,
  lookup: BinaryFactLookup | null,
): string[] {
  const missing = [
    !model.left && "Pick the left thing.",
    !model.relation && "Pick the relation.",
    !model.right && "Pick the right thing.",
  ].filter((m): m is string => !!m);
  if (missing.length) return missing;
  if (model.left === model.right) return ["Pick two different things."];
  if (!lookup) return [];

  const relationName = lookup.names.get(model.relation) ?? `${model.relation}`;
  if (!lookup.lineage.includes(RELATION)) {
    return [`${relationName} (${model.relation}) isn't a relation.`];
  }
  const refused = REFUSED_RELATIONS.find((r) => lookup.lineage.includes(r.uid));
  if (refused) {
    return [`${relationName} ${refused.message}.`];
  }
  if (!model.expression) return ["Pick how the fact reads."];
  if (!orient(model.left, model.expression, model.right, lookup.readings)) {
    return [
      `"${model.expression}" isn't one of ${relationName}'s expressions.`,
    ];
  }
  const e = lookup.existing;
  return e
    ? [
        `${e.lh_object_name} ${e.rel_type_name} ${e.rh_object_name} already exists (fact ${e.fact_uid}).`,
      ]
    : [];
}

/**
 * Create Binary Fact Writer
 *
 * One fact relating two things, kinds or individuals, with a relation the
 * author picks and the expression they read it with (#1124,
 * docs/dev/modelling-expressions.md "Binary fact"). It is stored oriented,
 * role 1 on the left: a forward reading as written, an inverse reading
 * swapped, with the relation's first forward phrase. Both definition
 * columns stay empty. The author says what the fact means; the checks
 * cover the picks, the relation, the expression and duplicates, and
 * Archivist's dry run checks who may play each role.
 */
@Injectable()
export class BinaryFactWriter implements FactGenerator {
  constructor(private readonly archivistService: ArchivistService) {}

  canHandle(modelType: string): boolean {
    return modelType === ModelType.BINARY_FACT;
  }

  getSupportedTypes(): string[] {
    return [ModelType.BINARY_FACT];
  }

  validateModel(model: unknown): ValidationResult {
    return isBinaryFactPayload(model)
      ? { valid: true, errors: [], warnings: [] }
      : { valid: false, errors: [UNTAGGED], warnings: [] };
  }

  /**
   * The fact's checks, from the picks as the caller can see them.
   * Archivist errors are reported, not taken for "not there".
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isBinaryFactPayload(model)) return this.validateModel(model);

    let lookup: BinaryFactLookup | null = null;
    if (binaryFactErrors(model, null).length === 0) {
      try {
        lookup = await this.lookUp(model, options.visibleCollections);
      } catch (error) {
        return { valid: false, errors: [error.message], warnings: [] };
      }
    }
    const errors = binaryFactErrors(model, lookup);
    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * The fact, oriented. Nothing is written until the three picks and an
   * expression of the relation are given; the checks report the rest.
   */
  async generateFacts(
    model: BinaryFactPayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isBinaryFactPayload(model)) throw new Error(UNTAGGED);
    const { left, relation, expression, right, meta } = model;
    if (!left || !relation || !right || !expression) return [];

    const scope = options?.visibleCollections;
    const names = await resolveEntityNames(
      this.archivistService,
      [left, relation, right],
      scope,
    );
    const readings = await this.readingsOf(
      relation,
      names.get(relation),
      scope,
    );
    const fact = orient(left, expression, right, readings);
    if (!fact) return [];

    return [
      {
        lh_object_uid: fact.lh,
        lh_object_name: names.get(fact.lh),
        rel_type_uid: relation,
        rel_type_name: fact.phrase,
        rh_object_uid: fact.rh,
        rh_object_name: names.get(fact.rh),
        partial_definition: "",
        full_definition: "",
        collection_uid: meta.collection.uid,
        collection_name: meta.collection.name,
      },
    ];
  }

  /** The picks' names, the relation's lineage and readings, and a duplicate. */
  private async lookUp(
    model: BinaryFactPayload,
    scope: number[] | undefined,
  ): Promise<BinaryFactLookup> {
    const { left, relation, right } = model;
    const names = await resolveEntityNames(
      this.archivistService,
      [left, relation, right],
      scope,
    );
    const ancestors = await this.archivistService.getAncestors(relation, scope);
    const readings = await this.readingsOf(
      relation,
      names.get(relation),
      scope,
    );
    const existing = await this.findExisting(left, relation, right, scope);
    return { names, lineage: [relation, ...ancestors], readings, existing };
  }

  /** The relation's name and its 1981/1986 phrases, sorted by reading. */
  private async readingsOf(
    relation: number,
    name: string | undefined,
    scope: number[] | undefined,
  ): Promise<RelationReadings> {
    const phrases = async (rel: number) =>
      (
        await this.archivistService.getFactsWithExactRelation(
          relation,
          rel,
          scope,
        )
      )
        .filter((f) => Number(f.rh_object_uid) === relation)
        .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid))
        .map((f) => f.lh_object_name as string)
        .filter((phrase) => !!phrase);
    return relationReadings(
      relation,
      name ?? "",
      await phrases(SYNONYM),
      await phrases(INVERSE),
    );
  }

  /**
   * A visible fact with exactly this relation between the two things, in
   * either position, whatever its phrase (#1124).
   */
  private async findExisting(
    left: number,
    relation: number,
    right: number,
    scope: number[] | undefined,
  ): Promise<ExistingFact | null> {
    const between = async (lh: number, rh: number) =>
      (
        await this.archivistService.getFactsWithExactRelation(
          lh,
          relation,
          scope,
        )
      ).filter((f) => Number(f.rh_object_uid) === rh);
    const found = [
      ...(await between(left, right)),
      ...(await between(right, left)),
    ];
    if (!found.length) return null;
    const first = found.sort(
      (a, b) => Number(a.fact_uid) - Number(b.fact_uid),
    )[0];
    return {
      fact_uid: Number(first.fact_uid),
      lh_object_name: first.lh_object_name,
      rel_type_name: first.rel_type_name,
      rh_object_name: first.rh_object_name,
    };
  }
}
