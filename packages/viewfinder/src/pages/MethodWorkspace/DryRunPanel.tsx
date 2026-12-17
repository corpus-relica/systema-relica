import React, { useState, useMemo, useEffect } from "react";
import {
  Box,
  Typography,
  TextField,
  Button,
  Alert,
  CircularProgress,
  Chip,
  Tooltip,
} from "@mui/material";
import {
  PlayArrow as PlayArrowIcon,
  CheckCircleOutline as CheckCircleOutlineIcon,
} from "@mui/icons-material";
import type {
  MethodDefinitionRecord,
  ParamDef,
} from "@relica/websocket-contracts";
import { useDryRunMethod, useInvokeMethod } from "./hooks";
import { MethodResultView } from "./MethodResultView";
import { BORDER_SUBTLE, TEXT_PLACEHOLDER, TEXT_DISABLED } from "../../tokens";
import { isUid, type Uid } from "@relica/types";

export interface DryRunPanelProps {
  method: MethodDefinitionRecord | null;
  liveDsl: string;
  liveParams: ParamDef[];
}

/** Snapshot of the inputs that produced the last successful Test. */
interface TestSnapshot {
  formValues: Record<string, string>;
  dsl: string;
  entityUid: Uid;
  params: Record<string, unknown>;
}

const shallowEqualRecord = (
  a: Record<string, string>,
  b: Record<string, string>,
): boolean => {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((k) => a[k] === b[k]);
};

export const DryRunPanel: React.FC<DryRunPanelProps> = ({
  method,
  liveDsl,
  liveParams,
}) => {
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [testSnapshot, setTestSnapshot] = useState<TestSnapshot | null>(null);
  const dryRun = useDryRunMethod();
  const commit = useInvokeMethod();

  const params = useMemo(
    () => (liveParams.length > 0 ? liveParams : method?.params ?? []),
    [liveParams, method?.entityUid],
  );

  useEffect(() => {
    if (!method) return;
    const values: Record<string, string> = {};
    for (const p of method.params) {
      values[p.name] = "";
    }
    setFormValues(values);
    setTestSnapshot(null);
    dryRun.reset();
    commit.reset();
  }, [method?.entityUid]);

  if (!method) {
    return (
      <Box
        sx={{
          p: 2,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
        }}
      >
        <Typography sx={{ color: TEXT_PLACEHOLDER, fontSize: "0.85rem" }}>
          Select a method to test
        </Typography>
      </Box>
    );
  }

  const handleRun = () => {
    const built: Record<string, unknown> = {};
    let entityUid: Uid | undefined;

    for (const p of params) {
      const raw = formValues[p.name]?.trim();
      if (!raw) {
        if (p.required) return;
        continue;
      }
      // Every param goes as the text typed (#33): Archivist refuses a UID
      // sent as a JSON number, and reads a number from its text (3.40 is
      // not 3.4).
      built[p.name] = raw;

      if (p.name === "entityUid") entityUid = raw;
    }

    if (!entityUid) {
      const typed = formValues["entityUid"]?.trim();
      if (!isUid(typed)) return;
      entityUid = typed;
    }

    // A new Test invalidates any previous committed result display
    commit.reset();
    setTestSnapshot(null);

    dryRun.mutate(
      {
        entityUid,
        methodName: method.name,
        params: built,
        dsl: liveDsl || undefined,
      },
      {
        onSuccess: () => {
          setTestSnapshot({
            formValues: { ...formValues },
            dsl: liveDsl,
            entityUid: entityUid!,
            params: built,
          });
        },
      },
    );
  };

  const handleCommit = () => {
    if (!testSnapshot) return;
    commit.mutate(
      {
        entityUid: testSnapshot.entityUid,
        methodName: method.name,
        params: testSnapshot.params,
      },
      {
        // Disarm after a commit, so the same args can't be committed twice; a
        // fresh Test re-enables it. A failed commit wrote nothing (a real
        // invoke is all or nothing, #1054), so Commit stays armed for a retry.
        onSuccess: () => setTestSnapshot(null),
      },
    );
  };

  const hasRequiredEmpty = params.some(
    (p) => p.required && !formValues[p.name]?.trim(),
  );

  const dslSaved = liveDsl === method.dsl;
  // A real invoke is refused when Submit's check fails (#1266), so a Test
  // whose verdict fails can't be committed: Commit would write nothing.
  const verdictFails = dryRun.data?.validation?.valid === false;
  const armed =
    !!testSnapshot &&
    dryRun.isSuccess &&
    !verdictFails &&
    shallowEqualRecord(formValues, testSnapshot.formValues) &&
    liveDsl === testSnapshot.dsl &&
    dslSaved;

  const commitTooltip = !dslSaved
    ? "Save method before committing — Commit runs the saved DSL, not the editor draft"
    : testSnapshot && dryRun.isSuccess && verdictFails
      ? "Submit's check refuses what this would write (see the Test result), so a commit would write nothing"
      : !armed
        ? "Run a successful Test first"
        : "Execute for real with the tested args (all or nothing: a failure writes nothing)";

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
      }}
    >
      <Box sx={{ p: 1.5, borderBottom: `1px solid ${BORDER_SUBTLE}` }}>
        <Typography sx={{ fontSize: "0.85rem", fontWeight: 600, mb: 0.5 }}>
          Dry Run: {method.name}
        </Typography>
        <Typography sx={{ fontSize: "0.7rem", color: TEXT_DISABLED, mb: 1.5 }}>
          Execute without persisting — see what facts would be created.
        </Typography>

        {/* Dynamic param fields */}
        {params.map((p) => (
          <Box key={p.name} sx={{ mb: 1 }}>
            <TextField
              size="small"
              fullWidth
              label={
                <Box
                  component="span"
                  sx={{ display: "flex", alignItems: "center", gap: 0.5 }}
                >
                  <span>{p.name}</span>
                  {!p.required && (
                    <Chip
                      label="optional"
                      size="small"
                      sx={{
                        height: 14,
                        fontSize: "0.55rem",
                        backgroundColor: BORDER_SUBTLE,
                        color: TEXT_DISABLED,
                      }}
                    />
                  )}
                </Box>
              }
              value={formValues[p.name] || ""}
              onChange={(e) =>
                setFormValues((prev) => ({ ...prev, [p.name]: e.target.value }))
              }
              placeholder={
                p.description || (p.type === "uid" ? "Entity UID" : p.type)
              }
              inputProps={
                p.type === "uid" || p.type === "number"
                  ? { inputMode: "numeric" as const, pattern: "[0-9]*" }
                  : undefined
              }
              sx={{
                "& .MuiInputBase-root": { fontSize: "0.8rem" },
                "& .MuiInputLabel-root": { fontSize: "0.75rem" },
              }}
            />
          </Box>
        ))}

        {/* entityUid field if not already a param */}
        {!params.some((p) => p.name === "entityUid") && (
          <Box sx={{ mb: 1 }}>
            <TextField
              size="small"
              fullWidth
              label="entityUid (target)"
              value={formValues["entityUid"] || ""}
              onChange={(e) =>
                setFormValues((prev) => ({
                  ...prev,
                  entityUid: e.target.value,
                }))
              }
              placeholder="Entity UID to invoke on"
              inputProps={{ inputMode: "numeric" as const, pattern: "[0-9]*" }}
              sx={{
                "& .MuiInputBase-root": { fontSize: "0.8rem" },
                "& .MuiInputLabel-root": { fontSize: "0.75rem" },
              }}
            />
          </Box>
        )}

        <Box sx={{ display: "flex", gap: 1 }}>
          <Button
            size="small"
            variant="contained"
            onClick={handleRun}
            disabled={hasRequiredEmpty || dryRun.isPending || commit.isPending}
            startIcon={
              dryRun.isPending ? (
                <CircularProgress size={14} />
              ) : (
                <PlayArrowIcon />
              )
            }
            color="primary"
          >
            {dryRun.isPending ? "Running..." : "Test"}
          </Button>
          <Tooltip title={commitTooltip}>
            <span>
              <Button
                size="small"
                variant="contained"
                onClick={handleCommit}
                disabled={!armed || commit.isPending}
                startIcon={
                  commit.isPending ? (
                    <CircularProgress size={14} />
                  ) : (
                    <CheckCircleOutlineIcon />
                  )
                }
                color="success"
              >
                {commit.isPending ? "Committing..." : "Commit"}
              </Button>
            </span>
          </Tooltip>
        </Box>
      </Box>

      {/* Results — committed result replaces the dry-run preview */}
      <Box sx={{ flex: 1, overflow: "auto", p: 1.5 }}>
        {dryRun.error && (
          <Alert severity="error" sx={{ mb: 1, fontSize: "0.75rem" }}>
            {dryRun.error.message}
          </Alert>
        )}
        {commit.error && (
          // A refusal by Submit's check lists one fact per line (#1266)
          <Alert
            severity="error"
            sx={{ mb: 1, fontSize: "0.75rem", whiteSpace: "pre-wrap" }}
          >
            Commit failed:{" "}
            {(commit.error as any)?.response?.data?.message ??
              commit.error.message}
          </Alert>
        )}

        {commit.isSuccess && commit.data ? (
          <>
            <Alert severity="success" sx={{ mb: 1, fontSize: "0.75rem" }}>
              Method executed — facts persisted.
            </Alert>
            <MethodResultView
              createTitle="Created"
              createEmptyText="No facts created"
              facts={commit.data.createdFactRows ?? []}
              deleteTitle="Deleted"
              deletedFactUids={commit.data.raw?.deletedFacts ?? []}
              returnMap={
                commit.data.type === "resolved"
                  ? commit.data.returnMap
                  : commit.data.raw?.returnMap
              }
            />
          </>
        ) : dryRun.data ? (
          <MethodResultView
            createTitle="Would Create"
            createEmptyText="No facts would be created"
            facts={dryRun.data.wouldCreate}
            deleteTitle="Would Delete"
            deletedFacts={dryRun.data.wouldDelete}
            returnMap={dryRun.data.returnMap}
            validation={dryRun.data.validation}
          />
        ) : null}
      </Box>
    </Box>
  );
};
