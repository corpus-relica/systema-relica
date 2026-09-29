import React from "react";
import { Alert } from "@mui/material";
import type { PreviewFactCheck } from "@relica/websocket-contracts";
import { factCheckNote } from "../../../hooks/modellingPreview";

/**
 * Archivist's verdict on the preview, in one line (#1105): its rejections,
 * its own failure, or that it couldn't check. Nothing when it accepted.
 */
export default function PreviewCheckNote({
  factCheck,
}: {
  factCheck?: PreviewFactCheck;
}) {
  const note = factCheckNote(factCheck);
  if (!note) return null;
  return (
    <Alert severity={note.severity} sx={{ whiteSpace: "pre-line" }}>
      {note.text}
    </Alert>
  );
}
