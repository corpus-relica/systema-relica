import React from "react";
import { EntityRefList, NamedRef } from "../shared/EntityRefList";

/**
 * A kind of information (#1233): what it is by definition information
 * about (kind > 5620 > subject kind, information first). Its pieces of
 * information are its values, in the common part.
 */
const InformationKindDetails: React.FC<{ about?: NamedRef[] }> = ({
  about,
}) => (
  <EntityRefList
    title="By definition information about"
    refs={about}
    hideWhenEmpty
  />
);

export default InformationKindDetails;
