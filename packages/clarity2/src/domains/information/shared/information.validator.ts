/**
 * Information Domain Validator
 * The Kind of Information form's content checks (#1116)
 */

import { Injectable } from "@nestjs/common";
import type { PayloadOf } from "@relica/types";
import { ValidationResult } from "../../../types/fact-generation.types";
import { article } from "../../kind-definition";
import { definingAspectErrors } from "../../defining-aspect";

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
