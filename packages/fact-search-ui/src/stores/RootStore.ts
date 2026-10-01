import { makeAutoObservable } from "mobx";

export class RootStore {
  facts = [];
  totalCount = 0;
  filter: { uid: number; type: string } | undefined;
  initialQuery = "";
  queryResult = { facts: [], vars: [], groundingFacts: [] };
  mode: "search" | "query" | "constrained" | "individuals" = "search";
  constraintUID?: number;
  constraintExclude?: number[];
  constraintWithoutValues?: boolean;
  constraintLabel?: string;
  pageSize: 10 | 20 | 50 | 100 = 50;
  token?: string;
  executeQuery?: (query: string, options?: {
    page?: number;
    pageSize?: number;
    filterOptions?: {
      search?: {
        field: 'lh_object_name' | 'rh_object_name' | 'rel_type_name';
        term: string;
        mode: 'contains' | 'prefix' | 'fuzzy';
      };
    };
  }) => Promise<any>;
  validateQuery?: (query: string) => Promise<any>;
  executeSearch?: (searchTerm: string, options?: {
    page?: number;
    pageSize?: number;
    filter?: any;
  }) => Promise<any>;
  executeUidSearch?: (uid: number, options?: {
    page?: number;
    pageSize?: number;
  }) => Promise<any>;
  getCollections?: () => Promise<any>;
  
  constructor() {
    makeAutoObservable(this);
  }
}

const rootStore = new RootStore();
export default rootStore;
