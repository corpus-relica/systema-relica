import { useStores } from "../context/RootStoreContext";
import {
  HybridSearchInput,
  HybridSearchResult,
  PortalUserActions,
} from "@relica/websocket-contracts";
import type { Uid } from "@relica/types";

interface WebSocketClient {
  isConnected(): boolean;
  getAuthenticationStatus(): boolean;
  sendRequest(action: string, payload: any): Promise<any>;
}

/**
 * Custom hook for WebSocket-based functions used by fact-search-ui
 * Consolidates connection validation, authentication, and request patterns
 * for search, query, and other WebSocket operations
 */
export const useFactSearchUIFunctions = (portalSocket: WebSocketClient) => {
  const rootStore = useStores();

  const executeSearch = async (searchTerm: string, options: any = {}) => {
    // Handle connection state validation
    if (!portalSocket.isConnected()) {
      throw new Error("Not connected to server");
    }
    if (!portalSocket.getAuthenticationStatus()) {
      throw new Error("Authentication required");
    }

    // Execute search with full context
    return await portalSocket.sendRequest(PortalUserActions.EXECUTE_SEARCH, {
      searchTerm,
      userId: rootStore.authStore.userId,
      environmentId: rootStore.environmentId,
      ...options,
    });
  };

  // search:hybrid (#1209): things ranked by how closely a name looks like the
  // term, one per thing. fact-search-ui sends `filter`, `valuesOf` and `limit`.
  const executeHybridSearch = async (
    query: string,
    options: Omit<HybridSearchInput, "query"> = {},
  ): Promise<HybridSearchResult> => {
    if (!portalSocket.isConnected()) {
      throw new Error("Not connected to server");
    }
    if (!portalSocket.getAuthenticationStatus()) {
      throw new Error("Authentication required");
    }

    return await portalSocket.sendRequest(PortalUserActions.HYBRID_SEARCH, {
      query,
      userId: rootStore.authStore.userId,
      environmentId: rootStore.environmentId,
      ...options,
    });
  };

  const getCollections = async () => {
    // Handle connection state validation
    if (!portalSocket.isConnected()) {
      throw new Error("Not connected to server");
    }
    if (!portalSocket.getAuthenticationStatus()) {
      throw new Error("Authentication required");
    }

    // Get collections with user context
    return await portalSocket.sendRequest(PortalUserActions.GET_COLLECTIONS, {
      userId: rootStore.authStore.userId,
      environmentId: rootStore.environmentId,
    });
  };

  const executeQuery = async (query: string, options: any = {}) => {
    // Handle connection state validation
    if (!portalSocket.isConnected()) {
      throw new Error("Not connected to server");
    }
    if (!portalSocket.getAuthenticationStatus()) {
      throw new Error("Authentication required");
    }

    // Execute with full context
    return await portalSocket.sendRequest(PortalUserActions.EXECUTE_QUERY, {
      query,
      userId: rootStore.authStore.userId,
      environmentId: rootStore.environmentId,
      ...options,
    });
  };

  const validateQuery = async (query: string) => {
    // Handle connection state validation
    if (!portalSocket.isConnected()) {
      throw new Error("Not connected to server");
    }
    if (!portalSocket.getAuthenticationStatus()) {
      throw new Error("Authentication required");
    }

    // Validate with user context
    return await portalSocket.sendRequest(PortalUserActions.VALIDATE_QUERY, {
      query,
      userId: rootStore.authStore.userId,
    });
  };

  const executeUidSearch = async (uid: Uid, options: any = {}) => {
    if (!portalSocket.isConnected()) {
      throw new Error("Not connected to server");
    }
    if (!portalSocket.getAuthenticationStatus()) {
      throw new Error("Authentication required");
    }

    return await portalSocket.sendRequest(
      PortalUserActions.EXECUTE_UID_SEARCH,
      {
        uid,
        userId: rootStore.authStore.userId,
        environmentId: rootStore.environmentId,
        ...options,
      },
    );
  };

  return {
    executeSearch,
    executeHybridSearch,
    executeUidSearch,
    getCollections,
    executeQuery,
    validateQuery,
  };
};
