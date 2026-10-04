import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Fact } from "@relica/types";
import Header from "./Header";
import Body from "./Body";
import RootStoreContext from "./context/RootStoreContext";
import rootStore from "./stores/RootStore";
import Box from "@mui/material/Box";
import { ExecuteHybridSearch } from "./hybrid";

const queryClient = new QueryClient();

interface FactTableProps {
  callback: (fact: Fact) => void;
  filter?: {
    type: string;
    uid: number;
  };
  initialQuery?: string;
  showModeToggle?: boolean;
  // "constrained" lists a kind and its subtypes; "individuals" lists the
  // individuals classified under the kind or any of its subtypes (#1104);
  // "values" lists the kind's values (1726), sent to search:hybrid as
  // `valuesOf` (#1209).
  mode?: "search" | "query" | "constrained" | "individuals" | "values";
  constraintUID?: number;
  // Kinds left out of the constraint, with their subtypes (#1122).
  constraintExclude?: number[];
  // Leave the kind's values (1726) out of a constrained list (#1123).
  constraintWithoutValues?: boolean;
  constraintLabel?: string;
  height?: string | number;
  autoload?: boolean;
  readonly?: boolean;
  token?: string;
  executeQuery?: (
    query: string,
    options?: {
      page?: number;
      pageSize?: number;
      filterOptions?: {
        search?: {
          field: "lh_object_name" | "rh_object_name" | "rel_type_name";
          term: string;
          mode: "contains" | "prefix" | "fuzzy";
        };
      };
    },
  ) => Promise<any>;
  validateQuery?: (query: string) => Promise<any>;
  executeSearch?: (
    searchTerm: string,
    options?: {
      page?: number;
      pageSize?: number;
      filter?: any;
    },
  ) => Promise<any>;
  executeUidSearch?: (
    uid: number,
    options?: {
      page?: number;
      pageSize?: number;
    },
  ) => Promise<any>;
  getCollections?: () => Promise<any>;
  // search:hybrid (#1209): with it, a typed term is ranked by hybrid and the
  // hits are listed one per thing; without it, the picker works as before.
  executeHybridSearch?: ExecuteHybridSearch;
}

const FactTable: React.FC<FactTableProps> = ({
  callback,
  filter,
  initialQuery = "",
  showModeToggle = false,
  mode = "search",
  constraintUID,
  // A default keeps the prop optional for consumers whose types are
  // inferred from the built JS.
  constraintExclude = [],
  constraintWithoutValues = false,
  constraintLabel,
  height = "100%",
  autoload = false,
  readonly = false,
  token,
  executeQuery,
  validateQuery,
  executeSearch,
  executeUidSearch,
  getCollections,
  // No default: consumers infer prop types from the built JS, where
  // `= undefined` reads as the type `undefined` and refuses a function.
  // Without one it reads as `any`, like executeSearch.
  executeHybridSearch,
}) => {
  // Validate constrained mode setup
  React.useEffect(() => {
    if (
      (mode === "constrained" || mode === "individuals" || mode === "values") &&
      !constraintUID
    ) {
      console.warn(
        `FactTable: constraintUID is required when mode is '${mode}'`,
      );
    }
  }, [mode, constraintUID]);

  rootStore.filter = filter;
  rootStore.initialQuery = initialQuery;
  rootStore.mode = mode;
  rootStore.constraintUID = constraintUID;
  rootStore.constraintExclude = constraintExclude;
  rootStore.constraintWithoutValues = constraintWithoutValues;
  rootStore.constraintLabel = constraintLabel;
  rootStore.token = token;
  rootStore.executeQuery = executeQuery;
  rootStore.validateQuery = validateQuery;
  rootStore.executeSearch = executeSearch;
  rootStore.executeUidSearch = executeUidSearch;
  rootStore.getCollections = getCollections;
  rootStore.executeHybridSearch = executeHybridSearch;

  return (
    <RootStoreContext.Provider value={rootStore}>
      <QueryClientProvider client={queryClient}>
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            height: height,
            width: "100%",
            overflow: "hidden",
            color: "inherit",
          }}
        >
          <Header
            showModeToggle={showModeToggle}
            readonly={readonly}
            autoload={autoload}
          />
          <Box sx={{ flexGrow: 1, overflow: "auto", minHeight: 0 }}>
            <Body callback={callback} />
          </Box>
        </Box>
      </QueryClientProvider>
    </RootStoreContext.Provider>
  );
};

export default FactTable;
