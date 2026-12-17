import React from "react";
import IndividualPhysicalObjectDetails from "./PhysicalObject";
import IndividualAspectDetails from "./Aspect";
import TemporalAspectDetails, { isTemporal } from "./Temporal";
import IndividualInformationDetails from "./Information";
import IndividualRelationDetails from "./Relation";
import IndividualOccurrenceDetails from "./Occurrence";
import IndividualStateDetails from "./State";

/**
 * What an individual's panel shows below its common part, by category.
 * Role individuals (coordinate systems, wind directions) aren't modelled by
 * design, and "anything" individuals (collections, ordered triples) have no
 * section of their own: both show the common part only (#1226).
 */
const IndividualSection: React.FC<{ data: any }> = ({ data }) => {
  switch (data.category) {
    case "physical-object":
    case "physical object":
      return <IndividualPhysicalObjectDetails {...data} />;
    case "aspect":
      // Points, periods and dates have their own section (#1231).
      return isTemporal(data) ? (
        <TemporalAspectDetails {...data} />
      ) : (
        <IndividualAspectDetails {...data} />
      );
    case "information":
      return <IndividualInformationDetails {...data} />;
    case "relation":
      return <IndividualRelationDetails {...data} />;
    case "occurrence":
      return <IndividualOccurrenceDetails {...data} />;
    case "state":
      return <IndividualStateDetails {...data} />;
    case "role":
    case "anything":
      return null;
    default:
      return <div>Unknown Entity Category: {data.category}</div>;
  }
};

export default IndividualSection;
