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
import { TimedPeriod, formatPeriod, formatPoint } from "../shared/time";

interface IndividualOccurrenceDetailsProps {
  involvements?: RelatedRef[];
  period?: TimedPeriod | null;
  deadline?: TimedPeriod | null;
  point_in_time?: (NamedRef & { ms: number | null }) | null;
  place?: NamedRef | null;
  part_of?: NamedRef[];
  parts?: NamedRef[];
  previous?: NamedRef[];
  next?: NamedRef[];
  began_states?: NamedRef[];
  ended_states?: NamedRef[];
  described_in?: NamedRef[];
  causes?: NamedRef[];
  caused_by?: NamedRef[];
  aspects?: PossessedAspect[];
  [key: string]: any;
}

/** A time, linked to its period or point. */
const TimeLine: React.FC<{ entity: NamedRef; text: string }> = ({
  entity,
  text,
}) => (
  <Line>
    <EntityRefLink entity={{ ...entity, name: text }} />
  </Line>
);

/**
 * An individual occurrence (#1230): what is involved, grouped by the
 * relation's phrase; when (its period, else its point in time) and its
 * deadline; its place; its parts and what it is part of; what comes before
 * and after it; the states it began and ended; the information about it;
 * what it causes and what caused it; its aspects. Each section is hidden
 * when it has nothing: an occurrence records only some of these.
 */
const IndividualOccurrenceDetails: React.FC<
  IndividualOccurrenceDetailsProps
> = (data) => (
  <>
    <RelatedGroups title="Involved" items={data.involvements} />
    {(data.period || data.point_in_time) && (
      <Section title="When">
        {data.period ? (
          <TimeLine entity={data.period} text={formatPeriod(data.period)} />
        ) : (
          <TimeLine
            entity={data.point_in_time!}
            text={
              data.point_in_time!.ms == null
                ? "no time recorded"
                : formatPoint(data.point_in_time!.ms)
            }
          />
        )}
      </Section>
    )}
    {data.deadline && (
      <Section title="Due within">
        <TimeLine entity={data.deadline} text={formatPeriod(data.deadline)} />
      </Section>
    )}
    <EntityRefList
      title="Place"
      refs={data.place ? [data.place] : []}
      hideWhenEmpty
    />
    <EntityRefList title="Part of" refs={data.part_of} hideWhenEmpty />
    <EntityRefList title="Parts" refs={data.parts} hideWhenEmpty />
    <EntityRefList title="Before" refs={data.previous} hideWhenEmpty />
    <EntityRefList title="After" refs={data.next} hideWhenEmpty />
    <EntityRefList title="Began" refs={data.began_states} hideWhenEmpty />
    <EntityRefList title="Ended" refs={data.ended_states} hideWhenEmpty />
    <EntityRefList
      title="Described in"
      refs={data.described_in}
      hideWhenEmpty
    />
    <EntityRefList title="Causes" refs={data.causes} hideWhenEmpty />
    <EntityRefList title="Caused by" refs={data.caused_by} hideWhenEmpty />
    <AspectList aspects={data.aspects} hideWhenEmpty />
  </>
);

export default IndividualOccurrenceDetails;
