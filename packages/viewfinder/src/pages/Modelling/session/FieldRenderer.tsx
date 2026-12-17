import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import SearchIcon from "@mui/icons-material/Search";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import { isDraftId } from "@relica/types";
import type {
  CellValue,
  EntityRef,
  FieldSpec,
  FieldValueData,
  OptionRef,
  ResolvedField,
  RowValue,
} from "@relica/types";
import SuggestDefinition from "../ui/SuggestDefinition";
import { useDraftChipEdit } from "./SessionDrafts";
import { EntityPickerModal } from "./EntityPickerModal";
import {
  acceptsTypedName,
  childProcedureOf,
  constraintOf,
  describeValue,
  emptyRow,
  isCardinality,
  isEntityRef,
  parseCardinality,
  pickerOf,
  rowsOf,
  searchOf,
  valueTypeOf,
  withCell,
  withItem,
} from "./sessionValues";

/** Where "Define new" puts the new entity: the field, or a cell of a row. */
export interface DefineNewTarget {
  fieldId: string;
  procedureId: string;
  row?: number;
  column?: string;
  name?: string;
}

interface FieldRendererProps {
  field: ResolvedField;
  /** The step's other fields, for the definition suggestion (✨). */
  stepFields: ResolvedField[];
  disabled?: boolean;
  onSet: (value: FieldValueData) => void;
  onDefineNew: (target: DefineNewTarget) => void;
}

/**
 * One field of a session step (#1157), drawn from its spec: text, an entity
 * picked with a search (#1169) or among the suggestions and drafts, a
 * choice, a cardinality, a list of any of those, or a list of rows. Text is
 * sent when you leave the field; a pick is sent at once.
 */
export function FieldRenderer({
  field,
  stepFields,
  disabled,
  onSet,
  onDefineNew,
}: FieldRendererProps) {
  const { spec, currentValue } = field;
  return (
    <Box>
      <Typography variant="subtitle2">
        {spec.label}
        {spec.required && (
          <Typography component="span" color="error.main">
            {" *"}
          </Typography>
        )}
      </Typography>
      {spec.description && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: "block", mb: 1 }}
        >
          {spec.description}
        </Typography>
      )}
      {spec.columns ? (
        <RowsField
          field={field}
          disabled={disabled}
          onSet={onSet}
          onDefineNew={onDefineNew}
        />
      ) : spec.many ? (
        <ListField
          spec={spec}
          items={Array.isArray(currentValue) ? (currentValue as any[]) : []}
          candidates={field.candidates}
          disabled={disabled}
          onSet={onSet}
          onDefineNew={(name) =>
            defineNewFor(spec, name, onDefineNew, { fieldId: spec.id })
          }
        />
      ) : (
        <SingleValue
          spec={spec}
          value={currentValue as CellValue}
          candidates={field.candidates}
          stepFields={stepFields}
          disabled={disabled}
          onChange={(value) => onSet(value as FieldValueData)}
          onDefineNew={(name) =>
            defineNewFor(spec, name, onDefineNew, { fieldId: spec.id })
          }
        />
      )}
      {field.validationIssues.map((issue) => (
        <Alert
          key={issue.code + issue.message}
          severity={issue.severity === "error" ? "error" : "warning"}
          sx={{ mt: 1 }}
        >
          {issue.message}
        </Alert>
      ))}
    </Box>
  );
}

function defineNewFor(
  spec: FieldSpec,
  name: string | undefined,
  onDefineNew: (target: DefineNewTarget) => void,
  target: Omit<DefineNewTarget, "procedureId">,
) {
  const child = childProcedureOf(spec);
  if (child) onDefineNew({ ...target, procedureId: child.procedureId, name });
}

// ---------------------------------------------------------------------------
// One value (a field or a cell)
// ---------------------------------------------------------------------------

function SingleValue({
  spec,
  value,
  candidates,
  stepFields = [],
  row,
  disabled,
  onChange,
  onDefineNew,
}: {
  spec: FieldSpec;
  value: CellValue;
  candidates: OptionRef[];
  stepFields?: ResolvedField[];
  row?: RowValue;
  disabled?: boolean;
  onChange: (value: CellValue) => void;
  onDefineNew?: (name?: string) => void;
}) {
  if (spec.options?.length) {
    const index = spec.options.findIndex((o) =>
      isEntityRef(o.value) && isEntityRef(value)
        ? o.value.uid === value.uid
        : o.value === value,
    );
    return (
      <TextField
        select
        size="small"
        fullWidth
        disabled={disabled}
        value={index >= 0 ? String(index) : ""}
        onChange={(e) => onChange(spec.options![Number(e.target.value)].value)}
      >
        {spec.options.map((option, i) => (
          <MenuItem key={option.label} value={String(i)}>
            {option.label}
          </MenuItem>
        ))}
      </TextField>
    );
  }
  switch (valueTypeOf(spec)) {
    case "cardinality":
      return (
        <CardinalityInput
          value={value}
          disabled={disabled}
          onChange={onChange}
        />
      );
    case "text":
      return (
        <TextInput
          spec={spec}
          value={typeof value === "string" ? value : ""}
          stepFields={stepFields}
          disabled={disabled}
          onChange={onChange}
        />
      );
    default:
      return (
        <EntityInput
          spec={spec}
          value={value}
          candidates={candidates}
          row={row}
          disabled={disabled}
          onChange={onChange}
          onDefineNew={onDefineNew}
        />
      );
  }
}

/** Text, sent when you leave the field or press Enter. */
function TextInput({
  spec,
  value,
  stepFields,
  disabled,
  onChange,
}: {
  spec: FieldSpec;
  value: string;
  stepFields: ResolvedField[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => setDraft(value), [value]);
  const send = (text: string) => {
    if (text !== value) onChange(text);
  };

  const suggest = spec.suggestDefinition;
  const supertype = suggest
    ? stepFields.find((f) => f.spec.id === suggest.supertypeField)?.currentValue
    : undefined;
  const kindName = suggest
    ? stepFields.find((f) => f.spec.id === suggest.nameField)?.currentValue
    : undefined;

  return (
    <>
      <TextField
        size="small"
        fullWidth
        multiline={Boolean(suggest)}
        disabled={disabled}
        value={draft}
        placeholder={suggest ? "that …" : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => send(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !suggest) send(draft);
        }}
        InputProps={
          suggest
            ? {
                endAdornment: (
                  <SuggestDefinition
                    supertypeUid={
                      isEntityRef(supertype) && !isDraftId(supertype.uid)
                        ? supertype.uid
                        : null
                    }
                    kindName={typeof kindName === "string" ? kindName : ""}
                    onSuggest={(clause) => {
                      setDraft(clause);
                      onChange(clause);
                    }}
                    onNote={setNote}
                  />
                ),
              }
            : undefined
        }
      />
      {note && (
        <Typography variant="caption" color="text.secondary">
          {note}
        </Typography>
      )}
    </>
  );
}

/**
 * An entity: search the graph (limited to the field's kind), pick a
 * suggestion or something defined earlier in the session, type a new name
 * where the field takes one, or define a new one with a child procedure.
 */
function EntityInput({
  spec,
  value,
  candidates,
  row,
  disabled,
  onChange,
  onDefineNew,
}: {
  spec: FieldSpec;
  value: CellValue;
  candidates: OptionRef[];
  row?: RowValue;
  disabled?: boolean;
  onChange: (value: CellValue) => void;
  onDefineNew?: (name?: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [typed, setTyped] = useState(typeof value === "string" ? value : "");
  useEffect(() => setTyped(typeof value === "string" ? value : ""), [value]);
  const search = searchOf(spec);
  const constraint = search ? constraintOf(search, row) : undefined;
  const canSearch =
    Boolean(search) && (!search?.fromColumn || constraint !== undefined);
  const child = childProcedureOf(spec);
  const typedName = acceptsTypedName(spec);
  const draftEdit = useDraftChipEdit(value);

  return (
    <Stack spacing={1}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        {isEntityRef(value) ? (
          <Chip
            label={describeValue(value)}
            color={value.isDraft ? "secondary" : "primary"}
            variant="outlined"
            {...draftEdit}
            onDelete={disabled ? undefined : () => onChange(null)}
          />
        ) : typedName ? (
          <TextField
            size="small"
            placeholder="Pick one, or type a new name"
            disabled={disabled}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() =>
              typed !== (value ?? "") && onChange(typed.trim() || null)
            }
          />
        ) : (
          <Typography variant="body2" color="text.secondary">
            Nothing picked
          </Typography>
        )}
        {search && (
          <Tooltip
            title={
              canSearch
                ? `Search ${search.label ?? "the graph"}`
                : "Pick the entity it depends on first"
            }
          >
            <span>
              <IconButton
                size="small"
                disabled={disabled || !canSearch}
                onClick={() => setPicking(true)}
                aria-label={`Search for ${spec.label}`}
              >
                <SearchIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
        {child && onDefineNew && (
          <Button
            size="small"
            startIcon={<AddIcon />}
            disabled={disabled}
            onClick={() =>
              onDefineNew(typeof value === "string" ? value : undefined)
            }
          >
            {child.label ?? "Define new"}
          </Button>
        )}
      </Box>
      <Candidates
        candidates={candidates}
        disabled={disabled}
        onPick={onChange}
      />
      <EntityPickerModal
        open={picking}
        constraintUid={constraint}
        picker={search ? pickerOf(search) : "kinds"}
        onPick={onChange}
        onClose={() => setPicking(false)}
      />
    </Stack>
  );
}

function Candidates({
  candidates,
  disabled,
  onPick,
}: {
  candidates: OptionRef[];
  disabled?: boolean;
  onPick: (entity: EntityRef) => void;
}) {
  if (!candidates.length) return null;
  // A kind still being defined further up (you came here from it) says what
  // it already states, in plain sight: pick it only for something else.
  const notes = candidates
    .filter((c) => c.inProgress && c.rationale)
    .map((c) => c.rationale as string);
  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          gap: 0.5,
          alignItems: "center",
        }}
      >
        <AutoAwesomeIcon fontSize="inherit" color="action" />
        {candidates.map((candidate) => (
          <Tooltip
            key={`${candidate.source}:${candidate.uid}`}
            title={candidate.rationale ?? ""}
          >
            <Chip
              size="small"
              label={
                candidate.inProgress
                  ? `${candidate.name} (being defined)`
                  : candidate.source === "draft"
                    ? `${candidate.name} (new)`
                    : candidate.name
              }
              variant="outlined"
              color={candidate.source === "draft" ? "secondary" : "default"}
              disabled={disabled}
              onClick={() =>
                onPick({
                  uid: candidate.uid,
                  name: candidate.name,
                  isDraft: candidate.isDraft,
                })
              }
            />
          </Tooltip>
        ))}
      </Box>
      {notes.map((note) => (
        <Typography
          key={note}
          variant="caption"
          color="text.secondary"
          sx={{ display: "block", mt: 0.5 }}
        >
          {note}
        </Typography>
      ))}
    </Box>
  );
}

function CardinalityInput({
  value,
  disabled,
  onChange,
}: {
  value: CellValue;
  disabled?: boolean;
  onChange: (value: CellValue) => void;
}) {
  const shown = isCardinality(value) ? `${value.min},${value.max}` : "";
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  useEffect(() => setText(shown), [shown]);
  return (
    <TextField
      size="small"
      placeholder="min,max"
      sx={{ width: 110 }}
      disabled={disabled}
      value={text}
      error={bad}
      helperText={bad ? 'e.g. "1,1" or "0,n"' : undefined}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (!text.trim()) {
          setBad(false);
          if (value !== null) onChange(null);
          return;
        }
        const parsed = parseCardinality(text);
        setBad(!parsed);
        if (parsed) onChange(parsed);
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Lists and rows
// ---------------------------------------------------------------------------

function ListField({
  spec,
  items,
  candidates,
  disabled,
  onSet,
  onDefineNew,
}: {
  spec: FieldSpec;
  items: Array<EntityRef | string>;
  candidates: OptionRef[];
  disabled?: boolean;
  onSet: (value: FieldValueData) => void;
  onDefineNew: (name?: string) => void;
}) {
  const [adding, setAdding] = useState<CellValue>(null);
  const add = (item: CellValue) => {
    if (item === null || item === "") return;
    onSet(withItem(items as any[], items.length, item) as FieldValueData);
    setAdding(null);
  };
  return (
    <Stack spacing={1}>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
        {items.map((item, i) => (
          <ItemChip
            key={`${describeValue(item)}-${i}`}
            item={item}
            onDelete={
              disabled
                ? undefined
                : () =>
                    onSet(withItem(items as any[], i, null) as FieldValueData)
            }
          />
        ))}
      </Box>
      <SingleValue
        spec={{ ...spec, many: false }}
        value={adding}
        candidates={candidates.filter(
          (c) => !items.some((item) => isEntityRef(item) && item.uid === c.uid),
        )}
        disabled={disabled}
        onChange={(value) =>
          valueTypeOf(spec) === "text" ? add(value) : add(value)
        }
        onDefineNew={onDefineNew}
      />
    </Stack>
  );
}

/** One item of a list; a finished draft's chip opens it. */
function ItemChip({
  item,
  onDelete,
}: {
  item: CellValue;
  onDelete?: () => void;
}) {
  const draftEdit = useDraftChipEdit(item);
  return (
    <Chip
      label={describeValue(item)}
      color={isEntityRef(item) && item.isDraft ? "secondary" : "default"}
      {...draftEdit}
      onDelete={onDelete}
    />
  );
}

function RowsField({
  field,
  disabled,
  onSet,
  onDefineNew,
}: {
  field: ResolvedField;
  disabled?: boolean;
  onSet: (value: FieldValueData) => void;
  onDefineNew: (target: DefineNewTarget) => void;
}) {
  const { spec } = field;
  const rows = rowsOf(field.currentValue);
  const columns = spec.columns ?? [];
  return (
    <Stack spacing={1}>
      {rows.map((row, index) => (
        <Box
          key={index}
          sx={{
            p: 1,
            border: "1px solid",
            borderColor: "divider",
            borderRadius: 1,
          }}
        >
          <Box
            sx={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Typography variant="caption" color="text.secondary">
              {index + 1}
            </Typography>
            <IconButton
              size="small"
              disabled={disabled}
              aria-label="Remove row"
              onClick={() => onSet(withItem(rows, index, null))}
            >
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </Box>
          <Stack spacing={1}>
            {columns.map((column) => (
              <Box key={column.id}>
                <Typography variant="caption" fontWeight="medium">
                  {column.label}
                  {column.required ? " *" : ""}
                </Typography>
                {column.description && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block" }}
                  >
                    {column.description}
                  </Typography>
                )}
                <SingleValue
                  spec={column}
                  value={row[column.id] ?? null}
                  candidates={field.columnCandidates?.[column.id] ?? []}
                  row={row}
                  disabled={disabled}
                  onChange={(cell) =>
                    onSet(withCell(rows, index, column.id, cell))
                  }
                  onDefineNew={(name) =>
                    defineNewFor(column, name, onDefineNew, {
                      fieldId: spec.id,
                      row: index,
                      column: column.id,
                    })
                  }
                />
              </Box>
            ))}
          </Stack>
        </Box>
      ))}
      <Box>
        <Button
          size="small"
          startIcon={<AddIcon />}
          disabled={disabled}
          onClick={() => onSet([...rows, emptyRow(spec)])}
        >
          Add {spec.label.toLowerCase().replace(/s$/, "")}
        </Button>
      </Box>
    </Stack>
  );
}
