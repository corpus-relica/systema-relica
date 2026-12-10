import { portalWs } from "../socket";
import { PortalUserActions } from "@relica/websocket-contracts";
import { authFetch } from "./authFetch";
import { isUid, type Uid } from "@relica/types";
import { SHUTTER_API_URL } from "./shutterUrl";

export interface CollectionSettings {
  defaultCollectionId: Uid | null;
  /** Collections the user owns, the default included (#1288). */
  ownedCollectionIds?: Uid[];
}

export interface Collection {
  uid: Uid;
  name: string;
}

/**
 * Get current collection settings from backend via Shutter API
 */
export const getUserSettings = async (): Promise<CollectionSettings> => {
  try {
    const token = localStorage.getItem("access_token");

    if (!token) {
      return { defaultCollectionId: null };
    }

    const response = await authFetch(`${SHUTTER_API_URL}/api/user-settings`);

    if (response.ok) {
      const data = await response.json();
      return {
        // Text since #29; anything else (an older Shutter's numbers) is
        // dropped, never converted.
        defaultCollectionId: isUid(data.default_collection_id)
          ? data.default_collection_id
          : null,
        ownedCollectionIds: (data.owned_collection_ids ?? []).filter(isUid),
      };
    }
  } catch (error) {
    console.error("Error fetching user settings:", error);
  }

  return { defaultCollectionId: null };
};

/**
 * Get default collection for fact assignment
 * Returns collection info or null if no default collection is set or collection doesn't exist
 */
export const getDefaultCollectionForFact = async (
  userId: number,
  environmentId?: string,
): Promise<Collection | null> => {
  try {
    const settings = await getUserSettings();

    // If no default collection setting, return null
    if (!settings.defaultCollectionId) {
      console.log("No default collection configured");
      return null;
    }

    // Verify the default collection exists
    if (!portalWs.isConnected() || !portalWs.getAuthenticationStatus()) {
      console.warn("WebSocket not connected, cannot verify default collection");
      return null;
    }

    const collections = await portalWs.sendRequest(
      PortalUserActions.GET_COLLECTIONS,
      {
        userId,
        environmentId,
      },
    );

    if (!collections || !Array.isArray(collections)) {
      console.warn(
        "Invalid collections response, cannot verify default collection",
      );
      return null;
    }

    const defaultCollection = collections.find(
      (c: Collection) => c.uid === settings.defaultCollectionId,
    );
    if (defaultCollection) {
      console.log(
        `Default collection found: ${defaultCollection.name} (${defaultCollection.uid})`,
      );
      return defaultCollection;
    }

    // Default collection was deleted, clear the setting in backend
    console.warn(
      `Default collection ${settings.defaultCollectionId} not found in available collections, clearing setting`,
    );
    try {
      await clearDefaultCollectionSetting();
    } catch (clearError) {
      console.error(
        "Failed to clear invalid default collection setting:",
        clearError,
      );
      // Don't throw here, just log and continue
    }
  } catch (error) {
    console.error("Error fetching default collection:", error);
  }

  return null;
};

/**
 * Get collection information by ID
 * This is used to verify a collection exists and get its name
 */
export const getCollectionById = async (
  collectionId: Uid,
  userId: number,
  environmentId?: string,
): Promise<Collection | null> => {
  if (!portalWs.isConnected() || !portalWs.getAuthenticationStatus()) {
    console.warn("WebSocket not connected, cannot fetch collections");
    return null;
  }

  try {
    const collections = await portalWs.sendRequest(
      PortalUserActions.GET_COLLECTIONS,
      {
        userId,
        environmentId,
      },
    );

    return collections?.find((c: Collection) => c.uid === collectionId) || null;
  } catch (error) {
    console.error("Error fetching collection:", error);
    return null;
  }
};

/**
 * Get collection info for fact creation - this is used BEFORE fact creation
 * to determine collection_uid and collection_name to include in the fact data
 */
export const getCollectionForFactCreation = async (
  userId: number,
  environmentId?: string,
): Promise<{ collection_uid: Uid; collection_name: string } | null> => {
  try {
    const defaultCollection = await getDefaultCollectionForFact(
      userId,
      environmentId,
    );

    if (defaultCollection) {
      console.log(
        `Using default collection for fact creation: ${defaultCollection.name} (${defaultCollection.uid})`,
      );
      return {
        collection_uid: defaultCollection.uid,
        collection_name: defaultCollection.name,
      };
    }

    console.log("No default collection available for fact creation");
    return null;
  } catch (error) {
    console.error("Error getting collection for fact creation:", error);
    return null;
  }
};

/**
 * Clear the default collection setting in backend
 */
export const clearDefaultCollectionSetting = async (): Promise<void> => {
  try {
    const token = localStorage.getItem("access_token");
    if (!token) return;

    await authFetch(`${SHUTTER_API_URL}/api/user-settings`, {
      method: "PUT",
      body: JSON.stringify({
        default_collection_id: null,
      }),
    });
  } catch (error) {
    console.error("Error clearing default collection setting:", error);
  }
};

/**
 * Check if default collection settings are configured
 */
export const hasDefaultCollectionSettings = async (): Promise<boolean> => {
  const settings = await getUserSettings();
  return settings.defaultCollectionId !== null;
};
