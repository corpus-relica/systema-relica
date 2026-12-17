import React from "react";
import Box from "@mui/material/Box";
import { DefiningAspect, DefiningAspects } from "../shared/GrantGroups";

interface StateKindDetailsProps {
  /** The aspects every state of the kind has by definition (#1155). */
  definitive_kinds_of_aspects?: DefiningAspect[];
  [key: string]: any;
}

/**
 * A kind of state (#1155): its name, definitions and supertypes are in the
 * panel's common part; here, its defining aspects, if it has any.
 */
const StateKindDetails: React.FC<StateKindDetailsProps> = ({
  definitive_kinds_of_aspects,
}) => (
  <Box>
    <DefiningAspects aspects={definitive_kinds_of_aspects} />
  </Box>
);

export default StateKindDetails;
