import axios from "axios";
import { portalWs } from "./socket";
import { NOUSActions } from "@relica/websocket-contracts";
import { setupAuthInterceptors } from "./utils/authFetch";

const CCAxiosInstance = axios.create({
  baseURL: import.meta.env.VITE_RELICA_API_URL,
});

// Shared auth interceptors with automatic token refresh on 401
setupAuthInterceptors(CCAxiosInstance);

export const retrieveEnvironment = async () => {
  const response = await CCAxiosInstance.get("/environment/retrieve");
  return response.data;
};

export const retrieveCollections = async () => {
  const response = await CCAxiosInstance.get("/retrieveEntity/collections");
  return response.data;
};

export const retrieveKindModel = async (uid: number) => {
  if (!uid) return;
  const response = await CCAxiosInstance.get(`/model/kind/${uid}`);
  console.log("RETRIEVED KIND MODEL", response.data);
  return response.data;
};

export const retrieveIndividualModel = async (uid: number) => {
  if (!uid) return;
  const response = await CCAxiosInstance.get(`/model/individual/${uid}`);
  return response.data.model;
};

export const retrieveModels = async (uids: number[]) => {
  const response = await CCAxiosInstance.get(`/model/${uids}`);
  return response.data;
};

export const updateModelDefinition = async (
  fact_uid: number,
  partial_definition: string,
  full_definition: string,
) => {
  const response = await CCAxiosInstance.put("/model/definition", {
    fact_uid,
    partial_definition,
    full_definition,
  });
  return response.data;
};

export const updateModelName = async (fact_uid: number, name: string) => {
  const response = await CCAxiosInstance.put("/model/name", {
    fact_uid,
    name,
  });
  return response.data;
};

export const updateModelCollection = async (
  fact_uid: number,
  collection_uid: number,
  collection_name: string,
) => {
  const response = await CCAxiosInstance.put("/model/collection", {
    fact_uid,
    collection_uid,
    collection_name,
  });
  return response.data;
};

export const conjureDefinition = async (
  apiKey: string,
  supertypeUID: number,
  newKindName: string,
) => {
  const response = await CCAxiosInstance.get(
    "/artificialIntelligence/conjureDefinition",
    {
      params: { apiKey, supertypeUID, newKindName },
    },
  );
  return response.data;
};

/**
 * NOUS's suggested definition for a new kind under `supertypeUID`: the
 * discriminator clause ("that …", #1110), or "" when it has none. With
 * `newSupertype`, the kind goes under a supertype the form is still defining,
 * which sits under `supertypeUID` (#1111).
 */
export const conjureDefinitionViaWebSocket = async (
  supertypeUID: number,
  newKindName: string,
  newSupertype?: { name: string; definition: string },
): Promise<string> => {
  try {
    const result = await portalWs.sendRequest(NOUSActions.CONJURE_DEFINITION, {
      supertypeUID,
      newKindName,
      ...(newSupertype && { newSupertype }),
    });

    return typeof result?.definition === "string" ? result.definition : "";
  } catch (error) {
    console.error("Failed to conjure definition via WebSocket:", error);
    throw error;
  }
};
