import React from "react";
import { Box, Typography } from "@mui/material";
import { TouchApp as TouchAppIcon } from "@mui/icons-material";
import { PanelChrome } from "../shared";
import { TEXT_PLACEHOLDER } from "../../../tokens";

interface NullPanelProps {
  message?: string;
}

export const NullPanel: React.FC<NullPanelProps> = ({
  message = "Select an entity or fact in the graph to view details",
}) => {
  return (
    <PanelChrome title="Selection Details" subtitle="Nothing selected">
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 1.5,
          py: 6,
          color: TEXT_PLACEHOLDER,
        }}
      >
        <TouchAppIcon sx={{ fontSize: "2.5rem", opacity: 0.4 }} />
        <Typography
          variant="body2"
          sx={{ fontStyle: "italic", textAlign: "center", px: 2 }}
        >
          {message}
        </Typography>
      </Box>
    </PanelChrome>
  );
};
