import React from "react";
import KindValues from "./KindValues";

/**
 * A kind of information, or a piece of information made on the Information
 * form: its pieces of information (its values, #1121) and what it is a
 * value of.
 */
const InformationKindDetails: React.FC<any> = (data) => (
  <KindValues {...data} valuesTitle="Pieces of information" />
);

export default InformationKindDetails;
