import axios from "axios";
//@ts-ignore
import {
  COLLECTIONS_ENDPOINT,
  UID_SEARCH_KIND_ENDPOINT,
  TEXT_SEARCH_KIND_ENDPOINT,
  UID_SEARCH_INDIVIDUAL_ENDPOINT,
  TEXT_SEARCH_INDIVIDUAL_ENDPOINT,
  UID_SEARCH_ENDPOINT,
  TEXT_SEARCH_ENDPOINT,
  KIND,
  INDIVIDUAL,
  ALL,
} from "@relica/constants";
import qs from "qs"; // You may need to install the 'qs' library

const PORTAL_URL =
  import.meta.env.VITE_PORTAL_API_URL || "http://localhost:2204";

// Mutex to prevent concurrent refresh attempts
let refreshPromise: Promise<boolean> | null = null;

async function doRefresh(): Promise<boolean> {
  const refreshToken = localStorage.getItem("refresh_token");
  if (!refreshToken) {
    return false;
  }

  try {
    const response = await fetch(`${PORTAL_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    if (!response.ok) {
      return false;
    }

    const data = await response.json();
    if (data.access_token) {
      localStorage.setItem("access_token", data.access_token);
      if (data.refresh_token) {
        localStorage.setItem("refresh_token", data.refresh_token);
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function refreshTokens(): Promise<boolean> {
  if (refreshPromise) {
    return refreshPromise;
  }
  refreshPromise = doRefresh().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

function clearAuthAndRedirect() {
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  localStorage.removeItem("user");
  if (!window.location.hash.includes("/login")) {
    window.location.href = "/#/login";
  }
}

const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_RELICA_API_URL,
});

// Request interceptor: read token from localStorage on every request
axiosInstance.interceptors.request.use((config) => {
  const token = localStorage.getItem("access_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor: on 401, attempt refresh and retry once
axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retried) {
      originalRequest._retried = true;

      const refreshed = await refreshTokens();
      if (refreshed) {
        const newToken = localStorage.getItem("access_token");
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return axiosInstance.request(originalRequest);
      }

      clearAuthAndRedirect();
    }

    return Promise.reject(error);
  },
);

export default axiosInstance;

export const uidSearch = async (
  searchTerm: string,
  collectionUID: string = ""
) => {
  try {
    const response = await axiosInstance.get(UID_SEARCH_ENDPOINT, {
      params: { searchTerm, collectionUID },
    });
    const { facts } = response.data;
    return facts;
  } catch (error) {
    console.error("Error:", error);
    throw error;
  }
};

export const getCollections = async () => {
  try {
    console.log("eat veggies!!!", import.meta.env.VITE_RELICA_API_URL);
    const response = await axiosInstance.get(COLLECTIONS_ENDPOINT);
    const collections = response.data;
    return collections;
  } catch (error) {
    console.error("Error:", error);
    throw error;
  }
};

function isIntegerString(str: string) {
  return Number.isInteger(Number(str));
}

// Create a variable to store the current cancel token
let cancelToken: any;

export const performSearch = async (
  searchTerm: string,
  page: number,
  pageSize: number,
  // config: any
  filter: { type: string; uid: number } | undefined
) => {
  const searchType: string = ""; //KIND;
  const selectedCollName = ALL;
  const selectedCollUID = "";

  // Check if there are any previous pending requests
  if (typeof cancelToken != typeof undefined) {
    cancelToken.cancel("Operation canceled due to new request.");
  }

  // Save the new request for cancellation
  cancelToken = axios.CancelToken.source();

  try {
    const isUID = isIntegerString(searchTerm);
    let targetEndpoint;

    if (searchType === KIND) {
      targetEndpoint = isUID
        ? UID_SEARCH_KIND_ENDPOINT
        : TEXT_SEARCH_KIND_ENDPOINT;
    } else if (searchType === INDIVIDUAL) {
      targetEndpoint = isUID
        ? UID_SEARCH_INDIVIDUAL_ENDPOINT
        : TEXT_SEARCH_INDIVIDUAL_ENDPOINT;
    } else if (selectedCollName === ALL) {
      targetEndpoint = isUID ? UID_SEARCH_ENDPOINT : TEXT_SEARCH_ENDPOINT;
    }

    if (targetEndpoint && searchTerm !== "") {
      const response = await axiosInstance.get(targetEndpoint, {
        params: {
          searchTerm,
          collectionUID: selectedCollUID,
          page,
          pageSize,
          filter,
        },
        cancelToken: cancelToken.token, // Assign the cancel token to this request
      });

      console.log("response.data", response.data);
      return {
        facts: response.data.facts,
        totalCount: response.data.totalCount,
      };
    }

    return {
      facts: [],
      totalCount: 0,
    };
  } catch (error) {
    console.error("Error:", error);
    throw error;
  }
};

// Filter options type for text search
interface FilterOptions {
  search?: {
    field: 'lh_object_name' | 'rh_object_name' | 'rel_type_name';
    term: string;
    mode: 'contains' | 'prefix' | 'fuzzy';
  };
}

export const performQuery = async (
  query: string,
  executeQueryFn: (query: string, options?: any) => Promise<any>,
  page: number = 1,
  pageSize: number = 50,
  filterOptions?: FilterOptions
) => {
  // If no WebSocket function provided, fall back to HTTP (for backward compatibility)
  if (!executeQueryFn) {
    try {
      const response = await axiosInstance.post("/query/queryString", {
        queryString: query,
        page,
        pageSize,
        ...(filterOptions ? { filterOptions } : {}),
      });
      return response.data;
    } catch (error) {
      console.error("HTTP query error:", error);
      throw error;
    }
  }

  // Use WebSocket via injected function
  try {
    const result = await executeQueryFn(query, {
      page,
      pageSize,
      ...(filterOptions ? { filterOptions } : {}),
    });

    // Format response for compatibility with existing code
    return {
      facts: result.facts || [],
      groundingFacts: result.groundingFacts || [],
      vars: result.vars || [],
      totalCount: result.totalCount || 0,
    };
  } catch (error) {
    console.error("WebSocket query execution error:", error);
    throw error;
  }
};
