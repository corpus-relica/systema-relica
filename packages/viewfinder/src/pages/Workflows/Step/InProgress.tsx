import { useState, useEffect, useRef, useCallback } from "react";
import { observer } from "mobx-react";
import {
  getWorkflowState,
  branchWorkflow,
  incrementWorkflowStep,
  decrementWorkflowStep,
  validateWorkflow,
  setWorkflowValue,
  setWorkflowKGValue,
} from "../../../CCClient";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import Modal from "@mui/material/Modal";
import Stack from "@mui/material/Stack";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import { portalSocket } from "../../../socket";
import { useFactSearchUIFunctions } from "../../../hooks/useFactSearchUIFunctions";

interface ContextItem {
  uid: number;
  value: string;
}

interface VariableCandidate {
  uid: number;
  name: string;
}

const PICKER_PAGE_SIZE = 20;

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

const FreeInput = (props: {
  field: string;
  value: string;
  onCommit: (value: string) => void;
}) => {
  const { field, value, onCommit } = props;
  const [localValue, setLocalValue] = useState(value);

  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  return (
    <Box>
      {field}(FREE):
      <input
        type="text"
        value={localValue}
        placeholder={field}
        onChange={(e) => setLocalValue(e.target.value)}
        onBlur={() => {
          const trimmed = localValue.trim();
          if (trimmed !== localValue) setLocalValue(trimmed);
          if (trimmed !== value) {
            onCommit(trimmed);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </Box>
  );
};

const KGInput = (props: {
  field: string;
  value: string;
  matchTooltip?: string;
  handleOpen: () => void;
}) => {
  const { field, value, matchTooltip, handleOpen } = props;

  return (
    <Box>
      <span
        onClick={handleOpen}
        title={matchTooltip || undefined}
        style={{ cursor: "pointer", textDecoration: "underline dotted" }}
      >
        {field}(KG)
      </span>
      :
      <input
        type="text"
        readOnly
        onClick={handleOpen}
        value={value}
        placeholder={field}
        style={{ cursor: "pointer" }}
      />
    </Box>
  );
};

// ---------------------------------------------------------------------------
// Variable picker modal content
// ---------------------------------------------------------------------------

const VariablePicker = (props: {
  field: string;
  candidates: VariableCandidate[];
  totalCount: number;
  page: number;
  loading: boolean;
  error: string | null;
  onSelect: (candidate: VariableCandidate) => void;
  onSearch: (term: string) => void;
  onPageChange: (page: number) => void;
  onClose: () => void;
}) => {
  const {
    field,
    candidates,
    totalCount,
    page,
    loading,
    error,
    onSelect,
    onSearch,
    onPageChange,
    onClose,
  } = props;
  const [searchInput, setSearchInput] = useState("");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounced search — re-queries after 400ms of inactivity
  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      onSearch(value.trim());
    }, 400);
  };

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const pageCount = Math.max(1, Math.ceil(totalCount / PICKER_PAGE_SIZE));

  return (
    <Box
      sx={{
        bgcolor: "grey.900",
        color: "grey.100",
        border: "1px solid",
        borderColor: "grey.700",
        borderRadius: 1,
        p: 2,
        maxHeight: "80vh",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Typography variant="h6" sx={{ mb: 1, color: "grey.100" }}>
        Select {field}
      </Typography>

      <TextField
        size="small"
        placeholder="Search by name..."
        value={searchInput}
        onChange={(e) => handleSearchChange(e.target.value)}
        autoFocus
        sx={{
          mb: 1,
          "& .MuiOutlinedInput-root": {
            color: "grey.100",
            "& fieldset": { borderColor: "grey.600" },
            "&:hover fieldset": { borderColor: "grey.400" },
            "&.Mui-focused fieldset": { borderColor: "primary.main" },
          },
          "& .MuiInputBase-input::placeholder": {
            color: "grey.500",
            opacity: 1,
          },
        }}
        fullWidth
      />

      {loading && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, p: 2 }}>
          <CircularProgress size={20} sx={{ color: "grey.400" }} />
          <Typography sx={{ color: "grey.400" }}>
            Querying knowledge graph...
          </Typography>
        </Box>
      )}
      {error && (
        <Typography sx={{ color: "error.light", p: 1 }}>{error}</Typography>
      )}
      {!loading && !error && candidates.length === 0 && (
        <Typography sx={{ p: 1, color: "grey.500" }}>
          No matching entities found.
        </Typography>
      )}
      {!loading && candidates.length > 0 && (
        <List dense sx={{ overflow: "auto", flex: 1 }}>
          {candidates.map((c) => (
            <ListItemButton
              key={c.uid}
              onClick={() => onSelect(c)}
              sx={{
                borderRadius: 0.5,
                "&:hover": { bgcolor: "grey.800" },
              }}
            >
              <ListItemText
                primary={c.name}
                secondary={`UID: ${c.uid}`}
                secondaryTypographyProps={{ sx: { color: "grey.500" } }}
              />
            </ListItemButton>
          ))}
        </List>
      )}

      {!loading && totalCount > PICKER_PAGE_SIZE && (
        <Box
          sx={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: 1,
            mt: 1,
          }}
        >
          <Button
            size="small"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            sx={{ color: "grey.300", minWidth: 32 }}
          >
            &lt;
          </Button>
          <Typography variant="caption" sx={{ color: "grey.400" }}>
            {page} / {pageCount}
          </Typography>
          <Button
            size="small"
            disabled={page >= pageCount}
            onClick={() => onPageChange(page + 1)}
            sx={{ color: "grey.300", minWidth: 32 }}
          >
            &gt;
          </Button>
        </Box>
      )}

      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          mt: 1,
          pt: 1,
          borderTop: "1px solid",
          borderColor: "grey.700",
        }}
      >
        <Typography variant="caption" sx={{ color: "grey.500" }}>
          {totalCount} total result{totalCount !== 1 ? "s" : ""}
        </Typography>
        <Button onClick={onClose} size="small" sx={{ color: "grey.300" }}>
          Close
        </Button>
      </Box>
    </Box>
  );
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Substitute known context values into match pattern placeholders. */
function resolvePatternVars(
  patterns: string[],
  context: Record<string, ContextItem>,
  skipKey?: string
): string[] {
  return patterns.map((fact) => {
    return fact.replace(/\?(\d+)\.([^>]+?)(?:\s*>|$)/g, (match, _p1, p2) => {
      const key = p2.trim();
      if (key === skipKey) return match;
      const contextItem = context[key];
      if (contextItem && contextItem.uid && contextItem.value) {
        return `${contextItem.uid}.${contextItem.value}${
          match.endsWith(">") ? " >" : ""
        }`;
      }
      return match;
    });
  });
}

/**
 * Build a UID→name lookup from groundingFacts and facts.
 */
function buildNameLookup(
  groundingFacts: any[],
  facts: any[]
): Map<number, string> {
  const lookup = new Map<number, string>();
  for (const gf of groundingFacts) {
    if (gf.lh_object_uid && gf.lh_object_name && !lookup.has(gf.lh_object_uid)) {
      lookup.set(gf.lh_object_uid, gf.lh_object_name);
    }
  }
  for (const f of facts) {
    if (f.lh_object_uid && f.lh_object_name && !lookup.has(f.lh_object_uid)) {
      lookup.set(f.lh_object_uid, f.lh_object_name);
    }
    if (f.rh_object_uid && f.rh_object_name && !lookup.has(f.rh_object_uid)) {
      lookup.set(f.rh_object_uid, f.rh_object_name);
    }
  }
  return lookup;
}

/**
 * Extract candidates from query result for a given matchVar.
 */
function extractCandidates(
  result: any,
  matchVar: number
): { candidates: VariableCandidate[]; totalCount: number } {
  if (!result) return { candidates: [], totalCount: 0 };

  const nameLookup = buildNameLookup(
    result.groundingFacts || [],
    result.facts || []
  );

  const targetVar = result.vars?.find((v: any) => v.uid === matchVar);

  if (!targetVar?.possibleValues?.length) {
    return { candidates: [], totalCount: 0 };
  }

  const candidates = targetVar.possibleValues.map((pvUid: number) => ({
    uid: pvUid,
    name: nameLookup.get(pvUid) || `UID ${pvUid}`,
  }));

  return { candidates, totalCount: result.totalCount || candidates.length };
}

/** Find a KG source definition for a field. */
function findKGSource(fieldSources: any[], field: string) {
  const fs = fieldSources.find((f: any) => f.field === field);
  if (!fs) return null;
  return fs.sources?.find((s: any) => s.type === "knowledge-graph") || null;
}

/** Check if a field has a specific source type. */
function hasSourceType(sources: any[], type: string): boolean {
  return sources?.some((s: any) => s.type === type) ?? false;
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const InProgressStep = observer((props: any) => {
  const { state, processState } = props;
  const { workflow, context, isComplete } = state;
  const { executeQuery } = useFactSearchUIFunctions(portalSocket);
  const { isFinalStep } = workflow;

  const [description, setDescription] = useState("");
  const [id, setId] = useState("");
  const [fieldSources, setFieldSources] = useState<any[]>([]);
  const [workflowStatus, setWorkflowStatus] = useState("none");

  // Variable picker modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerField, setPickerField] = useState("");
  const [pickerCandidates, setPickerCandidates] = useState<VariableCandidate[]>([]);
  const [pickerTotalCount, setPickerTotalCount] = useState(0);
  const [pickerPage, setPickerPage] = useState(1);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);

  // Track current query/search state for re-queries
  const pickerQueryRef = useRef("");
  const pickerMatchVarRef = useRef(0);
  const pickerSearchRef = useRef("");

  const processStepState = (res: any) => {
    if (res) {
      setId(res.id);
      setDescription(res.description);
      setFieldSources(res.fieldSources);
    }
  };

  useEffect(() => {
    workflow && processStepState(workflow.currentStep);
    workflow && setWorkflowStatus(workflow.status);
  }, [state]);

  if (isComplete === true) return <Box>Finished!</Box>;

  // ------- KG query execution -------

  const runPickerQuery = async (
    query: string,
    matchVar: number,
    searchTerm: string,
    page: number
  ) => {
    setPickerLoading(true);
    setPickerError(null);

    try {
      const options: any = {
        page,
        pageSize: PICKER_PAGE_SIZE,
      };
      if (searchTerm) {
        options.filterOptions = {
          search: {
            field: "lh_object_name",
            term: searchTerm,
            mode: "contains",
          },
        };
      }

      const result = await executeQuery(query, options);
      const { candidates, totalCount } = extractCandidates(result, matchVar);
      setPickerCandidates(candidates);
      setPickerTotalCount(totalCount);
      setPickerPage(page);
    } catch (err: any) {
      setPickerError(err.message || "Query failed");
      setPickerCandidates([]);
      setPickerTotalCount(0);
    } finally {
      setPickerLoading(false);
    }
  };

  // ------- KG variable picker -------

  const handleKGOpen = async (field: string) => {
    const kgSource = findKGSource(fieldSources, field);
    if (!kgSource) return;

    setPickerField(field);
    setPickerCandidates([]);
    setPickerTotalCount(0);
    setPickerPage(1);
    setPickerError(null);
    setPickerOpen(true);

    // Resolve known context vars into the match query, skip the target field
    const resolvedMatch = resolvePatternVars(kgSource.match, context, field);
    const query = resolvedMatch.join("\n");

    // Store for re-queries
    pickerQueryRef.current = query;
    pickerMatchVarRef.current = kgSource.matchVar;
    pickerSearchRef.current = "";

    await runPickerQuery(query, kgSource.matchVar, "", 1);
  };

  const handlePickerSearch = useCallback(
    (term: string) => {
      pickerSearchRef.current = term;
      runPickerQuery(
        pickerQueryRef.current,
        pickerMatchVarRef.current,
        term,
        1
      );
    },
    [executeQuery]
  );

  const handlePickerPageChange = useCallback(
    (newPage: number) => {
      runPickerQuery(
        pickerQueryRef.current,
        pickerMatchVarRef.current,
        pickerSearchRef.current,
        newPage
      );
    },
    [executeQuery]
  );

  const handlePickerSelect = async (candidate: VariableCandidate) => {
    setPickerOpen(false);
    await setWorkflowKGValue(pickerField, candidate.uid, candidate.name);
    const newState = await getWorkflowState();
    processState(newState);
  };

  const handlePickerClose = () => {
    setPickerOpen(false);
  };

  // ------- Workflow branching -------

  const handleWorkflowButtonClick = async (
    fieldId: string,
    workflowId: string
  ) => {
    await branchWorkflow(fieldId, workflowId);
    const newState = await getWorkflowState();
    processState(newState);
  };

  // ------- Build inputs -------

  const inputs = fieldSources.map((fs: any) => {
    const sources: any[] = fs.sources || [];
    const isContext = hasSourceType(sources, "context");
    const isKG = hasSourceType(sources, "knowledge-graph");
    const isWorkflow = hasSourceType(sources, "workflow");

    if (isContext && !isKG && !isWorkflow) {
      return (
        <FreeInput
          key={fs.field}
          field={fs.field}
          value={(context && context[fs.field]?.value) || ""}
          onCommit={async (val) => {
            await setWorkflowValue(fs.field, val);
            const newState = await getWorkflowState();
            processState(newState);
          }}
        />
      );
    }

    const kgSource = sources.find((s: any) => s.type === "knowledge-graph");
    const wfSource = sources.find((s: any) => s.type === "workflow");
    const matchTooltip = kgSource?.match?.join("\n");

    return (
      <Box key={fs.field}>
        <KGInput
          field={fs.field}
          value={(context && context[fs.field]?.value) || ""}
          matchTooltip={matchTooltip}
          handleOpen={() => handleKGOpen(fs.field)}
        />
        {isWorkflow && wfSource && (
          <Button
            onClick={() =>
              handleWorkflowButtonClick(fs.field, wfSource.workflowId)
            }
          >
            Create New {wfSource.workflowId}
          </Button>
        )}
      </Box>
    );
  });

  return (
    <>
      <Modal
        open={pickerOpen}
        onClose={handlePickerClose}
        aria-labelledby="variable-picker-title"
      >
        <Box
          sx={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            width: 500,
            maxWidth: "90vw",
          }}
        >
          <VariablePicker
            field={pickerField}
            candidates={pickerCandidates}
            totalCount={pickerTotalCount}
            page={pickerPage}
            loading={pickerLoading}
            error={pickerError}
            onSelect={handlePickerSelect}
            onSearch={handlePickerSearch}
            onPageChange={handlePickerPageChange}
            onClose={handlePickerClose}
          />
        </Box>
      </Modal>
      <Stack
        direction={"column"}
        divider={<Divider orientation="horizontal" flexItem />}
        spacing={2}
      >
        <Box>
          <h4>{workflowStatus}</h4>
        </Box>
        <Box>{id}</Box>
        <Box>{description}</Box>
        <Box>{inputs}</Box>
        <Box>
          <Button
            onClick={async () => {
              await decrementWorkflowStep(workflow.id);
              const newState = await getWorkflowState();
              processState(newState);
            }}
          >
            Back
          </Button>
          {isFinalStep ? (
            <Button
              onClick={async () => {
                await validateWorkflow();
                const newState = await getWorkflowState();
                processState(newState);
              }}
            >
              End
            </Button>
          ) : (
            <Button
              onClick={async () => {
                await incrementWorkflowStep(workflow.id);
                const newState = await getWorkflowState();
                processState(newState);
              }}
            >
              Next
            </Button>
          )}
        </Box>
      </Stack>
    </>
  );
});

export default InProgressStep;
