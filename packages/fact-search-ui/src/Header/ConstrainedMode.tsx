import React, { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { performSearch } from "../axiosInstance";
import { useStores } from "../context/RootStoreContext";
import { observer } from "mobx-react-lite";
import { useDebounce } from "../utils";
import { useHybridSearch } from "../useHybridSearch";
import { HYBRID_FIRST_LIMIT } from "../hybrid";

import Grid from "@mui/material/Grid";
import IconButton from "@mui/material/IconButton";
import SearchIcon from "@mui/icons-material/Search";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";

// Lists a kind and its subtypes, or in "individuals" mode the individuals
// classified under the kind or any of its subtypes (#1104), leaving out the
// excluded kinds and their subtypes (#1122), and the kind's values when asked
// (#1123). "values" lists the kind's values: search:hybrid is asked for them
// with `valuesOf` (#1209); browsing, or a host without hybrid, lists the
// kind's constrained rows with the values kept.
const ConstrainedMode: React.FC = observer(() => {
  const rootStore = useStores();
  const {
    pageSize,
    constraintUID,
    constraintExclude,
    constraintWithoutValues,
    constraintLabel,
    mode,
  } = rootStore;
  const individuals = mode === "individuals";
  const values = mode === "values";
  const [searchTerm, setSearchTerm] = useState(rootStore.initialQuery);
  const debouncedSearchTerm = useDebounce(searchTerm, 250);
  const [page, setPage] = useState(1);
  // A typed term ranks with search:hybrid when the host offers it (#1209);
  // with nothing typed, the list is browsed as before.
  const hybrid = useHybridSearch(debouncedSearchTerm);

  const exclude = constraintExclude?.length ? constraintExclude : undefined;
  const withoutValues = !individuals && !values && constraintWithoutValues;
  const constraintFilter = constraintUID
    ? {
        type: individuals ? "individuals-of" : "constraint",
        uid: constraintUID,
        ...(exclude ? { exclude } : {}),
        ...(withoutValues ? { withoutValues: true } : {}),
      }
    : undefined;

  const { data: { facts, totalCount } = { facts: [], totalCount: 0 } } =
    useQuery({
      queryKey: [
        "constrained-search",
        mode,
        debouncedSearchTerm,
        page,
        constraintUID,
        exclude,
        withoutValues,
      ],
      queryFn: () => {
        // Individuals can be browsed before typing; kinds wait for a term.
        if (searchTerm !== "" || individuals) {
          // Use injected search function if available, fallback to direct axios
          if (rootStore.executeSearch) {
            return rootStore.executeSearch(debouncedSearchTerm, {
              page,
              pageSize,
              filter: constraintFilter,
            });
          } else {
            return performSearch(
              debouncedSearchTerm,
              page,
              pageSize,
              constraintFilter,
            );
          }
        }
        return { facts: [], totalCount: 0 };
      },
      placeholderData: (previousData) => previousData,
      // Only with a constraint, and not while search:hybrid lists the hits.
      enabled: !!constraintUID && !hybrid,
    });

  useEffect(() => {
    rootStore.facts = facts;
  }, [facts, rootStore]);

  const handleSearchChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchTerm(event.target.value);
    setPage(1); // Reset to first page on new search
    rootStore.hybridLimit = HYBRID_FIRST_LIMIT;
  };

  const handleKeyPress = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      // Search is already triggered by debounced input
    }
  };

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

  // Show error state if constraint is missing
  if (!constraintUID) {
    return (
      <Grid item xs={12}>
        <Box sx={{ p: 2, bgcolor: "error.light", borderRadius: 1 }}>
          <Typography variant="body2" color="error">
            Error: Constrained mode requires a constraintUID to be provided.
          </Typography>
        </Box>
      </Grid>
    );
  }

  return (
    <>
      {/* Constraint indicator */}
      {constraintLabel && (
        <Grid item xs={12}>
          <Box sx={{ mb: 1 }}>
            <Chip
              label={`Searching within: ${constraintLabel}`}
              size="small"
              variant="outlined"
              color="primary"
            />
          </Box>
        </Grid>
      )}

      {/* Search field - minimal interface */}
      <Grid item xs={12} sm={8}>
        <TextField
          fullWidth
          value={searchTerm}
          onChange={handleSearchChange}
          onKeyPress={handleKeyPress}
          placeholder={
            individuals
              ? "Search individuals..."
              : values
                ? "Search values..."
                : "Search..."
          }
          InputProps={{
            endAdornment: (
              <IconButton>
                <SearchIcon />
              </IconButton>
            ),
          }}
        />
      </Grid>

      {/* Pagination controls */}
      <Grid item xs={12} sm={4}>
        {totalCount > 0 && !hybrid && (
          <Box display="flex" alignItems="center" justifyContent="flex-end">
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
    </>
  );
});

export default ConstrainedMode;
