/**
 * Physical Object Domain Validator
 * Validation logic for physical object models
 */

import { Injectable } from "@nestjs/common";
import {
  PhysicalObjectModelSchema,
  KindOfPhysicalObjectSchema,
  IndividualPhysicalObjectSchema,
} from "@relica/types";
import { ValidationResult } from "./physical-object.types";
import { ZodError } from "zod";
import type { Cardinality, PayloadOf } from "@relica/types";

/** What's wrong with a count ("min,max", max may be "n"), if anything. */
function cardinalityProblem({ min, max }: Cardinality): string | null {
  if (!Number.isInteger(min) || min < 0) {
    return "the minimum must be a whole number, 0 or more.";
  }
  if (max === "n") return null;
  if (!Number.isInteger(max) || max < 1) {
    return 'the maximum must be a whole number, 1 or more, or "n".';
  }
  if (min > max) return "the minimum is more than the maximum.";
  return null;
}

/** What the checks know about each picked entity, from Archivist. */
export interface PickedEntities {
  metadata: Map<number, { nature: string; category: string }>;
  names: Map<number, string>;
  /** The names of each aspect kind's values, for rows adding a new one. */
  valuesOf?: Map<number, string[]>;
}

@Injectable()
export class PhysicalObjectValidator {
  /**
   * The Kind of Physical Object form's content checks (#1110): is the
   * definition complete, and is every pick the kind of thing its field
   * means? Each error says what to fix. The shape was checked before.
   */
  checkKindOfPhysicalObject(
    payload: PayloadOf<"kind-of-physical-object">,
    picked: PickedEntities,
  ): ValidationResult {
    const errors: string[] = [];
    const nameOf = (uid: number) => picked.names.get(uid) ?? `UID ${uid}`;
    // A pick is right when it is a kind of this category (or, for a value,
    // a qualification of an aspect).
    const is = (uid: number, category: string, nature = "kind") => {
      const m = picked.metadata.get(uid);
      return m?.category === category && m?.nature === nature;
    };

    if (!payload.name.trim()) errors.push("The kind needs a name.");

    const supertypes = payload.supertypes.filter(Boolean);
    if (!supertypes.length) errors.push("Pick a supertype.");
    payload.supertypes.forEach((uid, i) => {
      if (!uid) return;
      if (!is(uid, "physical-object")) {
        errors.push(
          `${nameOf(uid)} is not a kind of physical object, so it can't be the supertype.`,
        );
      }
      if (!(payload.definitions[i] ?? "").trim()) {
        errors.push(`Give the definition: what makes it a ${nameOf(uid)}?`);
      }
    });

    payload.defining_aspects.forEach((row, i) => {
      const which = `Defining aspect ${i + 1}`;
      if (!row.aspect) errors.push(`${which}: pick the aspect.`);
      else if (!is(row.aspect, "aspect")) {
        errors.push(`${which}: ${nameOf(row.aspect)} is not a kind of aspect.`);
      }
      if (row.newValue) {
        const name = row.newValue.name.trim();
        const taken = (picked.valuesOf?.get(row.aspect) ?? []).some(
          (existing) => existing.trim().toLowerCase() === name.toLowerCase(),
        );
        if (!name) errors.push(`${which}: give the new value a name.`);
        else if (taken) {
          errors.push(
            `${which}: ${nameOf(row.aspect)} already has a value called "${name}"; pick it instead.`,
          );
        }
      } else if (!row.value) errors.push(`${which}: pick its value.`);
      else if (!is(row.value, "aspect", "qualification")) {
        errors.push(
          `${which}: ${nameOf(row.value)} is not a value (a qualification of an aspect).`,
        );
      }
      if (!row.name.trim()) errors.push(`${which}: give it a name.`);
    });

    payload.defining_components.forEach((row, i) => {
      const which = `Defining part ${i + 1}`;
      if (!row.part) errors.push(`${which}: pick the part, or remove the row.`);
      else if (!is(row.part, "physical-object")) {
        errors.push(
          `${which}: ${nameOf(row.part)} is not a kind of physical object.`,
        );
      }
      for (const [count, label] of [
        [row.perWhole, "parts per whole"],
        [row.perPart, "wholes per part"],
      ] as const) {
        const problem = count && cardinalityProblem(count);
        if (problem) errors.push(`${which}, ${label}: ${problem}`);
      }
    });

    payload.intended_functions.forEach((uid, i) => {
      const which = `Intended function ${i + 1}`;
      if (!uid)
        errors.push(`${which}: pick the occurrence, or remove the row.`);
      else if (!is(uid, "occurrence")) {
        errors.push(`${which}: ${nameOf(uid)} is not a kind of occurrence.`);
      }
    });

    payload.defining_roles.forEach((uid, i) => {
      const which = `Defining role ${i + 1}`;
      if (!uid) errors.push(`${which}: pick the role, or remove the row.`);
      else if (!is(uid, "role")) {
        errors.push(`${which}: ${nameOf(uid)} is not a kind of role.`);
      }
    });

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * Validate a physical object model using Zod schemas
   */
  validateModel(model: unknown): ValidationResult {
    const result = PhysicalObjectModelSchema.safeParse(model);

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
   * Validate a kind of physical object
   */
  validateKindOfPhysicalObject(model: unknown): ValidationResult {
    const result = KindOfPhysicalObjectSchema.safeParse(model);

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
   * Validate an individual physical object
   */
  validateIndividualPhysicalObject(model: unknown): ValidationResult {
    const result = IndividualPhysicalObjectSchema.safeParse(model);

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
          `${path || "Model"} does not match any expected physical object type`,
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
      "Physical object will be created with specialization relation to supertype",
      "Alternative names (synonyms, abbreviations, codes) will be added if specified",
      "Intrinsic aspects will be generated with nested relationships if specified",
      "Composition relationships will be established if parts are specified",
    ];
  }
}
