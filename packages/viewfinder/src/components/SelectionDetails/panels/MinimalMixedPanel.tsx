import type { Uid } from "@relica/types";
import React from "react";
import { Box, Typography } from "@mui/material";
import { PanelChrome, UIDChip } from "../shared";
import { TEXT_MUTED, SURFACE_RAISED } from "../../../tokens";

interface MinimalMixedPanelProps {
  selectedNodes: Uid[];
  selectedEdges: Uid[];
}

/**
 * MinimalMixedPanel - shows a simple list of mixed selections
 * Minimal implementation as requested - detailed views come later
 */
export const MinimalMixedPanel: React.FC<MinimalMixedPanelProps> = ({
  selectedNodes,
  selectedEdges,
}) => {
  const totalCount = selectedNodes.length + selectedEdges.length;

  return (
    <PanelChrome
      title="Mixed Selection"
      subtitle={`${totalCount} items selected`}
    >
      <Box sx={{ p: 2 }}>
        {selectedNodes.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 0.5, color: TEXT_MUTED }}>
              Entities ({selectedNodes.length})
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
              {selectedNodes.map((uid) => (
                <UIDChip key={`node-${uid}`} uid={uid} label="Entity" />
              ))}
            </Box>
          </Box>
        )}

        {selectedEdges.length > 0 && (
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.5, color: TEXT_MUTED }}>
              Facts ({selectedEdges.length})
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
              {selectedEdges.map((uid) => (
                <UIDChip key={`edge-${uid}`} uid={uid} label="Fact" />
              ))}
            </Box>
          </Box>
        )}

        <Box
          sx={{ mt: 2, p: 1, backgroundColor: SURFACE_RAISED, borderRadius: 1 }}
        >
          <Typography
            variant="body2"
            sx={{ color: TEXT_MUTED, fontStyle: "italic" }}
          >
            Mixed selection panel — detailed views coming in future updates
          </Typography>
        </Box>
      </Box>
    </PanelChrome>
  );
};
