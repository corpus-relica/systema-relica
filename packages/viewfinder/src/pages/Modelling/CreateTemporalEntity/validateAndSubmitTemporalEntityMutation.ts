import { portalWs } from "../../../socket";
import { FactActions } from "@relica/websocket-contracts";
import { throwIfBatchRejected } from "../../../utils/batchRejection";

// Data transformation utility
const normalizeFactData = (fact: any) => {
  return {
    ...fact,
    lh_object_uid: parseInt(fact.lh_object_uid),
    fact_uid: parseInt(fact.fact_uid),
    rel_type_uid: parseInt(fact.rel_type_uid),
    rh_object_uid: parseInt(fact.rh_object_uid),
    uom_uid: fact.uom_uid ? parseInt(fact.uom_uid) : undefined,
    collection_uid: fact.collection_uid
      ? parseInt(fact.collection_uid)
      : undefined,
  };
};

export default (facts: any[], setSubmissionStatus?: any) => ({
  mutationFn: async (fcts: any[]) => {
    if (setSubmissionStatus) setSubmissionStatus("pending");

    // Normalize the facts
    const normalizedFacts = fcts.map(normalizeFactData);

    try {
      console.log(
        "Submitting temporal entity facts via WebSocket...",
        normalizedFacts
      );

      // TODO: Future Clarity Integration
      // When connecting to the Clarity temporal model endpoints, this mutation will be enhanced to:
      //
      // 1. For Point-in-Time entities:
      //    - Call Portal -> Clarity endpoint: POST /model/individuals/temporal/point-in-time
      //    - Payload: { name, timestamp, collection_uid }
      //    - Response: { individual_uid, point_model, timestamp_entity }
      //
      // 2. For Period-in-Time entities:
      //    - Call Portal -> Clarity endpoint: POST /model/individuals/temporal/period-in-time
      //    - Payload: { name, start_timestamp, end_timestamp, collection_uid }
      //    - Response: { individual_uid, period_model, start_point, end_point }
      //
      // 3. Enhanced error handling for temporal-specific validation:
      //    - Temporal consistency checks (start < end for periods)
      //    - Temporal relationship validation
      //    - TimeModelService integration for proper semantic model creation
      //
      // Example future implementation:
      // if (isPointInTime(normalizedFacts)) {
      //   return await portalWs.sendRequest(ClarityActions.CREATE_POINT_IN_TIME, {
      //     name: extractEntityName(normalizedFacts),
      //     timestamp: extractTimestamp(normalizedFacts),
      //     collection_uid: normalizedFacts[0].collection_uid
      //   });
      // } else if (isPeriodInTime(normalizedFacts)) {
      //   return await portalWs.sendRequest(ClarityActions.CREATE_PERIOD_IN_TIME, {
      //     name: extractEntityName(normalizedFacts),
      //     start_timestamp: extractStartTime(normalizedFacts),
      //     end_timestamp: extractEndTime(normalizedFacts),
      //     collection_uid: normalizedFacts[0].collection_uid
      //   });
      // }

      // Current implementation: Use standard fact submission
      // This creates basic classification and relationship facts in the knowledge graph
      // The facts will be processed by Archivist and can later be enhanced by Clarity's
      // semantic model services to create proper temporal entity representations

      if (normalizedFacts.length > 0) {
        const temporalData = {
          entity_uid: normalizedFacts[0].lh_object_uid,
          entity_name: normalizedFacts[0].lh_object_name,
          collection_uid: normalizedFacts[0].collection_uid,
          collection_name: normalizedFacts[0].collection_name,
          temporal_facts: normalizedFacts.length,
        };

        console.log("Temporal entity submission data:", temporalData);

        // Submit facts using standard batch fact submission
        // These facts establish the temporal entity in the knowledge graph
        // and can be processed later by Clarity's temporal model services
        const result = await portalWs.sendRequest(FactActions.SUBMIT_BATCH, {
          facts: normalizedFacts,
        });
        throwIfBatchRejected(result);

        console.log("Temporal entity fact submission successful:", result);
        return result;
      }
    } catch (error) {
      console.error("WebSocket temporal entity fact submission error:", error);

      // TODO: Enhanced error handling for temporal entities
      // Future error types to handle:
      // - TemporalConsistencyError: start time must be before end time
      // - TemporalClassificationError: entity not properly classified as temporal
      // - TimeModelServiceError: failed to create semantic temporal model
      // - ClarityEndpointError: Clarity temporal service unavailable

      // For now, throw the raw error
      throw error;
    }
  },
  onSuccess: (data: any, variables: any, context: any) => {
    console.log(
      "SUCCESS - Temporal entity facts submitted via WebSocket:",
      data
    );

    // TODO: Future success handling
    // - Trigger Clarity semantic model refresh
    // - Update temporal entity cache
    // - Emit real-time updates for temporal model changes
  },
  onError: (error: Error, variables: any, context: any) => {
    console.error(
      "ERROR - WebSocket temporal entity fact submission failed:",
      error
    );

    // TODO: Enhanced error reporting
    // - Log temporal-specific error details
    // - Provide user-friendly temporal error messages
    // - Track temporal entity creation metrics
  },
});

// Helper functions for future Clarity integration
// These will be used when implementing direct temporal endpoint calls

const isPointInTime = (facts: any[]): boolean => {
  // TODO: Implement detection logic for point-in-time facts
  // Look for classification facts with point-in-time rh_object_uid
  return facts.some(
    (fact) => fact.rel_type_uid === 1225 && fact.rh_object_uid === 550023
  );
};

const isPeriodInTime = (facts: any[]): boolean => {
  // TODO: Implement detection logic for period-in-time facts
  // Look for classification facts with period-in-time rh_object_uid
  return facts.some(
    (fact) => fact.rel_type_uid === 1225 && fact.rh_object_uid === 550024
  );
};

const extractEntityName = (facts: any[]): string => {
  // TODO: Extract entity name from facts
  return facts[0]?.lh_object_name || "";
};

const extractTimestamp = (facts: any[]): string => {
  // TODO: Extract timestamp from point-in-time facts
  // Look for temporal value facts and extract ISO timestamp
  return "";
};

const extractStartTime = (facts: any[]): string => {
  // TODO: Extract start time from period-in-time facts
  return "";
};

const extractEndTime = (facts: any[]): string => {
  // TODO: Extract end time from period-in-time facts
  return "";
};
