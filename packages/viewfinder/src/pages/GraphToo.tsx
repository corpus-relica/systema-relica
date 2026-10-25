import React, { useRef, useCallback } from "react";
import type {
  AppProps,
  CameraLensMode,
  LayoutSelection,
} from "@relica/3d-graph-ui";
import { useStore } from "react-admin";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import { useTheme } from "@mui/material/styles";
import {
  ChevronLeft as CollapseIcon,
  ChevronRight as ExpandIcon,
} from "@mui/icons-material";

import GraphContextMenu from "../components/GraphContextMenu";
import GraphLegend from "../components/GraphLegend";
import ColumnOrderControl from "../components/ColumnOrderControl";
import { SessionGraphView } from "../components/SessionGraphView";
import SelectionDetails from "../components/SelectionDetails";
import { BORDER_SUBTLE } from "../tokens";

interface GraphAndSelectionProps
  extends Pick<
    AppProps,
    | "resolveEntities"
    | "facts"
    | "nodeAffordances"
    | "onNodeAffordance"
    | "onStageClick"
    | "selectedEdge"
    | "paletteMap"
    | "viewState"
  > {
  layout: LayoutSelection;
  onLayoutChange: (name: string) => void;
  sphereLens?: CameraLensMode | "off";
  onLensChange?: (mode: string) => void;
  onShapeChange?: (shape: string) => void;
  onTreesChange?: (trees: string) => void;
  onIndividualsChange?: (mode: string) => void;
  onMovePlane?: (category: string, by: 1 | -1) => void;
  open: boolean;
  handleClose: () => void;
  x: number;
  y: number;
  uid: number | null;
  type: string;
  relType: number;
  selectNode: AppProps["onNodeClick"];
  handleContextMenuTrigger: (
    uid: number | null,
    type: string,
    event: Parameters<AppProps["onNodeRightClick"]>[1],
    relType?: number,
  ) => void;
  handleEdgeRollOver: AppProps["onEdgeRollOver"];
  handleEdgeRollOut: AppProps["onEdgeRollOut"];
  handleEdgeClick: AppProps["onEdgeClick"];
  selectedNode: string | number | null;
  setSearchUIOpen: (open: boolean) => void;
  panelCollapsed: boolean;
  onPanelToggle: () => void;
  panelWidth: number;
  onPanelResize: (width: number) => void;
  panelMin: number;
  panelMax: number;
}

const GraphAndSelectionLayout = ({
  open,
  handleClose,
  x,
  y,
  uid,
  type,
  relType,
  resolveEntities,
  layout,
  viewState,
  onLayoutChange,
  sphereLens = "off",
  onLensChange,
  onShapeChange,
  onTreesChange,
  onIndividualsChange,
  onMovePlane,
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
}: GraphAndSelectionProps) => {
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
        const next = Math.max(
          panelMin,
          Math.min(panelMax, dragStart.current.width + delta),
        );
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
    [panelWidth, panelMin, panelMax, onPanelResize],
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
          uid={uid ?? 0}
          type={type}
          relType={relType}
          setSearchUIOpen={setSearchUIOpen}
        />
        <GraphLegend />
        <Box sx={{ flexGrow: 1, position: "relative" }}>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={layout.name}
            onChange={(_, name) => {
              if (name) onLayoutChange(name);
            }}
            aria-label="Graph layout"
            sx={{
              position: "absolute",
              top: 12,
              left: 12,
              zIndex: 2,
              bgcolor: "background.paper",
            }}
          >
            <ToggleButton value="spherical">Sphere</ToggleButton>
            <ToggleButton value="quintessential">Quintessential</ToggleButton>
          </ToggleButtonGroup>
          {layout.name === "spherical" && onLensChange && (
            <ToggleButtonGroup
              exclusive
              size="small"
              value={sphereLens}
              onChange={(_, mode) => {
                if (mode) onLensChange(mode);
              }}
              aria-label="Sphere lens"
              sx={{
                position: "absolute",
                top: 56,
                left: 12,
                zIndex: 2,
                bgcolor: "background.paper",
              }}
            >
              <ToggleButton value="off" title="No lens: the plain view">
                No lens
              </ToggleButton>
              <ToggleButton
                value="depth"
                title="Magnification varies with distance from the camera"
              >
                Depth lens
              </ToggleButton>
              <ToggleButton
                value="center"
                title="Magnifying bubble at the center of the view"
              >
                Center lens
              </ToggleButton>
            </ToggleButtonGroup>
          )}
          {layout.name === "quintessential" && (
            <Box
              sx={{
                position: "absolute",
                top: 12,
                left: 172,
                zIndex: 2,
                display: "flex",
                gap: 1,
              }}
            >
              {onShapeChange && (
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={
                    (layout.options as { shape?: string } | undefined)?.shape ??
                    "cone"
                  }
                  onChange={(_, shape) => {
                    if (shape) onShapeChange(shape);
                  }}
                  aria-label="Compartment arrangement"
                  sx={{ bgcolor: "background.paper" }}
                >
                  <ToggleButton value="cone">Cone</ToggleButton>
                  <ToggleButton value="flat">Flat</ToggleButton>
                  <ToggleButton value="column">Column</ToggleButton>
                </ToggleButtonGroup>
              )}
              {onTreesChange && (
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={
                    (layout.options as { trees?: string } | undefined)?.trees ??
                    "two"
                  }
                  onChange={(_, trees) => {
                    if (trees) onTreesChange(trees);
                  }}
                  aria-label="Individuals and concepts"
                  sx={{ bgcolor: "background.paper" }}
                >
                  <ToggleButton value="two">Two trees</ToggleButton>
                  <ToggleButton value="one">One tree</ToggleButton>
                </ToggleButtonGroup>
              )}
              {/* With one tree, individuals share their kinds' cylinders. */}
              {onIndividualsChange &&
                (layout.options as { trees?: string } | undefined)?.trees !==
                  "one" && (
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    value={
                      (layout.options as { individuals?: string } | undefined)
                        ?.individuals ?? "kind"
                    }
                    onChange={(_, mode) => {
                      if (mode) onIndividualsChange(mode);
                    }}
                    aria-label="Where individuals stand"
                    sx={{ bgcolor: "background.paper" }}
                  >
                    <ToggleButton value="kind">At kind</ToggleButton>
                    <ToggleButton value="force">Free</ToggleButton>
                    <ToggleButton value="flat">Level</ToggleButton>
                  </ToggleButtonGroup>
                )}
            </Box>
          )}
          {layout.name === "quintessential" &&
            onMovePlane &&
            (layout.options as { shape?: string } | undefined)?.shape ===
              "column" && (
              <ColumnOrderControl
                order={
                  (layout.options as { order?: string[] } | undefined)?.order ??
                  []
                }
                onMove={onMovePlane}
                sx={{ position: "absolute", top: 52, left: 12, zIndex: 2 }}
              />
            )}
          <SessionGraphView
            cameraLens={
              layout.name === "spherical" && sphereLens !== "off"
                ? sphereLens
                : false
            }
            layout={layout}
            viewState={viewState}
            resolveEntities={resolveEntities}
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
                fact && fact.rel_type_uid,
              );
            }}
            selectedNode={selectedNode == null ? null : Number(selectedNode)}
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
          <IconButton
            size="small"
            onClick={onPanelToggle}
            sx={{ color: "text.secondary" }}
          >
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
            <IconButton
              size="small"
              onClick={onPanelToggle}
              sx={{ color: "text.secondary" }}
            >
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
