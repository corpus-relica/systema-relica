/**
 * Relation Domain Validator
 * Validation logic for relation models
 */

import { Injectable } from "@nestjs/common";
import { ValidationResult } from "./relation.types";

import { RelationModelSchema, KindOfRelationSchema } from "@relica/types";
import type { PayloadOf } from "@relica/types";
import { ZodError } from "zod";
import { Named, article } from "../../kind-definition";

type Metadata = { nature: string; category: string } | undefined;

/** What the checks know about the entities a payload picks, from Archivist. */
export interface PickedEntities {
  metadata: Map<number, { nature: string; category: string }>;
  names: Map<number, string>;
  /** For each supertype that is a kind of relation, the roles it passes down. */
  inherited: Map<number, { role1: Named | null; role2: Named | null }>;
  /** For each picked role kind, its ancestors. */
  ancestors: Map<number, Set<number>>;
}

/** Why a pick can't be a relation kind's supertype, if it can't. */
function supertypeProblem(name: string, m: Metadata): string | null {
  if (m?.nature === "kind" && m.category === "relation") return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of relation, so it can't be the supertype.`;
  }
  if (m?.nature === "kind" && m.category && m.category !== "anything") {
    const category = m.category.replace("-", " ");
    return `${name} is a kind of ${category}, not of relation, so it can't be the supertype.`;
  }
  return `${name} is not a kind of relation, so it can't be the supertype.`;
}

const SIDES = [
  { key: "role1", label: "Role-1", side: 1 },
  { key: "role2", label: "Role-2", side: 2 },
] as const;

@Injectable()
export class RelationValidator {
  /**
   * The Kind of Relation form's content checks (#1113): is the definition
   * complete, is every supertype a kind of relation, and does each declared
   * role narrow the role the relation would otherwise inherit on that side
   * (a kind of role, below that role in the taxonomy)? A relation that
   * declares no role keeps the ones it inherits. Missing reading phrases are
   * warnings. Each message says what to fix. The shape was checked before.
   */
  checkKindOfRelation(
    payload: PayloadOf<"kind-of-relation">,
    picked: PickedEntities,
  ): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const nameOf = (uid: number) => picked.names.get(uid) ?? `UID ${uid}`;
    const metadataOf = (uid: number) => picked.metadata.get(uid);

    if (!payload.name.trim()) errors.push("The relation needs a name.");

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

    for (const { key, label, side } of SIDES) {
      const role = payload[key];
      if (!role) continue;
      const m = metadataOf(role);
      if (!(m?.nature === "kind" && m.category === "role")) {
        errors.push(`${label}: ${nameOf(role)} is not a kind of role.`);
        continue;
      }
      for (const [supertype, roles] of picked.inherited) {
        const inherited = roles[key];
        if (!inherited) continue;
        const relation = nameOf(supertype);
        if (inherited.uid === role) {
          errors.push(
            `${label}: ${inherited.name} is already the role that ${relation} requires on side ${side}. Leave ${label.toLowerCase()} empty to keep it.`,
          );
        } else if (!picked.ancestors.get(role)?.has(inherited.uid)) {
          errors.push(
            `${label}: ${nameOf(role)} is not a kind of ${inherited.name}, the role that ${relation} requires on side ${side}.`,
          );
        }
      }
    }

    if (!payload.phrases.forward.some((p) => p.trim())) {
      warnings.push(
        `No "Reads as" phrase: a fact with this relation can only be read with its name.`,
      );
    }
    if (!payload.phrases.inverse.some((p) => p.trim())) {
      warnings.push(
        `No "Reads backwards as" phrase: a fact with this relation can't be read from its other side.`,
      );
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  /**
   * Validate a relation model using Zod schemas
   */
  validateModel(model: unknown): ValidationResult {
    const result = RelationModelSchema.safeParse(model);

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
   * Validate a kind of relation
   */
  validateKindOfRelation(model: unknown): ValidationResult {
    const result = KindOfRelationSchema.safeParse(model);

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
          `${path || "Model"} does not match any expected relation type`,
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
      "Relation will be created with specialization relation to supertype",
      "Role requirement facts will be generated for both roles",
    ];
  }
}
