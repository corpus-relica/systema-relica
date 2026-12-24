import { Injectable, Inject, forwardRef } from "@nestjs/common";
import {
  canonicalNumberUid,
  isDateUid,
  isNumberUid,
  isTempUid,
  numberKindOf,
  writtenTextOf,
  Uid,
} from "@relica/types";

import { ANYTHING, APPLICATION_CONTEXT } from "../bootstrapping";
import { EntityRetrievalService } from "../entity-retrieval/entity-retrieval.service";
import { universalNameOf } from "../fact/universal-names";
import { GellishBaseService } from "../gellish-base/gellish-base.service";

const ALIAS_FOR_A_TERM = "1980";

const QUALIFICATION = "1726";

/** Answers whether a UID is meant as a number's but isn't written as one. */
const isMalformedNumberUid = (uid: unknown): uid is string =>
  typeof uid === "string" && uid.startsWith("#") && !isNumberUid(uid);

@Injectable()
export class ValidationService {
  constructor(
    @Inject(forwardRef(() => EntityRetrievalService))
    private readonly entityRetrievalService: EntityRetrievalService,
    private readonly gellishBaseService: GellishBaseService,
  ) {}

  /**
   * Answers whether an entity can play a role. A new entity can play any, and a
   * number what its kind of number can. `kindOverride` judges an entity as if
   * it had another kind.
   */
  async canPlayRoleP(
    entity_uid: Uid,
    role_uid: Uid,
    kindOverride?: Map<Uid, Uid>,
  ) {
    const isTempUID = this.isTempUID(entity_uid);
    if (isTempUID) {
      return true;
    }

    const overridden = kindOverride?.get(entity_uid);

    let kind_uid: Uid;
    if (overridden !== undefined) {
      kind_uid = overridden;
    } else if (isNumberUid(entity_uid)) {
      kind_uid = numberKindOf(entity_uid);
    } else {
      const type = await this.entityRetrievalService.getEntityType(entity_uid);
      if (type === "individual") {
        const classFact =
          await this.gellishBaseService._getClassificationFactInternal(
            entity_uid,
          );
        kind_uid = classFact[0].rh_object_uid;
      } else if (type === "qualification") {
        const qualFact =
          await this.gellishBaseService._getQualificationFactInternal(
            entity_uid,
          );
        kind_uid = qualFact[0].rh_object_uid;
      } else {
        kind_uid = entity_uid;
      }
    }

    const possibleRolePlayers =
      await this.gellishBaseService._getPossibleRolePlayersInternal(role_uid);
    let idx = 0;
    while (idx < possibleRolePlayers.length) {
      const _rp_name = possibleRolePlayers[idx].lh_object_name;
      const rp_uid = possibleRolePlayers[idx].lh_object_uid;
      if (rp_uid === ANYTHING || rp_uid === kind_uid) {
        return true;
      }
      const sh =
        await this.gellishBaseService._getSpecializationHierarchyInternal(
          kind_uid,
        );
      const isSubtypeOfRolePlayer = sh.facts.reduce((memo, fact) => {
        return memo || fact.rh_object_uid === rp_uid;
      }, false);
      if (isSubtypeOfRolePlayer) return true;
      idx++;
    }

    return false;
  }

  /**
   * Answers whether `name` is one of an entity's names in the facts the caller
   * sees, and if not, the names it has there. A null `visible` counts every
   * collection.
   */
  async validateUIDNamePair(
    uid: Uid,
    name: string,
    visible: Uid[] | null,
  ): Promise<{
    valid: boolean;
    isInverse?: boolean;
    expected?: string;
    allNames?: string[];
  }> {
    const { allNames, inverseNames } =
      await this.gellishBaseService.getNamesWithInverses(uid, visible);
    if (allNames.includes(name)) {
      return { valid: true, isInverse: inverseNames.has(name) };
    }
    return { valid: false, expected: allNames[0] || undefined, allNames };
  }

  /**
   * Answers whether `name` names a number: its written text, or a name the
   * caller sees stored for it.
   */
  private async validateNumberName(
    uid: Uid,
    name: string,
    visible: Uid[] | null,
  ): Promise<{ valid: boolean; expected?: string; allNames?: string[] }> {
    const written = writtenTextOf(uid)!;
    if (name === written) return { valid: true };
    const { allNames } = await this.gellishBaseService.getNamesWithInverses(
      uid,
      visible,
    );
    if (allNames.includes(name)) return { valid: true };
    return {
      valid: false,
      expected: written,
      allNames: [written, ...allNames.filter((n) => n !== written)],
    };
  }

  /**
   * Answers whether `name` names the entity on one side of a fact: a universal
   * entity by its own name, anything else by a name the caller sees.
   */
  private async validateSideName(
    uid: Uid,
    name: string,
    visible: Uid[] | null,
  ) {
    if (isNumberUid(uid)) return this.validateNumberName(uid, name, visible);
    if (name === universalNameOf(uid)) return { valid: true };
    return this.validateUIDNamePair(uid, name, visible);
  }

  /** Answers whether a validity context is named right and is a context. */
  async validateValidityContext(
    valid_ctx_uid,
    valid_ctx_name,
    visible: Uid[] | null,
  ) {
    if (
      (valid_ctx_uid !== "" && valid_ctx_name === "") ||
      (valid_ctx_uid === "" && valid_ctx_name !== "")
    ) {
      return {
        isValid: false,
        message:
          "valid_ctx_name must be defined if valid_ctx_uid is defined, and vice versa",
      };
    } else if (
      valid_ctx_uid !== undefined &&
      valid_ctx_name !== undefined &&
      valid_ctx_uid !== "" &&
      valid_ctx_name !== ""
    ) {
      const ctxResult = await this.validateUIDNamePair(
        valid_ctx_uid,
        valid_ctx_name,
        visible,
      );
      if (!ctxResult.valid) {
        return {
          isValid: false,
          message: `valid_ctx_uid ${valid_ctx_uid}: got "${valid_ctx_name}", accepted names: [${(ctxResult.allNames ?? []).map((n) => `"${n}"`).join(", ")}]`,
          field: "valid_ctx" as const,
          expected: ctxResult.expected,
          actual: valid_ctx_name,
        };
      }
      const isAppCtx = await this.isClassifiedAsP(
        valid_ctx_uid,
        APPLICATION_CONTEXT,
      );
      if (!isAppCtx) {
        return {
          isValid: false,
          message:
            "valid_ctx_uid must be a valid application context (" +
            APPLICATION_CONTEXT +
            ")",
        };
      }
    }

    return {
      isValid: true,
      message: "",
    };
  }

  /**
   * Answers whether a fact gives an entity a name: a naming relation, with the
   * same entity on both sides.
   */
  private async isNameFactP(
    lh_object_uid: Uid,
    rh_object_uid: Uid,
    rel_type_uid: Uid,
  ) {
    if (lh_object_uid !== rh_object_uid) return false;
    if (rel_type_uid === ALIAS_FOR_A_TERM) return true;
    const { facts } =
      await this.gellishBaseService._getSpecializationHierarchyInternal(
        rel_type_uid,
      );
    return facts.some((f) => f.rh_object_uid === ALIAS_FOR_A_TERM);
  }

  /** Answers whether a UID stands for a new entity. */
  private isTempUID(uid: Uid) {
    return isTempUid(uid);
  }

  /**
   * Answers whether a fact is well formed: its names are the entities' own, and
   * each side can play its role. Names count, and are listed in a refusal, only
   * from facts the caller sees in `visible`; null counts every collection.
   * `kindOverride` judges an entity as if it had another kind.
   */
  async simpleValidateBinaryFact(
    fact,
    visible: Uid[] | null,
    kindOverride?: Map<Uid, Uid>,
  ) {
    const {
      lh_object_uid,
      lh_object_name,
      rh_object_uid,
      rh_object_name,
      rel_type_uid,
      rel_type_name,
      valid_ctx_uid,
      valid_ctx_name,
    } = fact;

    const LHUnknownUID = this.isTempUID(lh_object_uid);
    const RHUnknownUID = this.isTempUID(rh_object_uid);

    if (rh_object_uid === "" || rel_type_uid === "" || lh_object_uid === "") {
      return {
        isValid: false,
        message: "all fields must be filled",
      };
    }

    for (const [field, uid] of [
      ["lh", lh_object_uid],
      ["rh", rh_object_uid],
    ] as const) {
      if (!isMalformedNumberUid(uid)) continue;
      const canonical = canonicalNumberUid(uid);
      return {
        isValid: false,
        message: `${field}_object_uid ${uid} isn't a number's UID: a number is # and its digits as written, with E- and the decimals when it has any (3.4 is #34E-1)${canonical ? `; this one is ${canonical}` : ""}`,
        field,
        ...(canonical ? { expected: canonical } : {}),
        actual: uid,
      };
    }

    if (isNumberUid(lh_object_uid) && rel_type_uid === QUALIFICATION) {
      const kind = numberKindOf(lh_object_uid);
      if (rh_object_uid !== kind) {
        return {
          isValid: false,
          message: `The number ${writtenTextOf(lh_object_uid)} (${lh_object_uid}) is a value of ${kind} by how it is written, not of ${rh_object_uid}${rh_object_name ? ` (${rh_object_name})` : ""}`,
          field: "rh" as const,
          expected: kind,
          actual: rh_object_uid,
        };
      }
    }

    const validityContext = await this.validateValidityContext(
      valid_ctx_uid,
      valid_ctx_name,
      visible,
    );
    if (!validityContext.isValid) {
      return validityContext;
    }

    const isDateUID = isDateUid(lh_object_uid);

    let lhResult: { valid: boolean; expected?: string; allNames?: string[] };
    if (isDateUID) {
      const isLegacyFormat = lh_object_name === lh_object_uid;

      let isReadableFormat = false;
      if (!isLegacyFormat && lh_object_name.includes("/")) {
        const dateParts = lh_object_name.split("/");
        if (dateParts.length === 3) {
          const month = dateParts[0].padStart(2, "0");
          const day = dateParts[1].padStart(2, "0");
          const year = dateParts[2];
          isReadableFormat = year + month + day === lh_object_uid;
        }
      }

      lhResult = { valid: isLegacyFormat || isReadableFormat };

      if (rel_type_uid === "1225") {
        if (rh_object_uid !== "550571") {
          console.log("Warning: Date UID being classified as non-date type");
        }
      }
    } else {
      lhResult = LHUnknownUID
        ? { valid: true }
        : await this.validateSideName(lh_object_uid, lh_object_name, visible);
    }

    const relResult = await this.validateUIDNamePair(
      rel_type_uid,
      rel_type_name,
      visible,
    );
    const isInverseRelation = relResult.isInverse === true;

    const rhResult = RHUnknownUID
      ? { valid: true }
      : await this.validateSideName(rh_object_uid, rh_object_name, visible);

    const isNameFact = await this.isNameFactP(
      lh_object_uid,
      rh_object_uid,
      rel_type_uid,
    );

    if (!lhResult.valid && !(rel_type_uid === "1981") && !isNameFact) {
      return {
        isValid: false,
        message: `lh_object_uid ${lh_object_uid}: got "${lh_object_name}", accepted names: [${(lhResult.allNames ?? []).map((n) => `"${n}"`).join(", ")}]`,
        field: "lh" as const,
        expected: lhResult.expected,
        actual: lh_object_name,
      };
    }
    if (!relResult.valid) {
      return {
        isValid: false,
        message: `rel_type_uid ${rel_type_uid}: got "${rel_type_name}", accepted names: [${(relResult.allNames ?? []).map((n) => `"${n}"`).join(", ")}]`,
        field: "rel" as const,
        expected: relResult.expected,
        actual: rel_type_name,
      };
    }
    if (!rhResult.valid) {
      return {
        isValid: false,
        message: `rh_object_uid ${rh_object_uid}: got "${rh_object_name}", accepted names: [${(rhResult.allNames ?? []).map((n) => `"${n}"`).join(", ")}]`,
        field: "rh" as const,
        expected: rhResult.expected,
        actual: rh_object_name,
      };
    }

    const role1 = await this.gellishBaseService.getRequiredRole1(rel_type_uid);
    const role2 = await this.gellishBaseService.getRequiredRole2(rel_type_uid);

    if (!role1 || !role2) {
      return {
        isValid: false,
        message: `Relation "${rel_type_name}" (${rel_type_uid}) has no required role ${role1 ? 2 : 1}: it is not a kind of relation (2850), so a fact of it can't be checked.`,
        field: "rel" as const,
      };
    }

    const lhRole = isInverseRelation ? role2 : role1;
    const rhRole = isInverseRelation ? role1 : role2;

    let lhCanPlayRole: boolean;
    if (isDateUID && rel_type_uid === "1225") {
      lhCanPlayRole = true;
    } else if (LHUnknownUID && rel_type_uid === "1225") {
      lhCanPlayRole = true;
    } else if (isNameFact) {
      lhCanPlayRole = true;
    } else {
      lhCanPlayRole = await this.canPlayRoleP(
        lh_object_uid,
        lhRole.rh_object_uid,
        kindOverride,
      );
    }

    if (!lhCanPlayRole) {
      return {
        isValid: false,
        message: `(${lh_object_name}) can't play ${isInverseRelation ? "role2" : "role1"} (${lhRole.rh_object_name}) of relation (${rel_type_name})`,
        field: isInverseRelation ? "role2" : "role1",
      };
    }

    const rhCanPlayRole = await this.canPlayRoleP(
      rh_object_uid,
      rhRole.rh_object_uid,
      kindOverride,
    );

    if (!rhCanPlayRole) {
      return {
        isValid: false,
        message: `(${rh_object_name}) can't play ${isInverseRelation ? "role1" : "role2"} (${rhRole.rh_object_name}) of relation (${rel_type_name})`,
        field: isInverseRelation ? "role1" : "role2",
      };
    }

    return {
      isValid: true,
      message: "",
    };
  }

  async isClassifiedAsP(indvUID: Uid, kindUID: Uid) {
    const classificationFacts =
      await this.gellishBaseService._getClassificationFactInternal(indvUID);

    if (classificationFacts && classificationFacts.length > 0) {
      const { rh_object_uid } = classificationFacts[0];

      if (rh_object_uid === kindUID) {
        return true;
      }

      const specializationHierarchy =
        await this.gellishBaseService._getSpecializationHierarchyInternal(
          rh_object_uid,
        );

      if (specializationHierarchy) {
        const list = specializationHierarchy.facts.map(
          (rel) => rel.lh_object_uid,
        );
        return list.includes(kindUID);
      }
    }

    return false;
  }
}
