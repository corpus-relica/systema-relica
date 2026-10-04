import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import {
  EntityRefLink,
  EntityRefList,
  NamedRef,
} from "../shared/EntityRefList";

/** A state's period (state > 4872 > period), in ms; no end while current. */
export interface StatePeriod extends NamedRef {
  start_ms: number | null;
  end_ms: number | null;
  duration_ms: number | null;
}

interface StateRef extends NamedRef {
  period: StatePeriod | null;
}

interface StateAspect extends NamedRef {
  classifier: NamedRef | null;
  value: (NamedRef & { unit: NamedRef | null }) | null;
}

interface IndividualStateDetailsProps {
  state_of?: NamedRef[];
  period?: StatePeriod | null;
  previous_state?: StateRef | null;
  next_state?: StateRef | null;
  began_by?: NamedRef | null;
  ended_by?: NamedRef | null;
  aspects?: StateAspect[];
  [key: string]: any;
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
 * …, ongoing" while the state is current.
 */
export const formatPeriod = (
  period: StatePeriod,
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

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <Box>
    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
      {title}
    </Typography>
    {children}
  </Box>
);

const Line: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography variant="body2" sx={{ ml: 1 }}>
    {children}
  </Typography>
);

const None: React.FC = () => (
  <Typography variant="body2" sx={{ ml: 1, fontStyle: "italic", opacity: 0.5 }}>
    None
  </Typography>
);

/** Another state, with its times: states of one thing often share a name. */
const NeighbourState: React.FC<{ title: string; state?: StateRef | null }> = ({
  title,
  state,
}) =>
  state ? (
    <Section title={title}>
      <Line>
        <EntityRefLink entity={state} />
        {state.period && ` (${formatPeriod(state.period)})`}
      </Line>
    </Section>
  ) : null;

/** What began or ended the state; hidden when nothing did (#1155 D3). */
const Cause: React.FC<{ title: string; cause?: NamedRef | null }> = ({
  title,
  cause,
}) =>
  cause ? (
    <Section title={title}>
      <Line>
        <EntityRefLink entity={cause} />
      </Line>
    </Section>
  ) : null;

/**
 * An individual state (#1155): the thing in it, its period, the states
 * before and after it, what began and ended it, and its aspects with their
 * values ("temperature: 70.6 degree Fahrenheit").
 */
const IndividualStateDetails: React.FC<IndividualStateDetailsProps> = ({
  state_of,
  period,
  previous_state,
  next_state,
  began_by,
  ended_by,
  aspects,
}) => (
  <>
    <EntityRefList title="In state of" refs={state_of} />
    <Section title="Period">
      {period ? (
        <Line>
          <EntityRefLink entity={{ ...period, name: formatPeriod(period) }} />
        </Line>
      ) : (
        <None />
      )}
    </Section>
    <NeighbourState title="Before" state={previous_state} />
    <NeighbourState title="After" state={next_state} />
    <Cause title="Began with" cause={began_by} />
    <Cause title="Ended by" cause={ended_by} />
    <Section title="Aspects">
      {aspects && aspects.length > 0 ? (
        aspects.map((aspect) => (
          <Line key={aspect.uid}>
            <EntityRefLink
              entity={{
                uid: aspect.uid,
                name: aspect.classifier?.name || aspect.name,
              }}
            />
            {aspect.value &&
              `: ${aspect.value.name}${
                aspect.value.unit ? ` ${aspect.value.unit.name}` : ""
              }`}
          </Line>
        ))
      ) : (
        <None />
      )}
    </Section>
  </>
);

export default IndividualStateDetails;
