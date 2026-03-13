import React from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Divider,
  Stack,
  Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import SkipNextIcon from "@mui/icons-material/SkipNext";
import CheckIcon from "@mui/icons-material/Check";
import type { StepViewModel, EntityRef } from "@relica/types";
import type { ClientSessionEvent } from "@relica/websocket-contracts";
import { FieldRenderer } from "./FieldRenderer";
import { StackBreadcrumb } from "./StackBreadcrumb";
import WorkflowFactsVisualizer from "../../Workflows/WorkflowFactsVisualizer";

interface StepViewProps {
  viewModel: StepViewModel;
  isLoading: boolean;
  onSendEvent: (event: ClientSessionEvent) => void;
}

/**
 * Renders the current step of an active modelling session.
 *
 * Driven entirely by StepViewModel — no local intelligence about
 * step ordering, field resolution, or procedure logic.
 */
export const StepView: React.FC<StepViewProps> = ({
  viewModel,
  isLoading,
  onSendEvent,
}) => {
  const {
    stack,
    currentStep,
    resolvedFields,
    isTerminalStep,
    validationIssues,
    draftEntities,
    draftFacts,
    isFirstStepOfRoot,
  } = viewModel;

  // Frame-level validation issues (no fieldId)
  const frameLevelIssues = validationIssues.filter((v) => !v.fieldId);
  const hasBlockingErrors = validationIssues.some(
    (v) => v.severity === "error",
  );

  const handleSetField = (fieldId: string, value: EntityRef | string) => {
    onSendEvent({ type: "SET_FIELD", fieldId, value });
  };

  const handlePushChild = (fieldId: string, procedureId: string) => {
    onSendEvent({ type: "PUSH_CHILD", fieldId, procedureId });
  };

  return (
    <Box>
      <StackBreadcrumb stack={stack} />

      {/* Step header */}
      <Typography variant="h6" gutterBottom>
        {currentStep.label}
      </Typography>
      {currentStep.description && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {currentStep.description}
        </Typography>
      )}

      {/* Frame-level validation alerts */}
      {frameLevelIssues.map((issue) => (
        <Alert
          key={issue.code}
          severity={issue.severity}
          sx={{ mb: 1 }}
        >
          {issue.message}
        </Alert>
      ))}

      {/* Fields */}
      <Box sx={{ my: 2 }}>
        {resolvedFields.map((field) => (
          <FieldRenderer
            key={field.spec.id}
            field={field}
            draftEntities={draftEntities}
            onSetField={handleSetField}
            onPushChild={handlePushChild}
          />
        ))}
      </Box>

      {/* Draft facts accumulated so far */}
      {draftFacts.length > 0 && (
        <Box sx={{ mt: 2 }}>
          <Typography variant="caption" color="text.secondary" gutterBottom>
            Session Facts ({draftFacts.length})
          </Typography>
          <WorkflowFactsVisualizer facts={draftFacts as any} sparse />
        </Box>
      )}

      <Divider sx={{ my: 2 }} />

      {/* Navigation footer */}
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button
          variant="outlined"
          startIcon={<ArrowBackIcon />}
          onClick={() => onSendEvent({ type: "BACK" })}
          disabled={isLoading}
        >
          {isFirstStepOfRoot ? "Exit" : "Back"}
        </Button>

        {currentStep.skippable && (
          <Button
            variant="outlined"
            endIcon={<SkipNextIcon />}
            onClick={() => onSendEvent({ type: "SKIP" })}
            disabled={isLoading}
          >
            Skip
          </Button>
        )}

        <Button
          variant="contained"
          endIcon={
            isLoading ? (
              <CircularProgress size={16} color="inherit" />
            ) : isTerminalStep ? (
              <CheckIcon />
            ) : (
              <ArrowForwardIcon />
            )
          }
          onClick={() => onSendEvent({ type: "NEXT" })}
          disabled={isLoading || hasBlockingErrors}
        >
          {isTerminalStep ? "End" : "Next"}
        </Button>
      </Stack>
    </Box>
  );
};
