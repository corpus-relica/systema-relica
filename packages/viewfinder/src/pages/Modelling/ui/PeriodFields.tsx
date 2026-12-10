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
import type { ExistingPoint } from "../../../hooks/modellingPreview";
import { type Uid } from "@relica/types";

/** "period in time": an existing period is picked among its individuals. */
const PERIOD_IN_TIME = "2064";

type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
  textFilter?: string,
  options?: PickerOptions,
) => void;

/** How a time is stored, for the line under its field. */
const storedAs = (local: string) => {
  const ms = timeMs(local);
  return ms === null ? "" : `${new Date(ms).toISOString()} UTC, ${ms} ms`;
};

/** The note under a time whose point already exists. */
const reusedNote = (point: ExistingPoint | null | undefined) =>
  point
    ? `Point in time ${point.name} (${point.uid}) already exists, reusing it.`
    : "";

/**
 * A time typed in the person's time zone, with how it is stored (UTC and
 * milliseconds since 1970) under it, and a note when its point already
 * exists.
 */
export const TimeField = ({
  label,
  value,
  onChange,
  required = false,
  hint = "",
  existing = null,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  hint?: string;
  existing?: ExistingPoint | null;
}) => {
  const stored = storedAs(value);
  return (
    <TextField
      size="small"
      fullWidth
      required={required}
      type="datetime-local"
      label={label}
      InputLabelProps={{ shrink: true }}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      helperText={
        existing && stored ? (
          <>
            {stored}
            <br />
            <Box component="span" sx={{ color: "info.main" }}>
              {reusedNote(existing)}
            </Box>
          </>
        ) : (
          stored || hint
        )
      }
    />
  );
};

/**
 * A new period's start and optional end (#1119; Create Temporal Entity
 * reuses it, #1126). It is named "period·<start ms>", as the methods name
 * periods.
 */
export const NewPeriodFields = ({
  start,
  end,
  onChange,
  existing,
}: {
  start: string;
  end: string;
  onChange: (times: { start: string; end: string }) => void;
  /** The points the preview reuses (`existingPeriodPoints`). */
  existing?: { start: ExistingPoint | null; end: ExistingPoint | null };
}) => {
  const startMs = timeMs(start);
  return (
    <>
      <Box sx={{ display: "flex", gap: 1 }}>
        <TimeField
          label="Starts"
          required
          value={start}
          onChange={(value) => onChange({ start: value, end })}
          existing={existing?.start}
        />
        <TimeField
          label="Ends (optional)"
          value={end}
          onChange={(value) => onChange({ start, end: value })}
          hint="Leave empty if still going on"
          existing={existing?.end}
        />
      </Box>
      {startMs !== null && (
        <Typography variant="caption" color="text.secondary">
          The new period is called “period·{startMs}”. Times are in your time
          zone.
        </Typography>
      )}
    </>
  );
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
  existing,
}: {
  value: PeriodFormValues;
  onChange: (value: PeriodFormValues) => void;
  handleOpen: HandleOpen;
  /** The points a new period reuses, from the preview. */
  existing?: { start: ExistingPoint | null; end: ExistingPoint | null };
}) => {
  const update = (patch: Partial<PeriodFormValues>) =>
    onChange({ ...value, ...patch });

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
              { picker: "individuals" },
            )
          }
        />
      )}

      {value.mode === "new" && (
        <NewPeriodFields
          start={value.start}
          end={value.end}
          onChange={(times) => update(times)}
          existing={existing}
        />
      )}
    </Box>
  );
};
