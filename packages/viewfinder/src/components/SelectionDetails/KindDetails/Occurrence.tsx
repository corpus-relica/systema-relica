import React from "react";
import { EntityRefList, NamedRef } from "../shared/EntityRefList";
import { DefiningAspect, DefiningAspects } from "../shared/GrantGroups";
import { RelatedGroups, RelatedRef } from "../shared/OneStep";

interface OccurrenceKindDetailsProps {
  definitive_kinds_of_aspects?: DefiningAspect[];
  involvements_by_definition?: RelatedRef[];
  information_about?: NamedRef[];
  [key: string]: any;
}

/**
 * A kind of occurrence (#1230): its defining aspects, how its occurrences
 * involve things by definition ("can have as input a: electricity"), and
 * the information about it by definition. Its name forms, subtypes and
 * individuals are in the panel's common part (#1227).
 */
const OccurrenceKindDetails: React.FC<OccurrenceKindDetailsProps> = ({
  definitive_kinds_of_aspects,
  involvements_by_definition,
  information_about,
}) => (
  <>
    <DefiningAspects aspects={definitive_kinds_of_aspects} />
    <RelatedGroups
      title="Involvements by definition"
      items={involvements_by_definition}
    />
    <EntityRefList
      title="Information about it"
      refs={information_about}
      hideWhenEmpty
    />
  </>
);

export default OccurrenceKindDetails;
