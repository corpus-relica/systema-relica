import React from "react";
import { Alert, Stack } from "@mui/material";
import type {
  ModelValidationSummary,
  PreviewFactCheck,
} from "@relica/websocket-contracts";
import {
  factCheckNote,
  validationNote,
  validationWarningNote,
} from "../../../hooks/modellingPreview";

/**
 * The verdicts on the preview: what Clarity2 says to fix in the model
 * (#1110, forms with a shared payload) and what it only suggests (#1113),
 * then Archivist's rejections, its own failure, or that it couldn't check
 * (#1105). Nothing when both accept and nothing is suggested.
 */
export default function PreviewCheckNote({
  factCheck,
  validation,
}: {
  factCheck?: PreviewFactCheck;
  validation?: ModelValidationSummary;
}) {
  const notes = [
    validationNote(validation),
    validationWarningNote(validation),
    factCheckNote(factCheck),
  ].flatMap((note) => (note ? [note] : []));
  if (!notes.length) return null;
  return (
    <Stack spacing={1}>
      {notes.map((note) => (
        <Alert
          key={note.text}
          severity={note.severity}
          sx={{ whiteSpace: "pre-line" }}
        >
          {note.text}
        </Alert>
      ))}
    </Stack>
  );
}
