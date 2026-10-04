import React from "react";
import {
  Box,
  Chip,
  List,
  ListItemButton,
  ListItemText,
  Typography,
} from "@mui/material";
import type { ActionDef } from "./actionCatalog";
import type { ActionResponse } from "./usePlaygroundSocket";

export interface HistoryEntry {
  id: string;
  timestamp: Date;
  action: ActionDef;
  payload: Record<string, unknown>;
  response: ActionResponse;
}

interface Props {
  entries: HistoryEntry[];
  onReplay: (entry: HistoryEntry) => void;
}

const formatTime = (d: Date) =>
  d.toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const RequestHistory: React.FC<Props> = ({ entries, onReplay }) => {
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
      }}
    >
      <Box sx={{ px: 2, py: 0.5, borderBottom: 1, borderColor: "divider" }}>
        <Typography variant="subtitle2" fontWeight={700}>
          History
        </Typography>
      </Box>

      <List dense disablePadding sx={{ flex: 1, overflowY: "auto" }}>
        {entries.length === 0 && (
          <Box sx={{ p: 2, textAlign: "center" }}>
            <Typography variant="caption" color="text.disabled">
              No requests yet
            </Typography>
          </Box>
        )}

        {entries.map((entry) => (
          <ListItemButton
            key={entry.id}
            onClick={() => onReplay(entry)}
            sx={{ py: 0.25, px: 2 }}
          >
            <ListItemText
              primary={
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <Typography
                    variant="caption"
                    fontFamily="monospace"
                    fontSize={11}
                    noWrap
                    sx={{ flex: 1 }}
                  >
                    {entry.action.topic}
                  </Typography>
                  <Chip
                    label={
                      entry.response.success
                        ? `${entry.response.durationMs}ms`
                        : "ERR"
                    }
                    size="small"
                    color={entry.response.success ? "default" : "error"}
                    sx={{ fontSize: 9, height: 16 }}
                  />
                </Box>
              }
              secondary={
                <Typography
                  variant="caption"
                  color="text.disabled"
                  fontSize={10}
                >
                  {formatTime(entry.timestamp)}
                </Typography>
              }
            />
          </ListItemButton>
        ))}
      </List>
    </Box>
  );
};

export default RequestHistory;
