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

/** 1980 "alias for a term for an object": every naming relation is under it. */
const ALIAS_FOR_A_TERM = "1980";

/** 1726 "is a qualification of": a value's kind, a number's included. */
const QUALIFICATION = "1726";

/** `#` and something that isn't a number UID in its canonical form (MDR-003). */
const isMalformedNumberUid = (uid: unknown): uid is string =>
  typeof uid === "string" && uid.startsWith("#") && !isNumberUid(uid);

@Injectable()
export class ValidationService {
  constructor(
    @Inject(forwardRef(() => EntityRetrievalService))
    private readonly entityRetrievalService: EntityRetrievalService,
    private readonly gellishBaseService: GellishBaseService,
  ) {}

  async canPlayRoleP(
    entity_uid: Uid,
    role_uid: Uid,
    kindOverride?: Map<Uid, Uid>,
  ) {
    const isTempUID = this.isTempUID(entity_uid);
    if (isTempUID) {
      // if the entity_uid is a temporary UID, we assume it can play any role
      // this is because temporary UIDs are usually used for new entities being created
      return true;
    }

    // kindOverride lets a caller validate an entity against a HYPOTHETICAL kind
    // instead of its stored classification (e.g. reclassify's pre-commit check:
    // "would the individual still be able to play this role if it were newKind?").
    const overridden = kindOverride?.get(entity_uid);

    let kind_uid: Uid;
    if (overridden !== undefined) {
      kind_uid = overridden;
    } else if (isNumberUid(entity_uid)) {
      // A number's kind follows from its UID (#28, MDR-003), so it can be
      // checked before it has any stored fact: `#34E-1` is a rational
      // number with one decimal.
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

    // get possibleRolePlayers for role_uid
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
   * Answers whether `name` is one of a thing's names in the facts the caller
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
   * Answers whether `name` names the thing on one side of a fact: a universal
   * thing by its own name, anything else by a name the caller sees.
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
    // -- valid_ctx does not need to be defined, but if it is both uid and name must be defined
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
      // -- if ctx name and uid are defined they must match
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
      // -- if ctx name and uid are defined they must be a valid context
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
   * A name fact (#1194): a relation under 1980 "alias for a term for an
   * object" with the same thing on both sides, the name as the lh text
   * (`'R&D' (K) > 1982 > research and development (K)`). The lh text is a NEW
   * name, so it can't match a stored one, and role 1 is the name's (1983's is
   * "code", played by information only), not the thing's.
   */
  private async isNameFactP(
    lh_object_uid: Uid,
    rh_object_uid: Uid,
    rel_type_uid: Uid,
  ) {
    // UIDs are text, a `#` number's included ("mega" names a million).
    if (lh_object_uid !== rh_object_uid) return false;
    if (rel_type_uid === ALIAS_FOR_A_TERM) return true;
    const { facts } =
      await this.gellishBaseService._getSpecializationHierarchyInternal(
        rel_type_uid,
      );
    return facts.some((f) => f.rh_object_uid === ALIAS_FOR_A_TERM);
  }

  /** A temporary UID (1–99, #1263): a new thing in the batch. */
  private isTempUID(uid: Uid) {
    return isTempUid(uid);
  }

  /**
   * Answers whether a fact is well formed: its names are the things' own, and
   * each side can play its role. Names count, and are listed in a refusal, only
   * from facts the caller sees in `visible`; null counts every collection.
   * `kindOverride` judges a thing as if it had another kind.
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

    // Determine if UIDs are unknown
    const LHUnknownUID = this.isTempUID(lh_object_uid);
    const RHUnknownUID = this.isTempUID(rh_object_uid);

    // Check necessary fields are defined
    if (rh_object_uid === "" || rel_type_uid === "" || lh_object_uid === "") {
      return {
        isValid: false,
        message: "all fields must be filled",
      };
    }

    // A `#` UID must be a number in its canonical form (#28, MDR-003): one
    // number, one UID.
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

    // A number has one kind, the one its writing gives it: 3.4 is a rational
    // number with one decimal, never one with two.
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

    // Check Validity Context
    const validityContext = await this.validateValidityContext(
      valid_ctx_uid,
      valid_ctx_name,
      visible,
    );
    if (!validityContext.isValid) {
      return validityContext;
    }

    // A date's UID is the date (YYYYMMDD, 15000000–29999999 by shape, #1125)
    const isDateUID = isDateUid(lh_object_uid);

    // Special handling for date entities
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
          // MM/DD/YYYY names the day whose UID is YYYYMMDD, compared as text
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

    // Check for and deal with unkown UIDs case
    // don't accept unkown UIDs in the rh_uid position
    // addendum 2024-05-26: DO accept unkown UIDs in the rh_uid position
    // TODO: make sure (elsewhere) that we make sure that the RHUnknownUID is
    // defined earlier in the (presumed) set of facts to be transacted into the knowledge graph
    // if (RHUnknownUID) {
    //   return {
    //     isValid: false,
    //     message: 'Right hand side must be a UID of a known entity',
    //   };
    // }

    // DO accept unkown UIDs in the lh_uid position
    // if (LHUnknownUID) {
    //   // but only if the relation is 'is classified as a', 'is a specialization of', or 'is a qualification of'
    //   if (
    //     rel_type_uid !== "1146" && // 'is a specialization of'
    //     rel_type_uid !== "1225" && // 'is classified as a '
    //     rel_type_uid !== "1726" && // 'is a qualification of'
    //     rel_type_uid !== "1981" && // 'is a synonym of'
    //     rel_type_uid !== "1982" && // 'is an abbreviation of'
    //     rel_type_uid !== "1983" && // 'is a code for'
    //     rel_type_uid !== "4691" // 'is a translation of'
    //   ) {
    //     return {
    //       isValid: false,
    //       message:
    //         "unkown UIDs can only be used with 'is classified as a ', 'is a specialization of', 'is a qulification of', 'is a synonym of', 'is an abbreviation of', 'is a code for', and 'is a translation of' relations",
    //     };
    //   }
    //   // further validation here...
    //   // for instance, check if rh_uid is a valid UID (in the database)
    //   // if rh_uid aligns with rh_name
    //   // if rel_type_uid aligns with rel_type_name
    //   // maybe check if lh_name already exists in db and throw warning if it does
    //   return {
    //     isValid: true,
    //     message: '',
    //   };
    // }

    // use rel_type_uid to find required roles 1 & 2
    const role1 = await this.gellishBaseService.getRequiredRole1(rel_type_uid);
    const role2 = await this.gellishBaseService.getRequiredRole2(rel_type_uid);

    // A relation that declares no role on its chain (5944/5945) isn't a kind
    // of relation: refuse its fact rather than reading a role off null (#16).
    // On the 2020 library, 1990 and 4940 are such relations.
    if (!role1 || !role2) {
      return {
        isValid: false,
        message: `Relation "${rel_type_name}" (${rel_type_uid}) has no required role ${role1 ? 2 : 1}: it is not a kind of relation (2850), so a fact of it can't be checked.`,
        field: "rel" as const,
      };
    }

    // When the relation is expressed using its inverse name, the lh/rh positions
    // are semantically swapped: lh plays role2 and rh plays role1.
    const lhRole = isInverseRelation ? role2 : role1;
    const rhRole = isInverseRelation ? role1 : role2;

    // Special handling for date entities and unknown UIDs in role validation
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

  ///-------------------------------------------------------------------------

  // This function is declared as async, meaning it returns a Promise and can contain 'await' expressions.
  async isClassifiedAsP(indvUID: Uid, kindUID: Uid) {
    // Call the getClassificationFact function with indvUID as an argument.
    // This function is awaited, meaning execution will pause until the Promise it returns is resolved.
    const classificationFacts =
      await this.gellishBaseService._getClassificationFactInternal(indvUID);

    // Check if a classification fact was found (array with at least one element).
    if (classificationFacts && classificationFacts.length > 0) {
      const { rh_object_uid } = classificationFacts[0];

      // Check if rh_object_uid is equal to kindUID.
      if (rh_object_uid === kindUID) {
        // If they are equal, the function returns true.
        return true;
      }

      // Call the getSpecializationHierarchy function with rh_object_uid as an argument.
      // This function is awaited, meaning execution will pause until the Promise it returns is resolved.
      const specializationHierarchy =
        await this.gellishBaseService._getSpecializationHierarchyInternal(
          rh_object_uid,
        );

      // Check if a specialization hierarchy was found (i.e., if specializationHierarchy is truthy).
      if (specializationHierarchy) {
        // Map the specializationHierarchy array to an array of lh_object_uid values.
        // Then, check if kindUID is included in this array.
        // If kindUID is found in the array, the function returns true.
        const list = specializationHierarchy.facts.map(
          (rel) => rel.lh_object_uid,
        );
        return list.includes(kindUID);
      }
    }

    // If no classification fact was found, or if rh_object_uid was not equal to kindUID
    // and no specialization hierarchy was found or kindUID was not in the specialization hierarchy, the function returns false.
    return false;
  }
}
