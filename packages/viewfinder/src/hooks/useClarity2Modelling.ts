import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { portalWs } from "../socket";
import { ClarityActions } from "@relica/websocket-contracts";
import type { ModellingModelType } from "@relica/types";
import {
  PREVIEW_DEBOUNCE_MS,
  StagedPreview,
  SubmitGate,
  modelKey,
  rejectionsOf,
  submitGate,
} from "./modellingPreview";
import type { FormValuesOf } from "../pages/Modelling/payloads";
import { toFormPayload } from "../pages/Modelling/payloads";

/**
 * Reusable hook for Clarity2 modelling operations
 * Now quintessential schema aware - maps directly to @relica/types schemas
 *
 * Previews are debounced and sequenced (#1105): only the latest request's
 * answer is staged, with the model it was made from, and Submit writes the
 * staged facts only while they are the preview of what is on screen and
 * Archivist doesn't reject them.
 *
 * @param modelType - The type of model being created/previewed
 * @returns Object with preview state and operations
 */
const useModelling = (modelType: ModellingModelType) => {
  const [preview, setPreview] = useState<any>(null);
  const [staged, setStagedState] = useState<StagedPreview | null>(null);
  // A preview is scheduled or in flight.
  const [pending, setPendingState] = useState(false);
  // The latest preview request is in flight.
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Refs mirror what submitModel and late responses must see right now,
  // not as of the last render.
  const latestSeq = useRef(0);
  const stagedRef = useRef<StagedPreview | null>(null);
  const pendingRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Resolves the caller of the latest generatePreview; a superseded caller
  // gets [].
  const settle = useRef<((facts: any[]) => void) | null>(null);

  const setStaged = (next: StagedPreview | null) => {
    stagedRef.current = next;
    setStagedState(next);
  };
  const setPending = (next: boolean) => {
    pendingRef.current = next;
    setPendingState(next);
  };
  const supersede = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    settle.current?.([]);
    settle.current = null;
  };

  const keyOf = useCallback(
    (formValues: any): string | null => {
      try {
        return modelKey(mapFormToModel(formValues, modelType));
      } catch {
        return null;
      }
    },
    [modelType],
  );

  useEffect(
    () => () => {
      latestSeq.current++;
      supersede();
    },
    [],
  );

  /**
   * Generate preview of facts without persistence. Resolves to the facts of
   * this request's preview, or [] if a later request superseded it.
   */
  const generatePreview = useCallback(
    (formValues: any): Promise<any[]> => {
      const seq = ++latestSeq.current;
      supersede();
      setPreviewError(null);

      let model: any;
      try {
        model = mapFormToModel(formValues, modelType);
      } catch {
        // Not previewable yet (e.g. a required pick is still empty): there
        // is nothing to stage, and nothing has failed.
        setStaged(null);
        setPending(false);
        setIsPreviewLoading(false);
        return Promise.resolve([]);
      }
      const key = modelKey(model);

      // Already staged for exactly these values: nothing to ask.
      if (stagedRef.current?.key === key) {
        setPending(false);
        setIsPreviewLoading(false);
        return Promise.resolve(stagedRef.current.facts);
      }

      setPending(true);
      return new Promise<any[]>((resolve) => {
        settle.current = resolve;
        timer.current = setTimeout(async () => {
          timer.current = null;
          if (seq !== latestSeq.current) return;
          setIsPreviewLoading(true);
          try {
            const result = await portalWs.sendRequest(
              ClarityActions.PREVIEW_MODEL,
              {
                model,
              },
            );
            if (seq !== latestSeq.current) return; // a later request owns the preview

            // Handle both wrapped (result.data.preview) and direct (result.preview) formats
            const next = result.data?.preview || result.preview || null;
            const facts = next?.facts || [];
            setPreview(next);
            setStaged({
              seq,
              key,
              facts,
              factCheck: next?.factCheck,
              // Clarity2's verdict on the model (#1110).
              validation: next?.validation,
            });
            resolve(facts);
          } catch (error) {
            if (seq !== latestSeq.current) return;
            const errorMessage =
              error instanceof Error
                ? error.message
                : "Preview generation failed";
            // A failed preview leaves nothing to submit.
            setStaged(null);
            setPreviewError(errorMessage);
            console.error("Preview generation error:", error);
            resolve([]);
          } finally {
            if (seq === latestSeq.current) {
              settle.current = null;
              setPending(false);
              setIsPreviewLoading(false);
            }
          }
        }, PREVIEW_DEBOUNCE_MS);
      });
    },
    [modelType],
  );

  /**
   * Whether Submit would write exactly what is on screen, and if not, why.
   */
  const canSubmit = useCallback(
    (formValues: any) =>
      submitGate({
        currentKey: keyOf(formValues),
        pending,
        staged,
        isSubmitting,
      }),
    [keyOf, pending, staged, isSubmitting],
  );

  /**
   * Persist the staged preview's facts, only while they are the preview of
   * `formValues` and Archivist doesn't reject them.
   */
  const submitModel = useCallback(
    async (formValues: any) => {
      const gate = submitGate({
        currentKey: keyOf(formValues),
        pending: pendingRef.current,
        staged: stagedRef.current,
      });
      if (!gate.ok) {
        setSubmitError(gate.reason ?? "Nothing to submit");
        throw new Error(gate.reason ?? "Nothing to submit");
      }
      const previewFacts = stagedRef.current!.facts;

      setIsSubmitting(true);
      setSubmitError(null);

      try {
        const result = await portalWs.sendRequest(
          ClarityActions.PERSIST_FACTS,
          {
            facts: previewFacts,
            options: {
              collection: formValues.collection?.name || "Generated Models",
              returnFullFacts: false,
            },
          },
        );

        // Handle response from PERSIST_FACTS action
        if (result.success && result.data) {
          // Standard wrapped format with facts
          // Clear preview after successful persistence
          setStaged(null);
          return result.data;
        } else if (result.facts && result.factIds) {
          // Direct format from Clarity service (unwrapped)
          setStaged(null);
          return result;
        } else {
          const error = result.error || "Failed to persist facts";
          setSubmitError(error);
          throw new Error(error);
        }
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : "Model creation failed";
        setSubmitError(errorMessage);
        console.error("Model submission error:", error);
        throw error;
      } finally {
        setIsSubmitting(false);
      }
    },
    [keyOf],
  );

  /**
   * Clear preview state
   */
  const clearPreview = useCallback(() => {
    latestSeq.current++;
    supersede();
    setPreview(null);
    setStaged(null);
    setPending(false);
    setIsPreviewLoading(false);
    setPreviewError(null);
  }, []);

  /**
   * Clear all errors
   */
  const clearErrors = useCallback(() => {
    setPreviewError(null);
    setSubmitError(null);
  }, []);

  const previewFacts = useMemo(() => staged?.facts ?? [], [staged]);
  const rejections = useMemo(() => rejectionsOf(staged?.factCheck), [staged]);

  return {
    // Preview state
    preview,
    previewFacts, // The staged facts: what Submit would write
    isPreviewLoading,
    isPreviewPending: pending,
    previewError,
    factCheck: staged?.factCheck,
    validation: staged?.validation, // what Clarity2 says to fix (#1110)
    rejections, // Archivist's rejections, by index into previewFacts

    // Submit state
    isSubmitting,
    submitError,

    // Operations
    generatePreview,
    canSubmit,
    submitModel,
    clearPreview,
    clearErrors,
  };
};

type ModellingHook<Values> = Omit<
  ReturnType<typeof useModelling>,
  "generatePreview" | "canSubmit" | "submitModel"
> & {
  generatePreview: (values: Values) => Promise<any[]>;
  canSubmit: (values: Values) => SubmitGate;
  submitModel: (values: Values) => Promise<any>;
};

/**
 * Every form sends a shared payload (#1106; the last form without one,
 * Classify Individual, went in #1127), so its values are typed.
 */
export function useClarity2Modelling<K extends ModellingModelType>(
  modelType: K,
): ModellingHook<FormValuesOf<K>>;
export function useClarity2Modelling(modelType: ModellingModelType) {
  return useModelling(modelType);
}

/** The payload a form's values become (`pages/Modelling/payloads`, #1106). */
export const mapFormToModel = (values: any, type: ModellingModelType) =>
  toFormPayload(type, values);
