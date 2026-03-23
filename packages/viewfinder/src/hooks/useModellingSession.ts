import { useState, useCallback } from "react";
import { portalWs } from "../socket";
import { ClarityActions } from "@relica/websocket-contracts";
import type {
  ClientSessionEvent,
  SessionInitResponse,
  SessionEventResponse,
  SessionCommitResponse,
} from "@relica/websocket-contracts";
import type { StepViewModel, EntityRef } from "@relica/types";

/**
 * Hook for managing a SCION.core modelling session.
 *
 * Encapsulates all WebSocket calls and local state for a single session.
 * Components stay as thin renderers of the StepViewModel returned by the server.
 */
export const useModellingSession = () => {
  const [viewModel, setViewModel] = useState<StepViewModel | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<{
    success: boolean;
    factCount: number;
    error?: string;
  } | null>(null);

  const initSession = useCallback(
    async (
      procedureId: string,
      initialContext?: Record<string, EntityRef | string>,
      visibleCollections?: number[],
    ) => {
      setIsLoading(true);
      setError(null);
      setCommitResult(null);
      try {
        const result: SessionInitResponse = await portalWs.sendRequest(
          ClarityActions.SESSION_INIT,
          { procedureId, initialContext, visibleCollections },
        );
        setSessionId(result.sessionId);
        setViewModel(result.viewModel);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Session init failed";
        setError(msg);
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  const sendEvent = useCallback(
    async (event: ClientSessionEvent) => {
      if (!sessionId) return;
      setIsLoading(true);
      setError(null);
      try {
        const result: SessionEventResponse = await portalWs.sendRequest(
          ClarityActions.SESSION_EVENT,
          { sessionId, event },
        );
        setViewModel(result.viewModel);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Session event failed";
        setError(msg);
      } finally {
        setIsLoading(false);
      }
    },
    [sessionId],
  );

  const commitSession = useCallback(
    async (collectionUid: number, collectionName: string) => {
      if (!sessionId) return;
      setIsLoading(true);
      setError(null);
      try {
        const result = await portalWs.sendRequest(
          ClarityActions.SESSION_COMMIT,
          { sessionId, collectionUid, collectionName },
        );
        // Defensively check for error in response data
        if (result?.error) {
          throw new Error(result.error);
        }
        const persisted = (result as SessionCommitResponse).persistedFacts ?? [];
        setCommitResult({
          success: true,
          factCount: persisted.length,
        });
        // Don't clear viewModel/sessionId yet — let the commitResult screen show first.
        // User clicks "Start New Session" which calls clearError → clears commitResult,
        // then the no-session check falls through to procedure picker.
        return persisted;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Session commit failed";
        setCommitResult({
          success: false,
          factCount: 0,
          error: msg,
        });
      } finally {
        setIsLoading(false);
      }
    },
    [sessionId],
  );

  const abortSession = useCallback(async () => {
    if (!sessionId) return;
    setIsLoading(true);
    setError(null);
    try {
      await portalWs.sendRequest(ClarityActions.SESSION_ABORT, { sessionId });
    } catch (err) {
      // Best-effort server abort — still clear local state
      console.warn("Session abort server call failed:", err);
    } finally {
      setViewModel(null);
      setSessionId(null);
      setIsLoading(false);
    }
  }, [sessionId]);

  const clearCommitResult = useCallback(() => {
    setCommitResult(null);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    // If commitResult was showing, also clear session state to return to picker
    if (commitResult) {
      setViewModel(null);
      setSessionId(null);
    }
    setCommitResult(null);
  }, [commitResult]);

  return {
    viewModel,
    sessionId,
    isLoading,
    error,
    commitResult,
    initSession,
    sendEvent,
    commitSession,
    abortSession,
    clearError,
    clearCommitResult,
  };
};
