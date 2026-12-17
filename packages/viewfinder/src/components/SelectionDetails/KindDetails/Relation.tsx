import React from "react";
import {
  EntityRefLink,
  EntityRefList,
  NamedRef,
} from "../shared/EntityRefList";
import { Line, Section } from "../shared/OneStep";
import type { Uid } from "@relica/types";

/** A required role, with the relation or ancestor that declares it. */
interface RequiredRole extends NamedRef {
  definedOn: NamedRef;
}

interface RelationKindDetailsProps {
  uid: Uid;
  required_roles?: {
    role1: RequiredRole | null;
    role2: RequiredRole | null;
  };
  realization_of?: NamedRef[];
  realized_by?: NamedRef[];
  [key: string]: any;
}

/** "relator (from relation)" when an ancestor declares it (#841). */
const RoleLine: React.FC<{
  label: string;
  role: RequiredRole | null | undefined;
  uid: Uid;
}> = ({ label, role, uid }) => (
  <Line>
    {label}:{" "}
    {role ? (
      <>
        <EntityRefLink entity={role} />
        {role.definedOn.uid !== uid && (
          <>
            {" "}
            (from <EntityRefLink entity={role.definedOn} />)
          </>
        )}
      </>
    ) : (
      "None"
    )}
  </Line>
);

/**
 * A kind of relation (#1232), read from the model: its required roles,
 * named, with the kind that declares each (no second model fetch per
 * role), and its realizations both ways. Its reading phrases are in the
 * Names section, as "Reads as" (#1227).
 */
const RelationKindDetails: React.FC<RelationKindDetailsProps> = ({
  uid,
  required_roles,
  realization_of,
  realized_by,
}) => (
  <>
    <Section title="Required roles">
      <RoleLine label="Role 1" role={required_roles?.role1} uid={uid} />
      <RoleLine label="Role 2" role={required_roles?.role2} uid={uid} />
    </Section>
    <EntityRefList
      title="Can be a realization of"
      refs={realization_of}
      hideWhenEmpty
    />
    <EntityRefList title="Realizations" refs={realized_by} hideWhenEmpty />
  </>
);

export default RelationKindDetails;
