/**
 * Information Domain Validator
 * The Kind of Information (#1116) and Qualify Information (#1123) forms'
 * content checks
 */

import { Injectable } from "@nestjs/common";
import type { PayloadOf } from "@relica/types";
import { ValidationResult } from "../../../types/fact-generation.types";
import { article } from "../../kind-definition";
import { definingAspectErrors } from "../../defining-aspect";
import { QualifiedKind, newValueErrors, takesPick } from "../../qualification";
import { INFORMATION_UID } from "./information.constants";

type Metadata = { nature: string; category: string } | undefined;

/** What the checks know about each picked entity, from Archivist. */
export interface PickedEntities {
  metadata: Map<number, { nature: string; category: string }>;
  names: Map<number, string>;
  /** The names of each aspect kind's values, for rows adding a new one. */
  valuesOf?: Map<number, string[]>;
}

/**
 * Why a pick can't be a supertype, or null when it is a kind of
 * information. A kind in the information cone that is also a physical object
 * or a role (a drawing copy, a vendor document) reports that category.
 */
function supertypeProblem(name: string, m: Metadata): string | null {
  if (m?.nature === "kind" && m.category === "information") return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of information, so it can't be the supertype.`;
  }
  if (m?.nature === "kind" && m.category && m.category !== "anything") {
    const category = m.category.replace("-", " ");
    return `${name} is a kind of ${category}, not of information, so it can't be the supertype.`;
  }
  return `${name} is not a kind of information, so it can't be the supertype.`;
}

/**
 * Why a pick can't be what the information is about, or null. Any kind can
 * be, a value included (#1116 D2); an individual can't.
 */
function subjectProblem(name: string, m: Metadata): string | null {
  if (m?.nature === "kind" || m?.nature === "qualification") return null;
  if (m?.nature === "individual") {
    return `${name} is an individual; say what kind of thing the information is about.`;
  }
  return `${name} is not a kind, so the information can't be about it by definition.`;
}

/**
 * Why a pick can't be given values on Qualify Information, or null when it
 * is information or a kind under it (`taken`), whatever category it reports:
 * a copy of a drawing is also a physical object, a vendor document also a
 * role, and the library gives "character set" values (#1123). Aspects have
 * Qualify Aspect.
 */
function qualifiedInformationProblem(
  name: string,
  m: Metadata,
  taken: boolean,
): string | null {
  if (taken) return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of information; pick the kind it is a value of.`;
  }
  if (m?.nature === "kind" && m.category === "aspect") {
    return `${name} is a kind of aspect; its values are added with Qualify Aspect.`;
  }
  if (m?.nature === "kind" && m.category && m.category !== "anything") {
    const category = m.category.replace("-", " ");
    return `${name} is a kind of ${category}, not of information.`;
  }
  return `${name} is not a kind of information.`;
}

@Injectable()
export class InformationValidator {
  /**
   * The Kind of Information form's content checks (#1116): is the
   * definition complete, is every supertype a kind of information, is every
   * subject a kind, and is every defining aspect complete (as on Kind of
   * Physical Object)? Each message says what to fix. The shape was checked
   * before.
   */
  checkKindOfInformation(
    payload: PayloadOf<"kind-of-information">,
    picked: PickedEntities,
  ): ValidationResult {
    const errors: string[] = [];
    const nameOf = (uid: number) => picked.names.get(uid) ?? `UID ${uid}`;
    const metadataOf = (uid: number): Metadata => picked.metadata.get(uid);
    const is = (uid: number, category: string, nature = "kind") => {
      const m = metadataOf(uid);
      return m?.category === category && m?.nature === nature;
    };

    if (!payload.name.trim()) errors.push("The information needs a name.");

    if (!payload.supertypes.some(Boolean)) errors.push("Pick a supertype.");
    payload.supertypes.forEach((uid, i) => {
      if (!uid) return;
      const problem = supertypeProblem(nameOf(uid), metadataOf(uid));
      if (problem) errors.push(problem);
      if (!(payload.definitions[i] ?? "").trim()) {
        errors.push(
          `Give the definition: what makes it ${article(nameOf(uid))} ${nameOf(
            uid,
          )}?`,
        );
      }
    });

    payload.about.forEach((uid, i) => {
      if (!uid) {
        errors.push(`About ${i + 1}: pick what the information is about.`);
        return;
      }
      const problem = subjectProblem(nameOf(uid), metadataOf(uid));
      if (problem) errors.push(problem);
    });

    errors.push(
      ...definingAspectErrors(payload.defining_aspects, {
        is,
        nameOf,
        valuesOf: picked.valuesOf,
      }),
    );

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * The Qualify Information form's content checks (#1123): is the pick
   * information or a kind under it (aspects have Qualify Aspect, and a value
   * is not a kind), and does each new value have a name of its own that the
   * kind doesn't have yet? The shape was checked before.
   */
  checkQualifyInformation(
    payload: PayloadOf<"qualify-information">,
    picked: QualifiedKind,
  ): ValidationResult {
    const errors: string[] = [];
    const kindName = payload.information
      ? picked.names.get(payload.information) ?? `UID ${payload.information}`
      : "";

    if (!payload.information) {
      errors.push("Pick the kind of information whose values you're adding.");
    } else {
      const problem = qualifiedInformationProblem(
        kindName,
        picked.metadata.get(payload.information),
        takesPick(payload.information, { root: INFORMATION_UID }, picked),
      );
      if (problem) errors.push(problem);
    }

    if (!payload.values.length) errors.push("Add a value.");
    errors.push(
      ...newValueErrors(payload.values, {
        kindName,
        noun: "kind",
        existing: picked.existing,
      }),
    );

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * A kind of information has one source, the Kind of Information form's
   * payload, which checkKindOfInformation checks; any other model is
   * refused.
   */
  validateModel(_model: unknown): ValidationResult {
    return {
      valid: false,
      errors: [
        "A kind of information is written from the Kind of Information form's payload (modelType kind-of-information)",
      ],
      warnings: [],
    };
  }
}
