import React, { useState, useEffect } from "react";

const IndividualRelationDetails: React.FC<{ category?: string }> = (data) => {
  const { category } = data;

  console.log("IndividualRelationDetails", data);

  return <div>Relation</div>;
};

export default IndividualRelationDetails;
