import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SaveIcon from "@mui/icons-material/Save";
import { EntityActions } from "@relica/websocket-contracts";
import type { StepViewModel, Uid } from "@relica/types";
import { portalWs } from "../../../socket";
import {
  initialCollection,
  writableCollectionsOf,
} from "../writableCollections";
import { PreviewPanel } from "./PreviewPanel";
import { SessionDrafts } from "./SessionDrafts";
import type { ModellingSession } from "../../../hooks/useModellingSession";

/**
 * The last look before writing (#1163): every fact the session will write,
 * with Clarity2's checks and Archivist's verdict, and the collection to
 * write to (only those you may write to, #1102). Commit sends the key of
 * this preview: if the session changed since, it is refused. A rejection
 * shows Archivist's reasons and keeps the session.
 */
export function PendingCommitReview({
  viewModel,
  session,
}: {
  viewModel: StepViewModel;
  session: ModellingSession;
}) {
  const { data: collectionItems } = useQuery({
    queryKey: ["collections"],
    queryFn: () => portalWs.sendRequest(EntityActions.COLLECTIONS_GET, {}),
  });
  const writable = writableCollectionsOf(collectionItems);
  const [collectionUid, setCollectionUid] = useState<Uid | null>(null);
  useEffect(() => {
    if (collectionUid) return;
    const initial = initialCollection(writable);
    if (initial) setCollectionUid(initial.uid);
  }, [collectionItems]);

  const preview = viewModel.preview;
  const errors = preview?.errors ?? [];
  const rejected =
    preview?.factCheck?.status === "checked" &&
    preview.factCheck.valid === false;
  const blocked =
    !preview || errors.length > 0 || rejected || preview.facts.length === 0;
  const reason = !preview
    ? "There is no preview yet."
    : errors.length
      ? "Fix what the checks list first."
      : rejected
        ? "Archivist would reject these facts."
        : preview.facts.length === 0
          ? "There is nothing to write."
          : null;

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={2}>
        <Typography variant="h6">Review and write</Typography>
        <Typography variant="body2" color="text.secondary">
          Everything this session defines, as it will be written. Nothing is in
          the graph until you write it.
        </Typography>
        <PreviewPanel preview={preview} height={400} />
        <SessionDrafts
          viewModel={viewModel}
          disabled={session.isLoading}
          onEdit={(uid) => session.sendEvent({ type: "EDIT_DRAFT", uid })}
        />
        <TextField
          select
          size="small"
          label="Write to collection"
          value={collectionUid ?? ""}
          onChange={(e) => setCollectionUid(e.target.value || null)}
          sx={{ maxWidth: 360 }}
        >
          {writable.map((item) => (
            <MenuItem key={item.uid} value={item.uid}>
              {item.name}
            </MenuItem>
          ))}
        </TextField>
        {reason && <Alert severity="warning">{reason}</Alert>}
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button
            startIcon={<ArrowBackIcon />}
            disabled={session.isLoading}
            onClick={() => session.sendEvent({ type: "BACK" })}
          >
            Back
          </Button>
          <Box sx={{ flex: 1 }} />
          <Button
            variant="contained"
            color="success"
            startIcon={<SaveIcon />}
            disabled={session.isLoading || blocked || !collectionUid}
            onClick={() => collectionUid && session.commit(collectionUid)}
          >
            Write to the graph
          </Button>
        </Box>
      </Stack>
    </Paper>
  );
}
