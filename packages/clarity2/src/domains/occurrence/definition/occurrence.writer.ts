import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../shared/occurrence.types";
import { PayloadOf, definingInvolvement } from "@relica/types";
import {
  INDIVIDUAL_OCCURRENCE_RELATIONS,
  KIND_OF_OCCURRENCE_ALT_NAME_RELATIONS,
  OCCURRENCE_MODEL_TYPES,
  OCCURRENCE_DEFAULTS,
} from "../shared/occurrence.constants";
import { OccurrenceValidator } from "../shared/occurrence.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import {
  MAX_TEMP_UID,
  Named,
  Relation,
  definitionOf,
} from "../../kind-definition";
import type { FactOf } from "../../qualification";
import { altNameFacts, classificationFact } from "../../individual";
import { forwardPhrase } from "../../forward-phrase";
import {
  POINT_IN_TIME,
  ResolvedPoint,
  TIME_IN_MS,
  findTimeInMsKind,
  periodFacts,
  periodName,
  resolvePoint,
} from "../../temporal";
import {
  DEFINING_ASPECT_RELATIONS,
  INTRINSIC_ASPECT_UID,
  aspectEntities,
  aspectsWithNewValues,
  assertTempUidsLeft,
  discriminatingAspectFacts,
  possessedAspectFacts,
  writtenAspects,
} from "../../defining-aspect";

type KindOfOccurrencePayload = PayloadOf<"kind-of-occurrence">;
type IndividualOccurrencePayload = PayloadOf<"individual-occurrence">;

/**
 * The Kind of Occurrence form's payload (#1114). Clarity2 refuses a model
 * with this tag whose shape doesn't match it before any writer runs, so the
 * tag is enough here.
 */
const isKindOfOccurrencePayload = (
  model: unknown,
): model is KindOfOccurrencePayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-occurrence";

/** The Individual Occurrence form's payload (#1119), likewise. */
const isIndividualOccurrencePayload = (
  model: unknown,
): model is IndividualOccurrencePayload =>
  (model as { modelType?: unknown })?.modelType ===
  OCCURRENCE_MODEL_TYPES.INDIVIDUAL_OCCURRENCE;

const UNTAGGED_INDIVIDUAL =
  "An individual occurrence is written from the Individual Occurrence form's payload (modelType individual-occurrence, #1119)";

const UNTAGGED_KIND =
  "A kind of occurrence is written from the Kind of Occurrence form's payload (modelType kind-of-occurrence)";

/** A model without a payload tag; refused. */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/** The UIDs in `uids` once each, without empty picks (0). */
const picked = (uids: number[]) => [...new Set(uids.filter(Boolean))];

/** The existing entities a payload names; the new kind is not one of them. */
export const pickedEntities = (payload: KindOfOccurrencePayload): number[] => [
  ...new Set(
    [
      ...payload.supertypes,
      ...aspectEntities(payload.defining_aspects),
      ...payload.defining_involvements.map((i) => i.kind),
    ].filter(Boolean),
  ),
];

/**
 * Occurrence Writer
 *
 * A kind of occurrence is written from the Kind of Occurrence form's payload
 * (#1114, docs/dev/modelling-expressions.md), with the new kind on the LH of
 * its definition facts:
 * - its specializations (1146), with the library's definition split;
 * - its defining aspects, as Kind of Physical Object writes them (#1110);
 * - its defining involvements, occurrence first (DEFINING_INVOLVEMENTS);
 * - its synonyms, abbreviations, codes, noun forms and active forms.
 *
 * An individual occurrence is written from the Individual Occurrence form's
 * payload (#1119): its classifications, alternative names, period (picked,
 * or new with its points, as `openPeriod` writes one), place, involvements,
 * parts and wholes (1254, part first) and previous and next (1388, earlier
 * first).
 */
@Injectable()
export class OccurrenceWriter implements FactGenerator {
  private readonly logger = new Logger(OccurrenceWriter.name);

  constructor(
    private readonly validator: OccurrenceValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return (
      modelType === OCCURRENCE_MODEL_TYPES.KIND_OF_OCCURRENCE ||
      modelType === OCCURRENCE_MODEL_TYPES.INDIVIDUAL_OCCURRENCE
    );
  }

  getSupportedTypes(): string[] {
    return [
      OCCURRENCE_MODEL_TYPES.KIND_OF_OCCURRENCE,
      OCCURRENCE_MODEL_TYPES.INDIVIDUAL_OCCURRENCE,
    ];
  }

  /** Any model that isn't one of the two payloads is refused (#1247). */
  validateModel(model: unknown): ValidationResult {
    if (
      isIndividualOccurrencePayload(model) ||
      isKindOfOccurrencePayload(model)
    ) {
      return { valid: true, errors: [], warnings: [] };
    }
    const untagged =
      (model as { nature?: unknown })?.nature === "individual"
        ? UNTAGGED_INDIVIDUAL
        : UNTAGGED_KIND;
    return { valid: false, errors: [untagged], warnings: [] };
  }

  /**
   * The Kind of Occurrence checks (#1114) and the Individual Occurrence
   * checks (#1119), with each picked entity's nature, category and name
   * from the caller's collections. Any other model is refused by
   * validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (isIndividualOccurrencePayload(model)) {
      return this.validator.checkIndividualOccurrence(
        model,
        await this.lookUpIndividualPicks(model, options.visibleCollections),
      );
    }
    if (!isKindOfOccurrencePayload(model)) return this.validateModel(model);

    const uids = pickedEntities(model);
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
    return this.validator.checkKindOfOccurrence(model, {
      metadata,
      names,
      valuesOf,
    });
  }

  async generateFacts(
    model:
      | KindOfOccurrencePayload
      | IndividualOccurrencePayload
      | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (isKindOfOccurrencePayload(model)) {
      const facts = await this.kindOfOccurrenceFacts(model, options);
      this.logger.debug(
        `Generated ${facts.length} facts for kind of occurrence: ${model.name}`,
      );
      return facts;
    }
    if (isIndividualOccurrencePayload(model)) {
      const facts = await this.individualOccurrenceFacts(model, options);
      this.logger.debug(
        `Generated ${facts.length} facts for individual occurrence: ${model.name}`,
      );
      return facts;
    }
    if (model.nature === "individual") throw new Error(UNTAGGED_INDIVIDUAL);
    throw new Error(UNTAGGED_KIND);
  }

  /**
   * A new kind of occurrence, in this order: its specializations, the
   * supertypes' discriminating aspects, its alternative names, its defining
   * aspects and its defining involvements. Rows left empty are skipped; the
   * form's checks report them.
   */
  private async kindOfOccurrenceFacts(
    payload: KindOfOccurrencePayload,
    options: FactGenerationOptions | undefined,
  ): Promise<Fact[]> {
    const { collection } = payload.meta;
    const R = DEFINING_ASPECT_RELATIONS;

    const supertypes = payload.supertypes
      .map((uid, i) => ({ uid, clause: payload.definitions[i] ?? "" }))
      .filter((s) => s.uid);
    const aspects = writtenAspects(payload.defining_aspects);
    const involvements = payload.defining_involvements.flatMap((row) => {
      const involvement = definingInvolvement(row.relation);
      return involvement && row.kind
        ? [{ ...involvement, kind: row.kind }]
        : [];
    });

    assertTempUidsLeft(payload.uid, aspects);

    const uidsToResolve = [
      ...supertypes.map((s) => s.uid),
      ...aspectEntities(aspects),
      ...involvements.map((i) => i.kind),
      ...(aspects.length ? [INTRINSIC_ASPECT_UID] : []),
    ];
    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(
            [...new Set(uidsToResolve)],
            options?.visibleCollections,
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

    const kind: Named = { uid: payload.uid, name: payload.name.trim() };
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

    facts.push(
      ...(await discriminatingAspectFacts(
        supertypes.map((s) => s.uid),
        aspects,
        async (uid) =>
          (
            await this.archivistService.getFactsWithExactRelation(
              uid,
              R.DISCRIMINATING_ASPECT.uid,
              options?.visibleCollections ?? [],
            )
          ).map((f) => f.rh_object_uid),
        named,
        fact,
      )),
    );

    for (const [key, rel] of Object.entries(
      KIND_OF_OCCURRENCE_ALT_NAME_RELATIONS,
    )) {
      for (const altName of payload.alt_names[
        key as keyof typeof KIND_OF_OCCURRENCE_ALT_NAME_RELATIONS
      ]) {
        const alias = altName.trim();
        if (!alias) continue;
        facts.push(
          fact({ uid: kind.uid, name: alias }, rel, kind, {
            approval_status: OCCURRENCE_DEFAULTS.APPROVAL_STATUS,
          }),
        );
      }
    }

    facts.push(...possessedAspectFacts(kind, aspects, named, fact));

    // Occurrence first, as the roles say (4648: role-1 is the occurrence),
    // with the phrase that reads that way (#1114 D1).
    for (const { relation, phrase, kind: involved } of involvements) {
      facts.push(fact(kind, { uid: relation, phrase }, named(involved)));
    }

    return facts;
  }

  /**
   * Looks up the individual's picks in the caller's collections: names,
   * natures and categories, each involvement relation's ancestors, a
   * picked period's kinds, and for a new period whether the time kind is
   * visible.
   */
  private async lookUpIndividualPicks(
    payload: IndividualOccurrencePayload,
    visibleCollections: number[] | undefined,
  ) {
    const scope = visibleCollections ?? [];
    const { period } = payload;
    const existingPeriod = period.mode === "existing" ? period.period : 0;
    const relations = picked(payload.involvements.map((i) => i.relation));
    const uids = picked([
      ...payload.kinds,
      existingPeriod,
      payload.place,
      ...payload.involvements.map((i) => i.entity),
      ...relations,
      ...payload.parts,
      ...payload.wholes,
      ...payload.previous,
      ...payload.next,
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

    let periodKinds: number[] = [];
    if (
      existingPeriod &&
      metadata.get(existingPeriod)?.nature === "individual"
    ) {
      const kinds = await this.archivistService.getClassifiers(
        existingPeriod,
        scope,
      );
      const above = await Promise.all(
        kinds.map((k) => this.archivistService.getAncestors(k, scope)),
      );
      periodKinds = [...new Set([...kinds, ...above.flat()])];
    }

    const timeKindFound =
      period.mode !== "new" ||
      (await this.archivistService.findSubtypeByName(
        TIME_IN_MS.supertype,
        TIME_IN_MS.name,
        scope,
      )) !== null;

    return { metadata, names, relationAncestors, periodKinds, timeKindFound };
  }

  /**
   * An individual occurrence (#1119), in this order: its classifications
   * (the description in both columns), its alternative names, its period
   * (a new one's facts first), its place, its involvements, occurrence
   * first, the parts it has and the wholes it is a part of (part first),
   * and what comes before and after it (earlier first). Rows with an empty
   * pick are skipped; the form's checks report them. The occurrence has
   * `uid`; a new period, then its start point and value, then its end
   * point and value, take the next temporary UIDs.
   */
  private async individualOccurrenceFacts(
    payload: IndividualOccurrencePayload,
    options: FactGenerationOptions | undefined,
  ): Promise<Fact[]> {
    const { collection } = payload.meta;
    const scope = options?.visibleCollections ?? [];
    const R = INDIVIDUAL_OCCURRENCE_RELATIONS;
    const { period } = payload;

    const kinds = picked(payload.kinds);
    const involvements = payload.involvements.filter(
      (i) => i.entity && i.relation,
    );
    const parts = picked(payload.parts);
    const wholes = picked(payload.wholes);
    const previous = picked(payload.previous);
    const next = picked(payload.next);
    const existingPeriod = period.mode === "existing" ? period.period : 0;

    const uidsToResolve = picked([
      ...kinds,
      existingPeriod,
      payload.place,
      ...involvements.flatMap((i) => [i.entity, i.relation]),
      ...parts,
      ...wholes,
      ...previous,
      ...next,
    ]);
    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(
            uidsToResolve,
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

    const occurrence: Named = { uid: payload.uid, name: payload.name.trim() };
    const facts: Fact[] = kinds.map((kind) =>
      classificationFact(fact, occurrence, named(kind), payload.description),
    );
    facts.push(...altNameFacts(fact, occurrence, payload.alt_names));

    let nextUid = payload.uid + 1;
    const take = () => {
      if (nextUid > MAX_TEMP_UID) {
        throw new Error(
          `The new period and its points need temporary UIDs up to ${MAX_TEMP_UID}; there are too many.`,
        );
      }
      return nextUid++;
    };

    if (existingPeriod) {
      facts.push(fact(occurrence, R.PERIOD, named(existingPeriod)));
    } else if (period.mode === "new" && period.start !== null) {
      const timeKind = await findTimeInMsKind(this.archivistService, scope);
      const lookups = {
        findPoint: (name: string) =>
          this.archivistService.findIndividualByName(
            POINT_IN_TIME.uid,
            name,
            scope,
          ),
        findValue: (name: string) =>
          this.archivistService.findValueByName(timeKind.uid, name, scope),
        take,
      };
      const newPeriod: Named = { uid: take(), name: periodName(period.start) };
      const start = await resolvePoint(period.start, timeKind, lookups);
      const end: ResolvedPoint | null =
        period.end !== null && period.end > period.start
          ? await resolvePoint(period.end, timeKind, lookups)
          : null;
      facts.push(
        ...periodFacts(fact, { period: newPeriod, start, end, timeKind }),
      );
      facts.push(fact(occurrence, R.PERIOD, newPeriod));
    }

    if (payload.place) {
      facts.push(fact(occurrence, R.PLACE, named(payload.place)));
    }

    for (const { entity, relation } of involvements) {
      const phrase = await forwardPhrase(
        this.archivistService,
        relation,
        named(relation).name,
        scope,
      );
      facts.push(fact(occurrence, { uid: relation, phrase }, named(entity)));
    }

    for (const part of parts) {
      facts.push(fact(named(part), R.COMPOSITION, occurrence));
    }
    for (const whole of wholes) {
      facts.push(fact(occurrence, R.COMPOSITION, named(whole)));
    }
    for (const earlier of previous) {
      facts.push(fact(named(earlier), R.SEQUENCE, occurrence));
    }
    for (const later of next) {
      facts.push(fact(occurrence, R.SEQUENCE, named(later)));
    }

    return facts;
  }
}
