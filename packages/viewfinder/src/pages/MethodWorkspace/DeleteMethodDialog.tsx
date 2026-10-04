import React from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
  CircularProgress,
} from "@mui/material";
import type { MethodDefinitionRecord } from "@relica/websocket-contracts";
import { useDeleteMethod } from "./hooks";

export interface DeleteMethodDialogProps {
  method: MethodDefinitionRecord | null;
  onClose: () => void;
  onDeleted: () => void;
}

export const DeleteMethodDialog: React.FC<DeleteMethodDialogProps> = ({
  method,
  onClose,
  onDeleted,
}) => {
  const deleteMutation = useDeleteMethod();

  const handleDelete = async () => {
    if (!method) return;
    try {
      await deleteMutation.mutateAsync(method.entityUid);
      onDeleted();
    } catch {
      // error state handled by mutation
    }
  };

  return (
    <Dialog open={!!method} onClose={onClose}>
      <DialogTitle>Delete Method</DialogTitle>
      <DialogContent>
        <DialogContentText>
          Are you sure you want to delete the method{" "}
          <strong>{method?.name}</strong> (wired to {method?.kindName})? This
          cannot be undone.
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ textTransform: "none" }}>
          Cancel
        </Button>
        <Button
          onClick={handleDelete}
          color="error"
          variant="contained"
          disabled={deleteMutation.isPending}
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
