import React from "react";
import { Box, Chip, IconButton, Tooltip, Typography } from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import type { ActionResponse } from "./usePlaygroundSocket";

interface Props {
  response: ActionResponse | null;
}

const ResponseViewer: React.FC<Props> = ({ response }) => {
  if (!response) {
    return (
      <Box
        sx={{
          p: 2,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          color: "text.disabled",
        }}
      >
        <Typography variant="body2">Response will appear here</Typography>
      </Box>
    );
  }

  const jsonString = JSON.stringify(
    response.success ? response.data : { error: response.error },
    null,
    2,
  );

  const handleCopy = () => {
    navigator.clipboard.writeText(jsonString);
  };

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
      }}
    >
      {/* Status bar */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          px: 2,
          py: 1,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Typography variant="subtitle2" fontWeight={700}>
          Response
        </Typography>
        <Chip
          label={response.success ? "Success" : "Error"}
          size="small"
          color={response.success ? "success" : "error"}
          sx={{ fontSize: 10, height: 20 }}
        />
        <Chip
          label={`${response.durationMs}ms`}
          size="small"
          variant="outlined"
          sx={{ fontSize: 10, height: 20 }}
        />
        <Box sx={{ flex: 1 }} />
        <Tooltip title="Copy to clipboard">
          <IconButton size="small" onClick={handleCopy}>
            <ContentCopyIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>

      {/* JSON body */}
      <Box sx={{ flex: 1, overflow: "auto", p: 2 }}>
        <pre
          style={{
            margin: 0,
            fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
            fontSize: 12,
            lineHeight: 1.5,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {jsonString}
        </pre>
      </Box>
    </Box>
  );
};

export default ResponseViewer;
