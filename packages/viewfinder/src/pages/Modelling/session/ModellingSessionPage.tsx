import { useEffect } from "react";
import { portalWs } from "../../../socket";
import { useSearchParams } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  CircularProgress,
  Grid,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { useModellingSession } from "../../../hooks/useModellingSession";
import { StepView } from "./StepView";
import { PendingCommitReview } from "./PendingCommitReview";
import { StackBreadcrumb } from "./StackBreadcrumb";
import { PreviewPanel } from "./PreviewPanel";

/**
 * Modelling sessions (#1157): define a new concept step by step, defining
 * what it needs along the way, with an agent's suggestions on request.
 *
 * The session lives on the server, so it survives a reload: its id is in
 * the address (`?id=`), and your open sessions are listed to resume
 * (#1160). The procedures come from the server (#1161).
 */
export function ModellingSessionPage() {
  const session = useModellingSession();
  const [params, setParams] = useSearchParams();
  const openId = params.get("id");
  const { viewModel } = session;

  // Already connected (navigating here): load now. After a reload the socket
  // isn't authenticated yet, and the handler below loads once it is.
  useEffect(() => {
    if (portalWs.isConnected() && portalWs.getAuthenticationStatus()) {
      session.loadProcedures();
      session.loadSessions();
    }
  }, []);

  // Once authenticated, and again after any reconnect: catch up.
  useEffect(() => {
    const onAuthenticated = () => {
      session.loadProcedures();
      session.loadSessions();
      const shown = session.viewModel?.sessionId;
      if (shown) session.resume(shown);
    };
    portalWs.on("system:clientRegistered", onAuthenticated);
    return () => portalWs.off("system:clientRegistered", onAuthenticated);
  }, [session.viewModel?.sessionId]);

  // Reopen the session named in the address.
  useEffect(() => {
    if (openId && openId !== viewModel?.sessionId) session.resume(openId);
  }, [openId]);

  // A written session is gone: its id leaves the address.
  useEffect(() => {
    if (session.committed && openId) setParams({}, { replace: true });
  }, [session.committed]);

  // Keep the address on the session shown.
  useEffect(() => {
    const id = viewModel?.sessionId;
    if (id && id !== openId) setParams({ id }, { replace: true });
  }, [viewModel?.sessionId]);

  const backToPicker = () => {
    session.leave();
    setParams({}, { replace: true });
    session.loadSessions();
  };

  const error = session.error && (
    <Alert
      severity="error"
      onClose={session.clearError}
      sx={{ whiteSpace: "pre-line" }}
    >
      {session.error}
    </Alert>
  );

  if (session.committed) {
    return (
      <Box sx={{ p: 3, maxWidth: 800, mx: "auto", textAlign: "center" }}>
        <CheckCircleIcon color="success" sx={{ fontSize: 64, mb: 2 }} />
        <Typography variant="h5" gutterBottom>
          Written
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {session.committed.factCount} facts are in the graph. Look the new
          kind up to load it into the graph view.
        </Typography>
        <Button variant="contained" onClick={backToPicker}>
          Define something else
        </Button>
      </Box>
    );
  }

  if (!viewModel) {
    const rootable = session.procedures.filter((p) => p.rootable);
    return (
      <Box sx={{ p: 3, maxWidth: 900, mx: "auto" }}>
        <Typography variant="h4" gutterBottom>
          Define something new
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          A session walks you through defining one new kind, and anything it
          needs that doesn't exist yet. Nothing is written until you review it.
        </Typography>
        {error}
        {session.sessions.length > 0 && (
          <Box sx={{ mb: 3 }}>
            <Typography variant="h6">Your open sessions</Typography>
            <List dense>
              {session.sessions.map((s) => (
                <ListItem
                  key={s.sessionId}
                  disablePadding
                  secondaryAction={
                    <Tooltip title="Discard this session">
                      <IconButton
                        edge="end"
                        onClick={() => session.abort(s.sessionId)}
                      >
                        <DeleteOutlineIcon />
                      </IconButton>
                    </Tooltip>
                  }
                >
                  <ListItemButton
                    onClick={() => setParams({ id: s.sessionId })}
                  >
                    <ListItemText
                      primary={`${s.subjectName || "Unnamed"} — ${
                        s.procedureLabel
                      }`}
                      secondary={`${
                        s.status === "pending-commit"
                          ? "Ready to write"
                          : s.currentStepLabel
                      } · ${new Date(s.updatedAt).toLocaleString()}`}
                    />
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          </Box>
        )}
        {session.isLoading && !rootable.length ? (
          <CircularProgress />
        ) : (
          <Grid container spacing={2}>
            {rootable.map((procedure) => (
              <Grid item xs={12} sm={6} key={procedure.id}>
                <Card variant="outlined" sx={{ height: "100%" }}>
                  <CardActionArea
                    sx={{ height: "100%" }}
                    disabled={session.isLoading}
                    onClick={() => session.initSession(procedure.id)}
                  >
                    <CardContent>
                      <Typography variant="h6">{procedure.label}</Typography>
                      <Typography variant="body2" color="text.secondary">
                        {procedure.description}
                      </Typography>
                    </CardContent>
                  </CardActionArea>
                </Card>
              </Grid>
            ))}
          </Grid>
        )}
      </Box>
    );
  }

  return (
    <Box sx={{ p: 3, maxWidth: 1400, mx: "auto" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 1 }}>
        <Typography variant="h5" sx={{ flex: 1 }}>
          {viewModel.stack[0].subjectName || "New"}{" "}
          <Typography component="span" color="text.secondary">
            {viewModel.stack[0].label}
          </Typography>
        </Typography>
        <Button onClick={backToPicker}>Leave for later</Button>
        <Button
          color="error"
          onClick={() => session.abort().then(backToPicker)}
        >
          Discard
        </Button>
      </Box>
      <StackBreadcrumb stack={viewModel.stack} />
      {error}
      {viewModel.status === "pending-commit" ? (
        <PendingCommitReview viewModel={viewModel} session={session} />
      ) : (
        <Grid container spacing={2}>
          <Grid item xs={12} md={7}>
            <StepView viewModel={viewModel} session={session} />
          </Grid>
          <Grid item xs={12} md={5}>
            <Stack spacing={2}>
              <PreviewPanel preview={viewModel.preview} />
            </Stack>
          </Grid>
        </Grid>
      )}
    </Box>
  );
}
