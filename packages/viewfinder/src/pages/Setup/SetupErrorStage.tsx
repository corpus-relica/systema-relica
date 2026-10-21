import React from "react";
import { Alert, Box, Button, Typography, styled } from "@mui/material";

const StageBox = styled(Box)(({ theme }) => ({
  textAlign: "center",
  padding: theme.spacing(3),
}));

interface SetupErrorStageProps {
  /** Prism's reason, from the setup status. */
  error?: string;
  /** Why the last Try again couldn't be sent, if it couldn't. */
  requestError?: string;
  onTryAgain: () => void;
  trying: boolean;
}

/**
 * Setup's `error` state (#1382). It used to show the progress screen with a
 * spinner and no button, so only a `setup/start` sent by hand got out. Try
 * again sends `setup/start`: Prism checks the database again, and finishes
 * a setup that didn't (it asks for the admin again only after a restart).
 */
const SetupErrorStage: React.FC<SetupErrorStageProps> = ({
  error,
  requestError,
  onTryAgain,
  trying,
}) => (
  <StageBox>
    <Typography variant="h5" gutterBottom>
      ⚠️ Setup stopped
    </Typography>

    <Alert severity="error" sx={{ my: 2, textAlign: "left" }}>
      {error || "Setup hit an error."}
    </Alert>

    {requestError && (
      <Alert severity="warning" sx={{ mb: 2, textAlign: "left" }}>
        {requestError}
      </Alert>
    )}

    <Button
      variant="contained"
      size="large"
      onClick={onTryAgain}
      disabled={trying}
    >
      {trying ? "Starting..." : "Try again"}
    </Button>
  </StageBox>
);

export default SetupErrorStage;
