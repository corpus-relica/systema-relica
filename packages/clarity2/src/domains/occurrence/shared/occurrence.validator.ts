/**
 * Occurrence Domain Validator
 * Content checks for the Kind of Occurrence and Individual Occurrence forms
 */

import { Injectable } from "@nestjs/common";
import { PayloadOf, definingInvolvement } from "@relica/types";
import { article } from "../../kind-definition";
import { definingAspectErrors } from "../../defining-aspect";
import {
  individualKindProblem,
  individualProblem,
  repeats,
} from "../../individual";
import { PERIOD_IN_TIME, newPeriodErrors } from "../../temporal";
import { INDIVIDUAL_OCCURRENCE_RELATIONS } from "./occurrence.constants";
import { ValidationResult } from "./occurrence.types";

type Metadata = { nature: string; category: string } | undefined;

/** What the checks know about each picked entity, from Archivist. */
export interface PickedEntities {
  metadata: Map<number, { nature: string; category: string }>;
  names: Map<number, string>;
  /** The names of each aspect kind's values, for rows adding a new one. */
  valuesOf?: Map<number, string[]>;
}

/** Why a pick can't be a supertype, or null when it is a kind of occurrence. */
function supertypeProblem(name: string, m: Metadata): string | null {
  if (m?.nature === "kind" && m.category === "occurrence") return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of occurrence, so it can't be the supertype.`;
  }
  if (m?.nature === "kind" && m.category && m.category !== "anything") {
    const category = m.category.replace("-", " ");
    return `${name} is a kind of ${category}, not of occurrence, so it can't be the supertype.`;
  }
  return `${name} is not a kind of occurrence, so it can't be the supertype.`;
}

/** What the Individual Occurrence checks know, from Archivist (#1119). */
export interface PickedIndividualOccurrence {
  metadata: Map<number, { nature: string; category: string }>;
  names: Map<number, string>;
  /** Each involvement relation's ancestors. */
  relationAncestors: Map<number, number[]>;
  /** A picked period's kinds and their ancestors. */
  periodKinds: number[];
  /** For a new period: whether the time-in-milliseconds kind is visible. */
  timeKindFound: boolean;
}

@Injectable()
export class OccurrenceValidator {
  /**
   * The Kind of Occurrence form's content checks (#1114): is the definition
   * complete, is every supertype a kind of occurrence, is every defining
   * aspect complete (as on Kind of Physical Object), and does every
   * involvement name how it's involved and a kind? Each message says what
   * to fix. The shape was checked before.
   */
  checkKindOfOccurrence(
    payload: PayloadOf<"kind-of-occurrence">,
    picked: PickedEntities,
  ): ValidationResult {
    const errors: string[] = [];
    const nameOf = (uid: number) => picked.names.get(uid) ?? `UID ${uid}`;
    const metadataOf = (uid: number): Metadata => picked.metadata.get(uid);
    const is = (uid: number, category: string, nature = "kind") => {
      const m = metadataOf(uid);
      return m?.category === category && m?.nature === nature;
    };

    if (!payload.name.trim()) errors.push("The occurrence needs a name.");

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

    payload.defining_involvements.forEach((row, i) => {
      const which = `Defining involvement ${i + 1}`;
      if (!row.relation) {
        errors.push(`${which}: pick how it's involved, or remove the row.`);
      } else if (!definingInvolvement(row.relation)) {
        errors.push(
          `${which}: relation ${row.relation} is not one of the "by definition" involvements this form writes.`,
        );
      }
      if (!row.kind) {
        errors.push(`${which}: pick what is involved, or remove the row.`);
      } else if (metadataOf(row.kind)?.nature !== "kind") {
        const m = metadataOf(row.kind);
        const what =
          m?.nature === "individual"
            ? "an individual"
            : m?.nature === "qualification"
              ? "a value"
              : "not a kind";
        errors.push(
          `${which}: ${nameOf(row.kind)} is ${what}; a definition involves a kind.`,
        );
      }
    });

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * The Individual Occurrence form's content checks (#1119): a name, its
   * kinds, its period (a period in time, or a new one's times), its place
   * (an individual physical object), each involvement (an individual, and
   * a way of taking part under 4767) and its parts, wholes, previous and
   * next (individual occurrences). Each error says what to fix. The shape
   * was checked before.
   */
  checkIndividualOccurrence(
    payload: PayloadOf<"individual-occurrence">,
    picked: PickedIndividualOccurrence,
  ): ValidationResult {
    const errors: string[] = [];
    const nameOf = (uid: number) => picked.names.get(uid) ?? `UID ${uid}`;
    const R = INDIVIDUAL_OCCURRENCE_RELATIONS;

    if (!payload.name.trim()) errors.push("Give the occurrence a name.");

    const kinds = payload.kinds.filter(Boolean);
    if (!kinds.length) errors.push("Pick what kind of occurrence it is.");
    for (const kind of [...new Set(kinds)]) {
      const problem = individualKindProblem(
        nameOf(kind),
        picked.metadata.get(kind),
        "occurrence",
      );
      if (problem) errors.push(problem);
    }
    for (const kind of repeats(kinds)) {
      errors.push(`${nameOf(kind)} is picked twice as a kind.`);
    }

    const { period } = payload;
    if (period.mode === "existing") {
      if (!period.period) {
        errors.push("Pick the period it occurs during, or choose none.");
      } else {
        const m = picked.metadata.get(period.period);
        const problem =
          m?.nature === "kind"
            ? `${nameOf(period.period)} is a kind, not an individual; pick a period itself.`
            : individualProblem(nameOf(period.period), m);
        if (problem) errors.push(`Period: ${problem}`);
        else if (!picked.periodKinds.includes(PERIOD_IN_TIME.uid)) {
          errors.push(
            `Period: ${nameOf(period.period)} is not a period in time.`,
          );
        }
      }
    } else if (period.mode === "new") {
      errors.push(...newPeriodErrors(period.start, period.end));
      if (!picked.timeKindFound) {
        errors.push(
          'No kind "time in milliseconds" is visible to you, so a new period can\'t be made; pick an existing one.',
        );
      }
    }

    if (payload.place) {
      const problem = individualProblem(
        nameOf(payload.place),
        picked.metadata.get(payload.place),
        "physical-object",
      );
      if (problem) errors.push(`Place: ${problem}`);
    }

    payload.involvements.forEach(({ entity, relation }, i) => {
      const label = `Involvement ${i + 1}`;
      if (!entity) {
        errors.push(`${label}: pick what is involved.`);
      } else {
        const problem = individualProblem(
          nameOf(entity),
          picked.metadata.get(entity),
        );
        if (problem) errors.push(`${label}: ${problem}`);
      }
      if (!relation) {
        errors.push(`${label}: pick how it takes part (e.g. participant).`);
      } else if (relation === R.INVOLVEMENT.uid) {
        errors.push(
          `${label}: pick a particular way of taking part (participant, performer…), not ${nameOf(relation)} itself.`,
        );
      } else if (relation === R.PLACE.uid) {
        errors.push(`${label}: give the place in the Place field, not here.`);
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
        .filter((i) => i.entity && i.relation)
        .map((i) => `${i.entity} ${i.relation}`),
    )) {
      const [entity, relation] = pair.split(" ").map(Number);
      errors.push(
        `${nameOf(entity)} is listed twice with ${nameOf(relation)}.`,
      );
    }

    const lists = [
      ["parts", "Part", "a part"],
      ["wholes", "Whole", "a whole"],
      ["previous", "Previous", "previous"],
      ["next", "Next", "next"],
    ] as const;
    for (const [key, label, as] of lists) {
      payload[key].forEach((uid, i) => {
        if (!uid) {
          errors.push(
            `${label} ${i + 1}: pick the occurrence, or remove the row.`,
          );
          return;
        }
        const problem = individualProblem(
          nameOf(uid),
          picked.metadata.get(uid),
          "occurrence",
        );
        if (problem) errors.push(`${label} ${i + 1}: ${problem}`);
      });
      for (const uid of repeats(payload[key].filter(Boolean))) {
        errors.push(`${nameOf(uid)} is picked twice as ${as}.`);
      }
    }
    for (const uid of payload.parts.filter(
      (p) => p && payload.wholes.includes(p),
    )) {
      errors.push(`${nameOf(uid)} can't be both a part and a whole of it.`);
    }
    for (const uid of payload.previous.filter(
      (p) => p && payload.next.includes(p),
    )) {
      errors.push(`${nameOf(uid)} can't come both before and after it.`);
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }
}
