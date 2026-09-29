import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ModelType,
} from "../shared/physical-object.types";
import {
  Cardinality,
  IndividualPhysicalObject,
  PayloadOf,
} from "@relica/types";
import {
  INTRINSIC_ASPECT_UID,
  KIND_DEFINITION_RELATIONS,
  PHYSICAL_OBJECT_RELATION_UIDS,
  PHYSICAL_OBJECT_MODEL_TYPES,
  PHYSICAL_OBJECT_DEFAULTS,
  TEMP_UID_START,
} from "../shared/physical-object.constants";
import { PhysicalObjectValidator } from "../shared/physical-object.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

type KindOfPhysicalObjectPayload = PayloadOf<"kind-of-physical-object">;

/**
 * The Kind of Physical Object form's payload (#1110). Clarity2 refuses a
 * model with this tag whose shape doesn't match it before any writer runs,
 * so the tag is enough here.
 */
const isKindOfPhysicalObjectPayload = (
  model: unknown,
): model is KindOfPhysicalObjectPayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-physical-object";

/**
 * A model without a payload tag: an individual, until its form adopts a
 * payload (#1117). `IndividualPhysicalObject` is `any`, so this is what keeps
 * a misspelt Kind of Physical Object payload from passing as an untyped model.
 */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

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

// Temporary UIDs run from 1 to 99; Archivist allocates real ones at Submit.
const MAX_TEMP_UID = 99;

type Named = { uid: number; name: string };
type Relation = { uid: number; phrase: string };

/** "a" or "an" before a name, as the library's full definitions have it. */
const article = (name: string) => (/^[aeiou]/i.test(name) ? "an" : "a");

/**
 * The library stores a definition in two parts (#1110): the discriminator
 * clause ("that …") as the partial definition, and "is a <supertype> " + the
 * clause as the full one.
 */
const definitionOf = (supertypeName: string, clause: string) => {
  const partial = clause.trim();
  return {
    partial_definition: partial,
    full_definition: partial
      ? `is ${article(supertypeName)} ${supertypeName} ${partial}`
      : "",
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
 * still takes the untyped path until its form adopts a payload (#1117).
 */
@Injectable()
export class PhysicalObjectWriter implements FactGenerator {
  private readonly logger = new Logger(PhysicalObjectWriter.name);
  private tempUidCounter = TEMP_UID_START;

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
    return this.validator.validateModel(model);
  }

  /**
   * The Kind of Physical Object checks (#1110), with each pick's category
   * and name from the caller's collections. Untyped models keep
   * validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isKindOfPhysicalObjectPayload(model)) return this.validateModel(model);

    const uids = [
      ...new Set(
        [
          ...model.supertypes,
          ...model.defining_aspects.flatMap((a) =>
            a.newValue ? [a.aspect] : [a.aspect, a.value],
          ),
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
    for (const aspect of new Set(
      model.defining_aspects
        .filter((a) => a.aspect && a.newValue)
        .map((a) => a.aspect),
    )) {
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
    model: KindOfPhysicalObjectPayload | UntaggedModel,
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
    if (model.nature === "kind") {
      throw new Error(
        'A kind of physical object is written from the Kind of Physical Object payload (modelType "kind-of-physical-object", #1110)',
      );
    }

    // Untyped until the Individual Physical Object form adopts a payload.
    const untyped: IndividualPhysicalObject = model;

    // Collect all UIDs that need name resolution
    const uidsToResolve = this.collectUidsForResolution(untyped);

    // Batch resolve all names upfront (if enabled in options)
    const nameMap =
      options.resolveNames !== false
        ? await this.nameReader.resolveNames(
            uidsToResolve,
            options?.visibleCollections,
          )
        : new Map<number, string>();

    const facts: Fact[] = [];
    const individual = untyped.nature === "individual";

    // Generate core definition facts
    if (individual) {
      facts.push(
        ...(await this.generateDefinitionFacts(untyped, options, nameMap)),
      );
    }

    // Generate alternative name facts
    facts.push(
      ...(await this.generateAlternativeNameFacts(untyped, options, nameMap)),
    );

    if (individual) {
      // Generate intrinsic aspect facts
      facts.push(
        ...(await this.generateIntrinsicAspectFacts(untyped, options, nameMap)),
      );

      // Generate involvement facts
      facts.push(
        ...(await this.generateInvolvementFacts(untyped, options, nameMap)),
      );

      // Generate role facts
      facts.push(...(await this.generateRolesFacts(untyped, options, nameMap)));
    }

    this.logger.debug(
      `Generated ${facts.length} facts for physical object: ${model.name}`,
    );

    return facts;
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
    const aspects = payload.defining_aspects.filter(
      (a) =>
        a.aspect &&
        a.name.trim() &&
        (a.newValue ? a.newValue.name.trim() : a.value),
    );
    const newValues = aspects.filter((a) => a.newValue).length;
    const parts = payload.defining_components.filter((c) => c.part);
    const functions = payload.intended_functions.filter(Boolean);
    const roles = payload.defining_roles.filter(Boolean);

    if (payload.uid + aspects.length + newValues > MAX_TEMP_UID) {
      throw new Error(
        `A kind can have at most ${MAX_TEMP_UID - payload.uid} new defining aspects and values in one submit`,
      );
    }

    const uidsToResolve = [
      ...supertypes.map((s) => s.uid),
      ...aspects.flatMap((a) =>
        a.newValue ? [a.aspect] : [a.aspect, a.value],
      ),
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

    // The supertypes' subtypes are told apart by these aspects (Part 2 §3.5
    // of the Gellish Modelling Method); written once per supertype.
    const aspectKinds = [...new Set(aspects.map((a) => a.aspect))];
    if (aspectKinds.length) {
      for (const { uid } of supertypes) {
        const existing = await this.archivistService.getFactsWithExactRelation(
          uid,
          R.DISCRIMINATING_ASPECT.uid,
          options.visibleCollections ?? [],
        );
        for (const aspectKind of aspectKinds) {
          if (!existing.some((f) => f.rh_object_uid === aspectKind)) {
            facts.push(
              fact(named(uid), R.DISCRIMINATING_ASPECT, named(aspectKind)),
            );
          }
        }
      }
    }

    facts.push(
      ...(await this.generateAlternativeNameFacts(
        payload,
        { ...options, collection },
        nameMap,
      )),
    );

    // Each defining aspect is the kind's own possessed aspect: a role of the
    // conceptual aspect, qualified by the value. A value the form adds is a
    // new qualification of the aspect kind, with temp UIDs after the aspects'.
    const intrinsicAspect = aspects.length ? named(INTRINSIC_ASPECT_UID) : null;
    let nextValueUid = payload.uid + 1 + aspects.length;
    aspects.forEach((row, i) => {
      const aspectKind = named(row.aspect);
      const possessed: Named = {
        uid: payload.uid + 1 + i,
        name: row.name.trim(),
      };
      facts.push(
        fact(
          possessed,
          R.SPECIALIZATION,
          intrinsicAspect!,
          definitionOf(
            intrinsicAspect!.name,
            `that is the ${aspectKind.name} of ${article(kind.name)} ${kind.name}`,
          ),
        ),
        fact(kind, R.INTRINSIC_ASPECT, possessed),
        fact(aspectKind, R.ROLE_BY_DEFINITION, possessed),
      );
      let value = named(row.value);
      if (row.newValue) {
        value = { uid: nextValueUid++, name: row.newValue.name.trim() };
        facts.push(
          fact(
            value,
            R.QUALIFICATION,
            aspectKind,
            definitionOf(aspectKind.name, row.newValue.definition),
          ),
        );
      }
      facts.push(fact(possessed, R.QUALIFIED_BY_DEFINITION, value));
    });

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
   * Collect all UIDs that need name resolution from the model
   */
  private collectUidsForResolution(model: IndividualPhysicalObject): number[] {
    const uids: number[] = [];
    if (model.nature !== "individual") return uids;

    // Collect from classifiers
    uids.push(...(model.classifiers || []));

    // Collect from aspects
    model.aspects?.forEach((ref) => {
      if (typeof ref === "number") uids.push(ref);
      else if (ref?.uid) uids.push(ref.uid);
    });

    // Collect from involvements
    model.involvements?.forEach((ref) => {
      if (typeof ref === "number") uids.push(ref);
      else if (ref?.uid) uids.push(ref.uid);
    });

    // Collect from roles
    model.roles?.forEach((ref) => {
      if (typeof ref === "number") uids.push(ref);
      else if (ref?.uid) uids.push(ref.uid);
    });

    // Return deduplicated array
    return [...new Set(uids)];
  }

  /**
   * Generate core definition facts (classification relationship)
   */
  private async generateDefinitionFacts(
    model: IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const individualModel = model;

    if (
      !individualModel.uid ||
      !individualModel.name ||
      !individualModel.classifiers?.length
    ) {
      return facts;
    }

    // Generate classification facts
    const classifierNames = (model as any).classifierNames || [];
    for (let i = 0; i < individualModel.classifiers.length; i++) {
      const classifierUid = individualModel.classifiers[i];
      const classifierName =
        classifierNames[i] ||
        nameMap.get(classifierUid) ||
        `Entity ${classifierUid}`;

      facts.push({
        lh_object_uid: individualModel.uid,
        lh_object_name: individualModel.name,
        rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.CLASSIFICATION_UID || 1225, // is classified as a
        rel_type_name: "is classified as a",
        rh_object_uid: classifierUid,
        rh_object_name: classifierName,
        partial_definition: `${individualModel.name} is classified as a ${classifierName}`,
        collection_uid: options.collection?.uid,
        collection_name: options.collection?.name,
      });
    }

    return facts;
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
            partial_definition: `'${synonym}' is a synonym of '${model.name}'`,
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
            partial_definition: `'${abbreviation}' is an abbreviation of '${model.name}'`,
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
            partial_definition: `'${code}' is a code for '${model.name}'`,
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
            partial_definition: `'${inverse}' is an inverse of '${model.name}'`,
            collection_uid: options.collection?.uid,
            collection_name: options.collection?.name,
            approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
          });
        }
      }
    }

    return facts;
  }

  /**
   * Generate the individual's aspect facts
   */
  private async generateIntrinsicAspectFacts(
    model: IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const individualModel = model;
    const aspectNames = (model as any).aspectNames || [];

    if (individualModel.aspects?.length) {
      for (let i = 0; i < individualModel.aspects.length; i++) {
        const aspectRef = individualModel.aspects[i];
        const aspectUid =
          typeof aspectRef === "number" ? aspectRef : (aspectRef as any)?.uid;
        if (!aspectUid) continue;
        const aspectName =
          aspectNames[i] ||
          (typeof aspectRef === "number"
            ? nameMap.get(aspectRef) || `aspect-${aspectRef}`
            : (aspectRef as any).name);

        facts.push({
          lh_object_uid: individualModel.uid,
          lh_object_name: individualModel.name,
          rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.HAS_ASPECT_UID,
          rel_type_name: "has as aspect",
          rh_object_uid: aspectUid,
          rh_object_name: aspectName,
          partial_definition: `${individualModel.name} has as aspect ${aspectName}`,
          collection_uid: options.collection?.uid,
          collection_name: options.collection?.name,
          approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    return facts;
  }

  /**
   * Generate involvement facts (participation in occurrences)
   */
  private async generateInvolvementFacts(
    model: IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const individualModel = model;
    const involvementNames = (model as any).involvementNames || [];

    if (individualModel.involvements?.length) {
      for (let i = 0; i < individualModel.involvements.length; i++) {
        const invRef = individualModel.involvements[i];
        const invUid =
          typeof invRef === "number" ? invRef : (invRef as any)?.uid;
        if (!invUid) continue;
        const invName =
          involvementNames[i] ||
          (typeof invRef === "number"
            ? nameMap.get(invRef) || `occurrence-${invRef}`
            : (invRef as any).name);

        facts.push({
          lh_object_uid: individualModel.uid,
          lh_object_name: individualModel.name,
          rel_type_uid: PHYSICAL_OBJECT_RELATION_UIDS.IS_INVOLVED_IN_UID,
          rel_type_name: "is involved in",
          rh_object_uid: invUid,
          rh_object_name: invName,
          partial_definition: `${individualModel.name} is involved in ${invName}`,
          collection_uid: options.collection?.uid,
          collection_name: options.collection?.name,
          approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    return facts;
  }

  private async generateRolesFacts(
    model: IndividualPhysicalObject,
    options: FactGenerationOptions,
    nameMap: Map<number, string>,
  ): Promise<Fact[]> {
    const facts: Fact[] = [];
    const individualModel = model;
    const roleNames = (model as any).roleNames || [];

    if (individualModel.roles?.length) {
      for (let i = 0; i < individualModel.roles.length; i++) {
        const roleRef = individualModel.roles[i];
        const roleUid =
          typeof roleRef === "number" ? roleRef : (roleRef as any)?.uid;
        if (!roleUid) continue;
        const roleName =
          roleNames[i] ||
          (typeof roleRef === "number"
            ? nameMap.get(roleRef) || `role-${roleRef}`
            : (roleRef as any).name);

        facts.push({
          lh_object_uid: individualModel.uid,
          lh_object_name: individualModel.name,
          rel_type_uid:
            PHYSICAL_OBJECT_RELATION_UIDS.CAN_HAVE_ROLE_REL_TYPE_UID,
          rel_type_name: "can have a role as a",
          rh_object_uid: roleUid,
          rh_object_name: roleName,
          partial_definition: `${individualModel.name} can have a role as a ${roleName}`,
          collection_uid: options.collection?.uid,
          collection_name: options.collection?.name,
          approval_status: PHYSICAL_OBJECT_DEFAULTS.APPROVAL_STATUS,
        });
      }
    }

    return facts;
  }
}
