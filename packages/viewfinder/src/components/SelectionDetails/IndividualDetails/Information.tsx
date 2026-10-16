import React from "react";
import { EntityRefList, NamedRef } from "../shared/EntityRefList";
import {
  InformationStatus,
  InformationStatusSection,
  statusText,
} from "../shared/InformationStatus";

interface InformationVersion extends NamedRef {
  status: InformationStatus | null;
}

interface IndividualInformationDetailsProps {
  versions?: InformationVersion[];
  current_version?: NamedRef | null;
  carriers?: NamedRef[];
  includes?: NamedRef[];
  included_in?: NamedRef[];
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
 * A piece of information: its status (its own, else its current version's),
 * its versions oldest first with each one's status (1393 decides what is a
 * version), the parts it includes and what includes it, and its carriers
 * (#1156); what it is about, what it is an output or input of, and for a
 * method definition the kinds it is mounted on (#1233).
 */
const IndividualInformationDetails: React.FC<
  IndividualInformationDetailsProps
> = ({
  versions,
  current_version,
  carriers,
  includes,
  included_in,
  status,
  about,
  output_of,
  input_to,
  method_for_instances_of,
  possessed_by,
  methodDefinition,
}) => {
  const statusVersion = versions?.find(
    (v) => v.status && status && v.status.uid === status.uid,
  );
  return (
    <>
      <InformationStatusSection status={status} of={statusVersion} />
      <EntityRefList
        title="Versions"
        refs={versions}
        suffix={(ref) => {
          const version = ref as InformationVersion;
          const parts = [
            version.uid === current_version?.uid ? "current" : null,
            version.status ? statusText(version.status) : null,
          ].filter(Boolean);
          return parts.length > 0 ? ` (${parts.join(", ")})` : null;
        }}
      />
      {includes && includes.length > 0 && (
        <EntityRefList title="Includes" refs={includes} />
      )}
      {included_in && included_in.length > 0 && (
        <EntityRefList title="Included in" refs={included_in} />
      )}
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
};

export default IndividualInformationDetails;
