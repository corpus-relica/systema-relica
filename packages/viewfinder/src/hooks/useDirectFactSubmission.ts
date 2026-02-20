import { useState, useCallback } from "react";
import { portalWs } from "../socket";
import { FactActions } from "@relica/websocket-contracts";

/**
 * Hook for direct fact submission to Archivist
 * Bypasses Clarity2 model generation for simple facts like binary facts
 * 
 * This is more efficient for simple fact types that don't need
 * the semantic model generation pipeline
 */
export const useDirectFactSubmission = () => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  /**
   * Submit a single fact directly to Archivist
   * Uses Archivist's built-in validation before persistence
   */
  const submitFact = useCallback(async (fact: any) => {
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      console.log("Submitting fact directly to Archivist:", fact);
      
      const result = await portalWs.sendRequest(
        FactActions.SUBMIT_FACT,
        fact
      );

      console.log("Direct fact submission result:", result);
      
      if (result.success === false) {
        const error = result.error || "Failed to submit fact";
        setSubmitError(error);
        throw new Error(error);
      }

      return result;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Fact submission failed";
      setSubmitError(errorMessage);
      console.error("Direct fact submission error:", error);
      throw error;
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  /**
   * Submit multiple facts as a batch
   */
  const submitFactBatch = useCallback(async (facts: any[]) => {
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      console.log("Submitting fact batch directly to Archivist:", facts);
      
      const result = await portalWs.sendRequest(
        FactActions.SUBMIT_BATCH,
        { facts }
      );

      console.log("Direct batch submission result:", result);
      
      if (result.success === false) {
        const error = result.error || "Failed to submit facts";
        setSubmitError(error);
        throw new Error(error);
      }

      return result;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Batch submission failed";
      setSubmitError(errorMessage);
      console.error("Direct batch submission error:", error);
      throw error;
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  /**
   * Clear errors
   */
  const clearErrors = useCallback(() => {
    setSubmitError(null);
  }, []);

  return {
    isSubmitting,
    submitError,
    submitFact,
    submitFactBatch,
    clearErrors,
  };
};