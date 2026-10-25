import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { StatsCounters } from "@relica/websocket-contracts";
import {
  FONT_MONO,
  PRIMARY_LIGHT,
  STATUS_ERROR,
  STATUS_INFO,
} from "../../tokens";
import Sparkline from "./Sparkline";
import { ago, collectionTotals, series, type WriteSeries } from "./format";

const SERIES: { kind: WriteSeries; label: string; color: string }[] = [
  { kind: "created", label: "Created", color: PRIMARY_LIGHT },
  { kind: "updated", label: "Updated", color: STATUS_INFO },
  { kind: "deleted", label: "Deleted", color: STATUS_ERROR },
];

const num = (value: number) => value.toLocaleString("en-US");

/** Committed writes over the last 24 hours, as the viewer may see them. */
const WritesPanel: React.FC<{ counters: StatsCounters; now: Date }> = ({
  counters,
  now,
}) => {
  const { hours, lastWrite } = counters;
  const totals = collectionTotals(hours);
  const current = hours[hours.length - 1];

  return (
    <Box
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        px: 2,
        py: 1.5,
        display: "flex",
        flexDirection: "column",
        gap: 1.5,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
        <Typography
          variant="overline"
          sx={{ color: "text.secondary", flex: 1 }}
        >
          Writes, last 24 hours
        </Typography>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          {lastWrite
            ? `last write ${ago(lastWrite.at, now)}` +
              (lastWrite.author ? ` by ${lastWrite.author}` : "") +
              (lastWrite.collection?.name
                ? ` in ${lastWrite.collection.name}`
                : "")
            : "no writes counted yet"}
        </Typography>
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" },
          gap: 2,
        }}
      >
        {SERIES.map(({ kind, label, color }) => {
          const values = series(hours, kind);
          const day = values.reduce((sum, value) => sum + value, 0);
          return (
            <Box key={kind} data-testid={`writes-${kind}`}>
              <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
                <Typography variant="body2" sx={{ flex: 1 }}>
                  {label}
                </Typography>
                <Typography sx={{ fontFamily: FONT_MONO, fontSize: 18 }}>
                  {num(day)}
                </Typography>
              </Box>
              <Box sx={{ color: "text.secondary" }}>
                <Sparkline
                  values={values}
                  color={color}
                  label={`${label} per hour`}
                />
              </Box>
              <Typography variant="caption" sx={{ color: "text.disabled" }}>
                {num(current?.total[kind] ?? 0)} this hour
              </Typography>
            </Box>
          );
        })}
      </Box>

      <Box component="table" sx={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <Box
            component="tr"
            sx={{ "& th": { textAlign: "right", fontWeight: 500, pb: 0.5 } }}
          >
            <Box component="th" sx={{ textAlign: "left !important" }}>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Collection
              </Typography>
            </Box>
            {SERIES.map(({ kind, label }) => (
              <th key={kind}>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {label}
                </Typography>
              </th>
            ))}
          </Box>
        </thead>
        <Box
          component="tbody"
          sx={{
            "& td": {
              fontFamily: FONT_MONO,
              fontSize: 13,
              textAlign: "right",
              py: 0.25,
            },
            "& td:first-of-type": { fontFamily: "inherit", textAlign: "left" },
          }}
        >
          {totals.rows.map((row) => (
            <tr key={String(row.uid)}>
              <td>
                {row.uid === null
                  ? "No collection (global)"
                  : row.name ?? `Collection ${row.uid}`}
              </td>
              <td>{num(row.created)}</td>
              <td>{num(row.updated)}</td>
              <td>{num(row.deleted)}</td>
            </tr>
          ))}
          <Box component="tr" sx={{ color: "text.secondary" }}>
            <td>{"Collections you can't see"}</td>
            <td>{num(totals.other.created)}</td>
            <td>{num(totals.other.updated)}</td>
            <td>{num(totals.other.deleted)}</td>
          </Box>
        </Box>
      </Box>

      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        {num(totals.renamed)} renames · {num(totals.resynced)} facts announced
        after direct SQL · counts the writes Archivist announces
      </Typography>
    </Box>
  );
};

export default WritesPanel;
