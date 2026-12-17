import React, { useState, useEffect, useRef } from "react";
import { Layout, useRedirect, useStore } from "react-admin";
import { useLocation } from "react-router-dom";
import { Box, Slide, IconButton, Typography } from "@mui/material";
import { ExpandLess, ExpandMore, Chat as ChatIcon } from "@mui/icons-material";
import {
  SURFACE_OVERLAY_MEDIUM,
  SURFACE_OVERLAY_HEAVY,
  HOVER_HIGHLIGHT,
} from "./tokens";
import { observer } from "mobx-react";
import { MyMenu } from "./MyMenu";
import { MyAppBar } from "./MyAppBar";
import LispREPL from "./LispREPL";
import Chat from "./components/Chat";
import { useStores } from "./context/RootStoreContext";
import { authProvider } from "./authProvider";
import { loadUserEnvironment } from "./PortalClient";
import type { Fact } from "@relica/types";
import { PortalSystemEvents, PrismEvents } from "@relica/websocket-contracts";

// Payloads of the environment events this layout listens to. `origin` is
// set by Portal (#995/#1089); absent means unknown or legacy.
type Origin = { origin?: string };
type UidEvent = Origin & { uid: Uid };

const replHeight = "40vh"; // Adjust as needed
const chatHeight = "50vh"; // Adjust as needed

import { PortalUserActions } from "@relica/websocket-contracts";
import { portalSocket, initializeWebSocket } from "./socket";
import {
  useEntityRenameSubscription,
  useFactUpdatedSubscription,
  useUpdatedFactsSubscription,
} from "./components/SelectionDetails/hooks";
import type { Uid } from "@relica/types";

// const memStore = localStorageStore();

export const MyLayout = observer((props: any) => {
  const redirect = useRedirect();
  const rootStore: any = useStores();

  console.log("vvvv - ROOT STORE vvvv:");
  console.log(rootStore);
  const { factDataStore, authStore, nousDataStore, prismStore } = rootStore;

  const [replOpen, setReplOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  // NOUS chat works on what the graph shows (the environment), so it is
  // offered on the Graph page only; elsewhere it has nothing to work on.
  // The conversation is kept (nousDataStore) for when you come back.
  const chatHere = useLocation().pathname.startsWith("/env/graph");

  const { addFacts, addConcepts } = factDataStore;
  const [isConnected, setIsConnected] = useState(false);

  const [selectedNode, setSelectedNode] = useStore<Uid | null>(
    "selectedNode",
    null,
  );
  const [selectedEdge, setSelectedEdge] = useStore<Uid | null>(
    "selectedEdge",
    null,
  );
  const [selectedNodes, setSelectedNodes] = useStore("selectedNodes", []);
  const [selectedEdges, setSelectedEdges] = useStore("selectedEdges", []);

  // Refresh name-bearing panels across all tabs when any entity is renamed (#833)
  useEntityRenameSubscription();

  // Live-update panels + 3D graph across tabs when a fact is re-expressed (#832)
  useFactUpdatedSubscription();

  // Facts this environment holds, rewritten in the graph by anyone (#1377)
  useUpdatedFactsSubscription();

  const socketInitialized = React.useRef(false);

  const toggleRepl = () => {
    setReplOpen(!replOpen);
  };

  const toggleChat = () => {
    setChatOpen(!chatOpen);
  };

  const sendChatMessage = async (message: string) => {
    // Add user message to store
    nousDataStore.addMessage("user", message);
    // Clear the previous turn's steps and show a pending indicator, so the gap
    // before the first progress event does not read as nothing happening.
    nousDataStore.beginTurn();

    // Get user identity for the chat message
    try {
      const identity = await authProvider.getIdentity?.();
      const userId = identity?.id;
      const environmentId = rootStore.environmentId;

      // Send message via portal socket
      const foo = await portalSocket.send(PortalUserActions.CHAT_USER_INPUT, {
        message,
        userId,
        environmentId,
      });
    } catch (error) {
      console.error("Failed to send chat message:", error);
      // The turn will never arrive, so stop waiting for it — an indicator that
      // spins forever is worse than an error.
      nousDataStore.endTurn();
      nousDataStore.addMessage(
        "assistant",
        "I could not reach the assistant. Check that NOUS is running.",
      );
    }
  };

  const initializeSocketConnection = async () => {
    return new Promise<void>((resolve, reject) => {
      const onPortalConnect = () => {
        console.log("\\\\ CONNECTED SOCKET> PORTAL");
      };

      const onClientRegistered = (d: { clientId?: string }) => {
        console.log("CLIENT REGISTERED?", d);
        if (d.clientId) {
          // portalSocket.clientId = d.clientId;
          // Clean up the one-time listener
          portalSocket.off("system:clientRegistered", onClientRegistered);
          // resolve(d.clientId);
          resolve();
        } else {
          reject(new Error("Failed to register client"));
        }
      };

      portalSocket.on("connect", onPortalConnect);
      portalSocket.on("system:clientRegistered", onClientRegistered);

      const token = localStorage.getItem("access_token");
      if (token) {
        initializeWebSocket(token);
      } else {
        reject(new Error("No access token available"));
      }
    });
  };

  useEffect(() => {
    console.log("vvvv - MY LAYOUT vvvv:");

    const onConnect = () => {
      setIsConnected(true);
      // console.log("🔌Connected to portal socket");
    };

    const onDisconnect = () => {
      setIsConnected(false);
      // console.log("🔌 Disconnected from portal socket");
    };

    // #995: the agent changes the environment on its own initiative, so a
    // change may have no visible cause. Only explicit agent provenance creates
    // an activity record; missing provenance is unknown/legacy.
    const noteIfAgent = (d: any, describe: () => string) => {
      if (d?.origin === "agent")
        nousDataStore.addEnvironmentActivity(describe());
    };

    const onSelectEntity = (d: UidEvent) => {
      setSelectedNode(d.uid);
      setSelectedEdge(null);
      noteIfAgent(d, () => `NOUS selected entity ${d.uid}`);
      // memStore.setItem("selectedNode", d.uid); //
      // memStore.setItem("selectedEdge", null);
    };

    const onSelectFact = (d: UidEvent) => {
      // setSelectedNode(null);
      setSelectedEdge(d.uid);
      noteIfAgent(d, () => `NOUS selected fact ${d.uid}`);
      // memStore.setItem("selectedNode", null);
      // memStore.setItem("selectedEdge", d.uid);
    };

    const onDeselectFact = () => {
      // setSelectedNode(null);
      setSelectedEdge(null);
      // memStore.setItem("selectedNode", null);
      // memStore.setItem("selectedEdge", d.uid);
    };

    const onAddFacts = (d: Origin & { facts: Fact[] }) => {
      factDataStore.addFacts(d.facts);
      noteIfAgent(d, () => {
        const n = d.facts?.length ?? 0;
        return `NOUS loaded ${n} fact${n === 1 ? "" : "s"}`;
      });
    };

    const onRemFacts = (d: Origin & { factUids: Uid[] }) => {
      factDataStore.removeFacts(d.factUids);
      noteIfAgent(d, () => {
        const n = d.factUids?.length ?? 0;
        return `NOUS unloaded ${n} fact${n === 1 ? "" : "s"}`;
      });
    };

    const onAddModels = (d: { models: any[] }) => {
      d.models.forEach((model: any) => {
        const key = "model:" + model.uid;
        // memStore.removeItem(key);
        // memStore.setItem(key, model);
      });
    };

    const onRemModels = (d: { model_uids: Uid[] }) => {
      d.model_uids.forEach((uid: Uid) => {
        const key = "model:" + uid;
        // memStore.removeItem(key);
      });
    };

    const onEntitiesCleared = () => {
      factDataStore.clearFacts();
      // semanticModelStore.clearModels();
      // memStore.setItem("selectedNode", null);
      setSelectedNode(null);
    };

    const onNoneSelected = () => {
      setSelectedNode(null);
      setSelectedEdge(null);
      // memStore.setItem("selectedNode", null);
      // memStore.setItem("selectedEdge", null);
    };

    const onStateInitialized = (state: any) => {
      if (state.mainstate === "REVIEW") {
        redirect("/env/graph");
      } else if (state.mainstate === "MODELLING") {
        redirect("/modelling");
      }
    };

    const onStateChange = (state: any) => {
      if (state.mainstate === "REVIEW") {
        redirect("/env/graph");
      } else if (state.mainstate === "MODELLING") {
        redirect("/modelling");
      }
    };

    const onFinalAnswer = (d: any) => {
      nousDataStore.addMessage("assistant", d.response);
      nousDataStore.endTurn();
    };

    // Progress steps for the turn in flight (#989). Portal forwards these
    // without consuming the reply routing, so many arrive before the answer.
    const onChatProgress = (d: any) => {
      if (d?.step) nousDataStore.addProgress(d);
    };

    // NOUS errors were previously not listened for at all: a failed turn simply
    // never answered, leaving the chat waiting forever with nothing to report.
    // Surfaced as a message rather than only logged — a user who cannot see the
    // failure cannot describe it either.
    const onChatError = (d: any) => {
      console.error("NOUS chat error:", d);
      nousDataStore.addMessage(
        "assistant",
        `Something went wrong: ${d?.error ?? "the assistant could not answer."}`,
      );
      nousDataStore.endTurn();
    };

    const onCacheStatusUpdate = (d: any) => {
      console.log("🔄 PRISM CACHE STATUS UPDATE received in MyLayout:", d);
      if (d && d.data) {
        prismStore.updateCacheStatus(d.data);
      } else if (d) {
        // Handle case where data is directly in the event
        prismStore.updateCacheStatus(d);
      }
    };

    const initializeEnvironment = async () => {
      try {
        // First ensure socket connection and client registration
        if (!socketInitialized.current) {
          await initializeSocketConnection();
          socketInitialized.current = true;
        }

        // Then proceed with environment setup
        const env = await loadUserEnvironment();
        console.log("vvvv - ENVIRONMENT vvvv:", env);
        rootStore.setEnvironmentFacts(env.id, env.facts);

        console.log("NOW WE'RE READY!!!!!!!!!!!!!!!!");
      } catch (error) {
        console.error("Failed to initialize environment:", error);
      }
    };

    initializeEnvironment();

    portalSocket.on("connect", onConnect);
    portalSocket.on("disconnect", onDisconnect);

    portalSocket.on(PortalSystemEvents.SELECTED_ENTITY, onSelectEntity);
    portalSocket.on(PortalSystemEvents.SELECTED_NONE, onNoneSelected);

    portalSocket.on(PortalSystemEvents.SELECTED_FACT, onSelectFact);
    portalSocket.on(PortalSystemEvents.DESELECTED_FACT, onDeselectFact);

    portalSocket.on(PortalSystemEvents.LOADED_FACTS, onAddFacts);
    portalSocket.on(PortalSystemEvents.UNLOADED_FACTS, onRemFacts);
    portalSocket.on(PortalSystemEvents.NOUS_CHAT_RESPONSE, onFinalAnswer);
    portalSocket.on(PortalSystemEvents.NOUS_CHAT_PROGRESS, onChatProgress);
    portalSocket.on(PortalSystemEvents.NOUS_CHAT_ERROR, onChatError);

    // Prism event listeners
    portalSocket.on(PrismEvents.CACHE_STATUS_UPDATE, onCacheStatusUpdate);
    // ccSocket.on("system:loadedModels", onAddModels);
    // ccSocket.on("system:unloadedModels", onRemModels);
    // ccSocket.on("system:entitiesCleared", onEntitiesCleared);

    // ccSocket.on("system:stateInitialized", onStateInitialized);
    // ccSocket.on("system:stateChanged", onStateChange);

    return () => {
      portalSocket.off("connect", onConnect);
      portalSocket.off("disconnect", onDisconnect);
      portalSocket.off(PortalSystemEvents.SELECTED_ENTITY, onSelectEntity);
      portalSocket.off(PortalSystemEvents.SELECTED_NONE, onNoneSelected);
      portalSocket.off(PortalSystemEvents.LOADED_FACTS, onAddFacts);
      portalSocket.off(PortalSystemEvents.UNLOADED_FACTS, onRemFacts);
      portalSocket.off(PortalSystemEvents.NOUS_CHAT_RESPONSE, onFinalAnswer);
      portalSocket.off(PortalSystemEvents.NOUS_CHAT_PROGRESS, onChatProgress);
      portalSocket.off(PortalSystemEvents.NOUS_CHAT_ERROR, onChatError);

      // Prism event cleanup
      portalSocket.off(PrismEvents.CACHE_STATUS_UPDATE, onCacheStatusUpdate);
    };
  }, []);

  return (
    <Layout
      {...props}
      appBar={MyAppBar}
      menu={MyMenu}
      // App-shell geometry (#923): RA's root only has minHeight: 100vh, so
      // any child overflow (it reserves 48px for the appbar; MyAppBar is
      // 44px) grows the document past the viewport and summons a window
      // scrollbar. Lock the root to exactly 100vh, align the frame to the
      // real appbar height, and make #main-content the scroll container —
      // tall pages (lists) scroll inside it, the window never scrolls.
      sx={{
        height: "100vh",
        "& .RaLayout-appFrame": { marginTop: "44px" },
        "& .RaLayout-content": { overflowY: "auto" },
        // RA sizes the sidebar drawer height: calc(100vh - 3em) — font-
        // relative, assuming 16px (= 48px appbar). Our theme fontSize is 13,
        // so 3em = 39px and the drawer overshoots the 44px-appbar frame by
        // 5px; being an unshrinkable flex child (min-height: auto) it props
        // the whole appFrame past 100vh. Let flex stretch size it instead.
        "& .RaSidebar-docked": { height: "auto" },
      }}
    >
      {/* flex: 1 fills #main-content exactly — no viewport math to drift */}
      <Box sx={{ position: "relative", flex: 1 }}>
        {props.children}
        <Slide direction="up" in={replOpen} mountOnEnter unmountOnExit>
          <Box
            sx={{
              position: "fixed",
              bottom: 0,
              left: 0,
              right: 0,
              height: replHeight,
              backgroundColor: SURFACE_OVERLAY_MEDIUM,
              backdropFilter: "blur(5px)",
              display: "flex",
              flexDirection: "column",
              zIndex: 1300,
            }}
          >
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                p: 1,
                color: "white",
              }}
            >
              <Typography variant="body2">Lisp REPL</Typography>
              <IconButton onClick={toggleRepl} color="inherit">
                <ExpandMore />
              </IconButton>
            </Box>
            <Box sx={{ flexGrow: 1, overflow: "auto" }}>
              <LispREPL />
            </Box>
          </Box>
        </Slide>

        {/* Chat Panel */}
        <Slide
          direction="left"
          in={chatOpen && chatHere}
          mountOnEnter
          unmountOnExit
        >
          <Box
            sx={{
              position: "fixed",
              top: 0,
              right: 0,
              bottom: 0,
              width: 400,
              backgroundColor: SURFACE_OVERLAY_HEAVY,
              backdropFilter: "blur(5px)",
              display: "flex",
              flexDirection: "column",
              zIndex: 1300,
            }}
          >
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                px: 2,
                py: 1,
                color: "white",
                borderBottom: `1px solid ${HOVER_HIGHLIGHT}`,
              }}
            >
              <Typography variant="body2">NOUS Chat</Typography>
              <IconButton onClick={toggleChat} color="inherit">
                <ExpandMore />
              </IconButton>
            </Box>
            <Box sx={{ flexGrow: 1, overflow: "hidden", p: 1 }}>
              <Chat
                messages={nousDataStore.messages}
                onSubmit={sendChatMessage}
                progress={nousDataStore.progress}
                thinking={nousDataStore.thinking}
                environmentActivity={nousDataStore.environmentActivity}
              />
            </Box>
          </Box>
        </Slide>

        <IconButton
          color="primary"
          aria-label="open repl"
          onClick={toggleRepl}
          sx={{
            position: "fixed",
            left: "50%",
            bottom: replOpen ? replHeight : 0,
            transform: "translateX(-50%)",
            zIndex: 1301,
            backgroundColor: (theme) => theme.palette.background.paper,
            "&:hover": {
              backgroundColor: (theme) => theme.palette.action.hover,
            },
          }}
        >
          {replOpen ? <ExpandMore /> : <ExpandLess />}
        </IconButton>

        {/* Chat Toggle Button */}
        {chatHere && (
          <IconButton
            color="primary"
            aria-label="open chat"
            onClick={toggleChat}
            sx={{
              position: "fixed",
              right: "20px",
              top: "50%",
              transform: "translateY(-50%)",
              zIndex: 1301,
              backgroundColor: (theme) => theme.palette.background.paper,
              "&:hover": {
                backgroundColor: (theme) => theme.palette.action.hover,
              },
            }}
          >
            <ChatIcon />
          </IconButton>
        )}

        {/* Version readout (#923) — release version + short sha, injected at
            build time (vite define). zIndex sits under the REPL/chat panels
            (1300) so they cover it when open. */}
        <Box
          sx={{
            position: "fixed",
            right: 6,
            bottom: 4,
            zIndex: 1200,
            pointerEvents: "none",
            userSelect: "none",
            color: "text.secondary",
            opacity: 0.5,
            fontFamily: "monospace",
            fontSize: 11,
          }}
        >
          {`v${__APP_VERSION__}${
            __RELEASE_SHA__ ? ` (${__RELEASE_SHA__})` : "-dev"
          }`}
        </Box>
      </Box>
    </Layout>
  );
});
