import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { EntityRefList, NamedRef } from "../shared/EntityRefList";
import {
  CalendarDate,
  formatCalendarDate,
  formatPeriod,
  formatPoint,
} from "../shared/time";
import type { Uid } from "@relica/types";

interface RelatedRef {
  relation: NamedRef;
  thing: NamedRef;
  factUid: Uid;
}

interface TimePoint {
  uid: Uid;
  unix_time_ms: number;
}

/** A point, a period or a date, as Clarity2's aspect reader sends it. */
interface TemporalAspectProps {
  uid: Uid;
  name: string;
  type?: string;
  unix_time_ms?: number | null;
  start_point?: TimePoint | null;
  end_point?: TimePoint | null;
  duration_ms?: number | null;
  calendar_date?: CalendarDate | null;
  possessed_by?: NamedRef[];
  time_of?: RelatedRef[];
  start_of?: NamedRef[];
  end_of?: NamedRef[];
  [key: string]: any;
}

/** A point in time, a period in time, or a date, month or year (#1231). */
export const isTemporal = (data: any): boolean =>
  data?.type === "point_in_time" ||
  data?.type === "period_in_time" ||
  data?.calendar_date != null;

/** What each time anchor reads as from the time's side (#1231). */
const TIME_OF_TITLES: Array<[Uid, string]> = [
  ["4872", "Period of"],
  ["4871", "Deadline of"],
  ["4800", "Time of"],
  ["4866", "Birth date of"],
];

/** The time itself, readable (#1231). */
export const whenText = (data: TemporalAspectProps, timeZone?: string) => {
  if (data.calendar_date) return formatCalendarDate(data.calendar_date);
  if (data.type === "point_in_time") {
    return data.unix_time_ms == null
      ? "no time recorded"
      : formatPoint(data.unix_time_ms, timeZone);
  }
  const start = data.start_point?.unix_time_ms ?? null;
  const end = data.end_point?.unix_time_ms ?? null;
  return formatPeriod(
    {
      uid: data.uid,
      name: data.name,
      start_ms: start,
      end_ms: end,
      duration_ms:
        data.duration_ms ?? (start != null && end != null ? end - start : null),
    },
    timeZone,
  );
};

/**
 * A point in time, a period in time or a date (#1231): when it is, what it
 * is the time of (by relation: an occurrence's period, a deadline, an
 * occurrence's point, a birth date), and for a point, the periods it starts
 * and ends. The value a point has on the time scale is not shown: it is
 * the same time, in milliseconds.
 */
const TemporalAspectDetails: React.FC<TemporalAspectProps> = (data) => (
  <>
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
        When
      </Typography>
      <Typography variant="body2" sx={{ ml: 1 }}>
        {whenText(data)}
      </Typography>
    </Box>
    {(data.possessed_by ?? []).length > 0 && (
      <EntityRefList title="Aspect of" refs={data.possessed_by} />
    )}
    {TIME_OF_TITLES.map(([rel, title]) => (
      <EntityRefList
        key={rel}
        title={title}
        refs={(data.time_of ?? [])
          .filter((t) => t.relation.uid === rel)
          .map((t) => t.thing)}
        hideWhenEmpty
      />
    ))}
    <EntityRefList title="Start of" refs={data.start_of} hideWhenEmpty />
    <EntityRefList title="End of" refs={data.end_of} hideWhenEmpty />
  </>
);

export default TemporalAspectDetails;
