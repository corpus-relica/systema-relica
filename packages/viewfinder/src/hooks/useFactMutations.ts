import { useMutation, useQueryClient } from "@tanstack/react-query";
import { portalWs } from "../socket";
import { FactActions, type FactValidationError } from "@relica/websocket-contracts";

// Data transformation utilities
const normalizeFactData = (fact: any) => {
  return {
    ...fact,
    lh_object_uid: parseInt(fact.lh_object_uid),
    fact_uid: parseInt(fact.fact_uid),
    rel_type_uid: parseInt(fact.rel_type_uid),
    rh_object_uid: parseInt(fact.rh_object_uid),
    uom_uid: fact.uom_uid ? parseInt(fact.uom_uid) : undefined,
    collection_uid: fact.collection_uid ? parseInt(fact.collection_uid) : undefined,
  };
};

// Single fact mutation hook
export const useFactMutation = (options?: {
  onSuccess?: (data: any) => void;
  onError?: (error: Error) => void;
  setSubmissionStatus?: (status: string) => void;
}) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (factData: any) => {
      if (options?.setSubmissionStatus) {
        options.setSubmissionStatus("pending");
      }

      const normalizedFact = normalizeFactData(factData);
      return await portalWs.sendRequest(FactActions.SUBMIT_FACT, normalizedFact);
    },
    onSuccess: (data) => {
      if (options?.setSubmissionStatus) {
        options.setSubmissionStatus("success");
      }
      // Invalidate related queries
      queryClient.invalidateQueries({ queryKey: ["facts"] });
      
      if (options?.onSuccess) {
        options.onSuccess(data);
      }
    },
    onError: (error: Error) => {
      if (options?.setSubmissionStatus) {
        options.setSubmissionStatus("error");
      }
      console.error("Fact submission failed:", error);
      
      if (options?.onError) {
        options.onError(error);
      }
    },
  });
};

// Batch fact mutation hook
export const useBatchFactMutation = (options?: {
  onSuccess?: (data: any) => void;
  onError?: (error: Error) => void;
  onValidationErrors?: (errors: FactValidationError[]) => void;
  setSubmissionStatus?: (status: string) => void;
}) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (facts: any[]) => {
      if (options?.setSubmissionStatus) {
        options.setSubmissionStatus("pending");
      }

      const normalizedFacts = facts.map(normalizeFactData);
      const result = await portalWs.sendRequest(FactActions.SUBMIT_BATCH, {
        facts: normalizedFacts
      });

      // Check for structured validation errors (returned as data, not thrown)
      const data = result.data ?? result;
      if (data.success === false && data.validationErrors?.length > 0) {
        if (options?.onValidationErrors) {
          options.onValidationErrors(data.validationErrors);
        }
        const summary = data.validationErrors
          .map((e: FactValidationError) => `[${e.index}] ${e.message}`)
          .join('; ');
        throw new Error(`${data.message}: ${summary}`);
      }

      return result;
    },
    onSuccess: (data) => {
      if (options?.setSubmissionStatus) {
        options.setSubmissionStatus("success");
      }
      // Invalidate related queries
      queryClient.invalidateQueries({ queryKey: ["facts"] });

      if (options?.onSuccess) {
        options.onSuccess(data);
      }
    },
    onError: (error: Error) => {
      if (options?.setSubmissionStatus) {
        options.setSubmissionStatus("error");
      }
      console.error("Batch fact submission failed:", error);

      if (options?.onError) {
        options.onError(error);
      }
    },
  });
};

// Fact validation hook (for real-time validation)
export const useFactValidation = () => {
  return useMutation({
    mutationFn: async (factData: any) => {
      const normalizedFact = normalizeFactData(factData);
      return await portalWs.sendRequest(FactActions.VALIDATE, normalizedFact);
    },
  });
};

// Create fact hook (unvalidated, fast pathway)
export const useCreateFactMutation = (options?: {
  onSuccess?: (data: any) => void;
  onError?: (error: Error) => void;
  setSubmissionStatus?: (status: string) => void;
}) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (factData: any) => {
      if (options?.setSubmissionStatus) {
        options.setSubmissionStatus("pending");
      }

      const normalizedFact = normalizeFactData(factData);
      return await portalWs.sendRequest(FactActions.CREATE, normalizedFact);
    },
    onSuccess: (data) => {
      if (options?.setSubmissionStatus) {
        options.setSubmissionStatus("success");
      }
      // Invalidate related queries
      queryClient.invalidateQueries({ queryKey: ["facts"] });
      
      if (options?.onSuccess) {
        options.onSuccess(data);
      }
    },
    onError: (error: Error) => {
      if (options?.setSubmissionStatus) {
        options.setSubmissionStatus("error");
      }
      console.error("Fact creation failed:", error);
      
      if (options?.onError) {
        options.onError(error);
      }
    },
  });
};

// Legacy compatibility function for existing forms
export const createWebSocketMutation = (facts: any[], setSubmissionStatus?: any) => ({
  mutationFn: async (fcts: any[]) => {
    if (setSubmissionStatus) setSubmissionStatus("pending");

    const normalizedFacts = fcts.map(normalizeFactData);
    
    // First validate the facts
    const validation = await portalWs.sendRequest(FactActions.VALIDATE, {
      facts: normalizedFacts
    });

    // Check if validation passed
    const success = Array.isArray(validation) 
      ? validation.every((result: any) => result.isValid)
      : validation.valid !== false;

    if (!success) {
      throw new Error("Fact validation failed");
    }

    // Submit the facts if validation passed
    return await portalWs.sendRequest(FactActions.SUBMIT_BATCH, { 
      facts: normalizedFacts 
    });
  },
  onSuccess: (data: any, variables: any, context: any) => {
    if (setSubmissionStatus) setSubmissionStatus("success");
    console.log("SUCCESS", data);
  },
  onError: (error: Error, variables: any, context: any) => {
    if (setSubmissionStatus) setSubmissionStatus("error");
    console.error("ERROR", error);
  },
});