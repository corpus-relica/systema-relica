import React from "react";
import { useQuery } from "@tanstack/react-query";
import { getEntityType } from "../../RLCBaseClient";
import KindDetails from "./KindDetails";
import IndividualDetails from "./IndividualDetails";
import { useSelectionState } from "./hooks/useSelectionState";
import { PanelType } from "./types/selection-state";
import { NullPanel, FactPanel } from "./panels";
import { MixedPanel } from "./panels/MixedPanel";

const START_INT_UID_RANGE = 5000000000;

const SelectionDetails = () => {
  const selectionState = useSelectionState();
  const { activePanel, selectedNodes, selectedEdges } = selectionState;

  // For entity panels, we still need to determine the entity type
  const primaryNodeUid = selectedNodes[0];
  const { isLoading, error, data } = useQuery({
    queryKey: ["entityType", primaryNodeUid],
    queryFn: () =>
      primaryNodeUid
        ? getEntityType(primaryNodeUid).then((res) => res)
        : Promise.resolve(null),
    enabled:
      activePanel === PanelType.ENTITY &&
      !!primaryNodeUid &&
      primaryNodeUid < START_INT_UID_RANGE,
  });

  // Handle loading states for entity queries
  if (activePanel === PanelType.ENTITY && isLoading) {
    return <div>Loading...</div>;
  }

  if (activePanel === PanelType.ENTITY && error) {
    return <div>Error: {error.message}</div>;
  }

  // Panel routing logic
  switch (activePanel) {
    case PanelType.NONE:
      return <NullPanel message="No entity selected" />;

    case PanelType.ENTITY:
      if (!primaryNodeUid) return <NullPanel message="No entity selected" />;

      // Handle integer UIDs (special case)
      if (primaryNodeUid >= START_INT_UID_RANGE) {
        return <NullPanel message={`Integer UID: ${primaryNodeUid}`} />;
      }

      // Route to appropriate entity panel based on type
      if (data === "kind" || data === "qualification") {
        return <KindDetails />;
      } else if (data === "individual") {
        return <IndividualDetails />;
      } else {
        return <NullPanel message="Unknown entity type" />;
      }

    case PanelType.FACT:
      return <FactPanel />;

    case PanelType.MULTI_ENTITY:
      // TODO: Implement MultiEntityPanel in future issues (RLC-157)
      return <NullPanel message="Multi-entity panel - coming in RLC-157" />;

    case PanelType.MULTI_FACT:
      // TODO: Implement MultiFactPanel in future issues (RLC-158)
      return <NullPanel message="Multi-fact panel - coming in RLC-158" />;

    case PanelType.MIXED:
      return (
        <MixedPanel
          selectedNodes={selectedNodes}
          selectedEdges={selectedEdges}
        />
      );

    case PanelType.INCOMPATIBLE:
    default:
      return <NullPanel message="Incompatible selection" />;
  }
};

export default SelectionDetails;
