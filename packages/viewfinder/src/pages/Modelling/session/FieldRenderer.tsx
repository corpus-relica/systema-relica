import React from "react";
import {
  Autocomplete,
  Box,
  Button,
  Chip,
  FormControl,
  FormHelperText,
  TextField,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import type {
  ResolvedField,
  OptionRef,
  EntityRef,
  FieldSourceSpec,
} from "@relica/types";

interface FieldRendererProps {
  field: ResolvedField;
  onSetField: (fieldId: string, value: EntityRef | string) => void;
  onPushChild: (fieldId: string, procedureId: string) => void;
}

/** Check if any source in the field matches a given kind */
const hasSource = (
  sources: FieldSourceSpec[],
  kind: FieldSourceSpec["kind"],
): boolean => sources.some((s) => s.kind === kind);

/** Find the child-procedure source (if any) */
const getChildProcedureSource = (sources: FieldSourceSpec[]) =>
  sources.find(
    (s): s is Extract<FieldSourceSpec, { kind: "child-procedure" }> =>
      s.kind === "child-procedure",
  );

/**
 * Renders a single ResolvedField based on its FieldSpec.sources.
 *
 * Source mapping:
 *  - context        → read-only text
 *  - knowledge-graph → searchable Autocomplete from pre-resolved candidates
 *  - draft          → same Autocomplete, candidates with amber "Draft" badge
 *  - child-procedure → "Define New" button that dispatches PUSH_CHILD
 *
 * Multiple sources render side-by-side (e.g. select + "Define New").
 */
export const FieldRenderer: React.FC<FieldRendererProps> = ({
  field,
  onSetField,
  onPushChild,
}) => {
  const { spec, currentValue, candidates, validationIssues, isLoading } = field;
  const sources = spec.sources;

  const isContextOnly =
    sources.length === 1 && sources[0].kind === "context";

  const hasSelectableSource =
    hasSource(sources, "knowledge-graph") ||
    hasSource(sources, "semantic") ||
    hasSource(sources, "draft");

  const childProcSource = getChildProcedureSource(sources);

  // Resolve the currently-selected option from candidates (for Autocomplete)
  const currentEntityRef =
    currentValue && typeof currentValue === "object" ? currentValue : null;
  const selectedOption: OptionRef | null = currentEntityRef
    ? candidates.find((c) => c.uid === currentEntityRef.uid) ?? null
    : null;
  // Child-returned value not in candidates list
  const isUnlistedValue = currentEntityRef != null && selectedOption == null;

  const errorIssues = validationIssues.filter((v) => v.severity === "error");
  const warnIssues = validationIssues.filter((v) => v.severity === "warning");
  const hasError = errorIssues.length > 0;

  return (
    <FormControl fullWidth error={hasError} sx={{ mb: 2 }}>
      <Typography variant="subtitle2" gutterBottom>
        {spec.label}
        {spec.required && (
          <Typography component="span" color="error.main" sx={{ ml: 0.5 }}>
            *
          </Typography>
        )}
      </Typography>

      {/* Context-only: read-only display */}
      {isContextOnly && (
        <Box sx={{ py: 1 }}>
          {currentValue ? (
            <Chip
              label={
                typeof currentValue === "string"
                  ? currentValue
                  : currentValue.name
              }
              variant="outlined"
              size="small"
            />
          ) : (
            <Typography variant="body2" color="text.secondary">
              Not set
            </Typography>
          )}
        </Box>
      )}

      {/* Child-returned value not in candidates */}
      {hasSelectableSource && isUnlistedValue && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
          <Chip
            label={currentEntityRef!.name}
            variant="outlined"
            size="small"
          />
          {currentEntityRef!.isDraft && (
            <Chip
              label="Draft"
              size="small"
              sx={{
                bgcolor: "warning.light",
                color: "warning.contrastText",
                height: 20,
                fontSize: "0.7rem",
              }}
            />
          )}
        </Box>
      )}

      {/* Selectable candidates (knowledge-graph / draft) */}
      {hasSelectableSource && (
        <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
          <Autocomplete
            sx={{ flex: 1 }}
            size="small"
            loading={isLoading}
            options={candidates}
            value={selectedOption}
            getOptionLabel={(opt) => opt.name}
            isOptionEqualToValue={(opt, val) => opt.uid === val.uid}
            onChange={(_e, newValue) => {
              if (newValue) {
                onSetField(spec.id, {
                  uid: newValue.uid,
                  name: newValue.name,
                  isDraft: newValue.source === "draft",
                });
              }
            }}
            renderOption={(props, option) => (
              <li {...props} key={option.uid}>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    width: "100%",
                  }}
                >
                  <Typography variant="body2" sx={{ flex: 1 }}>
                    {option.name}
                  </Typography>
                  {option.source === "draft" && (
                    <Chip
                      label="Draft"
                      size="small"
                      sx={{
                        bgcolor: "warning.light",
                        color: "warning.contrastText",
                        height: 20,
                        fontSize: "0.7rem",
                      }}
                    />
                  )}
                </Box>
              </li>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                placeholder={`Select ${spec.label.toLowerCase()}...`}
                error={hasError}
              />
            )}
          />

          {/* "Define New" button when child-procedure source also present */}
          {childProcSource && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<AddIcon />}
              onClick={() =>
                onPushChild(spec.id, childProcSource.procedureId)
              }
              sx={{ whiteSpace: "nowrap", mt: 0.25 }}
            >
              Define New
            </Button>
          )}
        </Box>
      )}

      {/* Standalone child-procedure button (no selectable source) */}
      {!hasSelectableSource && childProcSource && (
        <Button
          variant="outlined"
          size="small"
          startIcon={<AddIcon />}
          onClick={() => onPushChild(spec.id, childProcSource.procedureId)}
        >
          Define New {spec.label}
        </Button>
      )}

      {/* Validation messages */}
      {errorIssues.map((issue) => (
        <FormHelperText key={issue.code} error>
          {issue.message}
        </FormHelperText>
      ))}
      {warnIssues.map((issue) => (
        <FormHelperText key={issue.code} sx={{ color: "warning.main" }}>
          {issue.message}
        </FormHelperText>
      ))}
    </FormControl>
  );
};
