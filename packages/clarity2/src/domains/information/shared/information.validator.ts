/**
 * Information Domain Validator
 * The Kind of Information (#1116), Qualify Information (#1123) and
 * Information (#1121) forms' content checks
 */

import { Injectable } from "@nestjs/common";
import type { PayloadOf } from "@relica/types";
import { ValidationResult } from "../../../types/fact-generation.types";
import { article } from "../../kind-definition";
import { definingAspectErrors } from "../../defining-aspect";
import { QualifiedKind, newValueErrors, takesPick } from "../../qualification";
import { individualProblem, repeats } from "../../individual";
import {
  INFORMATION_UID,
  PIECE_OF_INFORMATION_RELATIONS,
} from "./information.constants";

type Metadata = { nature: string; category: string } | undefined;

/** What the Information form's checks know about its picks (#1121). */
export interface PickedForInformation {
  metadata: Map<number, { nature: string; category: string }>;
  names: Map<number, string>;
  /** Each picked kind's and relation's ancestors. */
  ancestors: Map<number, number[]>;
  /** The names of each picked kind's values today. */
  valuesOf: Map<number, string[]>;
  /** "is depicted in", found by name, or null when not visible. */
  depiction: number | null;
}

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
 * Why a pick can't be given values on Qualify Information, or be the kind of
 * a piece of information on the Information form (#1121), or null when it is
 * information or a kind under it (`taken`), whatever category it reports: a
 * copy of a drawing is also a physical object, a vendor document also a
 * role, and the library gives "character set" values (#1123). Aspects have
 * Qualify Aspect (`qualifyAspectHint`).
 */
function qualifiedInformationProblem(
  name: string,
  m: Metadata,
  taken: boolean,
  qualifyAspectHint = true,
): string | null {
  if (taken) return null;
  if (m?.nature === "qualification") {
    return `${name} is a value, not a kind of information; pick the kind it is a value of.`;
  }
  if (m?.nature === "kind" && m.category === "aspect") {
    return qualifyAspectHint
      ? `${name} is a kind of aspect; its values are added with Qualify Aspect.`
      : `${name} is a kind of aspect, not of information.`;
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
   * The Information form's content checks (#1121): a name the picked kinds
   * don't have yet, at least one kind of information, each "about" row an
   * individual with a relation under 1273 ("is depicted in" waits for file
   * management), and each carrier an individual physical object. A missing
   * text is only a warning. The shape was checked before.
   */
  checkPieceOfInformation(
    payload: PayloadOf<"piece-of-information">,
    picked: PickedForInformation,
  ): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const R = PIECE_OF_INFORMATION_RELATIONS;
    const nameOf = (uid: number) => picked.names.get(uid) ?? `UID ${uid}`;
    const name = payload.name.trim();

    if (!name) errors.push("Give the information a name.");

    if (!payload.kinds.some(Boolean)) {
      errors.push("Pick what kind of information it is.");
    }
    const taken: number[] = [];
    payload.kinds.forEach((uid, i) => {
      if (!uid) {
        errors.push(
          `Kind ${i + 1}: pick a kind of information, or remove the row.`,
        );
        return;
      }
      const isTaken = takesPick(
        uid,
        { root: INFORMATION_UID },
        {
          metadata: picked.metadata,
          ancestors: picked.ancestors.get(uid) ?? [],
        },
      );
      const problem = qualifiedInformationProblem(
        nameOf(uid),
        picked.metadata.get(uid),
        isTaken,
        false,
      );
      if (problem) errors.push(problem);
      else taken.push(uid);
    });
    for (const uid of repeats(payload.kinds.filter(Boolean))) {
      errors.push(`${nameOf(uid)} is picked twice as a kind.`);
    }
    if (name) {
      for (const uid of [...new Set(taken)]) {
        errors.push(
          ...newValueErrors([{ name, definition: payload.text }], {
            kindName: nameOf(uid),
            noun: "kind",
            existing: picked.valuesOf.get(uid) ?? [],
            label: () => "Name",
          }),
        );
      }
    }

    if (!payload.text.trim()) {
      warnings.push(
        "There's no text: the information will have only its name.",
      );
    }

    payload.about.forEach(({ subject, relation }, i) => {
      const label = `About ${i + 1}`;
      if (!subject) {
        errors.push(`${label}: pick what it is about.`);
      } else {
        const problem = individualProblem(
          nameOf(subject),
          picked.metadata.get(subject),
        );
        if (problem) errors.push(`${label}: ${problem}`);
      }
      if (!relation) {
        errors.push(
          `${label}: pick how it is about it (e.g. is described in).`,
        );
      } else if (relation === picked.depiction) {
        errors.push(
          `${label}: "${nameOf(relation)}" waits for file management; pick another relation for now.`,
        );
      } else if (
        relation !== R.ABOUT.uid &&
        !(picked.ancestors.get(relation) ?? []).includes(R.ABOUT.uid)
      ) {
        errors.push(
          `${label}: ${nameOf(relation)} is not a way for information to be about something.`,
        );
      }
    });
    for (const pair of repeats(
      payload.about
        .filter((a) => a.subject && a.relation)
        .map((a) => `${a.subject} ${a.relation}`),
    )) {
      const [subject, relation] = pair.split(" ").map(Number);
      errors.push(
        `${nameOf(subject)} is listed twice with ${nameOf(relation)}.`,
      );
    }

    payload.carriers.forEach((uid, i) => {
      const label = `Carrier ${i + 1}`;
      if (!uid) {
        errors.push(
          `${label}: pick what it is presented on, or remove the row.`,
        );
        return;
      }
      const problem = individualProblem(
        nameOf(uid),
        picked.metadata.get(uid),
        "physical-object",
      );
      if (problem) errors.push(`${label}: ${problem}`);
    });
    for (const uid of repeats(payload.carriers.filter(Boolean))) {
      errors.push(`${nameOf(uid)} is picked twice as a carrier.`);
    }

    return { valid: errors.length === 0, errors, warnings };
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
