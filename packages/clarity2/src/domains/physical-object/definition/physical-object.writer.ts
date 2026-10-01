import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../shared/physical-object.types";
import { Cardinality, PayloadOf } from "@relica/types";
import {
  INDIVIDUAL_RELATIONS,
  INTRINSIC_ASPECT_UID,
  KIND_DEFINITION_RELATIONS,
  PHYSICAL_OBJECT_RELATION_UIDS,
  PHYSICAL_OBJECT_MODEL_TYPES,
  PHYSICAL_OBJECT_DEFAULTS,
} from "../shared/physical-object.constants";
import { PhysicalObjectValidator } from "../shared/physical-object.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import {
  MAX_TEMP_UID,
  Named,
  Relation,
  definitionOf,
} from "../../kind-definition";
import type { FactOf } from "../../qualification";
import { classificationFact } from "../../individual";
import {
  NUMBER_KIND,
  NewValueUid,
  individualAspectFacts,
  lookUpAspectPicks,
  resolveAspectValue,
} from "../../individual-aspect";
import {
  aspectEntities,
  aspectsWithNewValues,
  assertTempUidsLeft,
  discriminatingAspectFacts,
  possessedAspectFacts,
  writtenAspects,
} from "../../defining-aspect";

type KindOfPhysicalObjectPayload = PayloadOf<"kind-of-physical-object">;
type IndividualPhysicalObjectPayload = PayloadOf<"individual-physical-object">;

/**
 * The Kind of Physical Object form's payload (#1110). Clarity2 refuses a
 * model with this tag whose shape doesn't match it before any writer runs,
 * so the tag is enough here.
 */
const isKindOfPhysicalObjectPayload = (
  model: unknown,
): model is KindOfPhysicalObjectPayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-physical-object";

/** The Individual Physical Object form's payload (#1117), likewise. */
const isIndividualPhysicalObjectPayload = (
  model: unknown,
): model is IndividualPhysicalObjectPayload =>
  (model as { modelType?: unknown })?.modelType ===
  PHYSICAL_OBJECT_MODEL_TYPES.INDIVIDUAL_PHYSICAL_OBJECT;

const UNTAGGED_INDIVIDUAL =
  "An individual physical object is written from the Individual Physical Object form's payload (modelType individual-physical-object, #1117)";

/** A model without a payload tag. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/** The UIDs in `uids` once each, without empty picks (0). */
const picked = (uids: number[]) => [...new Set(uids.filter(Boolean))];

/** What the alternative-name facts are about. */
type AltNamesSubject = {
  uid: number;
  name: string;
  alt_names?: {
    synonyms?: string[];
    abbrevs?: string[];
    codes?: string[];
    inverses?: string[];
  };
};

/** A cardinality as the fact columns hold it: "min,max". */
const cardinalityColumn = (c: Cardinality) => `${c.min},${c.max}`;

/**
 * Physical Object Writer
 * Handles fact generation for physical object models (kinds and individuals)
 * Renamed from PhysicalObjectGenerationService as part of domains-first refactoring
 *
 * A kind is written from the Kind of Physical Object form's payload: its
 * definition model (#1110, docs/dev/modelling-expressions.md). An individual
 * is written from the Individual Physical Object form's payload (#1117): its
 * classifications, alternative names, aspects (as Individual Aspect writes
 * them), involvements and the wholes it is a part of.
 */
@Injectable()
export class PhysicalObjectWriter implements FactGenerator {
  private readonly logger = new Logger(PhysicalObjectWriter.name);

  constructor(
    private readonly validator: PhysicalObjectValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return (
      modelType === ModelType.KIND_OF_PHYSICAL_OBJECT ||
      modelType === ModelType.INDIVIDUAL_PHYSICAL_OBJECT ||
      modelType === PHYSICAL_OBJECT_MODEL_TYPES.KIND_OF_PHYSICAL_OBJECT ||
      modelType === PHYSICAL_OBJECT_MODEL_TYPES.INDIVIDUAL_PHYSICAL_OBJECT ||
      modelType === PHYSICAL_OBJECT_MODEL_TYPES.PHYSICAL_OBJECT
    );
  }

  getSupportedTypes(): string[] {
    return [
      ModelType.KIND_OF_PHYSICAL_OBJECT,
      ModelType.INDIVIDUAL_PHYSICAL_OBJECT,
      PHYSICAL_OBJECT_MODEL_TYPES.KIND_OF_PHYSICAL_OBJECT,
      PHYSICAL_OBJECT_MODEL_TYPES.INDIVIDUAL_PHYSICAL_OBJECT,
      PHYSICAL_OBJECT_MODEL_TYPES.PHYSICAL_OBJECT,
    ];
  }

  validateModel(model: unknown): ValidationResult {
    if (isIndividualPhysicalObjectPayload(model)) {
      return { valid: true, errors: [], warnings: [] };
    }
    if ((model as { nature?: unknown })?.nature === "individual") {
      return { valid: false, errors: [UNTAGGED_INDIVIDUAL], warnings: [] };
    }
    return this.validator.validateModel(model);
  }

  /**
   * The Kind of Physical Object checks (#1110) and the Individual Physical
   * Object checks (#1117), with each pick's category and name from the
   * caller's collections. Untyped models keep validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (isIndividualPhysicalObjectPayload(model)) {
      return this.validator.checkIndividualPhysicalObject(
        model,
        await this.lookUpIndividualPicks(model, options.visibleCollections),
      );
    }
    if (!isKindOfPhysicalObjectPayload(model)) return this.validateModel(model);

    const uids = [
      ...new Set(
        [
          ...model.supertypes,
          ...aspectEntities(model.defining_aspects),
          ...model.defining_components.map((c) => c.part),
          ...model.intended_functions,
          ...model.defining_roles,
        ].filter(Boolean),
      ),
    ];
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
    return this.validator.checkKindOfPhysicalObject(model, {
      metadata,
      names,
      valuesOf,
    });
  }

  /**
   * Generate comprehensive facts for physical object model
   */
  async generateFacts(
    model:
      | KindOfPhysicalObjectPayload
      | IndividualPhysicalObjectPayload
      | UntaggedModel,
    options: FactGenerationOptions = { preview: true, allowPartial: true },
  ): Promise<Fact[]> {
    this.logger.debug("Generating physical object facts", {
      preview: options.preview,
      allowPartial: options.allowPartial,
      modelName: model.name,
    });

    if (isKindOfPhysicalObjectPayload(model)) {
      const facts = await this.kindOfPhysicalObjectFacts(model, options);
      this.logger.debug(
        `Generated ${facts.length} facts for kind of physical object: ${model.name}`,
      );
      return facts;
    }
    if (isIndividualPhysicalObjectPayload(model)) {
      const facts = await this.individualPhysicalObjectFacts(model, options);
      this.logger.debug(
        `Generated ${facts.length} facts for individual physical object: ${model.name}`,
      );
      return facts;
    }
    if (model.nature === "individual") throw new Error(UNTAGGED_INDIVIDUAL);
    throw new Error(
      'A kind of physical object is written from the Kind of Physical Object payload (modelType "kind-of-physical-object", #1110)',
    );
  }

  /**
   * The definition model of a kind of physical object (#1110), in this
   * order: the specializations, the supertypes' discriminating aspects, the
   * alternative names, each defining aspect, the defining parts, the
   * intended functions and the defining roles. Rows with an empty pick are
   * skipped; the form's checks report them.
   */
  private async kindOfPhysicalObjectFacts(
    payload: KindOfPhysicalObjectPayload,
    options: FactGenerationOptions,
  ): Promise<Fact[]> {
    const { collection } = payload.meta;
    const R = KIND_DEFINITION_RELATIONS;

    const supertypes = payload.supertypes
      .map((uid, i) => ({ uid, clause: payload.definitions[i] ?? "" }))
      .filter((s) => s.uid);
    const aspects = writtenAspects(payload.defining_aspects);
    const parts = payload.defining_components.filter((c) => c.part);
    const functions = payload.intended_functions.filter(Boolean);
    const roles = payload.defining_roles.filter(Boolean);

    assertTempUidsLeft(payload.uid, aspects);

    const uidsToResolve = [
      ...supertypes.map((s) => s.uid),
      ...aspectEntities(aspects),
      ...parts.map((c) => c.part),
      ...functions,
      ...roles,
      ...(aspects.length ? [INTRINSIC_ASPECT_UID] : []),
    ];
    const nameMap =
      options.resolveNames !== false
        ? await this.nameReader.resolveNames(
            [...new Set(uidsToResolve)],
            options.visibleCollections,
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

    const kind: Named = { uid: payload.uid, name: payload.name };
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

    // The supertypes' subtypes are told apart by these aspects; written
    // once per supertype.
    facts.push(
      ...(await discriminatingAspectFacts(
        supertypes.map((s) => s.uid),
        aspects,
        async (uid) =>
          (
            await this.archivistService.getFactsWithExactRelation(
              uid,
              R.DISCRIMINATING_ASPECT.uid,
              options.visibleCollections ?? [],
            )
          ).map((f) => f.rh_object_uid),
        named,
        fact,
      )),
    );

    facts.push(
      ...(await this.generateAlternativeNameFacts(
        payload,
        { ...options, collection },
        nameMap,
      )),
    );

    facts.push(...possessedAspectFacts(kind, aspects, named, fact));

    for (const { part, perWhole, perPart } of parts) {
      facts.push(
        fact(named(part), R.PART_BY_DEFINITION, kind, {
          ...(perWhole && { lh_cardinalities: cardinalityColumn(perWhole) }),
          ...(perPart && { rh_cardinalities: cardinalityColumn(perPart) }),
        }),
      );
    }

    for (const occurrence of functions) {
      facts.push(fact(named(occurrence), R.INTENDED_FUNCTION, kind));
    }

    for (const role of roles) {
      facts.push(fact(kind, R.ROLE_BY_DEFINITION, named(role)));
    }

    return facts;
  }

  /**
   * Looks up the individual's picks in the caller's collections: names,
   * natures and categories, each involvement relation's ancestors, and
   * each aspect row's picks (as Individual Aspect looks them up).
   */
  private async lookUpIndividualPicks(
    payload: IndividualPhysicalObjectPayload,
    visibleCollections: number[] | undefined,
  ) {
    const scope = visibleCollections ?? [];
    const relations = picked(payload.involvements.map((i) => i.relation));
    const uids = picked([
      ...payload.kinds,
      ...payload.involvements.map((i) => i.occurrence),
      ...relations,
      ...payload.wholes,
    ]);
    const names = await this.nameReader.resolveNames(uids, visibleCollections);
    const metadata = uids.length
      ? await this.archivistService.getEntitiesMetadata(uids, scope)
      : new Map<number, { nature: string; category: string }>();
    const relationAncestors = new Map(
      await Promise.all(
        relations.map(
          async (r) =>
            [r, await this.archivistService.getAncestors(r, scope)] as const,
        ),
      ),
    );
    const readers = {
      nameReader: this.nameReader,
      archivistService: this.archivistService,
    };
    const aspects = await Promise.all(
      payload.aspects.map((row) =>
        lookUpAspectPicks(row, visibleCollections, readers),
      ),
    );
    return { metadata, names, relationAncestors, aspects };
  }

  /**
   * An individual physical object (#1117), in this order: its
   * classifications (the description in both columns), its alternative
   * names, each aspect (its classification, possession and value), its
   * involvements, occurrence first, and the wholes it is a part of. Rows
   * with an empty pick are skipped; the form's checks report them. The
   * object has `uid`; each aspect, and a new quality or number, takes the
   * next temporary UID, and a new value two aspects share is added once.
   */
  private async individualPhysicalObjectFacts(
    payload: IndividualPhysicalObjectPayload,
    options: FactGenerationOptions,
  ): Promise<Fact[]> {
    const { collection } = payload.meta;
    const scope = options.visibleCollections ?? [];
    const R = INDIVIDUAL_RELATIONS;

    const kinds = picked(payload.kinds);
    const aspects = payload.aspects.filter((a) => a.kind);
    const involvements = payload.involvements.filter(
      (i) => i.occurrence && i.relation,
    );
    const wholes = picked(payload.wholes);

    const uidsToResolve = picked([
      ...kinds,
      ...aspects.flatMap(({ kind, value }) => [
        kind,
        value.mode === "quality" && !value.newQuality ? value.quality : 0,
        value.mode === "number" ? value.unit : 0,
      ]),
      ...involvements.flatMap((i) => [i.occurrence, i.relation]),
      ...wholes,
    ]);
    const nameMap =
      options.resolveNames !== false
        ? await this.nameReader.resolveNames(
            uidsToResolve,
            options.visibleCollections,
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

    const object: Named = { uid: payload.uid, name: payload.name.trim() };
    const facts: Fact[] = kinds.map((kind) =>
      classificationFact(fact, object, named(kind), payload.description),
    );

    facts.push(
      ...(await this.generateAlternativeNameFacts(
        payload,
        { ...options, collection },
        nameMap,
      )),
    );

    let next = payload.uid + 1;
    const take = () => {
      if (next > MAX_TEMP_UID) {
        throw new Error(
          `The object's aspects and new values need temporary UIDs up to ${MAX_TEMP_UID}; there are too many.`,
        );
      }
      return next++;
    };
    const added = new Map<string, number>();
    const newValueUid: NewValueUid = (kind, name) => {
      const key = `${kind} ${name}`;
      const known = added.get(key);
      if (known !== undefined) return { uid: known, first: false };
      const uid = take();
      added.set(key, uid);
      return { uid, first: true };
    };
    const findNumber = (text: string) =>
      this.archivistService.findValueByName(NUMBER_KIND.uid, text, scope);

    for (const row of aspects) {
      const aspect: Named = { uid: take(), name: row.name.trim() };
      const value = await resolveAspectValue(row.value, row.kind, {
        named: (uid) => (uid ? named(uid) : null),
        findNumber,
        newValueUid,
      });
      facts.push(
        ...individualAspectFacts(fact, {
          aspect,
          kind: named(row.kind),
          possessor: object,
          value,
        }),
      );
    }

    for (const { occurrence, relation } of involvements) {
      const phrase = await this.forwardPhrase(relation, scope, nameMap);
      facts.push(fact(named(occurrence), { uid: relation, phrase }, object));
    }

    for (const whole of wholes) {
      facts.push(fact(object, R.PART_OF, named(whole)));
    }

    return facts;
  }

  /**
   * How a fact with `relation` reads, occurrence first: its first forward
   * phrase (1981, lowest fact UID), or its name when it has none (11 of
   * the 50 involvement relations).
   */
  private async forwardPhrase(
    relation: number,
    scope: number[],
    nameMap: Map<number, string>,
  ): Promise<string> {
    const phrases = await this.archivistService.getFactsWithExactRelation(
      relation,
      INDIVIDUAL_RELATIONS.FORWARD_PHRASE.uid,
      scope,
    );
    const first = phrases
      .filter((f) => Number(f.rh_object_uid) === relation)
      .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid))[0];
    return first?.lh_object_name || nameMap.get(relation) || "";
  }

  /**
   * Generate facts for alternative names (synonyms, abbreviations, codes, inverses)
   */
  private async generateAlternativeNameFacts(
    model: AltNamesSubject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const alt_names = model.alt_names;

    if (!model.uid || !model.name || !alt_names) {
      return facts;
    }

    // Generate synonym facts
    if (alt_names.synonyms?.length) {
      for (const synonym of alt_names.synonyms) {
        if (synonym.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: synonym,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.SYNONYM_UID,
            rel_type_name: "is a synonym of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: "",
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    // Generate abbreviation facts
    if (alt_names.abbrevs?.length) {
      for (const abbreviation of alt_names.abbrevs) {
        if (abbreviation.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: abbreviation,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.ABBREVIATION_UID,
            rel_type_name: "is an abbreviation of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: "",
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    // Generate code facts
    if (alt_names.codes?.length) {
      for (const code of alt_names.codes) {
        if (code.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: code,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.CODE_UID,
            rel_type_name: "is a code for",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: "",
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    // Generate inverse facts
    if (alt_names.inverses?.length) {
      for (const inverse of alt_names.inverses) {
        if (inverse.trim()) {
          facts.push({
            lh_object_uid: model.uid,
            lh_object_name: inverse,
            rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.INVERSE_UID,
            rel_type_name: "is an inverse of",
            rh_object_uid: model.uid,
            rh_object_name: model.name,
            partial_definition: "",
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }
}
