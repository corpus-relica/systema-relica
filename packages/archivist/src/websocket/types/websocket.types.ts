import { Uid } from "@relica/types";
export interface WsMessage<T = any> {
  event: string;
  data: T;
}

export interface WsResponse<T = any> {
  event: string;
  data: T;
}

export interface WsError {
  event: string;
  error: {
    message: string;
    code?: string;
    details?: any;
  };
}

// Fact operation message types
export interface FactCreateMessage {
  lh_object_uid: Uid;
  rh_object_uid: Uid;
  rel_type_uid: Uid;
  [key: string]: any;
}

export interface FactUpdateMessage {
  fact_uid: Uid;
  updates: Partial<FactCreateMessage>;
}

export interface FactQueryMessage {
  uid: Uid;
  includeSubtypes?: boolean;
  maxDepth?: number;
}

// Search message types
export interface SearchMessage {
  query: string;
  page?: number;
  limit?: number;
  filters?: any;
}

export interface CompletionMessage {
  query: string;
  context?: any;
}

// Validation message types
export interface ValidationMessage {
  fact: FactCreateMessage;
  context?: any;
}

// Query message types
export interface QueryMessage {
  query: string;
  parameters?: any;
  page?: number;
  pageSize?: number;
  visibleCollections?: Uid[];
  filterOptions?: {
    collections?: Uid[];
    dateRange?: { start?: string; end?: string };
    creators?: string[];
    factTypes?: number[];
    maxRecords?: number;
  };
}

// Entity retrieval message types
export interface EntityRetrievalMessage {
  uid: Uid;
  options?: any;
}

// Definition message types
export interface DefinitionMessage {
  uid: Uid;
  definition?: any;
}

// Kind message types
export interface KindMessage {
  uid?: Uid;
  query?: string;
  filters?: any;
}

// Aspect message types
export interface AspectMessage {
  uid: Uid;
  operation?: string;
  data?: any;
}

// UID message types
export interface UIDMessage {
  count?: number;
  type?: string;
}
