import { NamedRef } from "./EntityRefList";

/**
 * A period with its times in ms (a state's or an occurrence's, #1155);
 * no end, and no duration, while it is current.
 */
export interface TimedPeriod extends NamedRef {
  start_ms: number | null;
  end_ms: number | null;
  duration_ms: number | null;
}

const dateTime = (ms: number, timeZone?: string) =>
  new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  });

const time = (ms: number, timeZone?: string) =>
  new Date(ms).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  });

const day = (ms: number, timeZone?: string) =>
  new Date(ms).toLocaleDateString("en-US", { timeZone });

/** A point in time: "Jul 11, 2026, 14:11" (#1231). */
export const formatPoint = (ms: number, timeZone?: string): string =>
  dateTime(ms, timeZone);

/** A date's day, month or year, as its UID gives it (#1125). */
export interface CalendarDate {
  year: number;
  month: number | null;
  day: number | null;
}

/** "May 14, 1978", "March 2026" or "2026" (#1231): the calendar, no zone. */
export const formatCalendarDate = ({ year, month, day }: CalendarDate) => {
  if (month == null) return String(year);
  const date = new Date(Date.UTC(year, month - 1, day ?? 1));
  return day == null
    ? date.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      });
};

/** "7 h 44 min", "2 d 3 h", "12 min", "2 s" under a minute. */
export const formatDuration = (ms: number): string => {
  if (ms < 60000) return `${Math.floor(ms / 1000)} s`;
  const minutes = Math.round(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  if (hours > 0) return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`;
  return `${mins} min`;
};

/**
 * A period as readable times (#1155 D1): "Jul 11, 2026, 14:11 → 21:55
 * (7 h 44 min)", the end's date only when it falls on another day; "since
 * …, ongoing" while it is current. Shared by states, occurrences and
 * periods (#1227).
 */
export const formatPeriod = (
  period: TimedPeriod,
  timeZone?: string,
): string => {
  const { start_ms: start, end_ms: end, duration_ms: duration } = period;
  if (start == null && end == null) return "no times recorded";
  if (start == null) return `until ${dateTime(end as number, timeZone)}`;
  if (end == null) return `since ${dateTime(start, timeZone)}, ongoing`;
  const endText =
    day(start, timeZone) === day(end, timeZone)
      ? time(end, timeZone)
      : dateTime(end, timeZone);
  return `${dateTime(start, timeZone)} → ${endText} (${formatDuration(
    duration ?? end - start,
  )})`;
};
