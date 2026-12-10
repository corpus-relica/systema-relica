import type { Uid } from "@relica/types";

// UIDs are text (#34); userId is Shutter's account id, not a UID.
export interface ExportCriteria {
  userId: number;
  environmentId?: string;
  collections: Uid[];
  dateRange?: {
    start?: string; // ISO date string
    end?: string; // ISO date string
  };
  creators?: string[]; // User IDs/names
  factTypes?: Uid[]; // Relationship type UIDs
  customGelQuery?: string; // Custom GEL query for advanced filtering
  format: "csv" | "excel";
  includeMetadata: boolean;
  maxRecords: number;
  excelOptions?: {
    includeCharts: boolean;
    includeConditionalFormatting: boolean;
    includeHyperlinks: boolean;
  };
}

export interface ExportResult {
  recordCount: number;
  csvData?: string;
  excelData?: Buffer;
  filename: string;
  contentType: string;
  message?: string;
}

export interface FactExportData {
  fact_uid: Uid;
  lh_object_uid: Uid;
  lh_object_name: string;
  rel_type_uid: Uid;
  rel_type_name: string;
  rh_object_uid: Uid;
  rh_object_name: string;
  created_at: string;
  created_by: string;
  collection_name: string;
}

export interface GelQueryValidationResult {
  isValid: boolean;
  errors?: string[];
  warnings?: string[];
  estimatedResultCount?: number;
  estimatedExecutionTime?: string;
}
