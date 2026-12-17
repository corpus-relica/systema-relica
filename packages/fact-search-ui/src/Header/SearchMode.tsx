import React, { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  getCollections,
  performSearch,
  performUidSearch,
} from "../axiosInstance";
import { useStores } from "../context/RootStoreContext";
import { observer } from "mobx-react-lite";
import { ALL } from "@relica/constants";
import { isUid } from "@relica/types";
import { useDebounce } from "../utils";
import { useHybridSearch } from "../useHybridSearch";
import { HYBRID_FIRST_LIMIT } from "../hybrid";

import Grid from "@mui/material/Grid";
import IconButton from "@mui/material/IconButton";
import SearchIcon from "@mui/icons-material/Search";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import Typography from "@mui/material/Typography";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Box from "@mui/material/Box";
import InputAdornment from "@mui/material/InputAdornment";
import TagIcon from "@mui/icons-material/Tag";

type CollectionsMenuData = {
  name: string;
  uid: string;
};

const MIN_UID_LENGTH = 3;

/**
 * Whether the UID box holds something worth searching for: a UID (digits, or a
 * `#` number such as "#34E-1"), and for digits at least MIN_UID_LENGTH of
 * them, so typing "73…" doesn't search on every keystroke.
 */
const isSearchableUid = (term: string): boolean =>
  isUid(term) && (term.startsWith("#") || term.length >= MIN_UID_LENGTH);

const SearchMode: React.FC = observer(() => {
  const rootStore = useStores();
  const { pageSize } = rootStore;
  const [collections, setCollections] = useState<CollectionsMenuData[]>([]);
  const [selectedColl, setSelectedColl] = useState({ name: ALL, uid: "" });
  const [selectedType, setSelectedType] = useState({ name: ALL });
  const [nameTerm, setNameTerm] = useState(rootStore.initialQuery);
  const [uidTerm, setUidTerm] = useState("");
  const debouncedNameTerm = useDebounce(nameTerm, 250);
  const debouncedUidTerm = useDebounce(uidTerm, 250);
  const [page, setPage] = useState(1);
  // A typed name ranks with search:hybrid when the host offers it (#1209).
  const hybrid = useHybridSearch(debouncedUidTerm ? "" : debouncedNameTerm);

  const { data: collectionsData } = useQuery({
    queryKey: ["collections"],
    queryFn: rootStore.getCollections || getCollections,
  });

  // Name search query
  const { data: nameResults = { facts: [], totalCount: 0 } } = useQuery({
    queryKey: ["search-name", debouncedNameTerm, page],
    queryFn: () => {
      if (!debouncedNameTerm) return { facts: [], totalCount: 0 };
      if (rootStore.executeSearch) {
        return rootStore.executeSearch(debouncedNameTerm, {
          page,
          pageSize,
          filter: rootStore.filter,
        });
      }
      return performSearch(debouncedNameTerm, page, pageSize, rootStore.filter);
    },
    enabled: !!debouncedNameTerm && !debouncedUidTerm && !hybrid,
    placeholderData: (previousData) => previousData,
  });

  // UID search query
  const { data: uidResults = { facts: [], totalCount: 0 } } = useQuery({
    queryKey: ["search-uid", debouncedUidTerm, page],
    queryFn: () => {
      // A UID is text, digits or a `#` number ("#34E-1"): never a number.
      const uid = debouncedUidTerm;
      if (!isUid(uid)) return { facts: [], totalCount: 0 };
      if (rootStore.executeUidSearch) {
        return rootStore.executeUidSearch(uid, { page, pageSize });
      }
      return performUidSearch(uid, page, pageSize);
    },
    enabled: isSearchableUid(debouncedUidTerm) && !debouncedNameTerm,
    placeholderData: (previousData) => previousData,
  });

  // Use whichever result set is active
  const activeResults = isSearchableUid(debouncedUidTerm)
    ? uidResults
    : nameResults;
  const { facts, totalCount } = activeResults;

  useEffect(() => {
    if (collectionsData) {
      setCollections(collectionsData);
    }
  }, [collectionsData]);

  useEffect(() => {
    rootStore.facts = facts;
  }, [facts]);

  const handleCollectionChange = (event: SelectChangeEvent<string>) => {
    const selectedUid = event.target.value;
    const selected = collections.find((c) => c.uid === selectedUid) || {
      name: ALL,
      uid: "",
    };
    setSelectedColl(selected);
  };

  const handleTypeChange = (event: SelectChangeEvent<string>) => {
    setSelectedType({ name: event.target.value });
  };

  const handleNameChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setNameTerm(event.target.value);
    if (event.target.value) setUidTerm(""); // Clear UID when typing name
    setPage(1);
    rootStore.hybridLimit = HYBRID_FIRST_LIMIT;
  };

  const handleUidChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    // Digits, or a `#` number such as "#34E-1": keep what was typed.
    const val = event.target.value.trim();
    setUidTerm(val);
    if (val) setNameTerm(""); // Clear name when typing UID
    setPage(1);
  };

  const handlePageSizeChange = (event: SelectChangeEvent<string>) => {
    const newPageSize = parseInt(event.target.value) as 10 | 20 | 50 | 100;
    rootStore.pageSize = newPageSize;
    setPage(1);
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

  return (
    <Grid container spacing={1} alignItems="center">
      <Grid item xs="auto">
        {totalCount > 0 && !hybrid ? (
          <Box display="flex" alignItems="center" sx={{ whiteSpace: "nowrap" }}>
            <IconButton size="small" onClick={decPage} disabled={page === 1}>
              <ArrowBackIcon fontSize="small" />
            </IconButton>
            <Typography variant="body2" sx={{ mx: 0.5 }}>
              {page * pageSize - (pageSize - 1)}-
              {Math.min(page * pageSize, totalCount)}/{totalCount}
            </Typography>
            <IconButton
              size="small"
              onClick={incPage}
              disabled={page * pageSize >= totalCount}
            >
              <ArrowForwardIcon fontSize="small" />
            </IconButton>
          </Box>
        ) : (
          <Box sx={{ width: 100 }} />
        )}
      </Grid>
      <Grid item xs={2} sm={1}>
        <TextField
          fullWidth
          size="small"
          value={uidTerm}
          onChange={handleUidChange}
          placeholder="UID"
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <TagIcon sx={{ fontSize: 16 }} />
              </InputAdornment>
            ),
          }}
        />
      </Grid>
      <Grid item xs sm>
        <TextField
          fullWidth
          size="small"
          value={nameTerm}
          onChange={handleNameChange}
          placeholder="Search by name..."
          InputProps={{
            endAdornment: (
              <IconButton size="small">
                <SearchIcon fontSize="small" />
              </IconButton>
            ),
          }}
        />
      </Grid>
      <Grid item xs="auto">
        <Select
          size="small"
          value={selectedType.name}
          onChange={handleTypeChange}
          sx={{ minWidth: 90 }}
        >
          <MenuItem value="all">All</MenuItem>
          <MenuItem value="kind">Kind</MenuItem>
          <MenuItem value="individual">Indiv.</MenuItem>
        </Select>
      </Grid>
      <Grid item xs="auto">
        <Select
          size="small"
          value={selectedColl.uid}
          onChange={handleCollectionChange}
          displayEmpty
          sx={{ minWidth: 100 }}
        >
          <MenuItem value="">All collections</MenuItem>
          {collections.map((item) => (
            <MenuItem key={item.uid} value={item.uid}>
              {item.name}
            </MenuItem>
          ))}
        </Select>
      </Grid>
      <Grid item xs="auto">
        <Select
          size="small"
          value={pageSize.toString()}
          onChange={handlePageSizeChange}
          sx={{ minWidth: 60 }}
        >
          <MenuItem value="10">10</MenuItem>
          <MenuItem value="20">20</MenuItem>
          <MenuItem value="50">50</MenuItem>
          <MenuItem value="100">100</MenuItem>
        </Select>
      </Grid>
    </Grid>
  );
});

export default SearchMode;
