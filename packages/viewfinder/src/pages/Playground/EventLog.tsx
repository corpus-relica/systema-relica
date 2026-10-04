import React, { useEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  Collapse,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Typography,
} from "@mui/material";
import DeleteSweepIcon from "@mui/icons-material/DeleteSweep";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import type { EventLogEntry } from "./usePlaygroundSocket";

interface Props {
  entries: EventLogEntry[];
  onClear: () => void;
}

const EventLog: React.FC<Props> = ({ entries, onClear }) => {
  const listRef = useRef<HTMLUListElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [entries.length, autoScroll]);

  const handleScroll = () => {
    if (!listRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = listRef.current;
    setAutoScroll(scrollHeight - scrollTop - clientHeight < 40);
  };

  const formatTime = (d: Date) =>
    d.toLocaleTimeString("en-US", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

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
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          px: 2,
          py: 0.5,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Typography variant="subtitle2" fontWeight={700} sx={{ flex: 1 }}>
          Event Log
        </Typography>
        <Typography variant="caption" color="text.disabled" sx={{ mr: 1 }}>
          {entries.length} events
        </Typography>
        <Button
          size="small"
          startIcon={<DeleteSweepIcon />}
          onClick={onClear}
          disabled={entries.length === 0}
          sx={{ fontSize: 11, textTransform: "none" }}
        >
          Clear
        </Button>
      </Box>

      {/* Event list */}
      <List
        ref={listRef}
        dense
        disablePadding
        onScroll={handleScroll}
        sx={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}
      >
        {entries.length === 0 && (
          <Box sx={{ p: 2, textAlign: "center" }}>
            <Typography variant="caption" color="text.disabled">
              Server events will appear here
            </Typography>
          </Box>
        )}

        {entries.map((entry) => {
          const isExpanded = expandedId === entry.id;

          return (
            <React.Fragment key={entry.id}>
              <ListItemButton
                onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                sx={{ py: 0, px: 2, minHeight: 28 }}
              >
                <Typography
                  variant="caption"
                  sx={{
                    fontFamily: "monospace",
                    fontSize: 11,
                    color: "text.disabled",
                    mr: 1,
                    flexShrink: 0,
                  }}
                >
                  {formatTime(entry.timestamp)}
                </Typography>
                <ListItemText
                  primary={
                    <Typography
                      variant="caption"
                      sx={{
                        fontFamily: "monospace",
                        fontSize: 11,
                        fontWeight: 600,
                        color: "primary.main",
                      }}
                      noWrap
                    >
                      {entry.event}
                    </Typography>
                  }
                />
                <IconButton size="small" sx={{ p: 0 }}>
                  <ExpandMoreIcon
                    sx={{
                      fontSize: 16,
                      transition: "transform 0.2s",
                      transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
                    }}
                  />
                </IconButton>
              </ListItemButton>

              <Collapse in={isExpanded} timeout="auto" unmountOnExit>
                <Box sx={{ px: 2, pb: 1, bgcolor: "action.hover" }}>
                  <pre
                    style={{
                      margin: 0,
                      fontFamily:
                        "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
                      fontSize: 11,
                      lineHeight: 1.4,
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                    }}
                  >
                    {JSON.stringify(entry.payload, null, 2)}
                  </pre>
                </Box>
              </Collapse>
            </React.Fragment>
          );
        })}
      </List>
    </Box>
  );
};

export default EventLog;
