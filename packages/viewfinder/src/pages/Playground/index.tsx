import React, { useCallback, useState } from "react";
import { Title } from "react-admin";
import { Box, Divider } from "@mui/material";
import { observer } from "mobx-react-lite";
import type { ActionDef } from "./actionCatalog";
import type { ActionResponse } from "./usePlaygroundSocket";
import { usePlaygroundSocket } from "./usePlaygroundSocket";
import ConnectionStatus from "./ConnectionStatus";
import ActionBrowser from "./ActionBrowser";
import PayloadEditor from "./PayloadEditor";
import ResponseViewer from "./ResponseViewer";
import EventLog from "./EventLog";
import RequestHistory, { type HistoryEntry } from "./RequestHistory";

const MAX_HISTORY = 20;

const Playground: React.FC = observer(() => {
  const { connectionInfo, sendAction, isLoading, eventLog, clearEventLog } =
    usePlaygroundSocket();

  const [selectedAction, setSelectedAction] = useState<ActionDef | null>(null);
  const [payload, setPayload] = useState("{}");
  const [response, setResponse] = useState<ActionResponse | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const handleSelectAction = useCallback((action: ActionDef) => {
    setSelectedAction(action);
    setPayload(JSON.stringify(action.payloadExample, null, 2));
    setResponse(null);
  }, []);

  const handleReset = useCallback(() => {
    if (selectedAction) {
      setPayload(JSON.stringify(selectedAction.payloadExample, null, 2));
    }
    setResponse(null);
  }, [selectedAction]);

  const handleSend = useCallback(async () => {
    if (!selectedAction) return;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payload);
    } catch {
      setResponse({
        success: false,
        error: "Invalid JSON payload",
        durationMs: 0,
      });
      return;
    }

    const result = await sendAction(selectedAction.topic, parsed);
    setResponse(result);

    // Add to history
    setHistory((prev) => {
      const entry: HistoryEntry = {
        id: `hist-${Date.now()}`,
        timestamp: new Date(),
        action: selectedAction,
        payload: parsed,
        response: result,
      };
      const next = [entry, ...prev];
      return next.slice(0, MAX_HISTORY);
    });
  }, [selectedAction, payload, sendAction]);

  const handleReplayHistory = useCallback((entry: HistoryEntry) => {
    setSelectedAction(entry.action);
    setPayload(JSON.stringify(entry.payload, null, 2));
    setResponse(entry.response);
  }, []);

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "calc(100vh - 48px)",
        overflow: "hidden",
      }}
    >
      <Title title="Playground" />

      {/* Connection status bar */}
      <ConnectionStatus info={connectionInfo} />

      {/* Main three-panel layout */}
      <Box sx={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Left sidebar: Action Browser */}
        <Box
          sx={{
            width: 260,
            minWidth: 220,
            borderRight: 1,
            borderColor: "divider",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <ActionBrowser
            selectedAction={selectedAction}
            onSelectAction={handleSelectAction}
          />
        </Box>

        {/* Main content area */}
        <Box
          sx={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {/* Top: Request + Response side by side */}
          <Box sx={{ flex: 1, display: "flex", overflow: "hidden" }}>
            {/* Payload editor */}
            <Box
              sx={{
                flex: 1,
                borderRight: 1,
                borderColor: "divider",
                overflow: "hidden",
              }}
            >
              <PayloadEditor
                action={selectedAction}
                payload={payload}
                onPayloadChange={setPayload}
                onSend={handleSend}
                onReset={handleReset}
                isLoading={isLoading}
                userId={connectionInfo.userId}
                clientId={connectionInfo.clientId}
              />
            </Box>

            {/* Response viewer */}
            <Box sx={{ flex: 1, overflow: "hidden" }}>
              <ResponseViewer response={response} />
            </Box>
          </Box>

          <Divider />

          {/* Bottom: Event log + History */}
          <Box
            sx={{
              height: 200,
              minHeight: 120,
              display: "flex",
              borderTop: 1,
              borderColor: "divider",
            }}
          >
            <Box sx={{ flex: 2, overflow: "hidden" }}>
              <EventLog entries={eventLog} onClear={clearEventLog} />
            </Box>
            <Divider orientation="vertical" flexItem />
            <Box sx={{ flex: 1, overflow: "hidden" }}>
              <RequestHistory
                entries={history}
                onReplay={handleReplayHistory}
              />
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
});

export default Playground;
