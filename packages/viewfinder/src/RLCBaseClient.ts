import axios from "axios";
//@ts-ignore
import {
  ENTITY_TYPE_ENDPOINT,
  ENTITY_CATEGORY_ENDPOINT,
  SPECIALIZATION_HIERARCHY_ENDPOINT,
  GET_DEFINITION_ENDPOINT,
  COLLECTIONS_ENDPOINT,
  UID_SEARCH_ENDPOINT,
  TEXT_SEARCH_ENDPOINT,
  SUBTYPES_ENDPOINT,
  SUBTYPES_CONE_ENDPOINT,
  ALL_RELATED_FACTS_ENDPOINT,
  CLASSIFIED_ENDPOINT,
  CLASSIFICATION_FACT_ENDPOINT,
  SUBMIT_BINARY_FACT_ENDPOINT,
} from "@relica/constants";
import type { Fact } from "@relica/types";
import { setupAuthInterceptors } from "./utils/authFetch";
import type { Uid } from "@relica/types";

const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_RELICA_API_URL,
});

// Shared auth interceptors with automatic token refresh on 401
setupAuthInterceptors(axiosInstance);

export const getSpecializationHierarchy = async (uid: Uid) => {
  const response = await axiosInstance.get(SPECIALIZATION_HIERARCHY_ENDPOINT, {
    params: { uid },
  });
  return response.data;
};

export const getCollections = async (uid: Uid) => {
  const response = await axiosInstance.get(COLLECTIONS_ENDPOINT, {
    params: { uid },
  });
  return response.data;
};

export const getDefinition = async (uid: Uid) => {
  const response = await axiosInstance.get(GET_DEFINITION_ENDPOINT, {
    params: { uid },
  });
  return response.data;
};

export const uidSearch = async (
  searchTerm: number,
  collectionUID: string = "",
) => {
  try {
    const response = await axiosInstance.get(UID_SEARCH_ENDPOINT, {
      params: { searchTerm, collectionUID },
    });
    const { facts } = response.data;
    return facts;
  } catch (error) {
    console.error("Error:", error);
  }
};

export const textSearch = async (
  searchTerm: string,
  page: number = 1,
  pageSize: number = 50,
) => {
  const response = await axiosInstance.get(TEXT_SEARCH_ENDPOINT, {
    params: { searchTerm, page, pageSize, collectionUID: "" },
  });
  return response.data;
};

export const getEntityType = async (uid: Uid) => {
  const result = await axiosInstance.get(ENTITY_TYPE_ENDPOINT, {
    params: { uid },
  });
  return result.data.type;
};

export const getEntityCategory = async (uid: Uid) => {
  const type = await axiosInstance.get(ENTITY_CATEGORY_ENDPOINT, {
    params: { uid },
  });
  return type.data;
};

export const getAllRelatedFacts = async (uid: Uid) => {
  const response = await axiosInstance.get(ALL_RELATED_FACTS_ENDPOINT, {
    params: { uid },
  });
  return response.data;
};

export const getSubtypes = async (uid: Uid): Promise<Fact[]> => {
  const response = await axiosInstance.get(SUBTYPES_ENDPOINT, {
    params: { uid },
  });
  return response.data.subtypes;
};

export const getSubtypesCone = async (uid: Uid) => {
  const response = await axiosInstance.get(SUBTYPES_CONE_ENDPOINT, {
    params: { uid },
  });
  return response.data;
};

export const getClassified = async (uid: Uid): Promise<Fact[]> => {
  const response = await axiosInstance.get(CLASSIFIED_ENDPOINT, {
    params: { uid },
  });
  return response.data.facts;
};

export const getClassificationFact = async (uid: Uid) => {
  const response = await axiosInstance.get(CLASSIFICATION_FACT_ENDPOINT, {
    params: { uid },
  });
  return response.data;
};

export const resolveUIDs = async (uids: Uid[]) => {
  const response = await axiosInstance.get("/entities", {
    params: { uids: "[" + uids.join(",") + "]" },
  });
  return response.data;
};

export const getEntityPrompt = async ({
  queryKey,
}: {
  queryKey: readonly [string, number];
}) => {
  const [_key, uid] = queryKey;
  const response = await axiosInstance.get("/retrieveEntity/prompt", {
    params: { uid },
  });
  return response.data;
};

export const postEntityPrompt = async (uid: Uid, prompt: string) => {
  const response = await axiosInstance.post("/retrieveEntity/prompt", {
    uid,
    prompt,
  });
  return response.data;
};

export const submitBinaryFact = async (fact: Fact) => {
  const response = await axiosInstance.post(SUBMIT_BINARY_FACT_ENDPOINT, fact);
  return response.data;
};
