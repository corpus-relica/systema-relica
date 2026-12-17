import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { portalWs } from "../../../socket";
import { EntityActions, FactActions } from "@relica/websocket-contracts";
import type { Uid } from "@relica/types";

export interface Collection {
  uid: Uid;
  name: string;
  description?: string;
  /** Archivist's mark: the caller may write facts here (#1102, #1051). */
  writable?: boolean;
}

/**
 * Hook to fetch the collection of an entity's definitive fact
 * Looks for classification (1225), specialization (1146), or qualification (1726) facts
 */
export const useEntityDefinitiveFactCollection = (entityUid: Uid | null) => {
  return useQuery({
    queryKey: ["entityDefinitiveFactCollection", entityUid],
    queryFn: async (): Promise<{
      collection_uid?: Uid;
      collection_name?: string;
      fact_uid?: Uid;
    } | null> => {
      if (!entityUid) return null;

      try {
        // On a reload the panel asks before Portal has registered the
        // socket; a request sent then is refused (#1340 found it).
        await portalWs.whenAuthenticated();
        const result = await portalWs.sendRequest(FactActions.GET_DEFINITIVE, {
          uid: entityUid,
        });

        // The result should contain fact information including collection fields
        if (
          result &&
          result[0] &&
          (result[0].collection_uid || result[0].collection_name)
        ) {
          return {
            collection_uid: result[0].collection_uid,
            collection_name: result[0].collection_name,
            fact_uid: result[0].fact_uid,
          };
        }

        return null;
      } catch (error) {
        console.error("Failed to fetch definitive fact collection:", error);
        return null;
      }
    },
    enabled: !!entityUid,
  });
};

/**
 * Hook to fetch all available collections
 * Used by collection management components
 */
export const useAllCollections = () => {
  return useQuery({
    queryKey: ["allCollections"],
    queryFn: async (): Promise<Collection[]> => {
      try {
        console.log("Fetching collections via WebSocket...");
        const result = await portalWs.sendRequest(
          EntityActions.COLLECTIONS_GET,
          {},
        );
        console.log("Collections fetched:", result);

        // The response format should match what's used in Modelling page
        // Expecting an array of collection objects with uid and name
        if (Array.isArray(result)) {
          return result.map((collection: any) => ({
            uid: collection.uid,
            name: collection.name,
            description: collection.description,
            writable: collection.writable === true,
          }));
        }

        return [];
      } catch (error) {
        console.error("Failed to fetch collections:", error);
        throw error;
      }
    },
  });
};

/**
 * Hook to update fact collection assignment
 * Returns mutation function for updating fact's collection
 */
export const useFactCollectionMutation = () => {
  const queryClient = useQueryClient();

  const updateFactCollection = useMutation({
    mutationFn: async ({
      factUid,
      collectionUid,
    }: {
      factUid: Uid;
      /** The collection to move the fact to; null makes it global (admins). */
      collectionUid: Uid | null;
    }) => {
      // Archivist names the collection from its UID and decides whether the
      // caller may move the fact there (#1051).
      const fact = {
        fact_uid: factUid,
        collection_uid: collectionUid,
      };

      // Use FactActions.UPDATE to update the fact
      const result = await portalWs.sendRequest(FactActions.UPDATE, fact);

      // Extract the actual fact from the response structure
      const updatedFact = result?.updatedFact || result;
      return updatedFact;
    },
    onSuccess: (data, variables) => {
      // Update the cached fact data immediately with the new collection info
      if (data && data.fact_uid) {
        // Ensure we have a valid fact object before caching
        console.log("Setting query data for factDetails with:", {
          factUid: variables.factUid,
          data: data,
          hasRequiredFields: !!(
            data.lh_object_uid &&
            data.rel_type_uid &&
            data.rh_object_uid
          ),
        });
        queryClient.setQueryData(["factDetails", variables.factUid], data);
      } else {
        // Fallback to invalidation if no valid fact returned
        console.warn("No valid fact data returned, invalidating cache instead");
        queryClient.invalidateQueries({
          queryKey: ["factDetails", variables.factUid],
        });
      }
    },
    onError: (error) => {
      console.error("Failed to update fact collection:", error);
    },
  });

  return {
    updateFactCollection: updateFactCollection.mutate,
    isUpdating: updateFactCollection.isPending,
  };
};
