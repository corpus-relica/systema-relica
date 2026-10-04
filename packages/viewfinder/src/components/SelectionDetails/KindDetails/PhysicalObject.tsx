import React from "react";
import Box from "@mui/material/Box";
import { Grant, GrantGroups } from "../shared/GrantGroups";
import { NamedRef } from "../shared/EntityRefList";

/** An aspect the kind has by definition, with its value if it has one. */
interface DefiningAspect extends Grant {
  value: NamedRef | null;
}

interface PhysicalObjectKindDetailsProps {
  /** Every role the kind's members can play, granted on the kind or a supertype (#1201). */
  possible_kinds_of_roles?: Grant[];
  /** The aspects the kind has by definition, e.g. "colour of a red car: red" (#1201). */
  definitive_kinds_of_aspects?: DefiningAspect[];
  [key: string]: any;
}

const PhysicalObjectKindDetails: React.FC<PhysicalObjectKindDetailsProps> = ({
  possible_kinds_of_roles,
  definitive_kinds_of_aspects,
}) => (
  <Box>
    <GrantGroups
      title="Defining Aspects"
      grants={definitive_kinds_of_aspects}
      suffix={(aspect) => (aspect.value ? `: ${aspect.value.name}` : null)}
      hideWhenEmpty
    />
    <GrantGroups
      title="Possible Kinds of Roles"
      grants={possible_kinds_of_roles}
    />
  </Box>
);

export default PhysicalObjectKindDetails;
