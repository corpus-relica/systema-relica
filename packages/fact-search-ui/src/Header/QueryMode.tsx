import React, { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { performQuery } from "../axiosInstance";
import { useStores } from "../context/RootStoreContext";
import { observer } from "mobx-react-lite";
import Grid from "@mui/material/Grid";
import TextField from "@mui/material/TextField";
import { useDebounce } from "../utils";
import IconButton from "@mui/material/IconButton";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import Accordion from "@mui/material/Accordion";
import AccordionSummary from "@mui/material/AccordionSummary";
import AccordionDetails from "@mui/material/AccordionDetails";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import FilterListIcon from "@mui/icons-material/FilterList";
import ClearIcon from "@mui/icons-material/Clear";
import Chip from "@mui/material/Chip";
import Button from "@mui/material/Button";

// Text search field types matching the API contract
type SearchField = "lh_object_name" | "rh_object_name" | "rel_type_name";
type SearchMode = "contains" | "prefix" | "fuzzy";

// Field labels for user-friendly display
const FIELD_LABELS: Record<SearchField, string> = {
  lh_object_name: "Left-hand name",
  rh_object_name: "Right-hand name",
  rel_type_name: "Relation name",
};

// Mode labels for user-friendly display
const MODE_LABELS: Record<SearchMode, string> = {
  contains: "Contains",
  prefix: "Starts with",
  fuzzy: "Fuzzy",
};

interface QueryModeProps {
  readonly?: boolean;
  autoload?: boolean;
}

const QueryMode: React.FC<QueryModeProps> = observer(
  ({ readonly = false, autoload = false }) => {
    const rootStore = useStores();
    const { pageSize } = rootStore;
    const [queryTerm, setQueryTerm] = useState(
      rootStore.initialQuery ||
        '@intention="question"\n?12 > 1190 > 1000000235\n?2 > 1190 > ?12',
    );
    const debouncedQueryTerm = useDebounce(queryTerm, 250);
    const debouncedValidationTerm = useDebounce(queryTerm, 500); // Longer debounce for validation
    const [page, setPage] = useState(1);

    // Text search filter state
    const [searchTerm, setSearchTerm] = useState("");
    const [searchField, setSearchField] =
      useState<SearchField>("lh_object_name");
    const [searchMode, setSearchMode] = useState<SearchMode>("contains");
    const [isSearchExpanded, setIsSearchExpanded] = useState(false);
    const debouncedSearchTerm = useDebounce(searchTerm, 300);

    // Check if text search is active (non-empty search term)
    const isSearchActive = debouncedSearchTerm.trim() !== "";

    // Build filterOptions only when search is active
    const filterOptions = isSearchActive
      ? {
          search: {
            field: searchField,
            term: debouncedSearchTerm,
            mode: searchMode,
          },
        }
      : undefined;

    const {
      data: { facts, groundingFacts, vars, totalCount } = {
        groundingFacts: [],
        facts: [],
        vars: [],
        totalCount: 0,
      },
    } = useQuery({
      // Include search params in queryKey for proper cache invalidation
      queryKey: [
        "query",
        debouncedQueryTerm,
        page,
        pageSize,
        // Only include search params when active to avoid unnecessary cache variations
        ...(isSearchActive
          ? [debouncedSearchTerm, searchField, searchMode]
          : []),
      ],
      queryFn: () => {
        if (queryTerm !== "") {
          return performQuery(
            debouncedQueryTerm,
            rootStore.executeQuery,
            page,
            pageSize,
            filterOptions,
          );
        }
        return { facts: [], totalCount: 0 };
      },
      placeholderData: (previousData) => previousData,
    });

    // Real-time validation query
    const {
      data: validationResult,
      error: validationError,
      isError: isValidationError,
    } = useQuery({
      queryKey: ["validate", debouncedValidationTerm],
      queryFn: async () => {
        if (debouncedValidationTerm !== "" && rootStore.validateQuery) {
          try {
            const result = await rootStore.validateQuery(
              debouncedValidationTerm,
            );

            // Handle wrapped response structure
            const validationData = result?.data || result;

            return {
              valid: validationData?.valid ?? true,
              error: validationData?.error,
              line: validationData?.line,
              column: validationData?.column,
              query: debouncedValidationTerm,
            };
          } catch (error) {
            // If validation fails, return error info
            return {
              valid: false,
              error: error instanceof Error ? error.message : String(error),
              query: debouncedValidationTerm,
            };
          }
        }
        return { valid: true, query: debouncedValidationTerm };
      },
      enabled: !!rootStore.validateQuery && debouncedValidationTerm !== "",
      retry: false, // Don't retry validation failures
      refetchOnWindowFocus: false,
    });

    useEffect(() => {
      rootStore.facts = facts;
    }, [facts]);

    useEffect(() => {
      rootStore.queryResult = { facts, groundingFacts, vars };
    }, [facts, vars]);

    const handleQueryChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      setQueryTerm(event.target.value);
    };

    // const executeQuery = async () => {
    //   const res = await performQuery(queryTerm);
    //   rootStore.facts = res.facts;
    //   rootStore.queryResult = res;
    // };

    const handleKeyDown = async (
      event: React.KeyboardEvent<HTMLInputElement>,
    ) => {
      if (event.key === "Enter" && !event.shiftKey) {
        // event.preventDefault();
        // // Execute query
        // console.log("Executing query:", queryTerm);
        // await executeQuery();
      }
    };

    // useEffect(() => {
    //   if (autoload && queryTerm !== "") {
    //     executeQuery();
    //   }
    // }, []);

    const incPage = () => {
      if (page * pageSize < totalCount) {
        setPage(page + 1);
      }
    };

    const decPage = () => {
      if (page > 1) {
        setPage(page - 1);
      }
    };

    const handlePageSizeChange = (event: SelectChangeEvent<string>) => {
      const newPageSize = parseInt(event.target.value) as 10 | 20 | 50 | 100;
      rootStore.pageSize = newPageSize;
      setPage(1); // Reset to first page when page size changes
    };

    return (
      <>
        <Grid item xs={12} sm={3}>
          {totalCount > 0 && (
            <Box display="flex" alignItems="center">
              <IconButton onClick={decPage} disabled={page === 1}>
                <ArrowBackIcon />
              </IconButton>
              <Typography variant="body2" sx={{ mx: 1 }}>
                {page * pageSize - (pageSize - 1)} -{" "}
                {Math.min(page * pageSize, totalCount)} of {totalCount}
              </Typography>
              <IconButton
                onClick={incPage}
                disabled={page * pageSize >= totalCount}
              >
                <ArrowForwardIcon />
              </IconButton>
            </Box>
          )}
        </Grid>
        <Grid item xs={12} sm={3}>
          <Typography variant="caption">Results per page</Typography>
          <Select
            fullWidth
            value={pageSize.toString()}
            onChange={handlePageSizeChange}
          >
            <MenuItem value="10">10 per page</MenuItem>
            <MenuItem value="20">20 per page</MenuItem>
            <MenuItem value="50">50 per page</MenuItem>
            <MenuItem value="100">100 per page</MenuItem>
          </Select>
        </Grid>
        <Grid item xs={12}>
          <TextField
            fullWidth
            multiline
            rows={4}
            value={queryTerm}
            onChange={handleQueryChange}
            onKeyDown={handleKeyDown}
            placeholder="Enter your GEL query here... (e.g., ?12 > 1190 > 1000000235)"
            disabled={readonly}
            error={validationResult?.valid === false}
          />
          {validationResult && validationResult.valid === false && (
            <Box sx={{ mt: 1, p: 1, bgcolor: "error.light", borderRadius: 1 }}>
              <Typography variant="body2" color="error">
                Syntax Error: {validationResult.error || "Invalid GEL syntax"}
                {validationResult.line && validationResult.column && (
                  <span>
                    {" "}
                    (Line {validationResult.line}, Column{" "}
                    {validationResult.column})
                  </span>
                )}
              </Typography>
            </Box>
          )}
          {isValidationError && (
            <Box
              sx={{ mt: 1, p: 1, bgcolor: "warning.light", borderRadius: 1 }}
            >
              <Typography variant="body2" color="warning.dark">
                Validation Error:{" "}
                {validationError?.message || "Unable to validate query"}
              </Typography>
            </Box>
          )}
        </Grid>

        {/* Text Search Filter Accordion */}
        <Grid item xs={12}>
          <Accordion
            expanded={isSearchExpanded}
            onChange={(_, expanded) => setIsSearchExpanded(expanded)}
            sx={{ mt: 1 }}
            disabled={queryTerm.trim() === ""}
          >
            <AccordionSummary
              expandIcon={<ExpandMoreIcon />}
              sx={{ display: "flex", alignItems: "center" }}
            >
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  width: "100%",
                }}
              >
                <FilterListIcon fontSize="small" />
                <Typography variant="body2">Text Filter</Typography>
                {isSearchActive && (
                  <Chip
                    size="small"
                    label={`Filtering by ${FIELD_LABELS[searchField]}`}
                    color="primary"
                    sx={{ ml: 1 }}
                  />
                )}
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              <Grid container spacing={2} alignItems="center">
                <Grid item xs={12} sm={4}>
                  <Typography variant="caption" display="block" gutterBottom>
                    Search Field
                  </Typography>
                  <Select
                    fullWidth
                    size="small"
                    value={searchField}
                    onChange={(e: SelectChangeEvent) => {
                      setSearchField(e.target.value as SearchField);
                      setPage(1);
                    }}
                  >
                    <MenuItem value="lh_object_name">
                      {FIELD_LABELS.lh_object_name}
                    </MenuItem>
                    <MenuItem value="rh_object_name">
                      {FIELD_LABELS.rh_object_name}
                    </MenuItem>
                    <MenuItem value="rel_type_name">
                      {FIELD_LABELS.rel_type_name}
                    </MenuItem>
                  </Select>
                </Grid>
                <Grid item xs={12} sm={4}>
                  <Typography variant="caption" display="block" gutterBottom>
                    Search Term
                  </Typography>
                  <TextField
                    fullWidth
                    size="small"
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Filter results by name..."
                    InputProps={{
                      endAdornment: searchTerm && (
                        <IconButton
                          size="small"
                          onClick={() => {
                            setSearchTerm("");
                            setPage(1);
                          }}
                        >
                          <ClearIcon fontSize="small" />
                        </IconButton>
                      ),
                    }}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <Typography variant="caption" display="block" gutterBottom>
                    Match Mode
                  </Typography>
                  <Select
                    fullWidth
                    size="small"
                    value={searchMode}
                    onChange={(e: SelectChangeEvent) => {
                      setSearchMode(e.target.value as SearchMode);
                      setPage(1);
                    }}
                  >
                    <MenuItem value="contains">{MODE_LABELS.contains}</MenuItem>
                    <MenuItem value="prefix">{MODE_LABELS.prefix}</MenuItem>
                    <MenuItem value="fuzzy">{MODE_LABELS.fuzzy}</MenuItem>
                  </Select>
                </Grid>
              </Grid>
              <Box
                sx={{
                  mt: 2,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Typography variant="caption" color="text.secondary">
                  Filter GEL query results by matching text in the selected name
                  field. Contains: match anywhere. Starts with: match at
                  beginning. Fuzzy: match characters in sequence.
                </Typography>
                {isSearchActive && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<ClearIcon />}
                    onClick={() => {
                      setSearchTerm("");
                      setSearchField("lh_object_name");
                      setSearchMode("contains");
                      setPage(1);
                    }}
                  >
                    Clear Filters
                  </Button>
                )}
              </Box>
            </AccordionDetails>
          </Accordion>
        </Grid>
      </>
    );
  },
);

export default QueryMode;
