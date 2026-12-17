import React, { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
  CircularProgress,
} from "@mui/material";
import type {
  MethodAuthorPreview,
  MethodDefinitionRecord,
} from "@relica/websocket-contracts";
import { useDeleteMethod, usePreviewRemoveMethod } from "./hooks";
import { outcomeNote } from "./authoring";

export interface DeleteMethodDialogProps {
  method: MethodDefinitionRecord | null;
  onClose: () => void;
  onDeleted: () => void;
}

/**
 * Deleting a method checks first (#1327): a method another one still calls
 * can't go while it is the last of its name. Delete is offered only once the
 * check passes, and sends its key.
 */
export const DeleteMethodDialog: React.FC<DeleteMethodDialogProps> = ({
  method,
  onClose,
  onDeleted,
}) => {
  const previewMutation = usePreviewRemoveMethod();
  const deleteMutation = useDeleteMethod();
  const [preview, setPreview] = useState<MethodAuthorPreview | null>(null);
  const [problem, setProblem] = useState<{
    severity: "error" | "warning";
    text: string;
    reasons: string[];
  } | null>(null);

  useEffect(() => {
    setPreview(null);
    setProblem(null);
    if (!method) return;
    previewMutation
      .mutateAsync(method.entityUid)
      .then(setPreview)
      .catch((err: any) =>
        setProblem({
          severity: "error",
          text: err?.response?.data?.message ?? err?.message ?? "Check failed",
          reasons: [],
        }),
      );
  }, [method?.entityUid]);

  const handleDelete = async () => {
    if (!method || !preview?.key) return;
    try {
      const result = await deleteMutation.mutateAsync({
        uid: method.entityUid,
        key: preview.key,
      });
      const note = outcomeNote(result);
      if (note.severity === "success") {
        onDeleted();
      } else {
        setPreview(null);
        setProblem({
          severity: note.severity,
          text: note.text,
          reasons: note.reasons,
        });
      }
    } catch (err: any) {
      setProblem({
        severity: "error",
        text: err?.response?.data?.message ?? err?.message ?? "Delete failed",
        reasons: [],
      });
    }
  };

  const busy = previewMutation.isPending || deleteMutation.isPending;
  const reasons = problem?.reasons ?? preview?.reasons ?? [];

  return (
    <Dialog open={!!method} onClose={onClose}>
      <DialogTitle>Delete Method</DialogTitle>
      <DialogContent>
        <DialogContentText>
          Are you sure you want to delete the method{" "}
          <strong>{method?.name}</strong> (wired to {method?.kindName})? This
          cannot be undone.
        </DialogContentText>
        {previewMutation.isPending && (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 2 }}>
            <CircularProgress size={14} /> Checking…
          </Box>
        )}
        {(problem || (preview && preview.reasons.length > 0)) && (
          <Alert
            severity={problem?.severity ?? "error"}
            sx={{ mt: 2, fontSize: "0.8rem" }}
          >
            {problem?.text ?? "It can't be deleted:"}
            {reasons.length > 0 && (
              <Box component="ul" sx={{ m: 0, pl: 2 }}>
                {reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </Box>
            )}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ textTransform: "none" }}>
          Cancel
        </Button>
        <Button
          onClick={handleDelete}
          color="error"
          variant="contained"
          disabled={busy || !preview?.key}
          startIcon={
            deleteMutation.isPending ? (
              <CircularProgress size={14} />
            ) : undefined
          }
          sx={{ textTransform: "none" }}
        >
          Delete
        </Button>
      </DialogActions>
    </Dialog>
  );
};
