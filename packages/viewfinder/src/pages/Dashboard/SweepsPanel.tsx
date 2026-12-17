import React, { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Collapse from "@mui/material/Collapse";
import Typography from "@mui/material/Typography";
import type {
  StatsSweepName,
  StatsSweepResult,
} from "@relica/websocket-contracts";
import { FONT_MONO } from "../../tokens";
import { STATUS_COLOR } from "./StatusCard";
import { ago, SWEEPS } from "./format";

const num = (value: number) => value.toLocaleString("en-US");

/** Slower lists, run on a button (admins); everyone sees the last run. */
const SweepsPanel: React.FC<{
  sweeps: Partial<Record<StatsSweepName, StatsSweepResult | null>>;
  now: Date;
  isAdmin: boolean;
  running: StatsSweepName | null;
  onRun: (name: StatsSweepName) => void;
}> = ({ sweeps, now, isAdmin, running, onRun }) => {
  const [open, setOpen] = useState<StatsSweepName | null>(null);

  return (
    <Box
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        px: 2,
        py: 1.5,
      }}
    >
      <Typography variant="overline" sx={{ color: "text.secondary" }}>
        Sweeps
      </Typography>
      {SWEEPS.map(({ name, title }) => {
        const result = sweeps[name] ?? null;
        const shown = result?.items.length ?? 0;
        // Visible past the list's cap, and found where the viewer can't see.
        const unlisted = result ? result.total - result.hidden - shown : 0;
        const hidden = result?.hidden ?? 0;
        return (
          <Box
            key={name}
            data-testid={`sweep-${name}`}
            sx={{ borderTop: 1, borderColor: "divider", py: 1 }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
              <Box
                component="span"
                aria-hidden
                sx={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  flexShrink: 0,
                  bgcolor: STATUS_COLOR[result?.status ?? "unavailable"],
                }}
              />
              <Typography variant="body2" sx={{ flex: 1 }}>
                {title}
              </Typography>
              <Typography sx={{ fontFamily: FONT_MONO, fontSize: 14 }}>
                {result ? num(result.total) : "—"}
              </Typography>
              <Typography
                variant="caption"
                sx={{ color: "text.disabled", width: 110, textAlign: "right" }}
              >
                {result ? `run ${ago(result.ranAt, now)}` : "never run"}
              </Typography>
              {result && result.total > 0 && (
                <Button
                  size="small"
                  onClick={() => setOpen(open === name ? null : name)}
                >
                  {open === name ? "Hide" : "Show"}
                </Button>
              )}
              {isAdmin && (
                <Button
                  size="small"
                  variant="outlined"
                  disabled={running !== null}
                  onClick={() => onRun(name)}
                >
                  {running === name ? "Running…" : "Run"}
                </Button>
              )}
            </Box>
            <Collapse in={open === name} unmountOnExit>
              <Box
                component="ul"
                sx={{ m: 0, mt: 1, pl: 2.5, maxHeight: 280, overflowY: "auto" }}
              >
                {result?.items.map((item) => (
                  <li key={item.uid}>
                    <Typography variant="body2" component="span">
                      {item.name ?? "(no name)"}{" "}
                    </Typography>
                    <Typography
                      variant="caption"
                      component="span"
                      sx={{ fontFamily: FONT_MONO, color: "text.secondary" }}
                    >
                      {item.uid}
                    </Typography>
                    {item.detail && (
                      <Typography
                        variant="caption"
                        component="span"
                        sx={{ color: "text.secondary" }}
                      >
                        {" "}
                        — {item.detail}
                      </Typography>
                    )}
                  </li>
                ))}
              </Box>
              {(unlisted > 0 || hidden > 0) && (
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {unlisted > 0 && `${num(unlisted)} more not listed. `}
                  {hidden > 0 && `${num(hidden)} in collections you can't see.`}
                </Typography>
              )}
            </Collapse>
          </Box>
        );
      })}
    </Box>
  );
};

export default SweepsPanel;
