import { useState } from "react";
import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import type { SessionPreview } from "@relica/types";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import { PREVIEW_INDEX, rejectionsOf } from "../../../hooks/modellingPreview";
import { previewCsv } from "./sessionValues";

/** Put text on the clipboard; a hidden text area where the API is refused. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

/**
 * What a commit would write now (#1162): the facts from the forms' writers,
 * Clarity2's checks and Archivist's verdict, as on the Modelling forms.
 * "Copy as CSV" puts every fact and column on the clipboard, e.g. to hand
 * the whole preview to a reviewer.
 */
export function PreviewPanel({
  preview,
  height = 300,
}: {
  preview?: SessionPreview;
  height?: number;
}) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  if (!preview) return null;
  const copy = async () => {
    setCopied((await copyText(previewCsv(preview))) ? "yes" : "failed");
    window.setTimeout(() => setCopied(null), 2000);
  };
  const rows = preview.facts.map((fact, i) => ({
    ...fact,
    [PREVIEW_INDEX]: i,
  }));
  return (
    <Stack spacing={1}>
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
        <Typography variant="subtitle1">What it will write</Typography>
        <Typography variant="caption" color="text.secondary">
          {preview.facts.length} facts
        </Typography>
        <Box sx={{ flex: 1 }} />
        {preview.facts.length > 0 && (
          <Button
            size="small"
            startIcon={<ContentCopyIcon fontSize="small" />}
            onClick={copy}
          >
            {copied === "yes"
              ? "Copied"
              : copied === "failed"
                ? "Couldn't copy"
                : "Copy as CSV"}
          </Button>
        )}
      </Box>
      {preview.stale && (
        <Alert severity="info">
          Changed since this preview; it updates when you go to the next step.
        </Alert>
      )}
      <PreviewCheckNote
        factCheck={preview.factCheck as any}
        validation={{
          valid: preview.errors.length === 0,
          errors: preview.errors,
          warnings: preview.warnings,
        }}
      />
      {rows.length > 0 && (
        <Table
          rows={rows}
          height={height}
          rejections={rejectionsOf(preview.factCheck as any)}
        />
      )}
    </Stack>
  );
}
