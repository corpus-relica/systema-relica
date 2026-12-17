import React from "react";
import {
  EntityRefLink,
  EntityRefList,
  NamedRef,
} from "../shared/EntityRefList";
import { TimedPeriod, formatPeriod } from "../shared/time";
import {
  AspectList,
  Line,
  None,
  PossessedAspect,
  Section,
} from "../shared/OneStep";

/** A state's period (state > 4872 > period), in ms; no end while current. */
export type StatePeriod = TimedPeriod;

interface StateRef extends NamedRef {
  period: StatePeriod | null;
}

type StateAspect = PossessedAspect;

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
    <AspectList aspects={aspects} />
  </>
);

export default IndividualStateDetails;
