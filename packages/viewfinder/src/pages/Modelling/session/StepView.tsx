import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import SkipNextIcon from "@mui/icons-material/SkipNext";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import type { ClientSessionEvent } from "@relica/websocket-contracts";
import type { FieldProposal, StepViewModel } from "@relica/types";
import { FieldRenderer, type DefineNewTarget } from "./FieldRenderer";
import { SuggestionsPanel } from "./SuggestionsPanel";
import {
  EditDraftContext,
  SessionDrafts,
  editableDrafts,
} from "./SessionDrafts";
import { acceptProposal } from "./sessionValues";
import type { ModellingSession } from "../../../hooks/useModellingSession";
import type { Uid } from "@relica/types";

/**
 * One step of a session (#1157): what it asks, its fields, and the way on.
 * "Suggest" asks the agent for proposals (#1170); nothing is set until the
 * person uses one.
 */
export function StepView({
  viewModel,
  session,
}: {
  viewModel: StepViewModel;
  session: ModellingSession;
}) {
  const { currentStep: step, resolvedFields } = viewModel;
  const busy = session.isLoading;
  const send = (event: ClientSessionEvent) => session.sendEvent(event);
  const editDraft = (uid: Uid) => send({ type: "EDIT_DRAFT", uid });
  const editable = new Set(editableDrafts(viewModel).map((d) => d.uid));
  const defineNew = (target: DefineNewTarget) =>
    send({
      type: "PUSH_CHILD",
      fieldId: target.fieldId,
      procedureId: target.procedureId,
      ...(target.column
        ? { target: { row: target.row, column: target.column } }
        : {}),
      ...(target.name ? { name: target.name } : {}),
    });
  const acceptSuggestion = (
    proposal: FieldProposal,
    value: FieldProposal["value"],
  ) => {
    const field = resolvedFields.find((f) => f.spec.id === proposal.fieldId);
    if (!field) return;
    send({
      type: "SET_FIELD",
      fieldId: proposal.fieldId,
      value: acceptProposal(field.spec, field.currentValue, {
        ...proposal,
        value,
      }),
      fromProposalId: proposal.id,
    });
  };

  return (
    <EditDraftContext.Provider
      value={{
        editable: busy ? new Set<Uid>() : editable,
        onEdit: editDraft,
      }}
    >
      <Stack spacing={2}>
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
            <Chip
              size="small"
              label={`Step ${viewModel.stepNumber} of ${viewModel.stepCount}`}
            />
            <Typography variant="h6">{step.label}</Typography>
            <Box sx={{ flex: 1 }} />
            <Button
              size="small"
              startIcon={<AutoAwesomeIcon />}
              disabled={busy || session.suggesting}
              onClick={() => session.suggest()}
            >
              Suggest
            </Button>
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {step.description}
          </Typography>
          {viewModel.validationIssues
            .filter((issue) => !issue.fieldId)
            .map((issue) => (
              <Alert key={issue.message} severity="error" sx={{ mb: 1 }}>
                {issue.message}
              </Alert>
            ))}
          <Stack spacing={2.5}>
            {resolvedFields.map((field) => (
              <FieldRenderer
                key={`${viewModel.activeFrame.frameId}:${step.id}:${field.spec.id}`}
                field={field}
                stepFields={resolvedFields}
                disabled={busy}
                onSet={(value) =>
                  send({ type: "SET_FIELD", fieldId: field.spec.id, value })
                }
                onDefineNew={defineNew}
              />
            ))}
          </Stack>
          <Box sx={{ display: "flex", gap: 1, mt: 3 }}>
            <Button
              startIcon={<ArrowBackIcon />}
              disabled={busy || viewModel.isFirstStepOfRoot}
              onClick={() => send({ type: "BACK" })}
            >
              {viewModel.stack.length > 1 && viewModel.stepNumber === 1
                ? viewModel.activeFrame.editing
                  ? "Cancel changes and go back"
                  : "Discard and go back"
                : "Back"}
            </Button>
            <Box sx={{ flex: 1 }} />
            {step.skippable && (
              <Button
                startIcon={<SkipNextIcon />}
                disabled={busy}
                onClick={() => send({ type: "SKIP" })}
              >
                Skip
              </Button>
            )}
            <Button
              variant="contained"
              endIcon={<ArrowForwardIcon />}
              disabled={busy}
              // Let a text field send its value on blur first.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                (document.activeElement as HTMLElement | null)?.blur?.();
                setTimeout(() => send({ type: "NEXT" }), 0);
              }}
            >
              {viewModel.isTerminalStep
                ? viewModel.stack.length > 1
                  ? "Done: back to the parent"
                  : "Review"
                : "Next"}
            </Button>
          </Box>
        </Paper>
        <SuggestionsPanel
          suggestions={session.suggestions}
          suggesting={session.suggesting}
          fields={resolvedFields}
          disabled={busy}
          onUse={acceptSuggestion}
          onDefineNew={(hint) =>
            defineNew({
              fieldId: hint.fieldId,
              procedureId: hint.procedureId,
              name: hint.name,
            })
          }
          onDismiss={session.dismissSuggestions}
        />
        <SessionDrafts
          viewModel={viewModel}
          disabled={busy}
          onEdit={editDraft}
        />
      </Stack>
    </EditDraftContext.Provider>
  );
}
