import { Alert, Box, Breadcrumbs, Typography } from "@mui/material";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";
import type { FrameSummary } from "@relica/types";

/**
 * Where you are when defining something along the way (#1163): each
 * procedure on the stack with what it is defining, the active one last, and
 * why the active one is being defined: what the step it came from states
 * about it (#1157).
 */
export function StackBreadcrumb({ stack }: { stack: FrameSummary[] }) {
  if (stack.length <= 1) return null;
  const active = stack[stack.length - 1];
  return (
    <Box sx={{ mb: 2 }}>
      <Breadcrumbs separator={<NavigateNextIcon fontSize="small" />}>
        {stack.map((frame, index) => {
          const active = index === stack.length - 1;
          return (
            <Typography
              key={frame.frameId}
              variant="body2"
              color={active ? "text.primary" : "text.secondary"}
              fontWeight={active ? 700 : 400}
            >
              {frame.subjectName
                ? `${frame.label}: ${frame.subjectName}`
                : frame.label}
            </Typography>
          );
        })}
      </Breadcrumbs>
      {active.editing ? (
        <Alert severity="info" sx={{ mt: 1 }}>
          Reopened to change it. Finishing replaces what it had; going back past
          its first step leaves it as it was.
        </Alert>
      ) : active.purpose ? (
        <Alert severity="info" sx={{ mt: 1 }}>
          Defining this because the step you came from states:{" "}
          <strong>{active.purpose}</strong>
        </Alert>
      ) : null}
    </Box>
  );
}
