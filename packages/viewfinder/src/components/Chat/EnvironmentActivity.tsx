import React from "react";
import { Box, Stack, Typography } from "@mui/material";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import type { EnvironmentActivity as Activity } from "./types";

interface Props {
  activity: Activity[];
}

/**
 * What the agent did to the user's graph (#995).
 *
 * The agent loads, unloads and selects on its own initiative now. Without this
 * the user watches their graph rearrange itself with no visible cause, which
 * is indistinguishable from a bug — and a user who cannot tell what caused a
 * change cannot describe it either.
 *
 * Distinct from `ProgressSteps`, which is turn-scoped and clears when an
 * answer lands. Environment changes outlive the turn that caused them, because
 * so does their effect.
 */
const EnvironmentActivity: React.FC<Props> = ({ activity }) => {
  if (!activity.length) return null;

  return (
    <Box
      sx={{
        borderLeft: 2,
        borderColor: "secondary.main",
        pl: 1.5,
        py: 0.5,
        opacity: 0.85,
      }}
    >
      <Stack spacing={0.25}>
        {activity.map((entry) => (
          <Stack
            key={entry.id}
            direction="row"
            spacing={0.75}
            alignItems="center"
          >
            <AutoAwesomeIcon sx={{ fontSize: "0.8rem" }} color="secondary" />
            <Typography variant="caption" sx={{ fontStyle: "italic" }}>
              {entry.description}
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
};

export default EnvironmentActivity;
