import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../shared/relation.types";
import { PayloadOf, Uid } from "@relica/types";
import {
  KIND_OF_RELATION_RELATIONS,
  RELATION_DEFAULTS,
  RELATION_MODEL_TYPES,
  RELATION_PHRASE_RELATIONS,
} from "../shared/relation.constants";
import { RelationValidator } from "../shared/relation.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { Named, Relation, definitionOf } from "../../kind-definition";

type KindOfRelationPayload = PayloadOf<"kind-of-relation">;

/** A model without a payload tag (detected as a kind of relation). */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Kind of Relation form's payload (#1106). Clarity2 refuses a model with
 * this tag whose shape doesn't match it before any writer runs, so the tag is
 * enough here.
 */
const isKindOfRelationPayload = (
  model: unknown,
): model is KindOfRelationPayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-relation";

/** The existing entities a payload names; the new relation is not one. */
export const pickedEntities = (payload: KindOfRelationPayload): Uid[] => [
  ...new Set(
    [...payload.supertypes, payload.role1, payload.role2].filter(Boolean),
  ),
];

const UNTAGGED =
  "A kind of relation is written from the Kind of Relation form's payload (modelType kind-of-relation)";

/**
 * Relation Writer
 *
 * A kind of relation is written from the Kind of Relation form's payload
 * (#1113, docs/dev/modelling-expressions.md), with the new relation on the
 * LH of its definition facts and on both sides of its name facts:
 * - its specializations (1146), with the library's definition split;
 * - the roles it narrows (5944/5945); the others it inherits;
 * - how a fact with it reads: its base phrases (6066, role 1 first) and
 *   inverse phrases (1986, role 2 first), Gellish 2020's names for them
 *   (#17).
 * The Kind of Relation form is the only source of relation models.
 */
@Injectable()
export class RelationWriter implements FactGenerator {
  private readonly logger = new Logger(RelationWriter.name);

  constructor(
    private readonly validator: RelationValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return modelType === RELATION_MODEL_TYPES.KIND_OF_RELATION;
  }

  getSupportedTypes(): string[] {
    return [RELATION_MODEL_TYPES.KIND_OF_RELATION];
  }

  /** Any model that isn't the payload is refused (#1247). */
  validateModel(model: unknown): ValidationResult {
    return isKindOfRelationPayload(model)
      ? { valid: true, errors: [], warnings: [] }
      : { valid: false, errors: [UNTAGGED], warnings: [] };
  }

  /**
   * The Kind of Relation checks (#1113), with each picked entity's nature,
   * category and name from the caller's collections, the roles each
   * supertype passes down, and each picked role's ancestors. Any other model
   * is refused by validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: Uid[] },
  ): Promise<ValidationResult> {
    if (!isKindOfRelationPayload(model)) return this.validateModel(model);

    const visibleCollections = options.visibleCollections ?? [];
    const uids = pickedEntities(model);
    const names = await this.nameReader.resolveNames(
      uids,
      options.visibleCollections,
    );
    const metadata = uids.length
      ? await this.archivistService.getEntitiesMetadata(
          uids,
          visibleCollections,
        )
      : new Map<Uid, { nature: string; category: string }>();
    const isKindOf = (uid: Uid, category: string) =>
      metadata.get(uid)?.nature === "kind" &&
      metadata.get(uid)?.category === category;

    const supertypes = [...new Set(model.supertypes)].filter(
      (uid) => uid && isKindOf(uid, "relation"),
    );
    const roles = [...new Set([model.role1, model.role2])].filter(
      (uid) => uid && isKindOf(uid, "role"),
    );
    const [inherited, ancestors] = await Promise.all([
      Promise.all(
        supertypes.map(
          async (uid) =>
            [
              uid,
              await this.archivistService.getRequiredRoleKinds(uid),
            ] as const,
        ),
      ),
      roles.length
        ? Promise.all(
            roles.map(
              async (uid) =>
                [
                  uid,
                  new Set(
                    await this.archivistService.getAncestors(
                      uid,
                      visibleCollections,
                    ),
                  ),
                ] as const,
            ),
          )
        : [],
    ]);

    return this.validator.checkKindOfRelation(model, {
      metadata,
      names,
      inherited: new Map(inherited),
      ancestors: new Map(ancestors),
    });
  }

  async generateFacts(
    model: KindOfRelationPayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isKindOfRelationPayload(model)) {
      throw new Error(UNTAGGED);
    }

    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(
            pickedEntities(model),
            options?.visibleCollections,
          )
        : new Map<Uid, string>();
    const facts = this.kindOfRelationFacts(model, nameMap);
    this.logger.debug(
      `Generated ${facts.length} facts for relation: ${model.name}`,
    );
    return facts;
  }

  /**
   * A new kind of relation, in this order: its specializations, the roles it
   * narrows, and its phrases (forward, then inverse). Rows left empty are
   * skipped; the form's checks report them.
   */
  private kindOfRelationFacts(
    payload: KindOfRelationPayload,
    nameMap: Map<Uid, string>,
  ): Fact[] {
    const { collection } = payload.meta;
    const R = KIND_OF_RELATION_RELATIONS;

    const named = (uid: Uid): Named => ({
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

    const relation: Named = { uid: payload.uid, name: payload.name.trim() };
    const facts: Fact[] = [];

    payload.supertypes.forEach((uid, i) => {
      if (!uid) return;
      const supertype = named(uid);
      facts.push(
        fact(
          relation,
          R.SPECIALIZATION,
          supertype,
          definitionOf(supertype.name, payload.definitions[i] ?? ""),
        ),
      );
    });

    if (payload.role1) {
      facts.push(fact(relation, R.REQUIRES_ROLE_1, named(payload.role1)));
    }
    if (payload.role2) {
      facts.push(fact(relation, R.REQUIRES_ROLE_2, named(payload.role2)));
    }

    const nameFact = (alias: string, rel: Relation) =>
      fact({ uid: relation.uid, name: alias }, rel, relation, {
        approval_status: RELATION_DEFAULTS.APPROVAL_STATUS,
      });
    const names: [string[], Relation][] = [
      [payload.phrases.forward, RELATION_PHRASE_RELATIONS.forward],
      [payload.phrases.inverse, RELATION_PHRASE_RELATIONS.inverse],
    ];
    for (const [aliases, rel] of names) {
      for (const alias of aliases.map((a) => a.trim()).filter(Boolean)) {
        facts.push(nameFact(alias, rel));
      }
    }

    return facts;
  }
}
