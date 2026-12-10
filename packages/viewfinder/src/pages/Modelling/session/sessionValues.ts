import type {
  CellValue,
  EntityRef,
  FieldProposal,
  FieldSpec,
  FieldValueData,
  RowValue,
  SearchSpec,
  SessionPreview,
} from "@relica/types";
import { isDraftId, isUid, type Uid } from "@relica/types";
import type { PickerKind } from "../pickerSettings";

/**
 * Pure helpers for the modelling session page (#1157): what a field holds,
 * how a change or an accepted proposal becomes the field's new value, and
 * which search a pick opens. Kept out of the components so they are tested
 * without rendering.
 */

export const isEntityRef = (value: unknown): value is EntityRef =>
  !!value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  // A graph UID, or a draft's negative id (#31); both are text.
  (isUid((value as EntityRef).uid) || isDraftId((value as EntityRef).uid)) &&
  typeof (value as EntityRef).name === "string";

export const isCardinality = (
  value: unknown,
): value is { min: number; max: number | "n" } =>
  !!value &&
  typeof value === "object" &&
  "min" in (value as object) &&
  "max" in (value as object);

/** text, entity or cardinality: the spec's, or what its sources imply. */
export function valueTypeOf(
  field: FieldSpec,
): "text" | "entity" | "cardinality" {
  if (field.valueType) return field.valueType;
  return field.sources.some((s) => s.kind !== "context") ? "entity" : "text";
}

/** Can the person type a new value's name instead of picking one? */
export const acceptsTypedName = (field: FieldSpec) =>
  valueTypeOf(field) === "entity" &&
  field.sources.some((s) => s.kind === "context");

/** The search a pick opens, if the field has one. */
export function searchOf(field: FieldSpec): SearchSpec | undefined {
  for (const source of field.sources) {
    if (source.kind === "search") return source.search;
  }
  return undefined;
}

/** The child procedure "Define new" pushes, if the field offers one. */
export function childProcedureOf(
  field: FieldSpec,
): { procedureId: string; label?: string } | undefined {
  for (const source of field.sources) {
    if (source.kind === "child-procedure") {
      return { procedureId: source.procedureId, label: source.label };
    }
  }
  return undefined;
}

/**
 * The kind a search is constrained to: the spec's own, or (for a cell whose
 * search follows another column) the entity picked in that column of the
 * same row. A draft there (not in the graph yet) has nothing to search.
 */
export function constraintOf(
  search: SearchSpec,
  row?: RowValue,
): Uid | undefined {
  if (search.fromColumn) {
    const picked = row?.[search.fromColumn];
    return isEntityRef(picked) && !isDraftId(picked.uid)
      ? picked.uid
      : undefined;
  }
  return search.uid;
}

/** What the picker lists for a search: kinds, individuals or values (#1209). */
export const pickerOf = (search: SearchSpec): PickerKind =>
  search.type === "individuals-of"
    ? "individuals"
    : search.type === "values-of"
      ? "values"
      : "kinds";

/** The empty value of a field. */
export const emptyValue = (field: FieldSpec): FieldValueData =>
  field.many || field.columns ? [] : null;

/** A row with every cell empty. */
export const emptyRow = (field: FieldSpec): RowValue =>
  Object.fromEntries((field.columns ?? []).map((c) => [c.id, null]));

export const rowsOf = (value: FieldValueData): RowValue[] =>
  Array.isArray(value) ? (value as RowValue[]) : [];

/** The rows with one cell changed. */
export function withCell(
  rows: RowValue[],
  index: number,
  column: string,
  cell: CellValue,
): RowValue[] {
  return rows.map((row, i) => (i === index ? { ...row, [column]: cell } : row));
}

/** A list with one item replaced, added (index = length) or removed (null). */
export function withItem<T>(items: T[], index: number, item: T | null): T[] {
  if (item === null) return items.filter((_, i) => i !== index);
  if (index >= items.length) return [...items, item];
  return items.map((existing, i) => (i === index ? item : existing));
}

/**
 * The field's value once a proposal is accepted (#1170): the proposed value
 * in place of a single value, added to a list (unless it is there already),
 * or in its cell of a row (a new row past the last).
 */
export function acceptProposal(
  field: FieldSpec,
  current: FieldValueData,
  proposal: Pick<FieldProposal, "value" | "row" | "column">,
): FieldValueData {
  if (field.columns && proposal.column) {
    const rows = rowsOf(current);
    const index = proposal.row ?? rows.length;
    const base = index < rows.length ? rows : [...rows, emptyRow(field)];
    return withCell(base, index, proposal.column, proposal.value);
  }
  if (field.many) {
    const items = Array.isArray(current) ? [...current] : [];
    const same = (item: unknown) =>
      isEntityRef(item) && isEntityRef(proposal.value)
        ? item.uid === proposal.value.uid
        : item === proposal.value;
    return (
      items.some(same) ? items : [...items, proposal.value]
    ) as FieldValueData;
  }
  return proposal.value;
}

/** A value in plain words, for a summary or a proposal. */
export function describeValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (isEntityRef(value))
    return value.isDraft ? `${value.name} (new)` : value.name;
  if (isCardinality(value)) return `${value.min}–${value.max}`;
  if (Array.isArray(value)) return value.map(describeValue).join(", ") || "—";
  if (typeof value === "object")
    return Object.values(value).map(describeValue).join(" · ");
  return String(value);
}

/** "min,max" typed by a person, or null when it doesn't parse. */
export function parseCardinality(
  text: string,
): { min: number; max: number | "n" } | null {
  const match = text.trim().match(/^(\d+)\s*[,–-]\s*(\d+|n)$/i);
  if (!match) return null;
  const min = Number(match[1]);
  const max = match[2].toLowerCase() === "n" ? "n" : Number(match[2]);
  if (max !== "n" && max < min) return null;
  return { min, max };
}

/** Where a suggestion request was made: the step it is for (#1170). */
export interface StepStamp {
  sessionId: string;
  frameId: string;
  stepId: string;
}

export const stampOf = (vm: {
  sessionId: string;
  activeFrame: { frameId: string };
  currentStep: { id: string };
}): StepStamp => ({
  sessionId: vm.sessionId,
  frameId: vm.activeFrame.frameId,
  stepId: vm.currentStep.id,
});

/**
 * Do proposals made for `stamp` still belong on screen? Only while the same
 * session shows the same step of the same frame: field ids repeat across
 * steps and procedures, so a parent's "supertype" proposal must never land
 * on a child's.
 */
export function sameStep(
  stamp: StepStamp | null,
  vm: Parameters<typeof stampOf>[0] | null,
): boolean {
  if (!stamp || !vm) return false;
  const now = stampOf(vm);
  return (
    now.sessionId === stamp.sessionId &&
    now.frameId === stamp.frameId &&
    now.stepId === stamp.stepId
  );
}

/** The preview's columns, in the order a reader expects them (#1157). */
const PREVIEW_CSV_COLUMNS = [
  "lh_object_uid",
  "lh_object_name",
  "rel_type_uid",
  "rel_type_name",
  "rh_object_uid",
  "rh_object_name",
  "lh_cardinalities",
  "rh_cardinalities",
  "partial_definition",
  "full_definition",
  "uom_uid",
  "uom_name",
] as const;

/** One CSV cell (RFC 4180): quoted when it holds a comma, quote or newline. */
const csvCell = (value: unknown): string => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/**
 * The preview as CSV text, every fact and every column it carries, so it
 * can be pasted whole to a reviewer (a person or another agent). UIDs 1–99
 * are the session's temporary ones; `archivist` is Archivist's reason when
 * it would reject the row.
 */
export function previewCsv(preview: SessionPreview): string {
  const rejected = new Map<number, string>();
  if (preview.factCheck?.status === "checked") {
    for (const error of preview.factCheck.validationErrors ?? []) {
      if (!rejected.has(error.index)) rejected.set(error.index, error.message);
    }
  }
  const header = [...PREVIEW_CSV_COLUMNS, "archivist"].join(",");
  const lines = preview.facts.map((fact, index) =>
    [
      ...PREVIEW_CSV_COLUMNS.map((column) => csvCell(fact[column])),
      csvCell(rejected.get(index)),
    ].join(","),
  );
  return [header, ...lines].join("\n") + "\n";
}
