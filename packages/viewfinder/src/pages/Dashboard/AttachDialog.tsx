import React, { useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { CutOffBreak, AttachResult } from "@relica/websocket-contracts";
import type { EntityRef } from "@relica/types";
import { fullDefinition } from "../Modelling/payloads/definitions";
import { cutOffCounts } from "./format";
import { useAttach, useAttachPreview } from "./useDashboardStats";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Confirming an attach (#1397): what will be written and what it fixes, from
 * Archivist's preview, with an optional "that …" definition for a thing
 * nobody defined. Archivist checks everything again when it writes.
 */
const AttachDialog: React.FC<{
  cutOff: CutOffBreak;
  target: EntityRef;
  onPickAgain: () => void;
  onClose: (result?: AttachResult) => void;
}> = ({ cutOff, target, onPickAgain, onClose }) => {
  const [clause, setClause] = useState("");
  const preview = useAttachPreview(cutOff.uid, Number(target.uid));
  const attach = useAttach();
  const refused =
    attach.data?.outcome === "refused" ? attach.data.reasons : null;
  const reasons = refused ?? preview.data?.reasons ?? [];
  const name = cutOff.name ?? `thing ${cutOff.uid}`;
  const full = fullDefinition(target.name, clause);

  const confirm = () =>
    attach.mutate(
      {
        breakUid: cutOff.uid,
        targetUid: Number(target.uid),
        definition: clause.trim() || undefined,
      },
      {
        onSuccess: (result) => {
          if (result.outcome === "attached") onClose(result);
        },
      },
    );

  return (
    <Dialog open onClose={() => onClose()} maxWidth="sm" fullWidth>
      <DialogTitle>{`Put “${name}” under “${target.name}”`}</DialogTitle>
      <DialogContent
        sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}
      >
        <Typography variant="body2">
          {`This writes “${name} is a specialization of ${target.name}”`}
          {preview.data?.fact.collection_name
            ? ` in ${preview.data.fact.collection_name}.`
            : preview.data
              ? " as a global fact."
              : "."}
        </Typography>
        <TextField
          label="Definition (optional)"
          placeholder="that …"
          size="small"
          value={clause}
          onChange={(event) => setClause(event.target.value)}
          helperText={
            full ? `Full definition: ${full}` : "Left empty, it has none."
          }
        />
        {preview.isLoading && <CircularProgress size={18} />}
        {preview.error && (
          <Alert severity="error">
            {`Couldn't check it: ${errorText(preview.error)}`}
          </Alert>
        )}
        {preview.data && reasons.length === 0 && (
          <Typography variant="body2">
            {`It will reach “anything” as ${
              /^[aeiou]/i.test(preview.data.category) ? "an" : "a"
            } ${preview.data.category}, with ${cutOffCounts(
              preview.data.fixes,
              preview.data.hiddenFixes,
            )}.`}
          </Typography>
        )}
        {reasons.length > 0 && (
          <Alert severity="warning">
            {reasons.map((reason) => (
              <div key={reason}>{reason}</div>
            ))}
          </Alert>
        )}
        {attach.error && (
          <Alert severity="error">
            {`It wasn't written: ${errorText(attach.error)}`}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onPickAgain}>Pick another kind</Button>
        <Button onClick={() => onClose()}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!preview.data || reasons.length > 0 || attach.isPending}
          onClick={confirm}
        >
          {attach.isPending ? "Writing…" : "Attach"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default AttachDialog;
