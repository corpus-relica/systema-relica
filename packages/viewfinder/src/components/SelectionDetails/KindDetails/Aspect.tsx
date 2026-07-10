import React, { useState, useEffect } from "react";

const AspectKindDetails: React.FC<any> = (data) => {
  const {category} = data

  console.log("AspectKindDetails", data)

  // Placeholder panel shared by aspect and information (#901) kinds —
  // render the model's actual category, not a hardcoded label.
  return <div>{category}</div>;
};

export default AspectKindDetails;
