import React from "react";
import { EntityRefList, NamedRef } from "../shared/EntityRefList";
import {
  InformationStatus,
  InformationStatusSection,
} from "../shared/InformationStatus";

interface IndividualInformationDetailsProps {
  carriers?: NamedRef[];
  status?: InformationStatus | null;
  about?: NamedRef[];
  output_of?: NamedRef[];
  input_to?: NamedRef[];
  method_for_instances_of?: NamedRef[];
  possessed_by?: NamedRef[];
  methodDefinition?: unknown;
  [key: string]: any;
}

/**
 * An individual piece of information: its status and carriers (#1156); what
 * it is about, what it is an output or input of, and for a method definition
 * the kinds it is mounted on (#1233). A piece of information is a value since
 * #1186, shown with its versions and parts on the value panel
 * (KindDetails/ValueInformation); the individuals left are the platform's
 * own (method definitions, image data sets).
 */
const IndividualInformationDetails: React.FC<
  IndividualInformationDetailsProps
> = ({
  carriers,
  status,
  about,
  output_of,
  input_to,
  method_for_instances_of,
  possessed_by,
  methodDefinition,
}) => (
  <>
    <InformationStatusSection status={status} />
    <EntityRefList title="Carriers" refs={carriers} />
    <EntityRefList title="About" refs={about} hideWhenEmpty />
    <EntityRefList title="Output of" refs={output_of} hideWhenEmpty />
    <EntityRefList title="Input to" refs={input_to} hideWhenEmpty />
    <EntityRefList
      title="Method of instances of"
      refs={method_for_instances_of}
      hideWhenEmpty
    />
    <EntityRefList
      title={methodDefinition ? "Method of the kind" : "Aspect of"}
      refs={possessed_by}
      hideWhenEmpty
    />
  </>
);

export default IndividualInformationDetails;
