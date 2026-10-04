import { makeAutoObservable, runInAction } from "mobx";

// Reactive store for Prism service state management
// Handles cache operations, bulk import/export, and other Prism functionality
class PrismStore {
  // Cache rebuild state - mirrors backend CacheRebuildStatus schema
  cacheStatus: "idle" | "rebuilding" | "complete" | "error" = "idle";
  cacheProgress = 0;
  cacheMessage = "";
  cacheError = "";

  // UI state for cache operations
  isCacheLoading = false;

  // Future: Bulk import/export state
  importStatus: "idle" | "importing" | "complete" | "error" = "idle";
  importProgress = 0;
  importMessage = "";
  importError = "";

  exportStatus: "idle" | "exporting" | "complete" | "error" = "idle";
  exportProgress = 0;
  exportMessage = "";
  exportError = "";

  constructor() {
    makeAutoObservable(this);
  }

  // Cache management methods
  updateCacheStatus(data: {
    status?: "idle" | "rebuilding" | "complete" | "error";
    progress?: number;
    message?: string;
    error?: string;
  }) {
    runInAction(() => {
      if (data.status !== undefined) this.cacheStatus = data.status;
      if (data.progress !== undefined) this.cacheProgress = data.progress;
      if (data.message !== undefined) this.cacheMessage = data.message;
      if (data.error !== undefined) this.cacheError = data.error;
    });
  }

  setCacheLoading(loading: boolean) {
    this.isCacheLoading = loading;
  }

  clearCacheError() {
    this.cacheError = "";
  }

  // Future: Bulk import methods
  updateImportStatus(data: {
    status?: "idle" | "importing" | "complete" | "error";
    progress?: number;
    message?: string;
    error?: string;
  }) {
    runInAction(() => {
      if (data.status !== undefined) this.importStatus = data.status;
      if (data.progress !== undefined) this.importProgress = data.progress;
      if (data.message !== undefined) this.importMessage = data.message;
      if (data.error !== undefined) this.importError = data.error;
    });
  }

  // Future: Bulk export methods
  updateExportStatus(data: {
    status?: "idle" | "exporting" | "complete" | "error";
    progress?: number;
    message?: string;
    error?: string;
  }) {
    runInAction(() => {
      if (data.status !== undefined) this.exportStatus = data.status;
      if (data.progress !== undefined) this.exportProgress = data.progress;
      if (data.message !== undefined) this.exportMessage = data.message;
      if (data.error !== undefined) this.exportError = data.error;
    });
  }

  // Computed properties for cache management
  get isCacheRebuilding() {
    return this.cacheStatus === "rebuilding";
  }

  get isCacheComplete() {
    return this.cacheStatus === "complete";
  }

  get isCacheError() {
    return this.cacheStatus === "error";
  }

  get isCacheIdle() {
    return this.cacheStatus === "idle";
  }

  get cacheStatusLabel() {
    switch (this.cacheStatus) {
      case "idle":
        return "Ready";
      case "rebuilding":
        return "Rebuilding...";
      case "complete":
        return "Complete";
      case "error":
        return "Error";
      default:
        return "Unknown";
    }
  }

  get cacheStatusColor(): "default" | "warning" | "success" | "error" {
    switch (this.cacheStatus) {
      case "idle":
        return "default";
      case "rebuilding":
        return "warning";
      case "complete":
        return "success";
      case "error":
        return "error";
      default:
        return "default";
    }
  }

  // Future: Computed properties for import/export
  get isImporting() {
    return this.importStatus === "importing";
  }

  get isExporting() {
    return this.exportStatus === "exporting";
  }

  get hasActiveOperation() {
    return this.isCacheRebuilding || this.isImporting || this.isExporting;
  }
}

export default PrismStore;
