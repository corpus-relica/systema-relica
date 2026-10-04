import React from "react";
import KindValues from "./KindValues";
import PhysicalObjectKindDetails from "./PhysicalObject";
import RoleKindDetails from "./Role";
import RelationKindDetails from "./Relation";
import OccurrenceKindDetails from "./Occurrence";
import StateKindDetails from "./State";
import InformationKindDetails from "./Information";
import { EntityRefList } from "../shared/EntityRefList";

/** Categories whose kinds exist to have values: an empty list says "None". */
const VALUE_CATEGORIES = ["aspect", "information"];

interface KindSectionsProps {
  /** The kind or value model Clarity2 returns. */
  data: any;
}

/**
 * What a kind's panel shows below its common part (#1226):
 * - a value (nature "qualification") shows only what it is a value of, and
 *   its own values if it has any, whatever its category (a unit like ohm
 *   used to get the relation panel);
 * - a kind shows its category's section, then its values, which every kind
 *   model carries. Aspect and information kinds say "None" when they have
 *   none; for the other categories an empty list is hidden.
 * Aspect and "anything" kinds have no section of their own.
 */
const KindSections: React.FC<KindSectionsProps> = ({ data }) => {
  const { nature, category } = data;
  const values = (
    <KindValues
      {...data}
      valuesTitle={
        category === "information" ? "Pieces of information" : "Values"
      }
      hideWhenEmpty={!VALUE_CATEGORIES.includes(category)}
    />
  );
  if (nature === "qualification") {
    // A piece of information made on the Information form is a value
    // (#1121): what it is about and what carries it (#1233).
    return (
      <>
        {values}
        <EntityRefList title="About" refs={data.about} hideWhenEmpty />
        <EntityRefList title="Carriers" refs={data.carriers} hideWhenEmpty />
      </>
    );
  }

  let section: React.ReactNode = null;
  switch (category) {
    case "physical-object":
    case "physical object":
      section = <PhysicalObjectKindDetails {...data} />;
      break;
    case "role":
      section = <RoleKindDetails {...data} />;
      break;
    case "relation":
      section = <RelationKindDetails {...data} />;
      break;
    case "occurrence":
      section = <OccurrenceKindDetails {...data} />;
      break;
    case "state":
      section = <StateKindDetails {...data} />;
      break;
    case "information":
      section = <InformationKindDetails {...data} />;
      break;
    case "aspect":
    case "anything":
      break;
    default:
      section = <div>Unknown Entity Category: {category}</div>;
      break;
  }
  return (
    <>
      {section}
      {values}
    </>
  );
};

export default KindSections;
