import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  FormControl,
  FormHelperText,
  List,
  ListItemButton,
  ListItemText,
  TextField,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import type {
  ResolvedField,
  EntityRef,
  FieldSourceSpec,
  OptionRef,
} from "@relica/types";
import { useFactSearchUIFunctions } from "../../../hooks/useFactSearchUIFunctions";
import { portalSocket } from "../../../socket";

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 400;

interface FieldRendererProps {
  field: ResolvedField;
  onSetField: (fieldId: string, value: EntityRef | string | null) => void;
  onPushChild: (fieldId: string, procedureId: string) => void;
}

/** Extract knowledge-graph source from field sources */
const getKGSource = (sources: FieldSourceSpec[]) =>
  sources.find(
    (s): s is Extract<FieldSourceSpec, { kind: "knowledge-graph" }> =>
      s.kind === "knowledge-graph",
  );

/** Find the child-procedure source (if any) */
const getChildProcedureSource = (sources: FieldSourceSpec[]) =>
  sources.find(
    (s): s is Extract<FieldSourceSpec, { kind: "child-procedure" }> =>
      s.kind === "child-procedure",
  );

interface KGCandidate {
  uid: number;
  name: string;
  isDraft?: boolean;
  derivedFrom?: EntityRef[];
  /** The fact row that produced this candidate — used for captureFields */
  _fact?: any;
}

/**
 * Renders a single ResolvedField based on its FieldSpec.sources.
 *
 * Source mapping:
 *  - context         → read-only text / editable TextField
 *  - knowledge-graph → searchable list with server-side filtering + pagination
 *  - draft           → separate section showing matching draft entities
 *  - child-procedure → "Define New" button that dispatches PUSH_CHILD
 */
export const FieldRenderer: React.FC<FieldRendererProps> = ({
  field,
  onSetField,
  onPushChild,
}) => {
  const { spec, currentValue, validationIssues } = field;
  const sources = spec.sources;

  const isContextOnly =
    sources.length === 1 && sources[0].kind === "context";

  const kgSource = getKGSource(sources);
  const childProcSource = getChildProcedureSource(sources);

  const currentEntityRef =
    currentValue && typeof currentValue === "object" && (currentValue as EntityRef).name
      ? (currentValue as EntityRef)
      : null;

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

      {/* Current value display */}
      {currentEntityRef && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
          <Chip
            label={currentEntityRef.name}
            variant="outlined"
            size="small"
            onDelete={() => onSetField(spec.id, null)}
          />
          {currentEntityRef.isDraft && (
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

      {/* Context-only: editable text or read-only display */}
      {isContextOnly && !currentEntityRef && (
        <ContextField
          fieldId={spec.id}
          currentValue={typeof currentValue === "string" ? currentValue : ""}
          onSetField={onSetField}
        />
      )}

      {/* KG search + draft section */}
      {kgSource && (
        <KGSearchField
          gelQuery={kgSource.gelQuery}
          matchVar={kgSource.matchVar}
          captureFields={kgSource.captureFields}
          sessionCandidates={field.candidates}
          onSelect={(entity) => {
            onSetField(spec.id, {
              uid: entity.uid,
              name: entity.name,
              isDraft: entity.isDraft ?? false,
            });
            // Auto-populate companion fields from the matched fact
            if (kgSource.captureFields) {
              const derivedSource =
                !entity._fact && entity.derivedFrom && entity.derivedFrom.length > 0
                  ? entity.derivedFrom[entity.derivedFrom.length - 1]
                  : null;
              for (const [targetFieldId, factPart] of Object.entries(
                kgSource.captureFields,
              )) {
                if (entity._fact) {
                  const fact = entity._fact;
                  const uid = fact[`${factPart}_uid`];
                  const name = fact[`${factPart}_name`];
                  if (uid != null && name) {
                    onSetField(targetFieldId, {
                      uid,
                      name,
                      isDraft: false,
                    });
                  }
                } else if (derivedSource) {
                  onSetField(targetFieldId, {
                    uid: derivedSource.uid,
                    name: derivedSource.name,
                    isDraft: derivedSource.isDraft,
                  });
                }
              }
            }
          }}
          childProcSource={childProcSource}
          onPushChild={
            childProcSource
              ? () => onPushChild(spec.id, childProcSource.procedureId)
              : undefined
          }
        />
      )}

      {/* Standalone child-procedure button (no KG source) */}
      {!kgSource && childProcSource && (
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

// ---------------------------------------------------------------------------
// Context field (text input)
// ---------------------------------------------------------------------------

const ContextField: React.FC<{
  fieldId: string;
  currentValue: string;
  onSetField: (fieldId: string, value: string | null) => void;
}> = ({ fieldId, currentValue, onSetField }) => {
  const [localValue, setLocalValue] = useState(currentValue);

  useEffect(() => {
    setLocalValue(currentValue);
  }, [currentValue]);

  return (
    <TextField
      size="small"
      value={localValue}
      onChange={(e) => setLocalValue(e.target.value)}
      onBlur={() => {
        if (localValue !== currentValue) {
          onSetField(
            fieldId,
            localValue.trim() === "" ? null : localValue,
          );
        }
      }}
      fullWidth
    />
  );
};

// ---------------------------------------------------------------------------
// KG search field with pagination + draft section
// ---------------------------------------------------------------------------

const KGSearchField: React.FC<{
  gelQuery: string;
  matchVar: number;
  captureFields?: Record<string, "lh_object" | "rh_object">;
  sessionCandidates?: OptionRef[];
  onSelect: (entity: KGCandidate) => void;
  childProcSource?: ReturnType<typeof getChildProcedureSource>;
  onPushChild?: () => void;
}> = ({ gelQuery, matchVar, captureFields: _captureFields, sessionCandidates, onSelect, onPushChild }) => {
  const { executeQuery } = useFactSearchUIFunctions(portalSocket);
  const executeQueryRef = useRef(executeQuery);
  executeQueryRef.current = executeQuery;

  const [searchTerm, setSearchTerm] = useState("");
  const [candidates, setCandidates] = useState<KGCandidate[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runQuery = useCallback(
    async (term: string, pg: number) => {
      setLoading(true);
      setError(null);
      try {
        const filterOptions = term
          ? {
              search: {
                field: "lh_object_name",
                term,
                mode: "contains" as const,
              },
            }
          : undefined;

        const result = await executeQueryRef.current(gelQuery, {
          page: pg,
          pageSize: PAGE_SIZE,
          filterOptions,
        });

        // Map vars → candidates (same logic as ArchivistKGDelegate)
        const resolvedVar = result?.vars?.find(
          (v: { uid: number }) => v.uid === matchVar,
        );
        const nameMap = new Map<number, string>();
        const facts = result?.facts ?? [];
        for (const f of facts) {
          nameMap.set(f.lh_object_uid, f.lh_object_name);
          nameMap.set(f.rh_object_uid, f.rh_object_name);
        }

        // Build a map from candidate UID → originating fact (for captureFields)
        const factByCandidate = new Map<number, any>();
        for (const f of facts) {
          // matchVar corresponds to lh_object or rh_object depending on query
          // Check both sides; first match wins
          if (!factByCandidate.has(f.lh_object_uid)) {
            factByCandidate.set(f.lh_object_uid, f);
          }
          if (!factByCandidate.has(f.rh_object_uid)) {
            factByCandidate.set(f.rh_object_uid, f);
          }
        }

        if (resolvedVar?.possibleValues) {
          const mapped = resolvedVar.possibleValues.map(
            (pv: number | { uid: number; name: string }) => {
              const uid = typeof pv === "number" ? pv : pv.uid;
              const name =
                typeof pv === "number"
                  ? nameMap.get(pv) ?? `entity-${pv}`
                  : pv.name;
              return { uid, name, _fact: factByCandidate.get(uid) };
            },
          );
          setCandidates(mapped);
        } else {
          setCandidates([]);
        }
        setTotalCount(result?.totalCount ?? 0);
      } catch (err: any) {
        setError(err?.message ?? "Query failed");
        setCandidates([]);
      } finally {
        setLoading(false);
      }
    },
    [gelQuery, matchVar],
  );

  // Initial load — run once per gelQuery/matchVar
  useEffect(() => {
    runQuery("", 1);
  }, [runQuery]);

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setPage(1);
      runQuery(value.trim(), 1);
    }, SEARCH_DEBOUNCE_MS);
  };

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    runQuery(searchTerm.trim(), newPage);
  };

  const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <Box>
      {/* Search input + Define New button */}
      <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", mb: 1 }}>
        <TextField
          size="small"
          placeholder="Search by name..."
          value={searchTerm}
          onChange={(e) => handleSearchChange(e.target.value)}
          fullWidth
        />
        {onPushChild && (
          <Button
            variant="outlined"
            size="small"
            startIcon={<AddIcon />}
            onClick={onPushChild}
            sx={{ whiteSpace: "nowrap", mt: 0.25 }}
          >
            Define New
          </Button>
        )}
      </Box>

      {/* Results container */}
      <Box
        sx={{
          border: "1px solid",
          borderColor: "divider",
          borderRadius: 1,
          maxHeight: 280,
          overflow: "auto",
        }}
      >
        {/* Session-context candidates from backend resolver */}
        {sessionCandidates && sessionCandidates.length > 0 && (
          <>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ px: 1.5, pt: 1, pb: 0, display: "block" }}
            >
              In Session Context
            </Typography>
            <List dense disablePadding>
              {sessionCandidates.map((c) => (
                <ListItemButton
                  key={`${c.source}:${c.uid}`}
                  onClick={() =>
                    onSelect({
                      uid: c.uid,
                      name: c.name,
                      isDraft: c.isDraft,
                      derivedFrom: c.derivedFrom,
                    })
                  }
                  sx={c.source === "draft" ? { bgcolor: "action.hover" } : undefined}
                >
                  <ListItemText
                    primary={c.name}
                    secondary={
                      c.source === "draft"
                        ? `Draft UID: ${c.uid}`
                        : `UID: ${c.uid}`
                    }
                    secondaryTypographyProps={{
                      variant: "caption",
                      color: "text.secondary",
                    }}
                  />
                  <Chip
                    label={c.source === "draft" ? "Draft" : "KG"}
                    size="small"
                    sx={{
                      bgcolor:
                        c.source === "draft" ? "warning.light" : "info.light",
                      color:
                        c.source === "draft"
                          ? "warning.contrastText"
                          : "info.contrastText",
                      height: 20,
                      fontSize: "0.7rem",
                      ml: 1,
                    }}
                  />
                </ListItemButton>
              ))}
            </List>
            <Divider />
          </>
        )}

        {/* KG Results */}
        {loading && (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, p: 1.5 }}>
            <CircularProgress size={16} />
            <Typography variant="body2" color="text.secondary">
              Searching...
            </Typography>
          </Box>
        )}
        {error && (
          <Typography variant="body2" color="error" sx={{ p: 1.5 }}>
            {error}
          </Typography>
        )}
        {!loading && !error && candidates.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ p: 1.5 }}>
            No matching entities found.
          </Typography>
        )}
        {!loading && candidates.length > 0 && (
          <List dense disablePadding>
            {candidates.map((c) => (
              <ListItemButton key={c.uid} onClick={() => onSelect(c)}>
                <ListItemText
                  primary={c.name}
                  secondary={`UID: ${c.uid}`}
                  secondaryTypographyProps={{
                    variant: "caption",
                    color: "text.secondary",
                  }}
                />
              </ListItemButton>
            ))}
          </List>
        )}
      </Box>

      {/* Pagination */}
      {!loading && totalCount > PAGE_SIZE && (
        <Box
          sx={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: 1,
            mt: 0.5,
          }}
        >
          <Button
            size="small"
            disabled={page <= 1}
            onClick={() => handlePageChange(page - 1)}
            sx={{ minWidth: 32 }}
          >
            &lt;
          </Button>
          <Typography variant="caption" color="text.secondary">
            {page} / {pageCount}
          </Typography>
          <Button
            size="small"
            disabled={page >= pageCount}
            onClick={() => handlePageChange(page + 1)}
            sx={{ minWidth: 32 }}
          >
            &gt;
          </Button>
          <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
            ({totalCount} total)
          </Typography>
        </Box>
      )}

      {/* Draft entities removed — the Session Facts table conveys this now */}
    </Box>
  );
};
