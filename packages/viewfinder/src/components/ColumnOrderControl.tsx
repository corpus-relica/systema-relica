import React from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import { ENTITY_COLORS } from "../tokens";

const LABELS: Record<keyof typeof ENTITY_COLORS, string> = {
  "physical-object": "Physical object",
  aspect: "Aspect",
  information: "Information",
  role: "Role",
  relation: "Relation",
  state: "State",
  occurrence: "Occurrence",
  anything: "Anything",
};

interface Props {
  /** Bottom to top, as the layout takes it. */
  order: readonly string[];
  onMove: (category: string, by: 1 | -1) => void;
  sx?: object;
}

/** The quintessential column's planes, listed top to bottom (#1399 trial). */
const ColumnOrderControl: React.FC<Props> = ({ order, onMove, sx }) => {
  const topFirst = [...order].reverse();
  return (
    <Paper sx={{ p: 0.5, ...sx }} aria-label="Column plane order">
      {topFirst.map((category, i) => (
        <Stack key={category} direction="row" alignItems="center" spacing={0.5}>
          <Box
            sx={{
              width: 10,
              height: 10,
              borderRadius: "50%",
              bgcolor:
                ENTITY_COLORS[category as keyof typeof ENTITY_COLORS] ??
                "grey.500",
              flexShrink: 0,
            }}
          />
          <Typography fontSize="0.75rem" sx={{ flexGrow: 1, minWidth: 96 }}>
            {LABELS[category as keyof typeof LABELS] ?? category}
          </Typography>
          <IconButton
            size="small"
            aria-label={`Move ${category} up`}
            disabled={i === 0}
            onClick={() => onMove(category, 1)}
          >
            <ArrowUpwardIcon fontSize="inherit" />
          </IconButton>
          <IconButton
            size="small"
            aria-label={`Move ${category} down`}
            disabled={i === topFirst.length - 1}
            onClick={() => onMove(category, -1)}
          >
            <ArrowDownwardIcon fontSize="inherit" />
          </IconButton>
        </Stack>
      ))}
    </Paper>
  );
};

export default ColumnOrderControl;
