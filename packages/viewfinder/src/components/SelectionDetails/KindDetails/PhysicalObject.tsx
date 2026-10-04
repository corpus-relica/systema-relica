import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { PortalUserActions } from "@relica/websocket-contracts";
import { portalSocket } from "../../../socket";
import { useStores } from "../../../context/RootStoreContext";

interface PhysicalObjectKindDetailsProps {
  uid?: number;
  facts?: any[];
  [key: string]: any;
}

const PhysicalObjectKindDetails: React.FC<PhysicalObjectKindDetailsProps> = ({
  uid,
  facts,
}) => {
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

  const possibleRoleFacts =
    facts && uid
      ? Array.from(
          new Map(
            facts
              .filter(
                (f: any) =>
                  f.rel_type_uid === 4714 && Number(f.lh_object_uid) === uid,
              )
              .map((f: any) => [f.fact_uid, f]),
          ).values(),
        )
      : [];

  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
        Possible Kinds of Roles
      </Typography>
      {possibleRoleFacts.length > 0 ? (
        possibleRoleFacts.map((f: any) => (
          <Typography
            key={f.fact_uid}
            variant="body2"
            sx={{ ml: 1 }}
            style={linkStyle}
            title="Click to load in graph"
            onClick={() => handleEntityClick(Number(f.rh_object_uid))}
          >
            {f.rh_object_name}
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
  );
};

export default PhysicalObjectKindDetails;
