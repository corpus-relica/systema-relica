import { describe, it, expect } from "@jest/globals";
import {
  MODELLING_PAYLOAD_SCHEMAS,
  type FieldSpec,
  type FieldValueData,
} from "@relica/types";
import { GELLISH_PROCEDURES } from "../session/procedures";
import { buildPayload } from "../session/payload-builder";
import { fieldKey } from "../session/frame-state";
import type { ProcedureFrame } from "../types/session-model.types";

// #1162: every procedure fills its #1106 payload. Filling every field and
// building the payload must give exactly the shape the payload schema
// accepts (strict: an unknown key, i.e. a wrong payloadPath, fails).

let nextUid = 1000000100; // a counter: each sample entity gets `${nextUid++}`

function sample(field: FieldSpec): unknown {
  if (field.options?.length) return field.options[0].value;
  switch (field.valueType) {
    case "text":
      return `${field.id} text`;
    case "cardinality":
      return { min: 1, max: "n" };
    default:
      return {
        uid: `${nextUid++}`,
        name: `${field.id} entity`,
        isDraft: false,
      };
  }
}

function sampleValue(field: FieldSpec): FieldValueData {
  if (field.columns) {
    return [
      Object.fromEntries(field.columns.map((c) => [c.id, sample(c)])),
    ] as FieldValueData;
  }
  if (field.many) return [sample(field)] as FieldValueData;
  return sample(field) as FieldValueData;
}

function filledFrame(
  procedure: (typeof GELLISH_PROCEDURES)[number],
): ProcedureFrame {
  const frame: ProcedureFrame = {
    frameId: "f",
    procedureId: procedure.id,
    currentStepId: procedure.steps[0].id,
    fieldValues: {},
    skippedStepIds: [],
    validationIssues: [],
    subject: { uid: "-1", name: "sample", isDraft: true },
  };
  for (const step of procedure.steps) {
    for (const field of step.fields) {
      frame.fieldValues[fieldKey(step.id, field.id)] = {
        value: sampleValue(field),
      };
    }
  }
  return frame;
}

describe("the procedures (#1164–#1168)", () => {
  it.each(GELLISH_PROCEDURES.map((p) => [p.id, p] as const))(
    "%s builds a payload its schema accepts, every field filled",
    (_id, procedure) => {
      const payload: any = buildPayload(procedure, filledFrame(procedure));
      payload.uid = "1"; // materialize gives the draft its temp UID
      const result =
        MODELLING_PAYLOAD_SCHEMAS[procedure.payloadType].safeParse(payload);
      expect(result.success ? [] : result.error.issues).toEqual([]);
      expect(payload.name).toBe("name text");
      expect(payload.supertypes).toHaveLength(1);
      expect(payload.definitions).toEqual(["definition text"]);
    },
  );

  it.each(GELLISH_PROCEDURES.map((p) => [p.id, p] as const))(
    "%s builds a payload its schema accepts with nothing but the first step",
    (_id, procedure) => {
      const frame = filledFrame(procedure);
      frame.skippedStepIds = procedure.steps.slice(1).map((s) => s.id);
      const payload: any = buildPayload(procedure, frame);
      payload.uid = "1"; // materialize gives the draft its temp UID
      const result =
        MODELLING_PAYLOAD_SCHEMAS[procedure.payloadType].safeParse(payload);
      expect(result.success ? [] : result.error.issues).toEqual([]);
    },
  );

  it("gives every field a payload path, and every column one in its row", () => {
    for (const procedure of GELLISH_PROCEDURES) {
      for (const step of procedure.steps) {
        for (const field of step.fields) {
          expect([procedure.id, field.id, !!field.payloadPath]).toEqual([
            procedure.id,
            field.id,
            true,
          ]);
          for (const column of field.columns ?? []) {
            expect([field.id, column.id, !!column.payloadPath]).toEqual([
              field.id,
              column.id,
              true,
            ]);
          }
        }
      }
    }
  });

  it("only pushes children that exist, of a category the field can take", () => {
    const byId = new Map(GELLISH_PROCEDURES.map((p) => [p.id, p]));
    for (const procedure of GELLISH_PROCEDURES) {
      for (const step of procedure.steps) {
        for (const field of step.fields.flatMap((f) => [
          f,
          ...(f.columns ?? []),
        ])) {
          for (const source of field.sources) {
            if (source.kind !== "child-procedure") continue;
            const child = byId.get(source.procedureId);
            expect(child).toBeDefined();
            const draftCategories = field.sources.flatMap((s) =>
              s.kind === "draft" ? s.categories : [],
            );
            expect(draftCategories).toContain(child!.category);
          }
        }
      }
    }
  });

  it("keeps step ids unique within a procedure", () => {
    for (const procedure of GELLISH_PROCEDURES) {
      const ids = procedure.steps.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("ends every procedure on a terminal step that can be skipped", () => {
    for (const procedure of GELLISH_PROCEDURES) {
      const last = procedure.steps[procedure.steps.length - 1];
      expect([procedure.id, last.terminal, last.skippable]).toEqual([
        procedure.id,
        true,
        true,
      ]);
    }
  });
});
