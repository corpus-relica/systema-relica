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

// Create a function to initialize the axios instance with a token
export const createAxiosInstance = (token?: string) => {
  const instance = axios.create({
    baseURL: import.meta.env.VITE_RELICA_API_URL,
  });

  instance.interceptors.request.use((config) => {
    if (token) {
      config.headers["Authorization"] = `Bearer ${token}`;
    }
    return config;
  });

  // Add response interceptor to handle 401 errors
  instance.interceptors.response.use(
    (response) => response,
    (error) => {
      if (error.response?.status === 401) {
        localStorage.removeItem("access_token");
        localStorage.removeItem("user");
        if (!window.location.hash.includes("/login")) {
          window.location.href = "/#/login";
        }
      }
      return Promise.reject(error);
    }
  );

  return instance;
};

// Export a default instance for cases where no token is needed
let axiosInstance = createAxiosInstance();

// Export a function to update the instance when token changes
export const updateAxiosInstance = (token?: string) => {
  axiosInstance = createAxiosInstance(token);
};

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
