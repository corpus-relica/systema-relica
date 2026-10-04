import React from "react";
import Box from "@mui/material/Box";
import {
  DefiningAspect,
  DefiningAspects,
  Grant,
  GrantGroups,
} from "../shared/GrantGroups";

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
    <DefiningAspects aspects={definitive_kinds_of_aspects} />
    <GrantGroups
      title="Possible Kinds of Roles"
      grants={possible_kinds_of_roles}
    />
  </Box>
);

export default PhysicalObjectKindDetails;
