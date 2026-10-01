import {
  Box,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { PickField, picked } from "./FormParts";
import type { PickerOptions } from "../pickerSettings";
import type { PeriodFormValues } from "../payloads/individualOccurrence";
import { timeMs } from "../payloads/individualOccurrence";

/** "period in time": an existing period is picked among its individuals. */
const PERIOD_IN_TIME = 2064;

type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: number,
  textFilter?: string,
  options?: PickerOptions
) => void;

/** How a time is stored, for the line under its field. */
const storedAs = (local: string) => {
  const ms = timeMs(local);
  return ms === null ? "" : `${new Date(ms).toISOString()} UTC, ${ms} ms`;
};

/**
 * The period an individual occurs or holds during (#1119; Individual State
 * reuses it, #1120): none, an existing period in time, or a new one from a
 * start time and an optional end time. A new period is named
 * "period·<start ms>" and its points are reused when they exist, as the
 * methods do.
 */
export const PeriodFields = ({
  value,
  onChange,
  handleOpen,
}: {
  value: PeriodFormValues;
  onChange: (value: PeriodFormValues) => void;
  handleOpen: HandleOpen;
}) => {
  const update = (patch: Partial<PeriodFormValues>) =>
    onChange({ ...value, ...patch });
  const startMs = timeMs(value.start);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={value.mode}
        onChange={(_event, mode) => mode && update({ mode })}
        aria-label="Period"
      >
        <ToggleButton value="none">None</ToggleButton>
        <ToggleButton value="new">New period</ToggleButton>
        <ToggleButton value="existing">An existing period</ToggleButton>
      </ToggleButtonGroup>

      {value.mode === "existing" && (
        <PickField
          uid={value.period}
          name={value.periodName}
          placeholder="Pick the period (e.g. period·1783900128217)"
          onSearch={() =>
            handleOpen(
              "period",
              (_key: string, result: any) => {
                const period = picked(result);
                if (period)
                  update({ period: period.uid, periodName: period.name });
              },
              PERIOD_IN_TIME,
              "",
              { picker: "individuals" }
            )
          }
        />
      )}

      {value.mode === "new" && (
        <>
          <Box sx={{ display: "flex", gap: 1 }}>
            <TextField
              size="small"
              fullWidth
              required
              type="datetime-local"
              label="Starts"
              InputLabelProps={{ shrink: true }}
              value={value.start}
              onChange={(e) => update({ start: e.target.value })}
              helperText={storedAs(value.start)}
            />
            <TextField
              size="small"
              fullWidth
              type="datetime-local"
              label="Ends (optional)"
              InputLabelProps={{ shrink: true }}
              value={value.end}
              onChange={(e) => update({ end: e.target.value })}
              helperText={
                storedAs(value.end) || "Leave empty if still going on"
              }
            />
          </Box>
          {startMs !== null && (
            <Typography variant="caption" color="text.secondary">
              The new period is called “period·{startMs}”. Times are in your
              time zone.
            </Typography>
          )}
        </>
      )}
    </Box>
  );
};
