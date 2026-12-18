import React, { useState, useEffect } from "react";
import {
  Box,
  Container,
  Typography,
  Button,
  Paper,
  Alert,
  Fade,
  styled,
} from "@mui/material";
import {
  getSetupStatus,
  startSetup,
  createAdminUser,
  getGuestToken,
  AdminUserData,
} from "../../PortalClient";
import { portalSocket, initializeWebSocket } from "../../socket";
import {
  SetupStatus,
  SetupStatusBroadcastEvent,
} from "@relica/websocket-contracts";
import { PrismEvents } from "@relica/websocket-contracts";
import { SETUP_STATES } from "@relica/constants";
import { withRetry, SetupError } from "../../utils/ErrorHandler";
import { setupStatusFailureOf } from "../../api/setupStatus";
import ProgressStage from "./ProgressStage";
import SetupErrorStage from "./SetupErrorStage";
import UserSetupForm from "./UserSetupForm";
import DebugPanel from "../../components/DebugPanel";

const WizardContainer = styled(Container)(({ theme }) => ({
  minHeight: "100vh",
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  padding: theme.spacing(3),
  backgroundColor: theme.palette.background.default,
}));

const WelcomePaper = styled(Paper)(({ theme }) => ({
  padding: theme.spacing(4),
  textAlign: "center",
  marginBottom: theme.spacing(3),
  backgroundColor: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
}));

interface SetupWizardProps {
  onSetupComplete?: () => Promise<void>;
}

const SetupWizard: React.FC<SetupWizardProps> = ({ onSetupComplete }) => {
  const [setupStatus, setSetupStatus] = useState<SetupStatus>({
    status: SETUP_STATES.IDLE,
    stage: null,
    message: "Initializing...",
    progress: 0,
    timestamp: new Date().toISOString(),
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [startingSetup, setStartingSetup] = useState(false);
  const [guestTokenObtained, setGuestTokenObtained] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    checkSetupStatus();
  }, []);

  useEffect(() => {
    const handleSetupStatusUpdate = (statusData: any) => {
      setSetupStatus(statusData);

      if (statusData.error) {
        setError(statusData.error);
      } else if (error) {
        setError("");
      }
    };

    portalSocket.on(PrismEvents.SETUP_STATUS_UPDATE, handleSetupStatusUpdate);

    return () => {
      portalSocket.off(
        PrismEvents.SETUP_STATUS_UPDATE,
        handleSetupStatusUpdate,
      );
    };
  }, [error]);

  useEffect(() => {
    let intervalId: NodeJS.Timeout;

    console.log("🔧 Setup status updated:", setupStatus);
    if (
      !portalSocket.isConnected() &&
      setupStatus.status !== SETUP_STATES.IDLE &&
      setupStatus.status !== SETUP_STATES.AWAITING_USER_CREDENTIALS &&
      setupStatus.status !== SETUP_STATES.SETUP_COMPLETE
    ) {
      console.log("📡 WebSocket not connected, falling back to polling");
      intervalId = setInterval(() => {
        checkSetupStatus(false);
      }, 5000);
    }

    return () => {
      if (intervalId) {
        clearInterval(intervalId);
      }
    };
  }, [setupStatus.stage, portalSocket.isConnected()]);

  const checkSetupStatus = async (showErrors = true) => {
    try {
      const statusData = await withRetry(() => getSetupStatus(), {
        maxRetries: 3,
        baseDelay: 1000,
      });
      setSetupStatus(statusData);
      setLoading(false);
      setRetryCount(0);

      if (statusData.error) {
        setError(statusData.error);
      } else if (error) {
        setError("");
      }
    } catch (err) {
      console.error("Failed to check setup status:", err);
      setRetryCount((prev) => prev + 1);

      if (showErrors) {
        const failure = setupStatusFailureOf(err);
        setError(`${failure.title}. ${failure.message}`);
      }

      setLoading(false);
    }
  };

  const obtainGuestToken = async () => {
    if (guestTokenObtained) return;

    try {
      const { access_token } = await withRetry(() => getGuestToken(), {
        maxRetries: 2,
        baseDelay: 1000,
      });

      localStorage.setItem("access_token", access_token);

      await initializeWebSocket(access_token);

      setGuestTokenObtained(true);
    } catch (err) {
      console.error("Failed to obtain guest token:", err);
      const setupError =
        err instanceof SetupError ? err : SetupError.fromError(err);
      setError(
        `Authentication failed: ${setupError.message}. Please refresh and try again.`,
      );
    }
  };

  const handleStartSetup = async () => {
    setError("");
    setStartingSetup(true);

    try {
      await obtainGuestToken();

      const result = await withRetry(() => startSetup(), {
        maxRetries: 2,
        baseDelay: 2000,
      });

      if (result.success) {
        await checkSetupStatus(false);
      } else {
        setError(result.error || result.message || "Setup initiation failed");
      }
    } catch (err) {
      console.error("Failed to start setup:", err);
      const setupError =
        err instanceof SetupError ? err : SetupError.fromError(err);
      setError(`Setup failed to start: ${setupError.message}`);
    } finally {
      setStartingSetup(false);
    }
  };

  const handleCreateAdminUser = async (userData: AdminUserData) => {
    setError("");
    setCreatingAdmin(true);

    try {
      const result = await withRetry(() => createAdminUser(userData), {
        maxRetries: 2,
        baseDelay: 2000,
        retryCondition: (error) => {
          const status = error.response?.status;
          if (
            status >= 400 &&
            status < 500 &&
            status !== 408 &&
            status !== 429
          ) {
            return false;
          }
          return true;
        },
      });

      if (result.success) {
        await checkSetupStatus(false);
      } else {
        setError(
          result.error || result.message || "Failed to create admin user",
        );
      }
    } catch (err) {
      console.error("Failed to create admin user:", err);
      const setupError =
        err instanceof SetupError ? err : SetupError.fromError(err);
      setError(`User creation failed: ${setupError.message}`);
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleSetupComplete = async () => {
    if (onSetupComplete) {
      try {
        await onSetupComplete();
      } catch (error) {
        console.error("Setup completion callback failed:", error);
        localStorage.removeItem("access_token");
        window.location.href = "/#/login";
      }
    } else {
      localStorage.removeItem("access_token");
      window.location.href = "/#/login";
    }
  };

  if (loading) {
    return (
      <WizardContainer maxWidth="md">
        <WelcomePaper elevation={10}>
          <Typography variant="h4" gutterBottom>
            🔄 Loading Setup Status...
          </Typography>
        </WelcomePaper>
      </WizardContainer>
    );
  }

  if (setupStatus.status === SETUP_STATES.SETUP_COMPLETE) {
    return (
      <WizardContainer maxWidth="md">
        <Fade in timeout={1000}>
          <WelcomePaper elevation={10}>
            <Typography variant="h3" gutterBottom>
              🎉 Setup Complete!
            </Typography>
            <Typography variant="h6" color="textSecondary" sx={{ mb: 3 }}>
              Systema Relica has been successfully configured
            </Typography>
            <Button
              variant="contained"
              size="large"
              onClick={handleSetupComplete}
              sx={{
                py: 1.5,
                px: 4,
                fontSize: "1.1rem",
                background: "linear-gradient(45deg, #4CAF50 30%, #8BC34A 90%)",
                "&:hover": {
                  background:
                    "linear-gradient(45deg, #388E3C 30%, #689F38 90%)",
                },
              }}
            >
              🚀 Launch Application
            </Button>
          </WelcomePaper>
        </Fade>
      </WizardContainer>
    );
  }

  if (setupStatus.status === SETUP_STATES.AWAITING_USER_CREDENTIALS) {
    return (
      <WizardContainer maxWidth="md">
        <UserSetupForm
          onSubmit={handleCreateAdminUser}
          loading={creatingAdmin}
          error={error}
        />
      </WizardContainer>
    );
  }

  if (setupStatus.status === SETUP_STATES.ERROR) {
    return (
      <WizardContainer maxWidth="md">
        <Paper elevation={10}>
          <SetupErrorStage
            error={setupStatus.error}
            requestError={error && error !== setupStatus.error ? error : ""}
            onTryAgain={handleStartSetup}
            trying={startingSetup}
          />
        </Paper>
        {import.meta.env.DEV && <DebugPanel />}
      </WizardContainer>
    );
  }

  console.log("🔧 User credentials form rendered");
  console.log("🔧 Current setup state:", setupStatus, SETUP_STATES.IDLE);
  if (setupStatus.status !== SETUP_STATES.IDLE) {
    return (
      <WizardContainer maxWidth="md">
        <Paper
          elevation={10}
          sx={{
            background: "rgba(255, 255, 255, 0.95)",
            backdropFilter: "blur(10px)",
          }}
        >
          <ProgressStage
            stage={setupStatus.status}
            progress={setupStatus.progress}
            status={setupStatus.message}
            error={setupStatus.error}
          />
        </Paper>
      </WizardContainer>
    );
  }

  return (
    <WizardContainer maxWidth="md">
      <WelcomePaper elevation={10}>
        <Typography variant="h2" gutterBottom>
          🌟 Welcome to Systema Relica
        </Typography>

        <Typography variant="h5" color="textSecondary" sx={{ mb: 4 }}>
          A powerful knowledge management and semantic modeling platform
        </Typography>

        <Typography variant="body1" sx={{ mb: 4, maxWidth: 600, mx: "auto" }}>
          This setup wizard will help you configure your Systema Relica
          installation. We'll set up your database, create your admin account,
          and prepare your knowledge base for first use.
        </Typography>

        {error && (
          <Alert
            severity="error"
            sx={{ mb: 3, maxWidth: 600, mx: "auto" }}
            action={
              retryCount > 0 && (
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => {
                    setError("");
                    setRetryCount(0);
                    checkSetupStatus();
                  }}
                >
                  🔄 Retry
                </Button>
              )
            }
          >
            {error}
          </Alert>
        )}

        <Button
          variant="contained"
          size="large"
          onClick={handleStartSetup}
          sx={{
            py: 2,
            px: 4,
            fontSize: "1.2rem",
            background: "linear-gradient(45deg, #2196F3 30%, #21CBF3 90%)",
            "&:hover": {
              background: "linear-gradient(45deg, #1976D2 30%, #0097A7 90%)",
            },
          }}
        >
          🚀 Begin Setup
        </Button>

        <Box sx={{ mt: 4 }}>
          <Typography variant="body2" color="textSecondary">
            Setup takes 15–20 minutes with an OpenAI key, and 10–15 minutes
            without one
          </Typography>
        </Box>
      </WelcomePaper>

      {import.meta.env.DEV && <DebugPanel />}
    </WizardContainer>
  );
};

export default SetupWizard;
