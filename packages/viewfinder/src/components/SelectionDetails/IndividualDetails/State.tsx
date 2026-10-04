import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import {
  EntityRefLink,
  EntityRefList,
  NamedRef,
} from "../shared/EntityRefList";
import { TimedPeriod, formatPeriod } from "../shared/time";

/** A state's period (state > 4872 > period), in ms; no end while current. */
export type StatePeriod = TimedPeriod;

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
