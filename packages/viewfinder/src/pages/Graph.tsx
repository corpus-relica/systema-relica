import { useState, useCallback, useEffect } from "react";

import { useStores } from "../context/RootStoreContext";

import { observer } from "mobx-react";

import { useStore } from "react-admin";

import { portalSocket } from "../socket";
import { PortalUserActions } from "@relica/websocket-contracts";

import Box from "@mui/material/Box";

import Fab from "@mui/material/Fab";
import {
  CopyAll as CopyAllIcon,
  Close as CloseIcon,
} from "@mui/icons-material";

import XXX from "@relica/fact-search-ui";
import Button from "@mui/material/Button";
import Modal from "@mui/material/Modal";

import GraphAndSelectionLayout from "./GraphToo";
import { isUid, type Fact, type Uid } from "@relica/types";
import { entityLabel, relationLabel } from "../utils/factLabels";
import type { AppProps } from "@relica/3d-graph-ui";

import authProvider from "../authProvider";
import { resolveEntities } from "../PortalClient";
import { useFactSearchUIFunctions } from "../hooks/useFactSearchUIFunctions";
import { useUnloadEntity } from "../hooks/useUnloadEntity";

const USER = "user";

// #1013: icons shown on a hovered node label (screen-space DOM, so any React
// node works as a glyph). Module-level so the identity is stable — 3d-graph-ui
// re-syncs its store whenever this prop changes. View-level, reversible
// actions only; DELETE stays behind the context-menu dialog.
const NODE_AFFORDANCES = [
  {
    id: "unload",
    glyph: <CloseIcon fontSize="inherit" />,
    title: "Unload from view",
  },
];

const Graph = observer(() => {
  const rootStore = useStores();
  const { factDataStore, colorPaletteStore, authStore } = rootStore;
  const { paletteMap } = colorPaletteStore;
  const { facts } = factDataStore;
  const graphView = rootStore.graphViewStore.get(rootStore.environmentId);

  // A selection stored before UIDs were text (#33) holds a number: dropped.
  const [storedNode] = useStore<unknown>("selectedNode", null);
  const [storedEdge] = useStore<unknown>("selectedEdge", null);
  const selectedNode = isUid(storedNode) ? storedNode : null;
  const selectedEdge = isUid(storedEdge) ? storedEdge : null;

  const [searchUIOpen, setSearchUIOpen] = useState(false);
  const [filter] = useState<Uid | null>(null);

  const PANEL_MIN = 240;
  const PANEL_MAX = 560;
  const PANEL_DEFAULT = 320;
  const PANEL_COLLAPSED_WIDTH = 48;
  const STORAGE_KEY = "relica.graph.panelWidth";

  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [panelWidth, setPanelWidth] = useState(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const n = Number(stored);
      if (n >= PANEL_MIN && n <= PANEL_MAX) return n;
    }
    return PANEL_DEFAULT;
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, String(panelWidth));
  }, [panelWidth]);

  const selectNode = (id: Uid) => {
    const userId = authStore.userId;
    const environmentId = rootStore.environmentId;
    portalSocket.send(PortalUserActions.SELECT_ENTITY, {
      userId,
      environmentId,
      uid: id,
    });
  };

  const { unloadEntity } = useUnloadEntity();
  const handleNodeAffordance = (uid: Uid, affordanceId: string) => {
    switch (affordanceId) {
      case "unload":
        unloadEntity(uid);
        break;
      default:
        console.warn("[Graph] unhandled node affordance:", affordanceId);
    }
  };

  const token = authStore.token;

  // All fact-search-ui WebSocket functions with consolidated validation logic
  const {
    executeQuery,
    validateQuery,
    executeSearch,
    executeHybridSearch,
    executeUidSearch,
    getCollections,
  } = useFactSearchUIFunctions(portalSocket);

  // START MENU
  const [open, setOpen] = useState(false);
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [uid, setUid] = useState<Uid | null>(null);
  const [type, setType] = useState("");
  const [relType, setRelType] = useState<Uid | null>(null);

  const handleContextMenuTrigger = async (
    uid: Uid | null,
    type: string,
    event: Parameters<AppProps["onNodeRightClick"]>[1],
    rel_type_uid?: Uid,
  ) => {
    event.preventDefault();
    setX(event.clientX);
    setY(event.clientY);
    setUid(uid);
    setType(type);
    rel_type_uid ? setRelType(rel_type_uid) : null;
    setOpen(true);
  };

  const handleClose = () => {
    setOpen(false);
  };

  // END MENU

  const handleEdgeRollOver = (uid: Uid) => {
    // const fact = factDataStore.facts.find((fact) => fact.fact_uid === uid);
    // const uid2 = fact?.rel_type_uid;
    // graphViewStore.hoveredLinkType = uid2;
    console.log("EDGE ROLLOVER:", uid);
  };

  const handleEdgeRollOut = useCallback(() => {
    // graphViewStore.hoveredLinkType = null;
  }, []);

  const handleEdgeClick = (uid: any) => {
    const userId = authStore.userId;
    const environmentId = rootStore.environmentId;
    portalSocket.send(PortalUserActions.SELECT_FACT, {
      userId,
      environmentId,
      uid,
    });
  };

  const onStageClick = () => {
    setOpen(false);
    const userId = authStore.userId;
    const environmentId = rootStore.environmentId;
    portalSocket.send(PortalUserActions.SELECT_NONE, { userId, environmentId });
  };

  // Helper function to load entities from query results
  const loadQueryResultEntities = async (
    queryResult: any,
    userId: number | string,
    environmentId: string | null,
  ) => {
    try {
      const { facts = [], groundingFacts = [] } = queryResult;

      if (facts.length === 0) {
        console.log("No facts in query results");
        return;
      }

      const allFacts = [...facts, ...groundingFacts];

      // Extract all unique entity UIDs
      const entityUIDs = new Set<Uid>();

      allFacts.forEach((fact: any) => {
        if (fact.lh_object_uid) entityUIDs.add(fact.lh_object_uid);
        if (fact.rh_object_uid) entityUIDs.add(fact.rh_object_uid);
      });

      const uniqueUIDs = Array.from(entityUIDs);

      if (uniqueUIDs.length > 0) {
        // Load all entities from query results
        portalSocket.send(PortalUserActions.LOAD_ENTITIES, {
          uids: uniqueUIDs,
          userId,
          environmentId,
        });

        // Select the first entity for initial focus
        selectNode(uniqueUIDs[0]);

        console.log(
          `Loaded ${uniqueUIDs.length} entities from query results:`,
          uniqueUIDs,
        );
      }
    } catch (error) {
      console.error("Error loading query result entities:", error);
    }
  };

  const handleSearchUIClose = async (res: any) => {
    setSearchUIOpen(false);

    if (!res) return;

    console.log("Search UI closed with result:", authStore.userId, res);

    const identityx = await authProvider.getIdentity?.();
    const userId = authStore.userId;
    const environmentId = rootStore.environmentId;

    // Handle different result types
    if (res.lh_object_uid) {
      // Single entity result (search mode)
      console.log(
        "Loading single entity from search result:",
        res.lh_object_uid,
      );
      portalSocket.send(PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY, {
        uid: res.lh_object_uid,
        userId,
        environmentId,
      });
      selectNode(res.lh_object_uid);
    } else if (res.facts && Array.isArray(res.facts)) {
      // Query result with multiple facts
      console.log(
        "Loading entities from query results:",
        res.facts.length,
        "facts",
      );
      await loadQueryResultEntities(res, userId, environmentId);
    } else {
      console.warn("Unknown result type:", res);
    }
  };

  const copyAll = () => {
    const factStrs = facts.map((fact: Fact) => {
      const lh = entityLabel(fact.lh_object_uid, fact.lh_object_name);
      const rel = relationLabel(fact.rel_type_uid, fact.rel_type_name);
      const rh = entityLabel(fact.rh_object_uid, fact.rh_object_name);
      const definition = fact.full_definition
        ? " : " + fact.full_definition
        : "";
      return `- ${lh} -> ${rel} -> ${rh}${definition}`;
    });
    navigator.clipboard.writeText(factStrs.join("\n"));
  };

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "calc(100vh - 44px)",
      }}
    >
      <Modal
        open={searchUIOpen}
        onClose={() => {
          handleSearchUIClose(null);
        }}
        aria-labelledby="modal-modal-title"
        aria-describedby="modal-modal-description"
      >
        <Box
          sx={{
            bgcolor: "background.paper",
            color: "text.primary",
            border: 1,
            borderColor: "divider",
            p: 2,
            // Force dark styling on fact-search-ui's bundled MUI components
            "& .MuiOutlinedInput-root": {
              color: "text.primary",
              "& fieldset": { borderColor: "divider" },
              "&:hover fieldset": { borderColor: "text.secondary" },
              "& input": { color: "inherit" },
            },
            "& .MuiInputLabel-root": { color: "text.secondary" },
            "& .MuiInputBase-input": { color: "text.primary" },
            "& .MuiSelect-select": { color: "text.primary" },
            "& .MuiSelect-icon": { color: "text.secondary" },
            "& .MuiButton-root": { color: "text.primary" },
            "& .MuiTypography-root": { color: "inherit" },
            "& .MuiIconButton-root": { color: "text.secondary" },
            "& .MuiToggleButton-root": {
              color: "text.secondary",
              borderColor: "divider",
              "&.Mui-selected": {
                color: "text.primary",
                bgcolor: "action.selected",
              },
            },
            "& .MuiTab-root": { color: "text.secondary" },
            "& .MuiTabs-indicator": { bgcolor: "primary.main" },
            "& .MuiChip-root": { color: "text.primary" },
          }}
        >
          <XXX
            token={token}
            mode={filter ? "constrained" : "search"}
            constraintUID={filter ?? undefined}
            constraintLabel={
              filter ? `Constrained to UID: ${filter}` : undefined
            }
            callback={(res: any) => {
              handleSearchUIClose(res);
            }}
            height="90vh"
            showModeToggle={!filter}
            executeQuery={executeQuery}
            validateQuery={validateQuery}
            executeSearch={executeSearch}
            // A typed term is ranked by search:hybrid (#1209).
            executeHybridSearch={executeHybridSearch}
            executeUidSearch={executeUidSearch}
            getCollections={getCollections}
          />
          <Button
            onClick={() => {
              handleSearchUIClose(null);
            }}
          >
            Close
          </Button>
        </Box>
      </Modal>
      <Box
        sx={{
          display: "flex",
          flexDirection: "row",
          flex: 1,
          overflow: "hidden",
        }}
      >
        <Fab
          color="primary"
          aria-label="add"
          sx={{
            position: "absolute",
            top: 10,
            right: panelCollapsed
              ? PANEL_COLLAPSED_WIDTH + 11
              : panelWidth + 11,
          }}
          onClick={copyAll}
        >
          <CopyAllIcon />
        </Fab>
        <GraphAndSelectionLayout
          layout={graphView.layout}
          viewState={graphView.checkpoints}
          onLayoutChange={(name: string) => graphView.setLayout(name)}
          sphereLens={graphView.sphereLens}
          onLensChange={(mode: string) => graphView.setSphereLens(mode)}
          onShapeChange={(shape: string) =>
            graphView.setQuintessentialShape(shape)
          }
          onTreesChange={(trees: string) =>
            graphView.setQuintessentialTrees(trees)
          }
          onIndividualsChange={(mode: string) =>
            graphView.setQuintessentialIndividuals(mode)
          }
          onMovePlane={(category: string, by: 1 | -1) =>
            graphView.moveColumnPlane(
              category as (typeof graphView.columnOrder)[number],
              by,
            )
          }
          open={open}
          handleClose={handleClose}
          x={x}
          y={y}
          uid={uid}
          type={type}
          relType={relType}
          resolveEntities={resolveEntities}
          facts={facts}
          selectNode={selectNode}
          nodeAffordances={NODE_AFFORDANCES}
          onNodeAffordance={handleNodeAffordance}
          handleContextMenuTrigger={handleContextMenuTrigger}
          onStageClick={onStageClick}
          handleEdgeRollOver={handleEdgeRollOver}
          handleEdgeRollOut={handleEdgeRollOut}
          handleEdgeClick={handleEdgeClick}
          selectedNode={selectedNode}
          selectedEdge={selectedEdge}
          paletteMap={paletteMap}
          setSearchUIOpen={setSearchUIOpen}
          panelCollapsed={panelCollapsed}
          onPanelToggle={() => setPanelCollapsed((c) => !c)}
          panelWidth={panelWidth}
          onPanelResize={setPanelWidth}
          panelMin={PANEL_MIN}
          panelMax={PANEL_MAX}
        />
      </Box>
    </Box>
  );
});

export default Graph;
