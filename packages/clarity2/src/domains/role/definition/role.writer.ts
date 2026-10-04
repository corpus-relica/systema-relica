import { Injectable, Logger } from "@nestjs/common";
import { FactGenerator } from "../../../types/interfaces/fact-generator.interface";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
} from "../shared/role.types";
import { PayloadOf } from "@relica/types";
import {
  KIND_OF_ROLE_RELATIONS,
  ROLE_ALT_NAME_RELATIONS,
  ROLE_MODEL_TYPES,
  ROLE_DEFAULTS,
} from "../shared/role.constants";
import { RoleValidator } from "../shared/role.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { Named, Relation, definitionOf } from "../../kind-definition";

type KindOfRolePayload = PayloadOf<"kind-of-role">;

/** A model without a payload tag (detected as a kind of role). */
type UntaggedModel = { modelType?: never; [key: string]: unknown };

/**
 * The Kind of Role form's payload (#1106). Clarity2 refuses a model with this
 * tag whose shape doesn't match it before any writer runs, so the tag is
 * enough here.
 */
const isKindOfRolePayload = (model: unknown): model is KindOfRolePayload =>
  (model as { modelType?: unknown })?.modelType === "kind-of-role";

/** The existing entities a payload names; the new role is not one of them. */
export const pickedEntities = (payload: KindOfRolePayload): number[] => [
  ...new Set(
    [
      ...payload.supertypes,
      payload.player,
      payload.possessor,
      ...payload.requiring_relations.map((r) => r.relation),
    ].filter(Boolean),
  ),
];

const UNTAGGED =
  "A kind of role is written from the Kind of Role form's payload (modelType kind-of-role)";

/**
 * Role Writer
 *
 * A kind of role is written from the Kind of Role form's payload (#1112,
 * docs/dev/modelling-expressions.md), with the new role on the RH of every
 * fact but its own:
 * - its specializations (1146), with the library's definition split;
 * - the kind that by definition plays it (5343);
 * - its possessor, for a role of an aspect (5738);
 * - the relations that require it (4731/4733);
 * - its synonyms, abbreviations and codes.
 * The Kind of Role form is the only source of role models.
 */
@Injectable()
export class RoleWriter implements FactGenerator {
  private readonly logger = new Logger(RoleWriter.name);

  constructor(
    private readonly validator: RoleValidator,
    private readonly nameReader: NameReader,
    private readonly archivistService: ArchivistService,
  ) {}

  canHandle(modelType: string): boolean {
    return modelType === ROLE_MODEL_TYPES.KIND_OF_ROLE;
  }

  getSupportedTypes(): string[] {
    return [ROLE_MODEL_TYPES.KIND_OF_ROLE];
  }

  /** Any model that isn't the payload is refused (#1247). */
  validateModel(model: unknown): ValidationResult {
    return isKindOfRolePayload(model)
      ? { valid: true, errors: [], warnings: [] }
      : { valid: false, errors: [UNTAGGED], warnings: [] };
  }

  /**
   * The Kind of Role checks (#1112), with each picked entity's nature,
   * category and name from the caller's collections. Any other model is
   * refused by validateModel.
   */
  async checkModel(
    model: unknown,
    options: { visibleCollections?: number[] },
  ): Promise<ValidationResult> {
    if (!isKindOfRolePayload(model)) return this.validateModel(model);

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
    return this.validator.checkKindOfRole(model, { metadata, names });
  }

  async generateFacts(
    model: KindOfRolePayload | UntaggedModel,
    options?: FactGenerationOptions,
  ): Promise<Fact[]> {
    if (!isKindOfRolePayload(model)) {
      throw new Error(UNTAGGED);
    }

    const nameMap =
      options?.resolveNames !== false
        ? await this.nameReader.resolveNames(
            pickedEntities(model),
            options?.visibleCollections,
          )
        : new Map<number, string>();
    const facts = this.kindOfRoleFacts(model, nameMap);
    this.logger.debug(
      `Generated ${facts.length} facts for role: ${model.name}`,
    );
    return facts;
  }

  /**
   * A new kind of role, in this order: its specializations, its player, its
   * possessor, the relations that require it, and its alternative names.
   * Rows left empty are skipped; the form's checks report them.
   */
  private kindOfRoleFacts(
    payload: KindOfRolePayload,
    nameMap: Map<number, string>,
  ): Fact[] {
    const { collection } = payload.meta;
    const R = KIND_OF_ROLE_RELATIONS;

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

    const role: Named = { uid: payload.uid, name: payload.name.trim() };
    const facts: Fact[] = [];

    payload.supertypes.forEach((uid, i) => {
      if (!uid) return;
      const supertype = named(uid);
      facts.push(
        fact(
          role,
          R.SPECIALIZATION,
          supertype,
          definitionOf(supertype.name, payload.definitions[i] ?? ""),
        ),
      );
    });

    if (payload.player) facts.push(fact(named(payload.player), R.PLAYER, role));
    if (payload.possessor) {
      facts.push(fact(named(payload.possessor), R.POSSESSOR, role));
    }

    for (const { relation, position } of payload.requiring_relations) {
      if (!relation) continue;
      const rel = position === "role-1" ? R.REQUIRES_ROLE_1 : R.REQUIRES_ROLE_2;
      facts.push(fact(named(relation), rel, role));
    }

    for (const [key, rel] of Object.entries(ROLE_ALT_NAME_RELATIONS)) {
      for (const altName of payload.alt_names[
        key as keyof typeof ROLE_ALT_NAME_RELATIONS
      ]) {
        const alias = altName.trim();
        if (!alias) continue;
        facts.push(
          fact({ uid: role.uid, name: alias }, rel, role, {
            approval_status: ROLE_DEFAULTS.APPROVAL_STATUS,
          }),
        );
      }
    }

    return facts;
  }
}
