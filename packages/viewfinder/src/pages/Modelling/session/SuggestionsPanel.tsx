import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  LinearProgress,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import type {
  FieldProposal,
  ResolvedField,
  StepSuggestions,
} from "@relica/types";
import { describeValue } from "./sessionValues";

/**
 * The agent's proposals for the current step (#1170). It only proposes:
 * "Use" is the person's own change (recording the proposal it came from),
 * and "Define" starts the child procedure the agent thinks is needed.
 */
export function SuggestionsPanel({
  suggestions,
  suggesting,
  fields,
  disabled,
  onUse,
  onDefineNew,
  onDismiss,
}: {
  suggestions: StepSuggestions | null;
  suggesting: boolean;
  fields: ResolvedField[];
  disabled?: boolean;
  onUse: (proposal: FieldProposal, value: FieldProposal["value"]) => void;
  onDefineNew: (hint: StepSuggestions["hints"][number]) => void;
  onDismiss: () => void;
}) {
  if (!suggesting && !suggestions) return null;
  const labelOf = (fieldId: string, column?: string) => {
    const field = fields.find((f) => f.spec.id === fieldId)?.spec;
    const col = column
      ? field?.columns?.find((c) => c.id === column)
      : undefined;
    return col ? `${field?.label}: ${col.label}` : field?.label ?? fieldId;
  };
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <Typography variant="subtitle1">Suggestions</Typography>
        <IconButton
          size="small"
          onClick={onDismiss}
          aria-label="Dismiss suggestions"
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>
      {suggesting && (
        <Box sx={{ my: 1 }}>
          <Typography variant="caption" color="text.secondary">
            NOUS is looking through the graph…
          </Typography>
          <LinearProgress />
        </Box>
      )}
      {suggestions && (
        <Stack spacing={1.5} sx={{ mt: 1 }}>
          {suggestions.proposals.length === 0 &&
            suggestions.hints.length === 0 && (
              <Typography variant="body2" color="text.secondary">
                Nothing to propose for this step.
              </Typography>
            )}
          {suggestions.proposals.map((proposal) => (
            <Box key={proposal.id}>
              <Typography variant="caption" color="text.secondary">
                {labelOf(proposal.fieldId, proposal.column)}
                {proposal.row !== undefined ? ` (row ${proposal.row + 1})` : ""}
              </Typography>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  flexWrap: "wrap",
                }}
              >
                <Tooltip title={proposal.reasons}>
                  <Chip
                    label={describeValue(proposal.value)}
                    color="primary"
                    variant="outlined"
                  />
                </Tooltip>
                <Chip
                  size="small"
                  label={`${Math.round(proposal.confidence * 100)}%`}
                  color={proposal.confidence >= 0.8 ? "success" : "default"}
                />
                <Button
                  size="small"
                  disabled={disabled}
                  onClick={() => onUse(proposal, proposal.value)}
                >
                  Use
                </Button>
              </Box>
              <Typography variant="body2" color="text.secondary">
                {proposal.reasons}
              </Typography>
              {proposal.alternatives.length > 0 && (
                <Box
                  sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", mt: 0.5 }}
                >
                  <Typography variant="caption">Or:</Typography>
                  {proposal.alternatives.map((alt, i) => (
                    <Tooltip key={i} title={alt.reasons ?? ""}>
                      <Chip
                        size="small"
                        label={describeValue(alt.value)}
                        disabled={disabled}
                        onClick={() => onUse(proposal, alt.value)}
                      />
                    </Tooltip>
                  ))}
                </Box>
              )}
            </Box>
          ))}
          {suggestions.hints.map((hint) => (
            <Alert
              key={`${hint.fieldId}:${hint.name}`}
              severity="info"
              action={
                <Button
                  size="small"
                  disabled={disabled}
                  onClick={() => onDefineNew(hint)}
                >
                  Define
                </Button>
              }
            >
              {hint.reason}
            </Alert>
          ))}
          {suggestions.explanations.length > 0 && (
            <Box>
              <Typography variant="caption" color="text.secondary">
                About this step
              </Typography>
              {suggestions.explanations.map((text, i) => (
                <Typography key={i} variant="body2">
                  {text}
                </Typography>
              ))}
            </Box>
          )}
        </Stack>
      )}
    </Paper>
  );
}
