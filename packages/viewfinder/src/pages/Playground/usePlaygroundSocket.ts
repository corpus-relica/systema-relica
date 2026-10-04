import { useState, useEffect, useCallback, useRef } from "react";
import { portalWs } from "../../socket";
import { useStores } from "../../context/RootStoreContext";
import { INFRASTRUCTURE_EVENTS } from "./actionCatalog";

export interface EventLogEntry {
  id: string;
  timestamp: Date;
  event: string;
  payload: unknown;
}

export interface ActionResponse {
  success: boolean;
  data?: unknown;
  error?: string;
  durationMs: number;
}

export interface ConnectionInfo {
  connected: boolean;
  authenticated: boolean;
  clientId: string | null;
  userId: string;
  environmentId: string | null;
}

const MAX_EVENT_LOG = 200;

export function usePlaygroundSocket() {
  const rootStore = useStores();
  const { authStore } = rootStore;

  const [eventLog, setEventLog] = useState<EventLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const eventIdCounter = useRef(0);

  const connectionInfo: ConnectionInfo = {
    connected: portalWs.isConnected(),
    authenticated: portalWs.getAuthenticationStatus(),
    clientId: portalWs.getClientId(),
    userId: authStore.userId,
    environmentId: rootStore.environmentId ?? null,
  };

  // Capture server-pushed events for the log
  useEffect(() => {
    const handler = (eventData: {
      event?: string;
      type?: string;
      payload?: unknown;
      data?: unknown;
    }) => {
      const eventName = eventData.event || eventData.type || "unknown";

      // Filter out infrastructure noise
      if (INFRASTRUCTURE_EVENTS.has(eventName)) return;

      const entry: EventLogEntry = {
        id: `evt-${++eventIdCounter.current}`,
        timestamp: new Date(),
        event: eventName,
        payload: eventData.payload || eventData.data || eventData,
      };

      setEventLog((prev) => {
        const next = [...prev, entry];
        return next.length > MAX_EVENT_LOG ? next.slice(-MAX_EVENT_LOG) : next;
      });
    };

    // portalWs.on uses the internal EventEmitter — onAny messages are dispatched through handleMessage
    // We listen on a wildcard-ish approach: subscribe to known system events
    const systemEvents = [
      "system:loadedFacts",
      "system:unloadedFacts",
      "system:selectedEntity",
      "system:selectedNone",
      "system:selectedFact",
      "system:deselectedFact",
      "system:entitiesCleared",
      "system:stateInitialized",
      "system:stateChanged",
      "system:loadedModels",
      "system:unloadedModels",
      "setup/status-update",
      "cache/status-update",
      "system:nousChatResponse",
      "system:nousChatError",
      "system:nousAiResponse",
      "system:nousAiError",
      "system:nousConnectionStatus",
    ];

    // Create stable references so we can properly unsubscribe
    const listeners = systemEvents.map((evt) => {
      const listener = (data: unknown) => {
        handler({ event: evt, payload: data });
      };
      portalWs.on(evt, listener);
      return { evt, listener };
    });

    return () => {
      for (const { evt, listener } of listeners) {
        portalWs.off(evt, listener);
      }
    };
  }, []);

  const sendAction = useCallback(
    async (
      topic: string,
      payload: Record<string, unknown>,
    ): Promise<ActionResponse> => {
      if (!portalWs.isConnected()) {
        return {
          success: false,
          error: "Not connected to Portal",
          durationMs: 0,
        };
      }
      if (!portalWs.getAuthenticationStatus()) {
        return { success: false, error: "Not authenticated", durationMs: 0 };
      }

      setIsLoading(true);
      const start = performance.now();

      try {
        const data = await portalWs.sendRequest(topic, {
          ...payload,
          userId: authStore.userId,
          clientId: portalWs.getClientId(),
          environmentId: rootStore.environmentId,
        });
        const durationMs = Math.round(performance.now() - start);
        return { success: true, data, durationMs };
      } catch (err: unknown) {
        const durationMs = Math.round(performance.now() - start);
        const message = err instanceof Error ? err.message : String(err);
        return { success: false, error: message, durationMs };
      } finally {
        setIsLoading(false);
      }
    },
    [authStore.userId, rootStore.environmentId],
  );

  const clearEventLog = useCallback(() => {
    setEventLog([]);
  }, []);

  return {
    connectionInfo,
    sendAction,
    isLoading,
    eventLog,
    clearEventLog,
  };
}
