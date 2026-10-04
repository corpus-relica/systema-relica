import React from "react";
import {
  EntityRefLink,
  EntityRefList,
  NamedRef,
} from "../shared/EntityRefList";
import {
  AspectList,
  Line,
  PossessedAspect,
  RelatedGroups,
  RelatedRef,
  Section,
} from "../shared/OneStep";
import { formatPoint } from "../shared/time";

/** A current state of one kind, as Clarity2 sends it (#1229). */
interface CurrentState {
  state: NamedRef;
  kind: NamedRef | null;
  since_ms: number | null;
}

interface IndividualPhysicalObjectDetailsProps {
  part_of?: NamedRef[];
  parts?: NamedRef[];
  parts_total?: number;
  takes_part_in?: RelatedRef[];
  current_states?: CurrentState[];
  states_total?: number;
  possessed_aspects?: PossessedAspect[];
  located_in?: NamedRef[];
  contains?: NamedRef[];
  connected_with?: NamedRef[];
  presents?: NamedRef[];
  described_in?: RelatedRef[];
  place_of?: NamedRef[];
  [key: string]: any;
}

/**
 * Its current state of each kind, "weather state: San Francisco - state
 * (since Jul 12, 2026, 14:13)", and how many states it has had (#1229).
 */
const CurrentStates: React.FC<{
  states?: CurrentState[];
  total?: number;
}> = ({ states, total }) => {
  if (!total) return null;
  return (
    <Section title="Current states">
      {(states ?? []).map((current) => (
        <Line key={current.state.uid}>
          {current.kind && (
            <span style={{ opacity: 0.8 }}>{current.kind.name}: </span>
          )}
          <EntityRefLink entity={current.state} />
          {current.since_ms != null &&
            ` (since ${formatPoint(current.since_ms)})`}
        </Line>
      ))}
      <Line>
        <span style={{ fontStyle: "italic", opacity: 0.7 }}>
          {total} state{total === 1 ? "" : "s"} in all
        </span>
      </Line>
    </Section>
  );
};

/**
 * An individual physical object (#1229), read from the model: what it is
 * part of and its parts, the occurrences it takes part in (by the
 * relation's backward phrase, "is participant in"), its current states,
 * its aspects with their values, where it is and what it contains, what it
 * is connected with, the information it presents and the information
 * about it, and the occurrences it is the place of. Each section hides
 * when empty; the rest is in "Other relations" (#1228).
 */
const IndividualPhysicalObjectDetails: React.FC<
  IndividualPhysicalObjectDetailsProps
> = (data) => (
  <>
    <EntityRefList title="Part of" refs={data.part_of} hideWhenEmpty />
    <EntityRefList
      title="Parts"
      refs={data.parts}
      total={data.parts_total}
      hideWhenEmpty
    />
    <RelatedGroups title="Takes part in" items={data.takes_part_in} />
    <CurrentStates states={data.current_states} total={data.states_total} />
    <AspectList aspects={data.possessed_aspects} hideWhenEmpty />
    <EntityRefList title="Located in" refs={data.located_in} hideWhenEmpty />
    <EntityRefList title="Contains" refs={data.contains} hideWhenEmpty />
    <EntityRefList
      title="Connected with"
      refs={data.connected_with}
      hideWhenEmpty
    />
    <EntityRefList title="Presents" refs={data.presents} hideWhenEmpty />
    <RelatedGroups title="Described in" items={data.described_in} />
    <EntityRefList title="Place of" refs={data.place_of} hideWhenEmpty />
  </>
);

export default IndividualPhysicalObjectDetails;
