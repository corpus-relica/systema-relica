// Data fetching hooks for SelectionDetails panels

export { useSelectionState, determinePanelType } from "./useSelectionState";
export { useEntityDetails, useEntityDetailsBatch } from "./useEntityDetails";
export {
  useFactDetails,
  useFactDetailsBatch,
  useFactValidation,
  useRelatedFacts,
} from "./useFactDetails";
export {
  useEntityDefinitiveFactCollection,
  useAllCollections,
  useFactCollectionMutation,
  type Collection,
} from "./useCollections";
export { useEntityMethods } from "./useEntityMethods";
export { useEntityFacts } from "./useEntityFacts";
export { useInvokeMethod } from "./useInvokeMethod";
export {
  useEntityRenameMutation,
  useEntityRenameSubscription,
} from "./useEntityRename";
export { useUpdatedFactsSubscription } from "./useUpdatedFacts";
export {
  useDefaultCollectionId,
  useOwnedCollectionIds,
} from "./useDefaultCollectionId";
export {
  useFactReExpressMutation,
  useFactUpdatedSubscription,
  type ReExpressPayload,
} from "./useFactReExpress";
export { useRelationNames, type RelationNamesResult } from "./useRelationNames";
export {
  useRequiredRoles,
  type RequiredRole,
  type RequiredRolesResult,
} from "./useRequiredRoles";
