/**
 * CreatePattern evaluator — converts step createPatterns into DraftFacts.
 *
 * Pattern syntax: `?varName relTypeUid ?varName`
 *
 * Variable resolution:
 *   - `?subject` → `frame.subject` (allocates a draft UID on first use
 *     using the `name` field value)
 *   - `?fieldId` → `frame.fieldValues[fieldId].value`
 *     - EntityRef → uses existing uid/name
 *     - string → allocates a draft UID, creates DraftEntity,
 *       updates field value to EntityRef (needed for child return)
 *     - null/undefined → pattern is skipped
 *
 * The `draftId` on each emitted DraftFact is deterministic
 * (`frameId:stepId:patternIndex`) so re-evaluation on step revisit
 * upserts rather than duplicates.
 */

import type { EntityRef, DraftFact, StepSpec } from "@relica/types";
import type {
  ProcedureFrame,
  DraftModelSession,
} from "../types/session-model.types";
import { getFieldValue, setFieldValue } from "./frame-state";

// ---------------------------------------------------------------------------
// Static relation name map
// ---------------------------------------------------------------------------

const RELATION_NAMES: Record<number, string> = {
  1146: "is a specialization of",
  1190: "is a part of",
  1726: "is a qualification of",
  1981: "is a synonym of",
  1982: "is an abbreviation of",
  1983: "is a code for",
  4731: "requires as role-1 a",
  4733: "requires as role-2 a",
  4746: "can have as subject a",
  4888: "has by definition as subject a",
  5283: "is by definition qualified as",
  5317: "can by definition have as intrinsic aspect a",
  5343: "is defined as a possible role of a",
  5519: "is by definition a possible part of a",
  5531: "by definition being involved as performer",
  5536: "has by definition as intended function",
  5652: "has subtypes that have as discriminating aspect a",
};

// ---------------------------------------------------------------------------
// Pattern parsing
// ---------------------------------------------------------------------------

interface ParsedPattern {
  lhVar: string;
  relTypeUid: number;
  rhVar: string;
}

function parsePattern(pattern: string): ParsedPattern | null {
  const parts = pattern.trim().split(/\s+/);
  if (parts.length !== 3) return null;
  const [lh, rel, rh] = parts;
  if (!lh.startsWith("?") || !rh.startsWith("?")) return null;
  const relTypeUid = parseInt(rel, 10);
  if (isNaN(relTypeUid)) return null;
  return { lhVar: lh.substring(1), relTypeUid, rhVar: rh.substring(1) };
}

// ---------------------------------------------------------------------------
// Variable resolution
// ---------------------------------------------------------------------------

interface ResolvedValue {
  uid: number;
  name: string;
}

/**
 * Resolve a pattern variable to a uid/name pair.
 *
 * Side effects when allocating:
 *   - Calls `session.allocateUid()` and `session.addEntity()`
 *   - Sets `frame.subject` for the `?subject` variable
 *   - Updates `frame.fieldValues[varName]` from string to EntityRef
 */
function resolveVariable(
  varName: string,
  frame: ProcedureFrame,
  session: DraftModelSession,
  relTypeUid: number,
): ResolvedValue | null {
  // ── ?subject → frame.subject ──
  if (varName === "subject") {
    if (frame.subject) {
      syncSubjectName(frame, session, relTypeUid);
      return { uid: frame.subject.uid, name: frame.subject.name };
    }
    // Allocate from the 'name' field
    const nameValue = getFieldValue(frame, "name")?.value;
    if (!nameValue || typeof nameValue !== "string") return null;
    const uid = session.allocateUid();
    session.addEntity({
      uid,
      name: nameValue,
      classificationRelUid: relTypeUid,
      supertypeUid: 0,
      createdByFrameId: frame.frameId,
    });
    frame.subject = { uid, name: nameValue, isDraft: true };
    return { uid, name: nameValue };
  }

  // ── Regular variable → fieldValues ──
  const fv = getFieldValue(frame, varName)?.value;
  if (fv == null || fv === "") return null;

  if (typeof fv === "string") {
    // Text value → allocate draft UID, create DraftEntity
    const uid = session.allocateUid();
    session.addEntity({
      uid,
      name: fv,
      classificationRelUid: relTypeUid,
      supertypeUid: 0,
      createdByFrameId: frame.frameId,
    });
    // Promote field from string to EntityRef (needed for child-return)
    setFieldValue(frame, varName, {
      value: { uid, name: fv, isDraft: true },
      producedByFrameIds: getFieldValue(frame, varName)?.producedByFrameIds,
    });
    return { uid, name: fv };
  }

  // EntityRef — reject empty/zero refs (from cleared fields)
  const entityRef = fv as EntityRef;
  if (!entityRef.name || entityRef.uid === 0) return null;
  return { uid: entityRef.uid, name: entityRef.name };
}

function syncSubjectName(
  frame: ProcedureFrame,
  session: DraftModelSession,
  relTypeUid: number,
): void {
  const currentName = getFieldValue(frame, "name")?.value;
  if (!frame.subject || typeof currentName !== "string" || !currentName) {
    return;
  }

  if (frame.subject.name === currentName) {
    return;
  }

  frame.subject = {
    ...frame.subject,
    name: currentName,
  };
  session.addEntity({
    uid: frame.subject.uid,
    name: currentName,
    classificationRelUid: relTypeUid,
    supertypeUid: 0,
    createdByFrameId: frame.frameId,
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Evaluate a step's createPatterns against the active frame, producing
 * DraftFacts (and DraftEntities for text-valued variables).
 *
 * Call this when NEXT is processed on any step (before advancing,
 * transitioning to pending_commit, or executing child return).
 * Do NOT call on SKIP — skipped steps produce no facts.
 */
export function evaluateCreatePatterns(
  step: StepSpec,
  frame: ProcedureFrame,
  session: DraftModelSession,
): void {
  // Compute derived fields before evaluating patterns
  if (step.derivedFields) {
    for (const [fieldId, spec] of Object.entries(step.derivedFields)) {
      let allResolved = true;
      const computedName = spec.template.replace(
        /\{(\w[\w-]*)\}/g,
        (_, varName) => {
          if (varName === "subject") {
            const n = frame.subject?.name ?? "";
            if (!n) allResolved = false;
            return n;
          }
          const fv = getFieldValue(frame, varName)?.value;
          if (typeof fv === "string") return fv || ((allResolved = false), "");
          if (fv && typeof fv === "object") {
            const n = (fv as EntityRef).name ?? "";
            if (!n) allResolved = false;
            return n;
          }
          allResolved = false;
          return "";
        },
      );
      if (allResolved && computedName) {
        setFieldValue(frame, fieldId, { value: computedName });
      }
    }
  }

  if (!step.createPatterns?.length) return;

  const facts: DraftFact[] = [];

  for (let i = 0; i < step.createPatterns.length; i++) {
    const parsed = parsePattern(step.createPatterns[i]);
    if (!parsed) continue;

    const lh = resolveVariable(parsed.lhVar, frame, session, parsed.relTypeUid);
    const rh = resolveVariable(parsed.rhVar, frame, session, parsed.relTypeUid);
    if (!lh || !rh) continue;

    facts.push({
      draftId: `${frame.frameId}:${step.id}:${i}`,
      lh_object_uid: lh.uid,
      lh_object_name: lh.name,
      rel_type_uid: parsed.relTypeUid,
      rel_type_name:
        RELATION_NAMES[parsed.relTypeUid] ?? `relation-${parsed.relTypeUid}`,
      rh_object_uid: rh.uid,
      rh_object_name: rh.name,
      createdByFrameId: frame.frameId,
    });
  }

  if (facts.length > 0) {
    session.addFacts(facts);
  }
}
