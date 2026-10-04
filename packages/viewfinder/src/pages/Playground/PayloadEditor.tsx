import React from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Typography,
} from "@mui/material";
import SendIcon from "@mui/icons-material/Send";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import type { ActionDef } from "./actionCatalog";

interface Props {
  action: ActionDef | null;
  payload: string;
  onPayloadChange: (value: string) => void;
  onSend: () => void;
  onReset: () => void;
  isLoading: boolean;
  userId: string;
  clientId: string | null;
}

const PayloadEditor: React.FC<Props> = ({
  action,
  payload,
  onPayloadChange,
  onSend,
  onReset,
  isLoading,
  userId,
  clientId,
}) => {
  if (!action) {
    return (
      <Box
        sx={{
          p: 3,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          color: "text.disabled",
        }}
      >
        <Typography variant="body2">
          Select an action from the sidebar
        </Typography>
      </Box>
    );
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      onSend();
    }
  };

  let isValidJson = true;
  try {
    JSON.parse(payload);
  } catch {
    isValidJson = false;
  }

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
      }}
    >
      {/* Header */}
      <Box sx={{ px: 2, py: 1, borderBottom: 1, borderColor: "divider" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
          <Typography
            variant="subtitle2"
            fontWeight={700}
            sx={{ fontFamily: "monospace" }}
          >
            {action.topic}
          </Typography>
          <Chip
            label={action.service}
            size="small"
            variant="outlined"
            sx={{ fontSize: 10, height: 20 }}
          />
          {action.dangerous && (
            <Chip
              label="DESTRUCTIVE"
              size="small"
              color="warning"
              sx={{ fontSize: 10, height: 20 }}
            />
          )}
        </Box>
        <Typography variant="caption" color="text.secondary">
          {action.description}
        </Typography>
      </Box>

      {action.dangerous && (
        <Alert severity="warning" sx={{ borderRadius: 0, py: 0 }}>
          This action is destructive and cannot be undone.
        </Alert>
      )}

      {/* Auto-injected fields */}
      <Box
        sx={{
          px: 2,
          py: 0.5,
          bgcolor: "action.hover",
          display: "flex",
          gap: 2,
          flexWrap: "wrap",
        }}
      >
        <Typography variant="caption" color="text.secondary">
          Auto-injected: userId={userId || "?"}, clientId=
          {clientId?.slice(0, 8) || "?"}...
        </Typography>
      </Box>

      {/* JSON Editor */}
      <Box sx={{ flex: 1, overflow: "hidden", position: "relative" }}>
        <textarea
          value={payload}
          onChange={(e) => onPayloadChange(e.target.value)}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          style={{
            width: "100%",
            height: "100%",
            resize: "none",
            border: "none",
            outline: "none",
            padding: "12px 16px",
            fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
            fontSize: 13,
            lineHeight: 1.5,
            backgroundColor: "transparent",
            color: "inherit",
            boxSizing: "border-box",
          }}
        />
      </Box>

      {/* Actions bar */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          px: 2,
          py: 1,
          borderTop: 1,
          borderColor: "divider",
        }}
      >
        <Button
          variant="contained"
          size="small"
          startIcon={
            isLoading ? (
              <CircularProgress size={14} color="inherit" />
            ) : (
              <SendIcon />
            )
          }
          onClick={onSend}
          disabled={isLoading || !isValidJson}
          color={action.dangerous ? "warning" : "primary"}
        >
          {isLoading ? "Sending..." : "Send"}
        </Button>
        <Button
          variant="outlined"
          size="small"
          startIcon={<RestartAltIcon />}
          onClick={onReset}
          disabled={isLoading}
        >
          Reset
        </Button>
        {!isValidJson && (
          <Typography variant="caption" color="error" sx={{ ml: 1 }}>
            Invalid JSON
          </Typography>
        )}
        <Typography variant="caption" color="text.disabled" sx={{ ml: "auto" }}>
          Ctrl+Enter to send
        </Typography>
      </Box>
    </Box>
  );
};

export default PayloadEditor;
