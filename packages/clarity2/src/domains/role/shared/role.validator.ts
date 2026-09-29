/**
 * Role Domain Validator
 * Validation logic for role models
 */

import { Injectable } from "@nestjs/common";
import { ValidationResult } from "./role.types";

import { RoleModelSchema, KindOfRoleSchema } from "@relica/types";
import type { PayloadOf } from "@relica/types";
import { ZodError } from "zod";
import { article } from "../../kind-definition";

type Metadata = { nature: string; category: string } | undefined;

/** What the checks know about each entity a payload picks, from Archivist. */
export interface PickedEntities {
  metadata: Map<number, { nature: string; category: string }>;
  names: Map<number, string>;
}

const isKind = (m: Metadata) =>
  m?.nature === "kind" || m?.nature === "anything";

/** Why a pick can't be a role kind's supertype, if it can't. */
function supertypeProblem(name: string, m: Metadata): string | null {
  if (m?.nature === "kind" && m.category === "role") return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of role, so it can't be the supertype.`;
  }
  if (m?.nature === "kind" && m.category === "aspect") {
    return `${name} is a kind of aspect, not of role, so it can't be the supertype.`;
  }
  if (m?.nature === "kind" && m.category === "information") {
    return `${name} is a kind of information, not of role, so it can't be the supertype.`;
  }
  return `${name} is not a kind of role, so it can't be the supertype.`;
}

/** Why a pick can't be the player or the possessor, if it can't. */
function kindProblem(name: string, m: Metadata, what: string): string | null {
  if (isKind(m)) return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind, so it can't be the ${what}.`;
  }
  if (m?.nature === "individual") {
    return `${name} is an individual, not a kind, so it can't be the ${what}.`;
  }
  return `${name} is not a kind, so it can't be the ${what}.`;
}

// Role and information kinds are aspects too (their roots nest under 790229).
const ASPECT_CATEGORIES = new Set(["aspect", "information", "role"]);

@Injectable()
export class RoleValidator {
  /**
   * The Kind of Role form's content checks (#1112): is the definition
   * complete, is every supertype a kind of role, are the player and the
   * possessor kinds (and, with a possessor, the player a kind of aspect),
   * and is every requiring relation a kind of relation, listed once per
   * side? Each error says what to fix. The shape was checked before.
   */
  checkKindOfRole(
    payload: PayloadOf<"kind-of-role">,
    picked: PickedEntities,
  ): ValidationResult {
    const errors: string[] = [];
    const nameOf = (uid: number) => picked.names.get(uid) ?? `UID ${uid}`;
    const metadataOf = (uid: number) => picked.metadata.get(uid);

    if (!payload.name.trim()) errors.push("The role needs a name.");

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

    const { player, possessor } = payload;
    const playerProblem = player
      ? kindProblem(nameOf(player), metadataOf(player), "player")
      : null;
    if (playerProblem) errors.push(playerProblem);
    if (possessor) {
      const problem = kindProblem(
        nameOf(possessor),
        metadataOf(possessor),
        "possessor",
      );
      if (problem) errors.push(problem);
    }
    if (
      player &&
      possessor &&
      !playerProblem &&
      !ASPECT_CATEGORIES.has(metadataOf(player)?.category ?? "")
    ) {
      const owner = nameOf(possessor);
      errors.push(
        `${nameOf(
          player,
        )} is not a kind of aspect, so it can't play an aspect of ${article(
          owner,
        )} ${owner}.`,
      );
    }

    const seen = new Set<string>();
    payload.requiring_relations.forEach(({ relation, position }, i) => {
      const which = `Relation ${i + 1}`;
      if (!relation) {
        errors.push(`${which}: pick a relation, or remove the row.`);
        return;
      }
      const m = metadataOf(relation);
      if (!(m?.nature === "kind" && m.category === "relation")) {
        errors.push(`${which}: ${nameOf(relation)} is not a kind of relation.`);
      }
      const key = `${relation}:${position}`;
      if (seen.has(key)) {
        errors.push(
          `${which}: ${nameOf(relation)} on side ${position === "role-1" ? 1 : 2} is already in the list.`,
        );
      }
      seen.add(key);
    });

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * Validate a role model using Zod schemas
   */
  validateModel(model: unknown): ValidationResult {
    const result = RoleModelSchema.safeParse(model);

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
   * Validate a kind of role
   */
  validateKindOfRole(model: unknown): ValidationResult {
    const result = KindOfRoleSchema.safeParse(model);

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
        errors.push(`${path || "Model"} does not match any expected role type`);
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
      "Role will be created with specialization relation to supertype",
      "Role player relationships will be established if specified",
      "Requiring relations will be defined if specified",
    ];
  }
}
