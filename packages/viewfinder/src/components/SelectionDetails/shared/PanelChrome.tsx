import React from "react";
import { Box, Typography, IconButton, Stack } from "@mui/material";
import { Close as CloseIcon } from "@mui/icons-material";
import { PanelChromeProps } from "./types";
import { panelStyles } from "./styles";
import { HOVER_HIGHLIGHT } from "../../../tokens";

export const PanelChrome: React.FC<PanelChromeProps> = ({
  title,
  subtitle,
  breadcrumb,
  onClose,
  actions = [],
  noPadding = false,
  children,
}) => {
  return (
    <Box sx={panelStyles.container}>
      {/* Header */}
      <Box sx={panelStyles.header}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            variant="h6"
            sx={{
              fontSize: "1rem",
              fontWeight: 600,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {title}
          </Typography>
          {subtitle && (
            <Typography
              variant="body2"
              sx={{
                fontSize: "0.75rem",
                opacity: 0.7,
                marginTop: 0.25,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {subtitle}
            </Typography>
          )}
        </Box>

        {(actions.length > 0 || onClose) && (
          <Stack
            direction="row"
            spacing={0.5}
            alignItems="center"
            sx={{ flexShrink: 0 }}
          >
            {actions.map((action, index) => (
              <Box key={index}>{action}</Box>
            ))}

            {onClose && (
              <IconButton
                onClick={onClose}
                size="small"
                sx={{
                  color: "white",
                  "&:hover": {
                    backgroundColor: HOVER_HIGHLIGHT,
                  },
                }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            )}
          </Stack>
        )}
      </Box>

      {/* Breadcrumb slot */}
      {breadcrumb && (
        <Box sx={{ px: 2, py: 0.5, borderBottom: 1, borderColor: "divider" }}>
          {breadcrumb}
        </Box>
      )}

      {/* Content */}
      <Box
        sx={{
          ...(panelStyles.content as any),
          ...(noPadding && { padding: 0 }),
        }}
      >
        {children}
      </Box>
    </Box>
  );
};
