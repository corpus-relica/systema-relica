import React, { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getCollections, performSearch, performUidSearch } from "../axiosInstance";
import { useStores } from "../context/RootStoreContext";
import { observer } from "mobx-react-lite";
import { ALL } from "@relica/constants";
import { useDebounce } from "../utils";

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
    enabled: !!debouncedNameTerm && !debouncedUidTerm,
    placeholderData: (previousData) => previousData,
  });

  // UID search query
  const { data: uidResults = { facts: [], totalCount: 0 } } = useQuery({
    queryKey: ["search-uid", debouncedUidTerm, page],
    queryFn: () => {
      const uid = Number(debouncedUidTerm);
      if (isNaN(uid)) return { facts: [], totalCount: 0 };
      if (rootStore.executeUidSearch) {
        return rootStore.executeUidSearch(uid, { page, pageSize });
      }
      return performUidSearch(uid, page, pageSize);
    },
    enabled: debouncedUidTerm.length >= MIN_UID_LENGTH && !debouncedNameTerm,
    placeholderData: (previousData) => previousData,
  });

  // Use whichever result set is active
  const activeResults = debouncedUidTerm.length >= MIN_UID_LENGTH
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
  };

  const handleUidChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const val = event.target.value.replace(/\D/g, ""); // numeric only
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
    <>
      <Grid item xs={12} sm={2}>
        {totalCount > 0 && (
          <Box display="flex" alignItems="center">
            <IconButton onClick={decPage} disabled={page === 1}>
              <ArrowBackIcon />
            </IconButton>
            <Typography variant="body2" sx={{ mx: 1 }}>
              {page * pageSize - (pageSize - 1)} -{" "}
              {Math.min(page * pageSize, totalCount)} of {totalCount}
            </Typography>
            <IconButton onClick={incPage} disabled={page * pageSize >= totalCount}>
              <ArrowForwardIcon />
            </IconButton>
          </Box>
        )}
      </Grid>
      <Grid item xs={4} sm={1}>
        <TextField
          fullWidth
          size="small"
          value={uidTerm}
          onChange={handleUidChange}
          placeholder="UID"
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <TagIcon fontSize="small" />
              </InputAdornment>
            ),
          }}
        />
      </Grid>
      <Grid item xs={8} sm={3}>
        <TextField
          fullWidth
          size="small"
          value={nameTerm}
          onChange={handleNameChange}
          placeholder="Search by name..."
          InputProps={{
            endAdornment: (
              <IconButton size="small">
                <SearchIcon />
              </IconButton>
            ),
          }}
        />
      </Grid>
      <Grid item xs={12} sm={2}>
        <Typography variant="caption">Entity Type</Typography>
        <Select fullWidth size="small" value={selectedType.name} onChange={handleTypeChange}>
          <MenuItem value="all">All</MenuItem>
          <MenuItem value="kind">Kind</MenuItem>
          <MenuItem value="individual">Individual</MenuItem>
        </Select>
      </Grid>
      <Grid item xs={12} sm={2}>
        <Typography variant="caption">Collection</Typography>
        <Select
          fullWidth
          size="small"
          value={selectedColl.uid}
          onChange={handleCollectionChange}
        >
          <MenuItem value="">All</MenuItem>
          {collections.map((item) => (
            <MenuItem key={item.uid} value={item.uid}>
              {item.name}
            </MenuItem>
          ))}
        </Select>
      </Grid>
      <Grid item xs={12} sm={2}>
        <Typography variant="caption">Per page</Typography>
        <Select
          fullWidth
          size="small"
          value={pageSize.toString()}
          onChange={handlePageSizeChange}
        >
          <MenuItem value="10">10</MenuItem>
          <MenuItem value="20">20</MenuItem>
          <MenuItem value="50">50</MenuItem>
          <MenuItem value="100">100</MenuItem>
        </Select>
      </Grid>
    </>
  );
});

export default SearchMode;
