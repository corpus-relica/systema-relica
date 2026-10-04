import React, { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { PortalUserActions } from "@relica/websocket-contracts";

import { retrieveKindModel } from "../../../CCClient.js";
import { portalSocket } from "../../../socket";
import { useStores } from "../../../context/RootStoreContext";

const RelationKindDetails: React.FC = (data: any) => {
  const rootStore = useStores();

  // #841: read the snake-case fields the clarity2 relation model now populates
  // (required_role1 / required_role2 = resolved role kind UIDs), NOT the old
  // kebab keys that were never set.
  const { category, required_role1: reqRole1, required_role2: reqRole2 } = data;

  // #841: click a resolved role to load+focus it in the 3D graph — the canonical
  // two-step (load specialization hierarchy, then select). Mirrors the
  // EntityResultChip / FactContextMenu pattern. Additionally pull the role's
  // lateral facts so the requires-role-1/2 edge (4731/4733) connecting this
  // relation to the role comes along (getAllRelatedFacts' reverse query finds
  // `<relation ancestor> --4731/4733--> roleUid`).
  const handleRoleClick = (uid?: number) => {
    if (!uid) return;
    const userId = rootStore.authStore.userId;
    const environmentId = rootStore.environmentId;
    portalSocket.send(PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY, {
      uid,
      userId,
      environmentId,
    });
    portalSocket.send(PortalUserActions.LOAD_ALL_RELATED_FACTS, {
      uid,
      userId,
      environmentId,
    });
    portalSocket.send(PortalUserActions.SELECT_ENTITY, {
      uid,
      userId,
      environmentId,
    });
  };

  const roleRefStyle: React.CSSProperties = {
    color: "#90CAF9",
    cursor: "pointer",
    textDecoration: "underline",
  };

  const {
    isLoading: reqRole1IsLoading,
    error: reqRole1Error,
    data: reqRole1Data,
  } = useQuery({
    queryKey: ["kindModel", reqRole1],
    queryFn: () =>
      reqRole1
        ? retrieveKindModel(reqRole1).then((res) => res.model)
        : Promise.resolve(null),
  });

  const {
    isLoading: reqRole2IsLoading,
    error: reqRole2Error,
    data: reqRole2Data,
  } = useQuery({
    queryKey: ["kindModel", reqRole2],
    queryFn: () =>
      reqRole2
        ? retrieveKindModel(reqRole2).then((res) => res.model)
        : Promise.resolve(null),
  });

  if (reqRole1IsLoading || reqRole2IsLoading) return <div>Loading...</div>;
  if (reqRole1Error) return <div>Error: {reqRole1Error.message}</div>;
  if (reqRole2Error) return <div>Error: {reqRole2Error.message}</div>;

  console.log("RelationKindDetails", reqRole1Data, reqRole2Data);
  return (
    <div>
      <div>
        Required Role 1:{" "}
        {reqRole1 ? (
          <span
            style={roleRefStyle}
            title="Click to load in graph"
            onClick={() => handleRoleClick(reqRole1)}
          >
            {reqRole1} - {reqRole1Data?.name}
          </span>
        ) : (
          "-"
        )}
      </div>
      <div>
        Required Role 2:{" "}
        {reqRole2 ? (
          <span
            style={roleRefStyle}
            title="Click to load in graph"
            onClick={() => handleRoleClick(reqRole2)}
          >
            {reqRole2} - {reqRole2Data?.name}
          </span>
        ) : (
          "-"
        )}
      </div>
    </div>
  );
};

export default RelationKindDetails;
