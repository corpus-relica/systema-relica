/**
 * Aspect Domain Validator
 * Validation logic for aspect models
 */

import { Injectable } from "@nestjs/common";
import { ValidationResult } from "./aspect.types";
import type { PayloadOf } from "@relica/types";
import { QualifiedKind, newValueErrors } from "../../qualification";
import { PickedAspect, aspectErrors } from "../../individual-aspect";
import { Uid } from "@relica/types";

/** What the checks know about each picked supertype, from Archivist. */
export interface PickedSupertypes {
  metadata: Map<Uid, { nature: string; category: string }>;
  names: Map<Uid, string>;
}

/** Why a pick can't be an aspect kind's supertype, if it can't. */
function supertypeProblem(
  name: string,
  m: { nature: string; category: string } | undefined,
): string | null {
  if (m?.nature === "kind" && m.category === "aspect") return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of aspect, so it can't be the supertype.`;
  }
  if (m?.nature === "kind" && m.category === "role") {
    return `${name} is a kind of role, not of aspect, so it can't be the supertype.`;
  }
  if (m?.nature === "kind" && m.category === "information") {
    return `${name} is a kind of information; a new kind of information is made with Define Kind of Information.`;
  }
  return `${name} is not a kind of aspect, so it can't be the supertype.`;
}

/** Why a pick can't be given values on Qualify Aspect, if it can't (#1122). */
function qualifiedAspectProblem(
  name: string,
  m: { nature: string; category: string } | undefined,
): string | null {
  if (m?.nature === "kind" && m.category === "aspect") return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of aspect; pick the aspect it is a value of.`;
  }
  if (m?.nature === "kind" && m.category === "role") {
    return `${name} is a role, and a role has no values.`;
  }
  if (m?.nature === "kind" && m.category === "information") {
    return `${name} is a kind of information; its values are added with Qualify Information.`;
  }
  return `${name} is not a kind of aspect.`;
}

@Injectable()
export class AspectValidator {
  /**
   * The Kind of Aspect form's content checks (#1111): is the definition
   * complete, is every supertype a kind of aspect (roles, information and
   * values have their own forms), and does each value have a name of its
   * own? Each error says what to fix. The shape was checked before.
   */
  checkKindOfAspect(
    payload: PayloadOf<"kind-of-aspect">,
    picked: PickedSupertypes,
  ): ValidationResult {
    const errors: string[] = [];
    const nameOf = (uid: Uid) => picked.names.get(uid) ?? `UID ${uid}`;
    const aspectName = payload.name.trim();

    if (!aspectName) errors.push("The aspect needs a name.");

    if (!payload.supertypes.some(Boolean)) errors.push("Pick a supertype.");
    payload.supertypes.forEach((uid, i) => {
      if (!uid) return;
      const problem = supertypeProblem(nameOf(uid), picked.metadata.get(uid));
      if (problem) errors.push(problem);
      if (!(payload.definitions[i] ?? "").trim()) {
        errors.push(`Give the definition: what makes it a ${nameOf(uid)}?`);
      }
    });

    errors.push(...newValueErrors(payload.values, { kindName: aspectName }));

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * The Qualify Aspect form's content checks (#1122): is the pick a kind of
   * aspect (information kinds and roles have their own forms, and a value is
   * not a kind), and does each new value have a name of its own that the
   * aspect doesn't have yet? The shape was checked before.
   */
  checkQualifyAspect(
    payload: PayloadOf<"qualify-aspect">,
    picked: QualifiedKind,
  ): ValidationResult {
    const errors: string[] = [];
    const aspectName = payload.aspect
      ? picked.names.get(payload.aspect) ?? `UID ${payload.aspect}`
      : "";

    if (!payload.aspect) {
      errors.push("Pick the aspect whose values you're adding.");
    } else {
      const problem = qualifiedAspectProblem(
        aspectName,
        picked.metadata.get(payload.aspect),
      );
      if (problem) errors.push(problem);
    }

    if (!payload.values.length) errors.push("Add a value.");
    errors.push(
      ...newValueErrors(payload.values, {
        kindName: aspectName,
        existing: picked.existing,
      }),
    );

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * The Individual Aspect form's content checks (#1118): does the aspect
   * have a name, an owner that is an individual, a kind of aspect (not a
   * role, information or a value), and a value that fits its mode: a quality
   * of that kind (or a new one the kind doesn't have yet), or a number with
   * a unit of measure? The shape was checked before.
   */
  checkIndividualAspect(
    payload: PayloadOf<"individual-aspect">,
    picked: PickedAspect,
  ): ValidationResult {
    const errors: string[] = [];
    if (!payload.name.trim()) errors.push("Give the aspect a name.");
    errors.push(...aspectErrors(payload, picked));
    return { valid: errors.length === 0, errors, warnings: [] };
  }
}
