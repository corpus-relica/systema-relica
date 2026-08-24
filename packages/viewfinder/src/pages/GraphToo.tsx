import React, { useRef, useCallback } from "react";
import { useStore } from "react-admin";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import { useTheme } from "@mui/material/styles";
import {
  ChevronLeft as CollapseIcon,
  ChevronRight as ExpandIcon,
} from "@mui/icons-material";

import GraphContextMenu from "../components/GraphContextMenu";
import GraphLegend from "../components/GraphLegend";
import GraphView from "@relica/3d-graph-ui";
import SelectionDetails from "../components/SelectionDetails";
import { BORDER_SUBTLE } from "../tokens";

const GraphAndSelectionLayout = ({
  open,
  handleClose,
  x,
  y,
  uid,
  type,
  relType,
  categories,
  facts,
  selectNode,
  nodeAffordances,
  onNodeAffordance,
  handleContextMenuTrigger,
  onStageClick,
  handleEdgeRollOver,
  handleEdgeRollOut,
  handleEdgeClick,
  selectedNode,
  selectedEdge,
  paletteMap,
  setSearchUIOpen,
  panelCollapsed,
  onPanelToggle,
  panelWidth,
  onPanelResize,
  panelMin,
  panelMax,
}) => {
  const theme = useTheme();
  const [showGraphStats] = useStore("graph_show_stats", false);
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, width: 0 });

  const handleDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isDragging.current = true;
      dragStart.current = { x: e.clientX, width: panelWidth };

      const onMove = (ev: MouseEvent) => {
        if (!isDragging.current) return;
        const delta = dragStart.current.x - ev.clientX;
        const next = Math.max(panelMin, Math.min(panelMax, dragStart.current.width + delta));
        onPanelResize(next);
      };

      const onUp = () => {
        isDragging.current = false;
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    },
    [panelWidth, panelMin, panelMax, onPanelResize]
  );

  return (
    <Box
      sx={{
        display: "flex",
        width: "100%",
        height: "100%",
        overflow: "hidden",
      }}
    >
      {/* Graph View */}
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          backgroundColor: theme.palette.background.default,
          overflow: "hidden",
        }}
      >
        <GraphContextMenu
          open={open}
          handleClose={handleClose}
          x={x}
          y={y}
          uid={uid}
          type={type}
          relType={relType}
          setSearchUIOpen={setSearchUIOpen}
        />
        <GraphLegend />
        <Box sx={{ flexGrow: 1, position: "relative" }}>
          <GraphView
            categories={categories}
            facts={facts}
            onNodeClick={selectNode}
            nodeAffordances={nodeAffordances}
            onNodeAffordance={onNodeAffordance}
            onNodeRightClick={(uid, event) => {
              console.log("Node right-clicked:", uid);
              handleContextMenuTrigger(uid, "entity", event);
            }}
            onStageClick={onStageClick}
            onEdgeRollOver={handleEdgeRollOver}
            onEdgeRollOut={handleEdgeRollOut}
            onEdgeClick={handleEdgeClick}
            onEdgeRightClick={(uid, event) => {
              const fact = facts.find((fact) => fact.fact_uid === uid);
              handleContextMenuTrigger(
                uid,
                "fact",
                event,
                fact && fact.rel_type_uid
              );
            }}
            selectedNode={parseInt(selectedNode)}
            selectedEdge={selectedEdge}
            paletteMap={paletteMap}
            showStats={showGraphStats}
          />
        </Box>
      </Box>

      {/* Panel */}
      {panelCollapsed ? (
        <Box
          sx={{
            width: 48,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            pt: 1,
            borderLeft: `1px solid ${BORDER_SUBTLE}`,
            backgroundColor: "background.paper",
          }}
        >
          <IconButton size="small" onClick={onPanelToggle} sx={{ color: "text.secondary" }}>
            <CollapseIcon fontSize="small" />
          </IconButton>
        </Box>
      ) : (
        <Box
          sx={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            width: `${panelWidth}px`,
            backgroundColor: "background.paper",
            overflow: "hidden",
          }}
        >
          {/* Drag handle */}
          <Box
            onMouseDown={handleDragStart}
            sx={{
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              width: 4,
              cursor: "col-resize",
              zIndex: 10,
              "&:hover": { backgroundColor: "primary.main", opacity: 0.4 },
            }}
          />

          {/* Collapse toggle pinned at top-right */}
          <Box sx={{ position: "absolute", top: 8, right: 8, zIndex: 5 }}>
            <IconButton size="small" onClick={onPanelToggle} sx={{ color: "text.secondary" }}>
              <ExpandIcon fontSize="small" />
            </IconButton>
          </Box>

          <Box
            sx={{
              flexGrow: 1,
              overflowY: "auto",
              "&::-webkit-scrollbar": { width: "0.4em" },
              "&::-webkit-scrollbar-thumb": {
                backgroundColor: "rgba(255,255,255,0.1)",
                borderRadius: 4,
              },
            }}
          >
            <SelectionDetails />
          </Box>
        </Box>
      )}
    </Box>
  );
};

export default GraphAndSelectionLayout;
