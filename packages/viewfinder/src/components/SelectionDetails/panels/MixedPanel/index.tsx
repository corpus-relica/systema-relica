import type { Uid } from "@relica/types";
import React from "react";
import {
  Box,
  Typography,
  Button,
  Divider,
  Stack,
  Alert,
  Chip,
  useTheme,
} from "@mui/material";
import {
  ClearAll as ClearIcon,
  AccountBox as EntityIcon,
  Link as FactIcon,
} from "@mui/icons-material";
import { useStore } from "react-admin";
import { PanelChrome, UIDChip } from "../../shared";

interface MixedPanelProps {
  selectedNodes: Uid[];
  selectedEdges: Uid[];
}

/**
 * MixedPanel - Enhanced mixed selection panel with statistics, clear layout, and basic actions
 * Replaces MinimalMixedPanel with improved UX and functionality
 */
export const MixedPanel: React.FC<MixedPanelProps> = ({
  selectedNodes,
  selectedEdges,
}) => {
  const theme = useTheme();
  const [, setSelectedNode] = useStore("selectedNode");
  const [, setSelectedEdge] = useStore("selectedEdge");
  const [, setSelectedNodes] = useStore("selectedNodes");
  const [, setSelectedEdges] = useStore("selectedEdges");

  const totalCount = selectedNodes.length + selectedEdges.length;

  const handleClearSelection = () => {
    setSelectedNode(null);
    setSelectedEdge(null);
    setSelectedNodes([]);
    setSelectedEdges([]);
  };

  return (
    <PanelChrome
      title="Mixed Selection"
      subtitle={`${totalCount} items selected`}
      actions={[
        <Button
          key="clear"
          size="small"
          startIcon={<ClearIcon />}
          onClick={handleClearSelection}
          sx={{ fontSize: "0.75rem" }}
        >
          Clear All
        </Button>,
      ]}
    >
      <Box sx={{ padding: 2 }}>
        {/* Selection Summary Statistics */}
        <Box sx={{ marginBottom: 3 }}>
          <Typography
            variant="h6"
            sx={{
              fontSize: "0.9rem",
              marginBottom: 1,
              color: theme.palette.text.secondary,
            }}
          >
            Selection Summary
          </Typography>
          <Stack direction="row" spacing={2} sx={{ marginBottom: 2 }}>
            <Box
              sx={{
                padding: 1,
                backgroundColor:
                  theme.palette.mode === "dark"
                    ? "rgba(33, 150, 243, 0.15)"
                    : "#e3f2fd",
                borderRadius: 1,
                minWidth: 60,
                textAlign: "center",
                border: `1px solid ${theme.palette.mode === "dark" ? "rgba(33, 150, 243, 0.3)" : "#bbdefb"}`,
              }}
            >
              <Typography
                variant="h6"
                sx={{
                  fontSize: "1.2rem",
                  fontWeight: 600,
                  color: theme.palette.mode === "dark" ? "#90caf9" : "#1565c0",
                }}
              >
                {selectedNodes.length}
              </Typography>
              <Typography
                variant="caption"
                sx={{
                  color: theme.palette.mode === "dark" ? "#64b5f6" : "#1976d2",
                }}
              >
                Entities
              </Typography>
            </Box>
            <Box
              sx={{
                padding: 1,
                backgroundColor:
                  theme.palette.mode === "dark"
                    ? "rgba(76, 175, 80, 0.15)"
                    : "#e8f5e8",
                borderRadius: 1,
                minWidth: 60,
                textAlign: "center",
                border: `1px solid ${theme.palette.mode === "dark" ? "rgba(76, 175, 80, 0.3)" : "#c8e6c9"}`,
              }}
            >
              <Typography
                variant="h6"
                sx={{
                  fontSize: "1.2rem",
                  fontWeight: 600,
                  color: theme.palette.mode === "dark" ? "#a5d6a7" : "#2e7d32",
                }}
              >
                {selectedEdges.length}
              </Typography>
              <Typography
                variant="caption"
                sx={{
                  color: theme.palette.mode === "dark" ? "#81c784" : "#388e3c",
                }}
              >
                Facts
              </Typography>
            </Box>
          </Stack>
        </Box>

        {/* Entity Section */}
        {selectedNodes.length > 0 && (
          <>
            <Box sx={{ marginBottom: 2 }}>
              <Typography
                variant="h6"
                sx={{
                  fontSize: "0.9rem",
                  marginBottom: 1,
                  color: theme.palette.text.primary,
                  fontWeight: 600,
                }}
              >
                Selected Entities ({selectedNodes.length})
              </Typography>
              <Stack spacing={1}>
                {selectedNodes.slice(0, 5).map((uid) => (
                  <Box
                    key={`entity-${uid}`}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      padding: 1,
                      backgroundColor:
                        theme.palette.mode === "dark"
                          ? "rgba(33, 150, 243, 0.08)"
                          : "#f0f8ff",
                      borderRadius: 1,
                      border: `1px solid ${
                        theme.palette.mode === "dark"
                          ? "rgba(33, 150, 243, 0.2)"
                          : "#d1e7fd"
                      }`,
                    }}
                  >
                    <Chip
                      icon={<EntityIcon />}
                      label="Entity"
                      size="small"
                      sx={{
                        backgroundColor: "#2196f3",
                        color: "white",
                        "& .MuiChip-icon": { color: "white" },
                      }}
                    />
                    <UIDChip uid={uid} label="UID" />
                  </Box>
                ))}
                {selectedNodes.length > 5 && (
                  <Typography
                    variant="body2"
                    sx={{
                      color: theme.palette.text.secondary,
                      fontStyle: "italic",
                      padding: 1,
                    }}
                  >
                    ... and {selectedNodes.length - 5} more entities
                  </Typography>
                )}
              </Stack>
            </Box>
            <Divider sx={{ marginY: 2 }} />
          </>
        )}

        {/* Fact Section */}
        {selectedEdges.length > 0 && (
          <>
            <Box sx={{ marginBottom: 2 }}>
              <Typography
                variant="h6"
                sx={{
                  fontSize: "0.9rem",
                  marginBottom: 1,
                  color: theme.palette.text.primary,
                  fontWeight: 600,
                }}
              >
                Selected Facts ({selectedEdges.length})
              </Typography>
              <Stack spacing={1}>
                {selectedEdges.slice(0, 5).map((uid) => (
                  <Box
                    key={`fact-${uid}`}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      padding: 1,
                      backgroundColor:
                        theme.palette.mode === "dark"
                          ? "rgba(76, 175, 80, 0.08)"
                          : "#f8fff8",
                      borderRadius: 1,
                      border: `1px solid ${
                        theme.palette.mode === "dark"
                          ? "rgba(76, 175, 80, 0.2)"
                          : "#d4edda"
                      }`,
                    }}
                  >
                    <Chip
                      icon={<FactIcon />}
                      label="Fact"
                      size="small"
                      sx={{
                        backgroundColor: "#4caf50",
                        color: "white",
                        "& .MuiChip-icon": { color: "white" },
                      }}
                    />
                    <UIDChip uid={uid} label="UID" />
                  </Box>
                ))}
                {selectedEdges.length > 5 && (
                  <Typography
                    variant="body2"
                    sx={{
                      color: theme.palette.text.secondary,
                      fontStyle: "italic",
                      padding: 1,
                    }}
                  >
                    ... and {selectedEdges.length - 5} more facts
                  </Typography>
                )}
              </Stack>
            </Box>
            <Divider sx={{ marginY: 2 }} />
          </>
        )}

        {/* Collection Information Note */}
        {selectedEdges.length > 0 && (
          <Box sx={{ marginBottom: 2 }}>
            <Typography
              variant="h6"
              sx={{
                fontSize: "0.9rem",
                marginBottom: 1,
                color: theme.palette.text.primary,
                fontWeight: 600,
              }}
            >
              Collection Information
            </Typography>
            <Typography
              variant="body2"
              sx={{
                color: theme.palette.text.secondary,
                fontStyle: "italic",
                padding: 1,
                backgroundColor:
                  theme.palette.mode === "dark"
                    ? "rgba(76, 175, 80, 0.05)"
                    : "#f8fff8",
                borderRadius: 1,
              }}
            >
              To view and edit collection assignments, select individual facts
              from the list above.
            </Typography>
          </Box>
        )}

        {/* User Guidance */}
        <Alert severity="info" sx={{ marginTop: 2 }}>
          <Typography variant="body2" sx={{ fontSize: "0.85rem" }}>
            <strong>Mixed Selection Active:</strong> You have selected both
            entities and facts. Use "Clear All" to reset your selection, or
            select individual items to view detailed panels.
          </Typography>
        </Alert>
      </Box>
    </PanelChrome>
  );
};
