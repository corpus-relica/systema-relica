/**
 * Aspect Domain Validator
 * Validation logic for aspect models
 */

import { Injectable } from "@nestjs/common";
import {
  AspectModelSchema,
  KindOfAspectSchema,
  IndividualAspectSchema,
} from "@relica/types";
import { ValidationResult } from "./aspect.types";
import { ZodError } from "zod";
import type { PayloadOf } from "@relica/types";

/** What the checks know about each picked supertype, from Archivist. */
export interface PickedSupertypes {
  metadata: Map<number, { nature: string; category: string }>;
  names: Map<number, string>;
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
    const nameOf = (uid: number) => picked.names.get(uid) ?? `UID ${uid}`;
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

    const seen = new Set<string>();
    payload.values.forEach((value, i) => {
      const which = `Value ${i + 1}`;
      const name = value.name.trim();
      const key = name.toLowerCase();
      if (!name) errors.push(`${which}: give it a name, or remove the row.`);
      else if (aspectName && key === aspectName.toLowerCase()) {
        errors.push(`${which}: a value can't have the aspect's own name.`);
      } else if (seen.has(key)) {
        errors.push(`${which}: "${name}" is already in the list.`);
      }
      seen.add(key);
    });

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * Validate an aspect model using Zod schemas
   */
  validateModel(model: unknown): ValidationResult {
    const result = AspectModelSchema.safeParse(model);

    if (result.success) {
      return {
        valid: true,
        errors: [],
        warnings: [],
        missingFields: [],
        suggestions: this.generateSuggestions(),
      };
    }

    return this.processZodResult(result.error);
  }

  /**
   * Validate a kind of aspect
   */
  validateKindOfAspect(model: unknown): ValidationResult {
    const result = KindOfAspectSchema.safeParse(model);

    if (result.success) {
      return {
        valid: true,
        errors: [],
        warnings: [],
        missingFields: [],
        suggestions: this.generateSuggestions(),
      };
    }

    return this.processZodResult(result.error);
  }

  /**
   * Validate an individual aspect
   */
  validateIndividualAspect(model: unknown): ValidationResult {
    const result = IndividualAspectSchema.safeParse(model);

    if (result.success) {
      return {
        valid: true,
        errors: [],
        warnings: [],
        missingFields: [],
        suggestions: this.generateSuggestions(),
      };
    }

    return this.processZodResult(result.error);
  }

  /**
   * Process Zod validation errors into our ValidationResult format
   */
  private processZodResult(error: ZodError): ValidationResult {
    const errors: string[] = [];
    const missingFields: string[] = [];
    const warnings: string[] = [];

    error.issues.forEach((issue) => {
      const path = issue.path.join(".");

      if (issue.code === "invalid_type") {
        const received =
          typeof (issue as any).received !== "undefined"
            ? (issue as any).received
            : "undefined";

        if (received === "undefined") {
          missingFields.push(path || "unknown field");
          errors.push(`${path || "Field"} is required`);
        } else {
          errors.push(`${path || "Field"}: ${issue.message}`);
        }
      } else if (issue.code === "invalid_union") {
        errors.push(
          `${path || "Model"} does not match any expected aspect type`,
        );
      } else {
        errors.push(`${path || "Field"}: ${issue.message}`);
      }
    });

    return {
      valid: false,
      errors,
      warnings,
      missingFields,
      suggestions: [],
    };
  }

  private generateSuggestions(): string[] {
    return [
      "Aspect will be created with specialization relation to supertype",
      "Possessor relationships will be established if specified",
      "Qualifications will be added if specified",
    ];
  }
}
