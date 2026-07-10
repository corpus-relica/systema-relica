import React, { useState, useEffect } from "react";

const IndividualAspectDetails: React.FC<any> = (data) => {
  const {category} = data

  console.log("IndividualAspectDetails", data)

  // Placeholder panel shared by aspect and information (#901) individuals —
  // render the model's actual category, not a hardcoded label.
  return <div>{category}</div>;
};

export default IndividualAspectDetails;
