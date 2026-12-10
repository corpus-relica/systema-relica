import React from "react";
import { Box, Typography, Stack, CircularProgress } from "@mui/material";
import { Code as CodeIcon } from "@mui/icons-material";
import { MethodListItem } from "./MethodListItem";
import { useEntityMethods } from "../hooks/useEntityMethods";
import type { Uid } from "@relica/types";

export interface MethodsPanelProps {
  entityUid: Uid;
}

export const MethodsPanel: React.FC<MethodsPanelProps> = ({ entityUid }) => {
  const { data: methods, isLoading, error } = useEntityMethods(entityUid);

  if (isLoading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
        <CircularProgress size={20} sx={{ color: "rgba(255,255,255,0.5)" }} />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography
          variant="body2"
          sx={{ color: "rgba(255,100,100,0.8)", fontSize: "0.75rem" }}
        >
          Failed to load methods: {(error as Error).message}
        </Typography>
      </Box>
    );
  }

  if (!methods || methods.length === 0) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography
          variant="body2"
          sx={{ fontStyle: "italic", opacity: 0.5, fontSize: "0.75rem" }}
        >
          No methods available for this entity.
        </Typography>
      </Box>
    );
  }

  const directMethods = methods.filter((m) => !m.inherited);
  const inheritedMethods = methods.filter((m) => m.inherited);

  return (
    <Box sx={{ p: 2 }}>
      <Stack spacing={2}>
        {/* Header */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <CodeIcon sx={{ fontSize: "1rem", color: "#81C784" }} />
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            Available Methods
          </Typography>
          <Typography
            variant="caption"
            sx={{ color: "rgba(255,255,255,0.4)", fontSize: "0.65rem" }}
          >
            ({methods.length} total)
          </Typography>
        </Box>

        {/* Direct methods */}
        {directMethods.length > 0 && (
          <Box>
            <Typography
              variant="body2"
              sx={{
                fontSize: "0.7rem",
                fontWeight: 600,
                mb: 0.5,
                color: "#81C784",
              }}
            >
              Direct ({directMethods.length})
            </Typography>
            <Stack spacing={0.5}>
              {directMethods.map((m) => (
                <MethodListItem key={m.name} method={m} entityUid={entityUid} />
              ))}
            </Stack>
          </Box>
        )}

        {/* Inherited methods */}
        {inheritedMethods.length > 0 && (
          <Box>
            <Typography
              variant="body2"
              sx={{
                fontSize: "0.7rem",
                fontWeight: 600,
                mb: 0.5,
                color: "rgba(255,255,255,0.5)",
              }}
            >
              Inherited ({inheritedMethods.length})
            </Typography>
            <Stack spacing={0.5}>
              {inheritedMethods.map((m) => (
                <MethodListItem key={m.name} method={m} entityUid={entityUid} />
              ))}
            </Stack>
          </Box>
        )}
      </Stack>
    </Box>
  );
};
