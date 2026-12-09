/**
 * State Domain Validator
 * The Kind of State form's content checks (#1115) and the Individual State
 * form's (#1120)
 */

import { Injectable } from "@nestjs/common";
import type { PayloadOf } from "@relica/types";
import { ValidationResult } from "../../../types/fact-generation.types";
import { article } from "../../kind-definition";
import { definingAspectErrors } from "../../defining-aspect";
import { individualKindProblem, individualProblem } from "../../individual";
import { PickedAspect, aspectRowErrors } from "../../individual-aspect";
import { Uid } from "@relica/types";

type Metadata = { nature: string; category: string } | undefined;

/** What the checks know about each picked entity, from Archivist. */
export interface PickedEntities {
  metadata: Map<Uid, { nature: string; category: string }>;
  names: Map<Uid, string>;
  /** The names of each aspect kind's values, for rows adding a new one. */
  valuesOf?: Map<Uid, string[]>;
}

/**
 * Why a pick can't be a supertype, or null when it is a kind of state. An
 * occurrence is a kind of state in Gellish, but it reports "occurrence" and
 * has its own form (#1115 D3).
 */
function supertypeProblem(name: string, m: Metadata): string | null {
  if (m?.nature === "kind" && m.category === "state") return null;
  if (m?.nature === "kind" && m.category === "occurrence") {
    return `${name} is a kind of occurrence; a new kind of occurrence is made with Define Kind of Occurrence.`;
  }
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of state, so it can't be the supertype.`;
  }
  if (m?.nature === "kind" && m.category && m.category !== "anything") {
    const category = m.category.replace("-", " ");
    return `${name} is a kind of ${category}, not of state, so it can't be the supertype.`;
  }
  return `${name} is not a kind of state, so it can't be the supertype.`;
}

@Injectable()
export class StateValidator {
  /**
   * The Kind of State form's content checks (#1115): is the definition
   * complete, is every supertype a kind of state (not an occurrence), and is
   * every defining aspect complete (as on Kind of Physical Object)? Each
   * message says what to fix. The shape was checked before.
   */
  checkKindOfState(
    payload: PayloadOf<"kind-of-state">,
    picked: PickedEntities,
  ): ValidationResult {
    const errors: string[] = [];
    const nameOf = (uid: Uid) => picked.names.get(uid) ?? `UID ${uid}`;
    const metadataOf = (uid: Uid): Metadata => picked.metadata.get(uid);
    const is = (uid: Uid, category: string, nature = "kind") => {
      const m = metadataOf(uid);
      return m?.category === category && m?.nature === nature;
    };

    if (!payload.name.trim()) errors.push("The state needs a name.");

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
   * The Individual State form's content checks (#1120): does the state have
   * a name, an object that is an individual physical object (only physical
   * objects play 5450 adopter of state), a kind of state, and aspect rows
   * that are each complete, as Individual Physical Object checks them? An
   * occurrence kind reports "occurrence", so it is refused, as on Kind of
   * State. The shape was checked before.
   */
  checkIndividualState(
    payload: PayloadOf<"individual-state">,
    picked: PickedEntities,
    aspects: PickedAspect[],
  ): ValidationResult {
    const errors: string[] = [];
    const nameOf = (uid: Uid) => picked.names.get(uid) ?? `UID ${uid}`;

    if (!payload.name.trim()) errors.push("Give the state a name.");

    if (!payload.object) {
      errors.push("Pick the object: the physical object that is in the state.");
    } else {
      const problem = individualProblem(
        nameOf(payload.object),
        picked.metadata.get(payload.object),
        "physical-object",
      );
      if (problem) errors.push(problem);
    }

    if (!payload.kind) errors.push("Pick the kind of state.");
    else {
      const problem = individualKindProblem(
        nameOf(payload.kind),
        picked.metadata.get(payload.kind),
        "state",
      );
      if (problem) errors.push(problem);
    }

    errors.push(...aspectRowErrors(payload.aspects, aspects));

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * A kind of state has one source, the Kind of State form's payload, which
   * checkKindOfState checks; any other model is refused.
   */
  validateModel(_model: unknown): ValidationResult {
    return {
      valid: false,
      errors: [
        "A kind of state is written from the Kind of State form's payload (modelType kind-of-state)",
      ],
      warnings: [],
    };
  }
}
