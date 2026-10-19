import { useQuery } from "@tanstack/react-query";
import { FactActions } from "@relica/websocket-contracts";
import { Fact } from "@relica/types";
import { getAllRelatedFacts } from "../../../RLCBaseClient";
import { portalWs } from "../../../socket";
import { errorMessageOf } from "../../../utils/ErrorHandler";

/**
 * Hook to fetch fact details using Archivist fact API
 * Returns fact data compatible with Fact interface
 */
export const useFactDetails = (factUid: number | null) => {
  return useQuery({
    queryKey: ["factDetails", factUid],
    queryFn: async (): Promise<Fact | null> => {
      if (!factUid) return null;

      try {
        console.log(`useFactDetails: Fetching fact details for UID ${factUid}`);

        // Use the new FactActions.GET endpoint via Portal
        const result = await portalWs.sendRequest(FactActions.GET, {
          uid: Number(factUid),
        });

        console.log(`useFactDetails: Received fact data:`, result);
        return result;
      } catch (error) {
        console.error(
          `useFactDetails: Failed to fetch fact ${factUid}:`,
          error,
        );
        return null;
      }
    },
    enabled: !!factUid,
  });
};

/**
 * Hook to fetch multiple fact details in batch
 * Used by multi-fact panels
 */
export const useFactDetailsBatch = (factUids: number[]) => {
  return useQuery({
    queryKey: ["factDetailsBatch", factUids],
    queryFn: async (): Promise<Fact[]> => {
      if (factUids.length === 0) return [];

      // TODO: Replace with actual batch fact retrieval endpoint
      console.log(
        `useFactDetailsBatch: Would fetch facts for UIDs [${factUids.join(
          ", ",
        )}]`,
      );

      // Mock batch facts
      return factUids.map(
        (factUid) =>
          ({
            fact_uid: factUid,
            lh_object_uid: 12345 + factUid,
            lh_object_name: `Entity ${12345 + factUid}`,
            rel_type_uid: 1146,
            rel_type_name: "is a specialization of",
            rh_object_uid: 67890 + factUid,
            rh_object_name: `Entity ${67890 + factUid}`,
            partial_definition: `Fact ${factUid} represents a relationship.`,
            full_definition: `Complete definition for fact ${factUid}.`,
            author: "System",
            effective_from: new Date().toISOString(),
            latest_update: new Date().toISOString(),
            approval_status: "approved",
            collection_uid: 500001,
            collection_name: "Default Collection",
          }) as Fact,
      );
    },
    enabled: factUids.length > 0,
  });
};

/**
 * Hook to validate a fact using FactActions.VALIDATE
 * Returns validation status and message
 */
export const useFactValidation = (fact: Fact | null | undefined) => {
  return useQuery({
    queryKey: ["factValidation", fact?.fact_uid],
    queryFn: async (): Promise<{ valid: boolean; message: string } | null> => {
      if (!fact) return null;

      try {
        // Archivist's single-fact check, through Portal: { valid, message? }
        const result = await portalWs.sendRequest(FactActions.VALIDATE, fact);
        const valid = result?.valid === true;
        const fallback =
          typeof result?.valid === "boolean"
            ? valid
              ? "Valid"
              : "Not valid"
            : "No verdict";
        return { valid, message: result?.message || fallback };
      } catch (error) {
        console.error("Fact validation failed:", error);
        return {
          valid: false,
          message: `Validation error: ${errorMessageOf(error)}`,
        };
      }
    },
    enabled: !!fact,
    staleTime: 30000, // Cache for 30 seconds
  });
};

/**
 * Hook to fetch related facts using FactActions.GET_ALL_RELATED
 * Returns facts related to the entities in the current fact
 */
export const useRelatedFacts = (fact: Fact | null | undefined) => {
  return useQuery({
    queryKey: ["relatedFacts", fact?.lh_object_uid, fact?.rh_object_uid],
    queryFn: async (): Promise<Fact[]> => {
      if (!fact) return [];

      try {
        // Get related facts for both left and right entities
        const [lhRelated, rhRelated] = await Promise.all([
          getAllRelatedFacts(fact.lh_object_uid),
          getAllRelatedFacts(fact.rh_object_uid),
        ]);

        // Combine and deduplicate by fact_uid
        const allRelated = [
          ...(lhRelated.facts || []),
          ...(rhRelated.facts || []),
        ];
        const uniqueFacts = allRelated.filter(
          (fact, index, self) =>
            index === self.findIndex((f) => f.fact_uid === fact.fact_uid),
        );

        // Filter out the current fact itself
        return uniqueFacts.filter((f) => f.fact_uid !== fact.fact_uid);
      } catch (error) {
        console.error("Failed to fetch related facts:", error);
        return [];
      }
    },
    enabled: !!fact,
    staleTime: 60000, // Cache for 1 minute
  });
};
