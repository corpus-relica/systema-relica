import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { PortalUserActions } from "@relica/websocket-contracts";
import { portalSocket } from "../../../socket";
import { useStores } from "../../../context/RootStoreContext";

interface RoleKindDetailsProps {
  uid: number;
  facts?: any[];
  [key: string]: any;
}

const RoleKindDetails: React.FC<RoleKindDetailsProps> = ({ uid, facts }) => {
  const rootStore = useStores();

  const handleEntityClick = (targetUid: number) => {
    const userId = rootStore.authStore.userId;
    const environmentId = rootStore.environmentId;
    portalSocket.send(PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY, {
      uid: targetUid,
      userId,
      environmentId,
    });
    portalSocket.send(PortalUserActions.SELECT_ENTITY, {
      uid: targetUid,
      userId,
      environmentId,
    });
  };

  const linkStyle: React.CSSProperties = {
    color: "#90CAF9",
    cursor: "pointer",
    textDecoration: "underline",
  };

  const possibleRolePlayerFacts = facts
    ? Array.from(
        new Map(
          facts
            .filter(
              (f: any) =>
                f.rel_type_uid === 4714 && Number(f.rh_object_uid) === uid,
            )
            .map((f: any) => [f.fact_uid, f]),
        ).values(),
      )
    : [];

  const requiringRelationFacts = facts
    ? Array.from(
        new Map(
          facts
            .filter(
              (f: any) =>
                (f.rel_type_uid === 4731 || f.rel_type_uid === 4733) &&
                Number(f.rh_object_uid) === uid,
            )
            .map((f: any) => [f.fact_uid, f]),
        ).values(),
      )
    : [];

  return (
    <>
      {/* Possible Kinds of Role Players (4714 facts) */}
      <Box>
        <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
          Possible Kinds of Role Players
        </Typography>
        {possibleRolePlayerFacts.length > 0 ? (
          possibleRolePlayerFacts.map((f: any) => (
            <Typography
              key={f.fact_uid}
              variant="body2"
              sx={{ ml: 1 }}
              style={linkStyle}
              title="Click to load in graph"
              onClick={() => handleEntityClick(Number(f.lh_object_uid))}
            >
              {f.lh_object_name}
            </Typography>
          ))
        ) : (
          <Typography
            variant="body2"
            sx={{ ml: 1, fontStyle: "italic", opacity: 0.5 }}
          >
            None
          </Typography>
        )}
      </Box>

      {/* Requiring Kinds of Relations (4731 + 4733 facts) */}
      <Box>
        <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
          Requiring Kinds of Relations
        </Typography>
        {requiringRelationFacts.length > 0 ? (
          requiringRelationFacts.map((f: any) => (
            <Typography
              key={f.fact_uid}
              variant="body2"
              sx={{ ml: 1 }}
              style={linkStyle}
              title="Click to load in graph"
              onClick={() => handleEntityClick(Number(f.lh_object_uid))}
            >
              {f.lh_object_name}
            </Typography>
          ))
        ) : (
          <Typography
            variant="body2"
            sx={{ ml: 1, fontStyle: "italic", opacity: 0.5 }}
          >
            None
          </Typography>
        )}
      </Box>
    </>
  );
};

export default RoleKindDetails;
