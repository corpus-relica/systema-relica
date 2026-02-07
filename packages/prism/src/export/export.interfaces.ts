export interface ExportCriteria {
  userId: number;
  environmentId?: string;
  collections: number[];
  dateRange?: {
    start?: string; // ISO date string
    end?: string;   // ISO date string
  };
  creators?: string[]; // User IDs/names
  factTypes?: number[]; // Relationship type UIDs
  customGelQuery?: string; // Custom GEL query for advanced filtering
  format: 'csv' | 'excel';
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
  fact_uid: number;
  lh_object_uid: number;
  lh_object_name: string;
  rel_type_uid: number;
  rel_type_name: string;
  rh_object_uid: number;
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