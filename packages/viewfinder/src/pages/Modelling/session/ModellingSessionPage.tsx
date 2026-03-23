import React, { useEffect, useRef } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  CircularProgress,
  Stack,
  Typography,
} from "@mui/material";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import { useLocation } from "react-router-dom";
import type { ClientSessionEvent } from "@relica/websocket-contracts";
import { useModellingSession } from "../../../hooks/useModellingSession";
import { StepView } from "./StepView";
import { PendingCommitReview } from "./PendingCommitReview";

/**
 * Known procedure definitions for MVP.
 * A dynamic SESSION_LIST_PROCEDURES action can replace this later.
 */
const PROCEDURES = [
  {
    id: "DNKPO",
    label: "Define New Kind of Physical Object",
    description:
      "Create a new kind of physical object with qualitative and conceptual aspects.",
  },
  {
    id: "DNQualAsp",
    label: "Define New Qualitative Aspect",
    description: "Define a new qualitative aspect (property) for a kind.",
  },
  {
    id: "DNConcAsp",
    label: "Define New Conceptual Aspect",
    description: "Define a new conceptual (quantitative) aspect for a kind.",
  },
  {
    id: "DNKO",
    label: "Define New Kind of Occurrence",
    description:
      "Define a new kind of occurrence (activity, process, event, or function).",
  },
  {
    id: "DNKR",
    label: "Define New Kind of Role",
    description:
      "Define a new kind of role that a physical object can play in a context.",
  },
  {
    id: "DNKRel",
    label: "Define New Kind of Relation",
    description: "Define a new kind of binary relation between two things.",
  },
];

/**
 * Top-level page for SCION.core modelling sessions.
 *
 * States:
 *  - No session   → procedure picker
 *  - in-progress  → StepView
 *  - pending-commit → PendingCommitReview
 *  - committed    → success + "Start New"
 *  - error        → error display + abort
 */
export const ModellingSessionPage: React.FC = () => {
  const location = useLocation();
  const session = useModellingSession();
  const {
    viewModel,
    sessionId,
    isLoading,
    error,
    commitResult,
    initSession,
    sendEvent,
    commitSession,
    abortSession,
    clearError,
    clearCommitResult,
  } = session;

  // When the user re-clicks "Sessions" in sidebar (same route, new location key),
  // abort any active session to return to the procedure picker.
  const prevKeyRef = useRef(location.key);
  useEffect(() => {
    if (location.key !== prevKeyRef.current) {
      prevKeyRef.current = location.key;
      if (sessionId) {
        abortSession();
      }
    }
  }, [location.key, sessionId, abortSession]);

  const handleSendEvent = (event: ClientSessionEvent) => {
    // Intercept BACK on first step of root frame → abort session
    if (
      event.type === "BACK" &&
      viewModel?.isFirstStepOfRoot
    ) {
      abortSession();
      return;
    }
    sendEvent(event);
  };

  // ── Commit result: success/fail feedback (must be checked FIRST) ──
  if (commitResult) {
    return (
      <Box sx={{ p: 3, maxWidth: 800, mx: "auto", textAlign: "center" }}>
        {commitResult.success ? (
          <>
            <CheckCircleIcon color="success" sx={{ fontSize: 64, mb: 2 }} />
            <Typography variant="h5" gutterBottom>
              Session Committed
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              {commitResult.factCount} fact{commitResult.factCount !== 1 ? "s" : ""} persisted to the knowledge graph.
            </Typography>
            <Button
              variant="contained"
              startIcon={<PlayArrowIcon />}
              onClick={() => clearError()}
            >
              OK
            </Button>
          </>
        ) : (
          <>
            <ErrorOutlineIcon color="error" sx={{ fontSize: 64, mb: 2 }} />
            <Typography variant="h5" gutterBottom>
              Commit Failed
            </Typography>
            <Alert severity="error" sx={{ mb: 3, textAlign: "left" }}>
              {commitResult.error ?? "Unknown error during fact persistence."}
            </Alert>
            <Stack direction="row" spacing={1} justifyContent="center">
              <Button
                variant="outlined"
                onClick={() => clearCommitResult()}
              >
                Back
              </Button>
              <Button
                variant="outlined"
                color="error"
                onClick={() => {
                  clearCommitResult();
                  abortSession();
                }}
              >
                Abort
              </Button>
            </Stack>
          </>
        )}
      </Box>
    );
  }

  // ── No active session: procedure picker ──
  if (!sessionId && !viewModel) {
    return (
      <Box sx={{ p: 3, maxWidth: 800, mx: "auto" }}>
        <Typography variant="h5" gutterBottom>
          Modelling Session
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          Select a procedure to begin a new modelling session.
        </Typography>

        {error && (
          <Alert severity="error" onClose={clearError} sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        <Stack spacing={2}>
          {PROCEDURES.map((proc) => (
            <Card key={proc.id} variant="outlined">
              <CardActionArea
                onClick={() => initSession(proc.id)}
                disabled={isLoading}
              >
                <CardContent>
                  <Stack
                    direction="row"
                    alignItems="center"
                    justifyContent="space-between"
                  >
                    <Box>
                      <Typography variant="subtitle1">
                        {proc.label}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {proc.description}
                      </Typography>
                    </Box>
                    {isLoading ? (
                      <CircularProgress size={24} />
                    ) : (
                      <PlayArrowIcon color="action" />
                    )}
                  </Stack>
                </CardContent>
              </CardActionArea>
            </Card>
          ))}
        </Stack>
      </Box>
    );
  }

  // ── Error state ──
  if (error && viewModel?.status === "error") {
    return (
      <Box sx={{ p: 3, maxWidth: 800, mx: "auto" }}>
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
        <Button variant="outlined" color="error" onClick={abortSession}>
          Abort Session
        </Button>
      </Box>
    );
  }

  // ── Pending commit: review ──
  if (viewModel?.status === "pending-commit") {
    return (
      <Box sx={{ p: 3, maxWidth: 800, mx: "auto" }}>
        {error && (
          <Alert severity="error" onClose={clearError} sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        <PendingCommitReview
          viewModel={viewModel}
          isLoading={isLoading}
          onBack={() => handleSendEvent({ type: "BACK" })}
          onCommit={commitSession}
          onAbort={abortSession}
        />
      </Box>
    );
  }

  // ── In-progress: step view ──
  if (viewModel) {
    return (
      <Box sx={{ p: 3, maxWidth: 800, mx: "auto" }}>
        {error && (
          <Alert severity="error" onClose={clearError} sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        <StepView
          viewModel={viewModel}
          isLoading={isLoading}
          onSendEvent={handleSendEvent}
        />
      </Box>
    );
  }

  // Fallback loading
  return (
    <Box
      sx={{
        p: 3,
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        minHeight: 200,
      }}
    >
      <CircularProgress />
    </Box>
  );
};
