import axios from "axios";
import { getAuthToken } from "./authProvider";
import { portalWs } from "./socket";
import { NOUSActions } from "@relica/websocket-contracts";

const CCAxiosInstance = axios.create({
  baseURL: import.meta.env.VITE_RELICA_API_URL,
});

// Add request interceptor to include auth token
CCAxiosInstance.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Add response interceptor to handle 401 errors
CCAxiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error("🚨 CCClient: Error in response", error);
    if (error.response?.status === 401) {
      console.log("🚨 CCClient: 401 detected, redirecting to login");
      localStorage.removeItem("access_token");
      localStorage.removeItem("user");
      if (!window.location.hash.includes("/login")) {
        window.location.href = "/#/login";
      }
    }
    return Promise.reject(error);
  }
);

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
  console.log("RETRIEVED INDIVIDUAL MODEL", response.data.individual);
  return response.data.individual;
};

export const retrieveModels = async (uids: number[]) => {
  const response = await CCAxiosInstance.get(`/model/${uids}`);
  return response.data;
};

export const updateModelDefinition = async (
  fact_uid: number,
  partial_definition: string,
  full_definition: string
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
  collection_name: string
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
  newKindName: string
) => {
  const response = await CCAxiosInstance.get(
    "/artificialIntelligence/conjureDefinition",
    {
      params: { apiKey, supertypeUID, newKindName },
    }
  );
  return response.data;
};

export const conjureDefinitionViaWebSocket = async (
  supertypeUID: number,
  newKindName: string
) => {
  try {
    const result = await portalWs.sendRequest(NOUSActions.CONJURE_DEFINITION, {
      supertypeUID,
      newKindName,
    });

    // Return just the definition string for compatibility with existing code
    return result.definition || result;
  } catch (error) {
    console.error("Failed to conjure definition via WebSocket:", error);
    throw error;
  }
};

/////////////////////////////////////////////// MODELLING /////////////////

export const getWorkflows = async () => {
  const response = await CCAxiosInstance.get("/modelling/workflows");
  return response.data;
};

export const getWorkflowState = async () => {
  const response = await CCAxiosInstance.get("/modelling/state");
  return response.data;
};

export const initWorkflow = async (workflowId: string) => {
  const response = await CCAxiosInstance.get(
    "/modelling/workflow/init/" + workflowId
  );
  return response.data;
};

export const branchWorkflow = async (fieldId: string, workflowId: string) => {
  const response = await CCAxiosInstance.get(
    "/modelling/workflow/branch/" + fieldId + "/" + workflowId
  );
  return response.data;
};

export const incrementWorkflowStep = async (workflowId: string) => {
  const response = await CCAxiosInstance.get(
    "/modelling/workflow/increment/" + workflowId
  );
  return response.data;
};

export const decrementWorkflowStep = async (workflowId: string) => {
  const response = await CCAxiosInstance.get(
    "/modelling/workflow/decrement/" + workflowId
  );
  return response.data;
};

export const validateWorkflow = async () => {
  const response = await CCAxiosInstance.get("/modelling/workflow/validate");
  return response.data;
};

export const finalizeWorkflow = async () => {
  const response = await CCAxiosInstance.get("/modelling/workflow/finalize");
  return response.data;
};

export const popWorkflow = async () => {
  const response = await CCAxiosInstance.get("/modelling/workflow/pop");
  return response.data;
};

export const setWorkflowValue = async (key: string, value: any) => {
  const response = await CCAxiosInstance.get(
    `/modelling/workflow/setValue/${key}/${value}`
  );
  return response.data;
};

export const setWorkflowKGValue = async (
  key: string,
  uid: number,
  value: any
) => {
  const response = await CCAxiosInstance.get(
    `/modelling/workflow/setKGValue/${key}/${uid}/${value}`
  );
  return response.data;
};
