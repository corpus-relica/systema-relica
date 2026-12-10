import React, { useState, useEffect, useCallback, useRef } from "react";
import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import {
  Card,
  CardContent,
  Typography,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Alert,
  Snackbar,
  CircularProgress,
  Divider,
  Chip,
  Tooltip,
  Autocomplete,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Grid,
  Switch,
  FormControlLabel,
} from "@mui/material";
import { Title } from "react-admin";
import Button from "@mui/material/Button";
import DeleteIcon from "@mui/icons-material/Delete";
import AddIcon from "@mui/icons-material/Add";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import RefreshIcon from "@mui/icons-material/Refresh";
import DownloadIcon from "@mui/icons-material/Download";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import LinearProgress from "@mui/material/LinearProgress";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import FormHelperText from "@mui/material/FormHelperText";
import TableChartIcon from "@mui/icons-material/TableChart";
import GridOnIcon from "@mui/icons-material/GridOn";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";

import { useStore } from "react-admin";
import { observer } from "mobx-react-lite";
import { useStores } from "../context/RootStoreContext";
import {
  ApiToken,
  CreateTokenRequest,
  CreateTokenResponse,
  ListTokensResponse,
  Uid,
} from "@relica/types";
import { portalWs } from "../socket";
import { authFetch } from "../utils/authFetch";
import { errorMessageOf } from "../utils/ErrorHandler";
import {
  PortalUserActions,
  PrismActions,
  PrismEvents,
} from "@relica/websocket-contracts";
import { GelQueryEditor } from "../components/export";
import { SHUTTER_API_URL } from "../utils/shutterUrl";

const OPEN_AI_API_KEY = "openai_api_key";
const ANTHROPIC_API_KEY = "anthropic_api_key";

const Settings = observer(() => {
  const [openAIAPIKey, setOpenAIAPIKey] = useStore(OPEN_AI_API_KEY, "set key");
  const [anthropicAPIKey, setAnthropicAPIKey] = useStore(
    ANTHROPIC_API_KEY,
    "set key",
  );

  const [localOpenAIAPIKey, setLocalOpenAIAPIKey] = useState(openAIAPIKey);
  const [localAnthropicAPIKey, setLocalAnthropicAPIKey] =
    useState(anthropicAPIKey);

  const [showGraphStats, setShowGraphStats] = useStore(
    "graph_show_stats",
    false,
  );

  // API Token state
  const [apiTokens, setApiTokens] = useState<ApiToken[]>([]);
  const [isLoadingTokens, setIsLoadingTokens] = useState(false);
  const [createTokenDialogOpen, setCreateTokenDialogOpen] = useState(false);
  const [newTokenName, setNewTokenName] = useState("");
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [showTokenDialog, setShowTokenDialog] = useState(false);
  const [snackbarOpen, setSnackbarOpen] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState("");
  const [snackbarSeverity, setSnackbarSeverity] = useState<"success" | "error">(
    "success",
  );

  // Export state
  const [selectedCollections, setSelectedCollections] = useState<any[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [userCollections, setUserCollections] = useState<any[]>([]);
  const [exportFormat, setExportFormat] = useState<"csv" | "excel">("csv");

  // Advanced filter state
  const [dateRange, setDateRange] = useState<{
    start: Date | null;
    end: Date | null;
  }>({
    start: null,
    end: null,
  });
  const [selectedCreators, setSelectedCreators] = useState<string[]>([]);
  const [selectedFactTypes, setSelectedFactTypes] = useState<
    { uid: Uid; name: string }[]
  >([]);
  const [availableCreators, setAvailableCreators] = useState<string[]>([]);
  const [availableFactTypes, setAvailableFactTypes] = useState<
    { uid: Uid; name: string }[]
  >([]);
  const [isLoadingFilters, setIsLoadingFilters] = useState(false);
  const [exportPreview, setExportPreview] = useState<{
    recordCount: number;
    message?: string;
  } | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  // GEL query state
  const [customGelQuery, setCustomGelQuery] = useState<string>("");
  const [queryValidation, setQueryValidation] = useState<any>(null);
  const [isValidatingQuery, setIsValidatingQuery] = useState(false);

  // Cache management is now handled by PrismStore - no local state needed

  // Define showSnackbar before using it in refs
  const showSnackbar = (message: string, severity: "success" | "error") => {
    setSnackbarMessage(message);
    setSnackbarSeverity(severity);
    setSnackbarOpen(true);
  };

  // Helper functions for advanced filtering
  const hasActiveFilters = () => {
    return (
      dateRange.start ||
      dateRange.end ||
      selectedCreators.length > 0 ||
      selectedFactTypes.length > 0 ||
      customGelQuery.trim()
    );
  };

  const getActiveFilterCount = () => {
    let count = 0;
    if (dateRange.start || dateRange.end) count++;
    if (selectedCreators.length > 0) count++;
    if (selectedFactTypes.length > 0) count++;
    if (customGelQuery.trim()) count++;
    return count;
  };

  const handleResetFilters = () => {
    setDateRange({ start: null, end: null });
    setSelectedCreators([]);
    setSelectedFactTypes([]);
    setCustomGelQuery("");
    setQueryValidation(null);
    setExportPreview(null);
  };

  const handleValidateGelQuery = async (query: string) => {
    if (!rootStore.authStore.userId || !query.trim()) {
      return;
    }

    setIsValidatingQuery(true);
    setQueryValidation(null);

    try {
      console.log("Validating GEL query:", query.trim());

      const response = await portalWs.sendRequest(
        PortalUserActions.VALIDATE_GEL_QUERY,
        {
          userId: rootStore.authStore.userId,
          query: query.trim(),
          estimatePerformance: true,
        },
      );

      console.log("Validation response:", response);

      if (response?.data) {
        setQueryValidation(response.data);
      } else if (response?.isValid !== undefined) {
        // Handle direct response format
        setQueryValidation(response);
      } else {
        console.warn("Unexpected validation response format:", response);
        setQueryValidation({
          isValid: false,
          errors: ["Unable to validate query - unexpected response format"],
        });
      }
    } catch (error) {
      console.error("GEL query validation error:", error);
      setQueryValidation({
        isValid: false,
        errors: [
          error instanceof Error ? error.message : "Query validation failed",
        ],
      });
    } finally {
      setIsValidatingQuery(false);
    }
  };

  const fetchExportPreview = async () => {
    if (!rootStore.authStore.userId) {
      return;
    }

    setIsLoadingPreview(true);
    setExportPreview(null);

    try {
      const collectionIds = selectedCollections.map((c): Uid => c.uid);

      const response = await portalWs.sendRequest(
        PortalUserActions.GET_EXPORT_PREVIEW,
        {
          userId: rootStore.authStore.userId,
          environmentId: rootStore.environmentId,
          criteria: {
            collections: collectionIds.length > 0 ? collectionIds : undefined,
            dateRange:
              dateRange.start || dateRange.end
                ? {
                    start: dateRange.start?.toISOString(),
                    end: dateRange.end?.toISOString(),
                  }
                : undefined,
            creators:
              selectedCreators.length > 0 ? selectedCreators : undefined,
            factTypes:
              selectedFactTypes.length > 0
                ? selectedFactTypes.map((ft) => ft.uid)
                : undefined,
            customGelQuery: customGelQuery.trim() || undefined,
          },
        },
      );

      if (response?.data) {
        const previewData = {
          recordCount: response.data.recordCount,
          message: response.data.message,
        };
        setExportPreview(previewData);
      } else if (response?.recordCount !== undefined) {
        // Handle direct response format
        const previewData = {
          recordCount: response.recordCount,
          message: response.message,
        };
        setExportPreview(previewData);
      } else {
        setExportPreview({
          recordCount: 0,
          message: "Unable to fetch preview",
        });
      }
    } catch (error) {
      setExportPreview({
        recordCount: 0,
        message: "Error loading preview",
      });
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const loadFilterData = async () => {
    if (!rootStore.authStore.userId) {
      return;
    }
    setIsLoadingFilters(true);

    try {
      // Load available creators
      const creatorsResponse = await portalWs.sendRequest(
        PortalUserActions.GET_EXPORT_CREATORS,
        {
          userId: rootStore.authStore.userId,
          environmentId: rootStore.environmentId,
        },
      );

      if (creatorsResponse?.success && creatorsResponse?.data) {
        setAvailableCreators(creatorsResponse.data);
      }

      // Load available fact types
      const factTypesResponse = await portalWs.sendRequest(
        PortalUserActions.GET_EXPORT_FACT_TYPES,
        {
          userId: rootStore.authStore.userId,
          environmentId: rootStore.environmentId,
        },
      );

      if (factTypesResponse?.success && factTypesResponse?.data) {
        setAvailableFactTypes(factTypesResponse.data);
      }
    } catch (error) {
    } finally {
      setIsLoadingFilters(false);
    }
  };

  const { authStore, prismStore } = useStores();
  const rootStore = useStores();

  useEffect(() => {
    loadTokens();

    // Set up cache functionality with a delay to ensure WebSocket is ready
    const setupCache = async () => {
      // Wait a bit for WebSocket to be fully ready
      await new Promise((resolve) => setTimeout(resolve, 1000));
      loadCacheStatus();
    };

    setupCache();

    // Load filter data
    if (rootStore.authStore.userId) {
      loadFilterData();
    }
  }, []);

  // Watch for cache status changes to show notifications
  useEffect(() => {
    if (prismStore.isCacheComplete) {
      showSnackbar("Cache rebuild completed successfully!", "success");
    } else if (prismStore.isCacheError && prismStore.cacheError) {
      showSnackbar(`Cache rebuild failed: ${prismStore.cacheError}`, "error");
    }
  }, [prismStore.cacheStatus]);

  // Load user collections for export
  useEffect(() => {
    const loadCollections = async () => {
      if (!rootStore.authStore.userId) {
        console.log("Skipping collections load - user not authenticated");
        return;
      }

      try {
        const result = await portalWs.sendRequest(
          PortalUserActions.GET_COLLECTIONS,
          {
            userId: rootStore.authStore.userId,
            environmentId: rootStore.environmentId,
            includeCounts: true,
          },
        );

        if (result && Array.isArray(result)) {
          setUserCollections(result);
        } else {
          setUserCollections([]);
        }
      } catch (error) {
        setUserCollections([]);
      }
    };

    loadCollections();
  }, [rootStore.authStore.userId, rootStore.environmentId]);

  // Load filter data when user/environment changes
  useEffect(() => {
    if (rootStore.authStore.userId) {
      loadFilterData();
    }
  }, [rootStore.authStore.userId, rootStore.environmentId]);

  // Auto-refresh export preview when filter criteria change
  useEffect(() => {
    const debounceTimeout = setTimeout(() => {
      if (rootStore.authStore.userId) {
        fetchExportPreview();
      }
    }, 500); // Debounce for 500ms to avoid too many requests

    return () => clearTimeout(debounceTimeout);
  }, [
    selectedCollections,
    dateRange.start,
    dateRange.end,
    selectedCreators,
    selectedFactTypes,
    customGelQuery,
    rootStore.authStore.userId,
    rootStore.environmentId,
  ]);

  // Auto-refresh query validation on customGelQuery change
  useEffect(() => {
    const debounceTimeout = setTimeout(() => {
      // if (rootStore.authStore.userId) {
      //   fetchExportPreview();
      // }
      handleValidateGelQuery(customGelQuery);
    }, 500); // Debounce for 500ms to avoid too many requests

    return () => clearTimeout(debounceTimeout);
  }, [customGelQuery]);

  const handleStartExport = async () => {
    if (!rootStore.authStore.userId) {
      showSnackbar("User not authenticated. Please log in again.", "error");
      return;
    }

    setIsExporting(true);
    setExportStatus("Starting export...");

    try {
      const collectionIds = selectedCollections.map((c): Uid => c.uid);

      const response = await portalWs.sendRequest(
        PortalUserActions.START_BULK_EXPORT,
        {
          userId: rootStore.authStore.userId,
          environmentId: rootStore.environmentId,
          criteria: {
            collections: collectionIds.length > 0 ? collectionIds : undefined,
            dateRange:
              dateRange.start || dateRange.end
                ? {
                    start: dateRange.start?.toISOString(),
                    end: dateRange.end?.toISOString(),
                  }
                : undefined,
            creators:
              selectedCreators.length > 0 ? selectedCreators : undefined,
            factTypes:
              selectedFactTypes.length > 0
                ? selectedFactTypes.map((ft) => ft.uid)
                : undefined,
            customGelQuery: customGelQuery.trim() || undefined,
          },
          options: {
            format: exportFormat,
            includeMetadata: true,
            maxRecords: 10000,
            ...(exportFormat === "excel" && {
              excelOptions: {
                includeCharts: true,
                includeConditionalFormatting: true,
                includeHyperlinks: true,
              },
            }),
          },
        },
      );

      if (response?.csvData || response?.excelData) {
        // Create download based on format
        let blob: Blob;
        let defaultFilename: string;

        if (exportFormat === "excel" && response.excelData) {
          blob = new Blob([response.excelData], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          });
          defaultFilename = "facts-export.xlsx";
        } else if (exportFormat === "csv" && response.csvData) {
          blob = new Blob([response.csvData], {
            type: "text/csv;charset=utf-8;",
          });
          defaultFilename = "facts-export.csv";
        } else {
          throw new Error(`No ${exportFormat} data received in response`);
        }

        const link = document.createElement("a");
        const url = URL.createObjectURL(blob);
        link.setAttribute("href", url);
        link.setAttribute("download", response.filename || defaultFilename);
        link.style.visibility = "hidden";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        const formatName = exportFormat === "excel" ? "Excel" : "CSV";
        setExportStatus(
          `Export completed successfully! Downloaded ${
            response.recordCount || 0
          } records as ${formatName}.`,
        );
        showSnackbar(
          `${formatName} export completed: ${
            response.recordCount || 0
          } records downloaded`,
          "success",
        );
      } else {
        const formatName = exportFormat === "excel" ? "Excel" : "CSV";
        const errorMsg =
          response?.message || `Export failed - no ${formatName} data received`;
        setExportStatus(`Export failed: ${errorMsg}`);
        showSnackbar(`Export failed: ${errorMsg}`, "error");
      }
    } catch (error) {
      const errorMsg =
        error instanceof Error ? error.message : "Unknown error occurred";
      setExportStatus(`Export failed: ${errorMsg}`);
      showSnackbar(`Export failed: ${errorMsg}`, "error");
    } finally {
      setIsExporting(false);
      // Clear status after 5 seconds
      setTimeout(() => setExportStatus(null), 5000);
    }
  };

  const saveSettings = async () => {
    setOpenAIAPIKey(localOpenAIAPIKey);
    setAnthropicAPIKey(localAnthropicAPIKey);
    showSnackbar("Settings saved successfully", "success");
  };

  const loadTokens = async () => {
    if (!authStore.token) return;

    setIsLoadingTokens(true);
    try {
      const response = await authFetch(`${SHUTTER_API_URL}/api/tokens`);

      if (response.ok) {
        const data: ListTokensResponse = await response.json();
        setApiTokens(data.tokens);
      } else {
        showSnackbar("Failed to load API tokens", "error");
      }
    } catch (error) {
      showSnackbar("Error loading API tokens", "error");
    } finally {
      setIsLoadingTokens(false);
    }
  };

  const createToken = async () => {
    if (!authStore.token) {
      showSnackbar("Authentication required. Please log in again.", "error");
      return;
    }

    if (!newTokenName.trim()) {
      showSnackbar("Token name is required", "error");
      return;
    }

    try {
      const response = await authFetch(`${SHUTTER_API_URL}/api/tokens/create`, {
        method: "POST",
        body: JSON.stringify({ name: newTokenName.trim() }),
      });

      if (response.ok) {
        const data: CreateTokenResponse = await response.json();
        setCreatedToken(data.token);
        setShowTokenDialog(true);
        setCreateTokenDialogOpen(false);
        setNewTokenName("");
        await loadTokens(); // Refresh the list
        showSnackbar("API token created successfully", "success");
      } else {
        const errorText = await response.text();
        showSnackbar(`Failed to create API token: ${response.status}`, "error");
      }
    } catch (error) {
      showSnackbar(
        `Error creating API token: ${errorMessageOf(error)}`,
        "error",
      );
    }
  };

  const revokeToken = async (tokenId: number) => {
    if (!authStore.token) return;

    try {
      const response = await authFetch(
        `${SHUTTER_API_URL}/api/tokens/${tokenId}`,
        { method: "DELETE" },
      );

      if (response.ok) {
        await loadTokens(); // Refresh the list
        showSnackbar("API token revoked successfully", "success");
      } else {
        showSnackbar("Failed to revoke API token", "error");
      }
    } catch (error) {
      showSnackbar("Error revoking API token", "error");
    }
  };

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showSnackbar("Token copied to clipboard", "success");
    } catch (error) {
      showSnackbar("Failed to copy token", "error");
    }
  };

  const maskToken = (name: string) => {
    return `${name} (created ${new Date().toLocaleDateString()})`;
  };

  // Cache management functions
  const loadCacheStatus = async () => {
    if (!portalWs.isConnected() || !portalWs.getAuthenticationStatus()) {
      console.warn(
        "WebSocket not connected or authenticated, skipping cache status load",
      );
      return;
    }

    try {
      const statusData = await portalWs.sendRequest(
        PrismActions.GET_CACHE_STATUS,
        {},
      );

      const status = statusData || { status: "idle", progress: 0 };
      prismStore.updateCacheStatus(status);
    } catch (error) {}
  };

  const handleRebuildCache = async () => {
    if (!portalWs.isConnected() || !portalWs.getAuthenticationStatus()) {
      showSnackbar(
        "WebSocket not connected. Please refresh the page.",
        "error",
      );
      return;
    }

    if (prismStore.isCacheRebuilding) {
      showSnackbar("Cache rebuild is already in progress", "error");
      return;
    }

    try {
      prismStore.setCacheLoading(true);
      const result = await portalWs.sendRequest(PrismActions.REBUILD_CACHE, {});

      if (result.success) {
        showSnackbar("Cache rebuild started successfully", "success");
      } else {
        showSnackbar(
          `Failed to start cache rebuild: ${result.message || "Unknown error"}`,
          "error",
        );
        prismStore.setCacheLoading(false);
      }
    } catch (error) {
      showSnackbar(
        `Error starting cache rebuild: ${errorMessageOf(error)}`,
        "error",
      );
      prismStore.setCacheLoading(false);
    }
  };

  return (
    <Box>
      <Title title="Settings" />

      {/* AI API Keys Section */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            AI API Keys
          </Typography>
          <Box display="flex" flexDirection="column" width="50%">
            <TextField
              label="OpenAI API Key"
              id="OpenAI_API_Key"
              variant="outlined"
              margin="normal"
              value={localOpenAIAPIKey}
              onChange={(e) => setLocalOpenAIAPIKey(e.target.value)}
              type="password"
            />
            <TextField
              label="Anthropic API Key"
              id="Anthropic_API_Key"
              variant="outlined"
              margin="normal"
              value={localAnthropicAPIKey}
              onChange={(e) => setLocalAnthropicAPIKey(e.target.value)}
              type="password"
            />
            <Button
              variant="contained"
              color="primary"
              onClick={saveSettings}
              sx={{ mt: 2, alignSelf: "flex-start" }}
            >
              Save Settings
            </Button>
          </Box>
        </CardContent>
      </Card>

      {/* Cache Management Section */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            Cache Management
          </Typography>
          <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
            Rebuild the system cache to refresh entity facts, lineage, and
            subtypes data. This may take several minutes.
          </Typography>

          <Box display="flex" flexDirection="column" gap={2}>
            {/* Cache Status Display */}
            <Box>
              <Typography variant="body2" sx={{ mb: 1 }}>
                Status:{" "}
                <Chip
                  label={prismStore.cacheStatusLabel}
                  color={prismStore.cacheStatusColor}
                  size="small"
                />
              </Typography>

              {prismStore.cacheMessage && (
                <Typography
                  variant="body2"
                  color="textSecondary"
                  sx={{ mb: 1 }}
                >
                  {prismStore.cacheMessage}
                </Typography>
              )}

              {prismStore.isCacheRebuilding && (
                <Box sx={{ mb: 2 }}>
                  <LinearProgress
                    variant="determinate"
                    value={prismStore.cacheProgress}
                    sx={{ mb: 1 }}
                  />
                  <Typography variant="caption" color="textSecondary">
                    {prismStore.cacheProgress}% complete
                  </Typography>
                </Box>
              )}

              {prismStore.cacheError && (
                <Alert severity="error" sx={{ mb: 2 }}>
                  {prismStore.cacheError}
                </Alert>
              )}
            </Box>

            {/* Rebuild Button */}
            <Box>
              <Button
                variant="contained"
                color="primary"
                startIcon={<RefreshIcon />}
                onClick={handleRebuildCache}
                disabled={
                  prismStore.isCacheLoading || prismStore.isCacheRebuilding
                }
                sx={{ alignSelf: "flex-start" }}
              >
                {prismStore.isCacheLoading || prismStore.isCacheRebuilding
                  ? "Rebuilding..."
                  : "Rebuild Cache"}
              </Button>
            </Box>
          </Box>
        </CardContent>
      </Card>

      {/* Developer Section */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            Developer
          </Typography>
          <FormControlLabel
            control={
              <Switch
                checked={showGraphStats}
                onChange={(e) => setShowGraphStats(e.target.checked)}
              />
            }
            label="Graph performance meter"
          />
          <Typography variant="body2" color="textSecondary">
            Show the FPS widget on the 3D graph view and log renderer draw-call
            stats to the console.
          </Typography>
        </CardContent>
      </Card>

      {/* Bulk Data Export Section */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            Bulk Data Export
          </Typography>
          <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
            Export your fact collections for backup and external analysis.
            Choose between CSV for basic data or Excel for professional
            formatted reports with charts and multi-sheet workbooks.
          </Typography>

          {/* Collection Selection */}
          <Autocomplete
            multiple
            options={userCollections || []}
            getOptionLabel={(option) =>
              option.name || `Collection ${option.uid}`
            }
            value={selectedCollections}
            onChange={(event, newValue) => setSelectedCollections(newValue)}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Collections to Export"
                helperText="Select collections or leave empty for all facts"
              />
            )}
            sx={{ mb: 2 }}
          />

          {/* Export Format Selection */}
          <FormControl sx={{ mb: 2, minWidth: 250 }}>
            <InputLabel>Export Format</InputLabel>
            <Select
              value={exportFormat}
              onChange={(e) =>
                setExportFormat(e.target.value as "csv" | "excel")
              }
              label="Export Format"
            >
              <MenuItem value="csv">
                <Box display="flex" alignItems="center">
                  <TableChartIcon sx={{ mr: 1, color: "action.active" }} />
                  <Box>
                    <Typography variant="body2">CSV (Basic)</Typography>
                    <Typography variant="caption" color="textSecondary">
                      Simple comma-separated values
                    </Typography>
                  </Box>
                </Box>
              </MenuItem>
              <MenuItem value="excel">
                <Box display="flex" alignItems="center">
                  <GridOnIcon sx={{ mr: 1, color: "success.main" }} />
                  <Box>
                    <Typography variant="body2">
                      Excel (Professional) ⭐
                    </Typography>
                    <Typography variant="caption" color="textSecondary">
                      Multi-sheet workbook with charts & formatting
                    </Typography>
                  </Box>
                </Box>
              </MenuItem>
            </Select>
            <FormHelperText>
              {exportFormat === "excel"
                ? "Professional Excel format with Facts, Entities, Collections, and Summary sheets. Includes charts, conditional formatting, and auto-filters."
                : "Simple CSV format suitable for spreadsheet applications and data processing tools."}
            </FormHelperText>
          </FormControl>

          {/* Advanced Filters Accordion */}
          <Accordion sx={{ mb: 2 }}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography>Advanced Filters</Typography>
              {hasActiveFilters() && (
                <Chip
                  label={`${getActiveFilterCount()} active`}
                  size="small"
                  color="primary"
                  sx={{ ml: 1 }}
                />
              )}
            </AccordionSummary>
            <AccordionDetails>
              <LocalizationProvider dateAdapter={AdapterDateFns}>
                <Grid container spacing={2}>
                  {/* Date Range */}
                  <Grid item xs={12} md={6}>
                    <Typography variant="subtitle2" sx={{ mb: 1 }}>
                      Date Range
                    </Typography>
                    <Box
                      sx={{ display: "flex", gap: 1, flexDirection: "column" }}
                    >
                      <DatePicker
                        label="Start Date"
                        value={dateRange.start}
                        onChange={(newValue) =>
                          setDateRange((prev) => ({ ...prev, start: newValue }))
                        }
                        slotProps={{
                          textField: {
                            size: "small",
                            helperText: "Filter by creation/modification date",
                          },
                        }}
                      />
                      <DatePicker
                        label="End Date"
                        value={dateRange.end}
                        onChange={(newValue) =>
                          setDateRange((prev) => ({ ...prev, end: newValue }))
                        }
                        slotProps={{
                          textField: {
                            size: "small",
                          },
                        }}
                      />
                    </Box>
                  </Grid>

                  {/* Creator Filter */}
                  <Grid item xs={12} md={6}>
                    <Autocomplete
                      multiple
                      options={availableCreators}
                      value={selectedCreators}
                      onChange={(event, newValue) =>
                        setSelectedCreators(newValue)
                      }
                      loading={isLoadingFilters}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          label="Creators"
                          helperText="Filter by fact creators"
                          InputProps={{
                            ...params.InputProps,
                            endAdornment: (
                              <>
                                {isLoadingFilters ? (
                                  <CircularProgress color="inherit" size={20} />
                                ) : null}
                                {params.InputProps.endAdornment}
                              </>
                            ),
                          }}
                        />
                      )}
                      sx={{ mb: 2 }}
                    />
                  </Grid>

                  {/* Fact Type Filter */}
                  <Grid item xs={12} md={6}>
                    <Autocomplete
                      multiple
                      options={availableFactTypes}
                      getOptionLabel={(option) => option.name}
                      value={selectedFactTypes}
                      onChange={(event, newValue) =>
                        setSelectedFactTypes(newValue)
                      }
                      loading={isLoadingFilters}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          label="Fact Types"
                          helperText="Filter by relationship types"
                          InputProps={{
                            ...params.InputProps,
                            endAdornment: (
                              <>
                                {isLoadingFilters ? (
                                  <CircularProgress color="inherit" size={20} />
                                ) : null}
                                {params.InputProps.endAdornment}
                              </>
                            ),
                          }}
                        />
                      )}
                      sx={{ mb: 2 }}
                    />
                  </Grid>

                  {/* GEL Query Editor */}
                  <Grid item xs={12}>
                    <GelQueryEditor
                      query={customGelQuery}
                      onQueryChange={setCustomGelQuery}
                      onValidate={handleValidateGelQuery}
                      validation={queryValidation}
                      isValidating={isValidatingQuery}
                    />
                  </Grid>

                  {/* Reset Filters */}
                  <Grid item xs={12}>
                    <Button
                      variant="outlined"
                      onClick={handleResetFilters}
                      disabled={!hasActiveFilters()}
                    >
                      Reset All Filters
                    </Button>
                  </Grid>
                </Grid>
              </LocalizationProvider>
            </AccordionDetails>
          </Accordion>

          {/* Export Preview */}
          <Box
            sx={{
              mb: 2,
              p: 2,
              bgcolor: "background.paper",
              border: 1,
              borderColor: "divider",
              borderRadius: 1,
            }}
          >
            <Typography
              variant="subtitle2"
              sx={{
                mb: 1,
                display: "flex",
                alignItems: "center",
                gap: 1,
                color: "text.primary",
                fontWeight: 600,
              }}
            >
              Export Preview
              {isLoadingPreview && <CircularProgress size={16} />}
            </Typography>
            {exportPreview ? (
              <Typography
                variant="body2"
                sx={{
                  color:
                    exportPreview.recordCount === 0
                      ? "warning.main"
                      : "success.main",
                  fontWeight: 500,
                }}
              >
                {exportPreview.recordCount === 0
                  ? "No records match the current filters"
                  : `${exportPreview.recordCount.toLocaleString()} records will be exported`}
                {exportPreview.message && (
                  <Typography
                    component="span"
                    sx={{ color: "text.secondary", ml: 1 }}
                  >
                    - {exportPreview.message}
                  </Typography>
                )}
              </Typography>
            ) : isLoadingPreview ? (
              <Typography variant="body2" sx={{ color: "info.main" }}>
                Loading preview...
              </Typography>
            ) : (
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Preview will appear when filters are applied
              </Typography>
            )}
          </Box>

          {/* Export Button */}
          <Button
            variant="contained"
            color="primary"
            onClick={handleStartExport}
            disabled={
              isExporting ||
              (!!exportPreview && exportPreview.recordCount === 0)
            }
            startIcon={
              isExporting ? <CircularProgress size={20} /> : <DownloadIcon />
            }
          >
            {isExporting
              ? "Exporting..."
              : `Export to ${exportFormat === "excel" ? "Excel" : "CSV"}`}
          </Button>

          {exportStatus && (
            <Box sx={{ mt: 2 }}>
              <Alert
                severity={
                  exportStatus.includes("Error")
                    ? "error"
                    : exportStatus.includes("completed")
                      ? "success"
                      : "info"
                }
              >
                {exportStatus}
              </Alert>
            </Box>
          )}
        </CardContent>
      </Card>

      {/* API Tokens Section */}
      <Card>
        <CardContent>
          <Box
            display="flex"
            justifyContent="space-between"
            alignItems="center"
            mb={2}
          >
            <Typography variant="h6">API Access Tokens</Typography>
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => setCreateTokenDialogOpen(true)}
            >
              Create Token
            </Button>
          </Box>

          <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
            API tokens allow external applications to access the Relica API on
            your behalf.
          </Typography>

          {isLoadingTokens ? (
            <Box display="flex" justifyContent="center" p={2}>
              <CircularProgress />
            </Box>
          ) : apiTokens.length === 0 ? (
            <Alert severity="info">
              No API tokens found. Create your first token to get started.
            </Alert>
          ) : (
            <List>
              {apiTokens.map((token, index) => (
                <React.Fragment key={token.id}>
                  <ListItem>
                    <ListItemText
                      primary={token.name}
                      secondary={`Created ${new Date(
                        token.createdAt,
                      ).toLocaleDateString()}`}
                    />
                    <ListItemSecondaryAction>
                      <Tooltip title="Revoke token">
                        <IconButton
                          edge="end"
                          aria-label="delete"
                          onClick={() => revokeToken(token.id)}
                          color="error"
                        >
                          <DeleteIcon />
                        </IconButton>
                      </Tooltip>
                    </ListItemSecondaryAction>
                  </ListItem>
                  {index < apiTokens.length - 1 && <Divider />}
                </React.Fragment>
              ))}
            </List>
          )}
        </CardContent>
      </Card>

      {/* Create Token Dialog */}
      <Dialog
        open={createTokenDialogOpen}
        onClose={() => setCreateTokenDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Create New API Token</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label="Token Name"
            fullWidth
            variant="outlined"
            value={newTokenName}
            onChange={(e) => setNewTokenName(e.target.value)}
            placeholder="e.g., CI/CD Pipeline, Mobile App"
            helperText="Give your token a descriptive name to help you remember what it's for."
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateTokenDialogOpen(false)}>
            Cancel
          </Button>
          <Button
            onClick={createToken}
            variant="contained"
            disabled={!newTokenName.trim()}
          >
            Create Token
          </Button>
        </DialogActions>
      </Dialog>

      {/* Show Token Dialog */}
      <Dialog
        open={showTokenDialog}
        onClose={() => setShowTokenDialog(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>Your New API Token</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2 }}>
            <Typography variant="body2">
              <strong>Important:</strong> This token will only be shown once.
              Make sure to copy it now and store it securely.
            </Typography>
          </Alert>
          <Box
            display="flex"
            alignItems="center"
            gap={1}
            p={2}
            bgcolor="grey.800"
            borderRadius={1}
          >
            <TextField
              fullWidth
              value={createdToken || ""}
              InputProps={{
                readOnly: true,
                style: {
                  fontFamily: "monospace",
                  fontSize: "14px",
                  color: "#ffffff",
                  backgroundColor: "#424242",
                },
              }}
              variant="outlined"
              size="small"
              sx={{
                "& .MuiOutlinedInput-root": {
                  backgroundColor: "#424242",
                  "& fieldset": {
                    borderColor: "#616161",
                  },
                  "&:hover fieldset": {
                    borderColor: "#757575",
                  },
                  "&.Mui-focused fieldset": {
                    borderColor: "#90caf9",
                  },
                  "& input": {
                    color: "#ffffff",
                  },
                },
              }}
            />
            <Tooltip title="Copy to clipboard">
              <IconButton
                onClick={() => createdToken && copyToClipboard(createdToken)}
              >
                <ContentCopyIcon />
              </IconButton>
            </Tooltip>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowTokenDialog(false)} variant="contained">
            Done
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar for notifications */}
      <Snackbar
        open={snackbarOpen}
        autoHideDuration={6000}
        onClose={() => setSnackbarOpen(false)}
      >
        <Alert
          onClose={() => setSnackbarOpen(false)}
          severity={snackbarSeverity}
        >
          {snackbarMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
});

export default Settings;
