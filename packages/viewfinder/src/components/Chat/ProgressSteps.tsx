import React from "react";
import { Box, CircularProgress, Typography } from "@mui/material";
import {
  Build as ToolIcon,
  CheckCircleOutline as ResultIcon,
  ErrorOutline as ErrorIcon,
  Psychology as ThoughtIcon,
} from "@mui/icons-material";
import { observer } from "mobx-react";
import { ProgressStep } from "./types";

/**
 * What the agent is doing, while it does it (#989).
 *
 * Shown instead of token streaming, deliberately: a turn's wall-clock is
 * dominated by tool round-trips, so "ran a GEL query, got 12 facts" says more
 * about progress than characters appearing would. It is also the fastest way to
 * see WHY an answer came out the way it did — which query ran, on which UID.
 *
 * Rendered compact and muted. This is scaffolding beside the answer, not a
 * second conversation competing with it for attention.
 */

const iconFor = (step: ProgressStep) => {
  if (step.kind === "thought") return <ThoughtIcon fontSize="inherit" />;
  if (step.kind === "tool_call") return <ToolIcon fontSize="inherit" />;
  // A failed read must not look like a successful empty one — under
  // collection-scoping default-deny those are otherwise indistinguishable.
  return step.summary?.startsWith("TOOL_ERROR") ? (
    <ErrorIcon fontSize="inherit" />
  ) : (
    <ResultIcon fontSize="inherit" />
  );
};

const colorFor = (step: ProgressStep) =>
  step.kind === "tool_result" && step.summary?.startsWith("TOOL_ERROR")
    ? "error.main"
    : "text.secondary";

interface ProgressStepsProps {
  steps: ProgressStep[];
  thinking: boolean;
}

const ProgressSteps = observer(({ steps, thinking }: ProgressStepsProps) => {
  if (!steps.length && !thinking) return null;

  return (
    <Box
      sx={{
        alignSelf: "flex-start",
        maxWidth: "90%",
        pl: 1,
        borderLeft: "2px solid",
        borderColor: "divider",
        display: "flex",
        flexDirection: "column",
        gap: 0.25,
      }}
    >
      {steps.map((step) => (
        <Box
          key={step.step}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.75,
            color: colorFor(step),
            fontSize: "0.75rem",
          }}
        >
          {iconFor(step)}
          <Typography
            variant="caption"
            sx={{
              fontFamily: "monospace",
              // Long GEL queries must not push the panel sideways.
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={step.summary}
          >
            {step.summary}
          </Typography>
        </Box>
      ))}

      {thinking && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.75,
            color: "text.secondary",
          }}
        >
          <CircularProgress size={10} thickness={6} />
          <Typography variant="caption">
            {/* Named differently before and after the first step: "working" with
                nothing behind it reads as a hang. */}
            {steps.length ? "working…" : "thinking…"}
          </Typography>
        </Box>
      )}
    </Box>
  );
});

export default ProgressSteps;
