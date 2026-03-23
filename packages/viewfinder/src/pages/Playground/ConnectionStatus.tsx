import React from "react";
import { Box, Chip, Typography } from "@mui/material";
import CircleIcon from "@mui/icons-material/Circle";
import type { ConnectionInfo } from "./usePlaygroundSocket";

interface Props {
  info: ConnectionInfo;
}

const ConnectionStatus: React.FC<Props> = ({ info }) => {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 2,
        px: 2,
        py: 1,
        borderBottom: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
        flexWrap: "wrap",
      }}
    >
      <Typography variant="subtitle2" sx={{ fontWeight: 700, mr: 1 }}>
        Socket.IO Playground
      </Typography>

      <Chip
        icon={<CircleIcon sx={{ fontSize: 10 }} />}
        label={info.connected ? "Connected" : "Disconnected"}
        size="small"
        color={info.connected ? "success" : "error"}
        variant="outlined"
      />

      <Chip
        label={info.authenticated ? "Authenticated" : "Not Authenticated"}
        size="small"
        color={info.authenticated ? "success" : "default"}
        variant="outlined"
      />

      {info.userId && (
        <Typography variant="caption" color="text.secondary">
          User: {info.userId}
        </Typography>
      )}

      {info.environmentId && (
        <Typography variant="caption" color="text.secondary">
          Env: {info.environmentId.slice(0, 8)}...
        </Typography>
      )}

      {info.clientId && (
        <Typography variant="caption" color="text.secondary">
          Client: {info.clientId.slice(0, 12)}...
        </Typography>
      )}
    </Box>
  );
};

export default ConnectionStatus;
