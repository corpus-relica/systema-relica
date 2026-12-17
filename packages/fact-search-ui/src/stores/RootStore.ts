import type { Uid } from "@relica/types";
import { makeAutoObservable } from "mobx";
import {
  ExecuteHybridSearch,
  HYBRID_FIRST_LIMIT,
  HybridHit,
  nextLimit,
} from "../hybrid";

export class RootStore {
  facts = [];
  totalCount = 0;
  filter: { uid: Uid; type: string } | undefined;
  initialQuery = "";
  queryResult = { facts: [], vars: [], groundingFacts: [] };
  mode: "search" | "query" | "constrained" | "individuals" | "values" =
    "search";
  constraintUID?: Uid;
  constraintExclude?: Uid[];
  constraintWithoutValues?: boolean;
  constraintLabel?: string;
  pageSize: 10 | 20 | 50 | 100 = 50;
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
    uid: Uid,
    options?: {
      page?: number;
      pageSize?: number;
    },
  ) => Promise<any>;
  getCollections?: () => Promise<any>;
  // search:hybrid (#1209): a host that passes it ranks typed terms with it.
  executeHybridSearch?: ExecuteHybridSearch;
  // Whether the list shows hybrid hits (a term is typed) or fact rows.
  hybridActive = false;
  hits: HybridHit[] = [];
  hybridLimit = HYBRID_FIRST_LIMIT;
  hybridError: string | null = null;

  constructor() {
    makeAutoObservable(this);
  }

  showMoreHits() {
    this.hybridLimit = nextLimit(this.hybridLimit);
  }
}

const rootStore = new RootStore();
export default rootStore;
