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
import { definingAspectErrors } from "../../defining-aspect";
import { PickedAspect, aspectErrors } from "../../individual-aspect";
import { INDIVIDUAL_RELATIONS } from "./physical-object.constants";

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

/** What the Individual Physical Object checks know, from Archivist (#1117). */
export interface PickedIndividual {
  metadata: Map<number, { nature: string; category: string }>;
  names: Map<number, string>;
  /** Each involvement relation's ancestors. */
  relationAncestors: Map<number, number[]>;
  /** Each aspect row's picks, in row order. */
  aspects: PickedAspect[];
}

type Metadata = { nature: string; category: string } | undefined;

/** "a kind of aspect", "a role", … for a kind's category. */
const kindOf = (category: string) =>
  category === "role" ? "a role" : `a kind of ${category.replace("-", " ")}`;

/** Why a pick can't be the object's kind, if it can't. */
function objectKindProblem(name: string, m: Metadata): string | null {
  if (m?.nature === "kind" && m.category === "physical-object") return null;
  if (m?.nature === "individual") {
    return `${name} is an individual, not a kind; pick what kind of thing it is.`;
  }
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of physical object.`;
  }
  if (m?.nature === "kind" && m.category && m.category !== "anything") {
    return `${name} is ${kindOf(m.category)}, not a kind of physical object.`;
  }
  return `${name} is not a kind of physical object.`;
}

/** Why a pick can't be an individual of `category`, if it can't. */
function individualProblem(
  name: string,
  m: Metadata,
  category: "occurrence" | "physical-object",
): string | null {
  if (m?.nature === "individual" && m.category === category) return null;
  const what =
    category === "occurrence" ? "an occurrence" : "a physical object";
  if (m?.nature === "kind") {
    return `${name} is a kind, not an individual; pick ${what} itself.`;
  }
  return `${name} is not ${what}.`;
}

/** The items of `list` that appear more than once, each once. */
const repeats = <T>(list: T[]) => [
  ...new Set(list.filter((x, i) => list.indexOf(x) !== i)),
];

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

    errors.push(
      ...definingAspectErrors(payload.defining_aspects, {
        is,
        nameOf,
        valuesOf: picked.valuesOf,
      }),
    );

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
   * The Individual Physical Object form's content checks (#1117): a name,
   * its kinds, each aspect row as Individual Aspect checks it (owned by this
   * object), each involvement (an occurrence, and a way of taking part
   * under 4767) and each whole (an individual physical object). Each error
   * says what to fix. The shape was checked before.
   */
  checkIndividualPhysicalObject(
    payload: PayloadOf<"individual-physical-object">,
    picked: PickedIndividual,
  ): ValidationResult {
    const errors: string[] = [];
    const nameOf = (uid: number) => picked.names.get(uid) ?? `UID ${uid}`;
    const R = INDIVIDUAL_RELATIONS;

    if (!payload.name.trim()) errors.push("Give the object a name.");

    const kinds = payload.kinds.filter(Boolean);
    if (!kinds.length) errors.push("Pick what kind of physical object it is.");
    for (const kind of [...new Set(kinds)]) {
      const problem = objectKindProblem(
        nameOf(kind),
        picked.metadata.get(kind),
      );
      if (problem) errors.push(problem);
    }
    for (const kind of repeats(kinds)) {
      errors.push(`${nameOf(kind)} is picked twice as a kind.`);
    }

    payload.aspects.forEach((row, i) => {
      const label = `Aspect ${i + 1}`;
      if (!row.name.trim()) errors.push(`${label}: give it a name.`);
      errors.push(
        ...aspectErrors(row, picked.aspects[i]).map((e) => `${label}: ${e}`),
      );
    });
    for (const name of repeats(
      payload.aspects.map((a) => a.name.trim()).filter(Boolean),
    )) {
      errors.push(`Two aspects are called "${name}".`);
    }

    payload.involvements.forEach(({ occurrence, relation }, i) => {
      const label = `Involvement ${i + 1}`;
      if (!occurrence) {
        errors.push(`${label}: pick the occurrence it takes part in.`);
      } else {
        const problem = individualProblem(
          nameOf(occurrence),
          picked.metadata.get(occurrence),
          "occurrence",
        );
        if (problem) errors.push(`${label}: ${problem}`);
      }
      if (!relation) {
        errors.push(`${label}: pick how it takes part (e.g. participant).`);
      } else if (relation === R.INVOLVEMENT.uid) {
        errors.push(
          `${label}: pick a particular way of taking part (participant, performer…), not ${nameOf(relation)} itself.`,
        );
      } else if (relation === R.PLACE_OF_OCCURRENCE.uid) {
        errors.push(
          `${label}: a place of occurrence is given on the occurrence (Individual Occurrence), not here.`,
        );
      } else if (
        !(picked.relationAncestors.get(relation) ?? []).includes(
          R.INVOLVEMENT.uid,
        )
      ) {
        errors.push(
          `${label}: ${nameOf(relation)} is not a way of taking part in an occurrence.`,
        );
      }
    });
    for (const pair of repeats(
      payload.involvements
        .filter((i) => i.occurrence && i.relation)
        .map((i) => `${i.occurrence} ${i.relation}`),
    )) {
      const [occurrence, relation] = pair.split(" ").map(Number);
      errors.push(
        `${nameOf(occurrence)} is listed twice with ${nameOf(relation)}.`,
      );
    }

    payload.wholes.forEach((whole, i) => {
      if (!whole) {
        errors.push(`Whole ${i + 1}: pick the object it is a part of.`);
        return;
      }
      const problem = individualProblem(
        nameOf(whole),
        picked.metadata.get(whole),
        "physical-object",
      );
      if (problem) errors.push(`Whole ${i + 1}: ${problem}`);
    });
    for (const whole of repeats(payload.wholes.filter(Boolean))) {
      errors.push(`${nameOf(whole)} is picked twice as a whole.`);
    }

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
