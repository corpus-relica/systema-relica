import { useCallback, useEffect, useRef, useState } from "react";
import { portalWs } from "../socket";
import { ClarityActions } from "@relica/websocket-contracts";
import type {
  ClientSessionEvent,
  SessionCommitResponse,
  SessionEventResponse,
  SessionInitResponse,
  SessionPrefill,
  SessionStateEvent,
  SessionSuggestionsEvent,
} from "@relica/websocket-contracts";
import type {
  ProcedureSummary,
  SessionSummary,
  StepSuggestions,
  StepViewModel,
} from "@relica/types";
import {
  sameStep,
  stampOf,
  type StepStamp,
} from "../pages/Modelling/session/sessionValues";
import type { Uid } from "@relica/types";

/** How long to wait for proposals before giving up on them. */
export const SUGGESTION_TIMEOUT_MS = 150_000;

/**
 * A modelling session for this page (#1157). The server holds the session;
 * this keeps its latest view model, which arrives with every answer and is
 * also pushed after any change (#1161), e.g. from another tab.
 *
 * Every failure is a rejected request, shown as `error` (#1161). The page
 * stays busy while any request is in flight, so a double click can't send
 * NEXT twice. Proposals (#1170) are shown only on the step they were asked
 * for.
 */
export const useModellingSession = () => {
  const [procedures, setProcedures] = useState<ProcedureSummary[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [viewModel, setViewModelState] = useState<StepViewModel | null>(null);
  const [inFlight, setInFlight] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [committed, setCommitted] = useState<{ factCount: number } | null>(
    null,
  );
  const [suggestions, setSuggestions] = useState<StepSuggestions | null>(null);
  const [suggesting, setSuggesting] = useState(false);

  const viewModelRef = useRef<StepViewModel | null>(null);
  const suggestRequestRef = useRef<string | null>(null);
  const suggestStampRef = useRef<StepStamp | null>(null);
  const suggestTimerRef = useRef<number | null>(null);
  /** A commit or discard of ours is in flight: its "gone" push is expected. */
  const closingRef = useRef(false);

  const forgetSuggestions = useCallback(() => {
    suggestRequestRef.current = null;
    suggestStampRef.current = null;
    if (suggestTimerRef.current !== null) {
      window.clearTimeout(suggestTimerRef.current);
      suggestTimerRef.current = null;
    }
    setSuggesting(false);
    setSuggestions(null);
  }, []);

  /** Show a view model; proposals made for another step go. */
  const show = useCallback(
    (vm: StepViewModel | null) => {
      viewModelRef.current = vm;
      setViewModelState(vm);
      if (!sameStep(suggestStampRef.current, vm)) forgetSuggestions();
    },
    [forgetSuggestions],
  );

  /**
   * Run a request once the socket is authenticated (a reload sends before it
   * is), showing its failure as `error`.
   */
  const run = useCallback(
    async <T>(request: () => Promise<T>): Promise<T | undefined> => {
      setInFlight((n) => n + 1);
      setError(null);
      try {
        await portalWs.whenAuthenticated();
        return await request();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return undefined;
      } finally {
        setInFlight((n) => n - 1);
      }
    },
    [],
  );

  // Pushed state and proposals (#1161, #1170).
  useEffect(() => {
    const onState = (data: SessionStateEvent) => {
      if (
        !data?.sessionId ||
        data.sessionId !== viewModelRef.current?.sessionId
      ) {
        return;
      }
      if (data.viewModel) {
        show(data.viewModel);
      } else if (!closingRef.current) {
        show(null);
        setError("This session was written or discarded in another tab.");
      }
    };
    const onSuggestions = (data: SessionSuggestionsEvent) => {
      if (!data || data.requestId !== suggestRequestRef.current) return;
      const stamp = suggestStampRef.current;
      suggestRequestRef.current = null;
      if (suggestTimerRef.current !== null) {
        window.clearTimeout(suggestTimerRef.current);
        suggestTimerRef.current = null;
      }
      setSuggesting(false);
      const vm = viewModelRef.current;
      const forThisStep =
        sameStep(stamp, vm) &&
        data.sessionId === stamp?.sessionId &&
        (!data.suggestions || data.suggestions.stepId === stamp?.stepId);
      if (!forThisStep) return;
      if (data.error) setError(`No suggestions: ${data.error}`);
      else if (data.suggestions) setSuggestions(data.suggestions);
    };
    portalWs.on(ClarityActions.SESSION_STATE, onState);
    portalWs.on(ClarityActions.SESSION_SUGGESTIONS, onSuggestions);
    return () => {
      portalWs.off(ClarityActions.SESSION_STATE, onState);
      portalWs.off(ClarityActions.SESSION_SUGGESTIONS, onSuggestions);
      if (suggestTimerRef.current !== null) {
        window.clearTimeout(suggestTimerRef.current);
      }
    };
  }, [show]);

  const loadProcedures = useCallback(
    () =>
      run(async () => {
        const result = await portalWs.sendRequest(
          ClarityActions.SESSION_LIST_PROCEDURES,
          {},
        );
        setProcedures(result?.procedures ?? []);
      }),
    [run],
  );

  const loadSessions = useCallback(
    () =>
      run(async () => {
        const result = await portalWs.sendRequest(
          ClarityActions.SESSION_LIST,
          {},
        );
        setSessions(result?.sessions ?? []);
      }),
    [run],
  );

  const initSession = useCallback(
    (procedureId: string, prefill?: SessionPrefill) =>
      run(async () => {
        setCommitted(null);
        const result: SessionInitResponse = await portalWs.sendRequest(
          ClarityActions.SESSION_INIT,
          { procedureId, prefill },
        );
        show(result.viewModel);
        return result.sessionId;
      }),
    [run, show],
  );

  const resume = useCallback(
    (sessionId: string) =>
      run(async () => {
        setCommitted(null);
        const result: SessionEventResponse = await portalWs.sendRequest(
          ClarityActions.SESSION_GET,
          { sessionId },
        );
        show(result.viewModel);
      }),
    [run, show],
  );

  const sendEvent = useCallback(
    (event: ClientSessionEvent) =>
      run(async () => {
        const sessionId = viewModelRef.current?.sessionId;
        if (!sessionId) return;
        const result: SessionEventResponse = await portalWs.sendRequest(
          ClarityActions.SESSION_EVENT,
          { sessionId, event },
        );
        show(result.viewModel);
      }),
    [run, show],
  );

  /** Write what was reviewed: the preview's key goes with it (#1163). */
  const commit = useCallback(
    (collectionUid: Uid) =>
      run(async () => {
        const vm = viewModelRef.current;
        const previewKey = vm?.preview?.key;
        if (!vm || !previewKey) return;
        closingRef.current = true;
        try {
          const result: SessionCommitResponse = await portalWs.sendRequest(
            ClarityActions.SESSION_COMMIT,
            { sessionId: vm.sessionId, previewKey, collectionUid },
          );
          setCommitted({ factCount: result.persistedFacts?.length ?? 0 });
          show(null);
        } finally {
          closingRef.current = false;
        }
      }),
    [run, show],
  );

  const abort = useCallback(
    (sessionId = viewModelRef.current?.sessionId) =>
      run(async () => {
        if (!sessionId) return;
        const current = sessionId === viewModelRef.current?.sessionId;
        closingRef.current = current;
        try {
          await portalWs.sendRequest(ClarityActions.SESSION_ABORT, {
            sessionId,
          });
          if (current) show(null);
          setSessions((list) => list.filter((s) => s.sessionId !== sessionId));
        } finally {
          closingRef.current = false;
        }
      }),
    [run, show],
  );

  /** Ask the agent for proposals for the current step (#1170). */
  const suggest = useCallback(
    () =>
      run(async () => {
        const vm = viewModelRef.current;
        if (!vm) return;
        forgetSuggestions();
        setSuggesting(true);
        suggestStampRef.current = stampOf(vm);
        try {
          const result = await portalWs.sendRequest(
            ClarityActions.SESSION_SUGGEST,
            { sessionId: vm.sessionId },
          );
          const requestId: string | null = result?.requestId ?? null;
          suggestRequestRef.current = requestId;
          // An answer that never comes (a reconnect, a restart) mustn't
          // leave the button disabled for good.
          suggestTimerRef.current = window.setTimeout(() => {
            if (suggestRequestRef.current !== requestId) return;
            forgetSuggestions();
            setError("No suggestions arrived; try again.");
          }, SUGGESTION_TIMEOUT_MS);
        } catch (err) {
          forgetSuggestions();
          throw err;
        }
      }),
    [run, forgetSuggestions],
  );

  const leave = useCallback(() => {
    show(null);
    setCommitted(null);
    setError(null);
  }, [show]);

  return {
    procedures,
    sessions,
    viewModel,
    isLoading: inFlight > 0,
    error,
    committed,
    suggestions,
    suggesting,
    loadProcedures,
    loadSessions,
    initSession,
    resume,
    sendEvent,
    commit,
    abort,
    suggest,
    leave,
    clearError: () => setError(null),
    dismissSuggestions: () => setSuggestions(null),
  };
};

export type ModellingSession = ReturnType<typeof useModellingSession>;
