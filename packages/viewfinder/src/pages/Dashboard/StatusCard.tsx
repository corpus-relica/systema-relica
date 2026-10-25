import React from "react";
import Box from "@mui/material/Box";
import LinearProgress from "@mui/material/LinearProgress";
import Typography from "@mui/material/Typography";
import {
  FONT_MONO,
  STATUS_ERROR,
  STATUS_SUCCESS,
  STATUS_WARNING,
} from "../../tokens";
import { ago, type CardStatus, type CheckCard } from "./format";

export const STATUS_COLOR: Record<CardStatus, string> = {
  ok: STATUS_SUCCESS,
  warn: STATUS_WARNING,
  fail: STATUS_ERROR,
  unavailable: "#8b8fa3",
};

const STATUS_WORD: Record<CardStatus, string> = {
  ok: "ok",
  warn: "check",
  fail: "broken",
  unavailable: "unknown",
};

/** One invariant: its colour, the number to read first, what it means. */
const StatusCard: React.FC<{
  card: CheckCard;
  now: Date;
  action?: React.ReactNode;
}> = ({ card, now, action }) => (
  <Box
    data-testid={`check-${card.title}`}
    data-status={card.status}
    sx={{
      border: 1,
      borderColor: "divider",
      borderRadius: 1,
      px: 2,
      py: 1.5,
      display: "flex",
      flexDirection: "column",
      gap: 0.5,
      minHeight: 120,
    }}
  >
    <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
      <Typography
        variant="overline"
        sx={{ lineHeight: 1.4, color: "text.secondary", flex: 1 }}
      >
        {card.title}
      </Typography>
      <Box
        component="span"
        aria-hidden
        sx={{
          width: 7,
          height: 7,
          borderRadius: "50%",
          bgcolor: STATUS_COLOR[card.status],
          alignSelf: "center",
        }}
      />
      <Typography
        variant="caption"
        sx={{ color: STATUS_COLOR[card.status], fontWeight: 600 }}
      >
        {STATUS_WORD[card.status]}
      </Typography>
    </Box>
    <Typography
      sx={{
        fontFamily: FONT_MONO,
        fontSize: 26,
        fontWeight: 500,
        lineHeight: 1.2,
      }}
    >
      {card.headline}
    </Typography>
    <Typography variant="body2" sx={{ color: "text.secondary", flex: 1 }}>
      {card.detail}
    </Typography>
    {card.progress !== undefined && (
      <LinearProgress
        variant="determinate"
        value={card.progress}
        aria-label={`${card.title}: ${card.progress}%`}
        sx={{ borderRadius: 1 }}
      />
    )}
    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
      <Typography variant="caption" sx={{ color: "text.disabled", flex: 1 }}>
        {card.computedAt ? `checked ${ago(card.computedAt, now)}` : "—"}
      </Typography>
      {action}
    </Box>
  </Box>
);

export default StatusCard;
