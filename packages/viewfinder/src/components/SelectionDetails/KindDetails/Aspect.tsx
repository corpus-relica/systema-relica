import React from "react";
import KindValues from "./KindValues";

/** A kind of aspect, or a value of one: its values and what it is a value of. */
const AspectKindDetails: React.FC<any> = (data) => (
  <KindValues {...data} valuesTitle="Values" />
);

export default AspectKindDetails;
