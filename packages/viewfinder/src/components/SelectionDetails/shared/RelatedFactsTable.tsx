import React, { useState, useMemo } from "react";
import {
  Box,
  Typography,
  TextField,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TablePagination,
  InputAdornment,
  Tooltip,
} from "@mui/material";
import {
  Search as SearchIcon,
  Clear as ClearIcon,
  Sort as SortIcon,
  ArrowUpward as SortAscIcon,
  ArrowDownward as SortDescIcon,
} from "@mui/icons-material";
import { RelatedFactsTableProps } from "./types";
import { panelStyles } from "./styles";
import { UIDChip } from "./UIDChip";
import { CollectionChips } from "./CollectionChips";
import { compareUids, isUid, type Uid } from "@relica/types";

type SortDirection = "asc" | "desc" | null;
type SortField =
  | "lh_object_name"
  | "rel_type_name"
  | "rh_object_name"
  | "collection_name";

/**
 * RelatedFactsTable displays facts in a sortable, filterable table format.
 *
 * Features:
 * - Sortable columns (entity names, relation names, collections)
 * - Search/filter functionality across all text fields
 * - Pagination for large fact sets
 * - Clickable fact UIDs
 * - Collection chip display
 * - Responsive table layout
 */
export const RelatedFactsTable: React.FC<RelatedFactsTableProps> = ({
  facts,
  sortable = true,
  filterable = true,
  onFactClick,
  pageSize = 10,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [page, setPage] = useState(0);

  // Filter facts based on search term
  const filteredFacts = useMemo(() => {
    if (!searchTerm.trim()) return facts;

    const lowercaseSearch = searchTerm.toLowerCase();
    return facts.filter(
      (fact) =>
        fact.lh_object_name.toLowerCase().includes(lowercaseSearch) ||
        fact.rel_type_name.toLowerCase().includes(lowercaseSearch) ||
        fact.rh_object_name.toLowerCase().includes(lowercaseSearch) ||
        fact.collection_name?.toLowerCase().includes(lowercaseSearch) ||
        fact.fact_uid.toString().includes(searchTerm),
    );
  }, [facts, searchTerm]);

  // Sort filtered facts
  const sortedFacts = useMemo(() => {
    if (!sortField || !sortDirection) return filteredFacts;

    return [...filteredFacts].sort((a, b) => {
      const aValue = a[sortField] || "";
      const bValue = b[sortField] || "";

      // UIDs in UID order (#33): as text, "1000000000" sorts before "730000".
      const comparison =
        sortField.endsWith("_uid") && isUid(aValue) && isUid(bValue)
          ? compareUids(aValue, bValue)
          : aValue.toString().localeCompare(bValue.toString());
      return sortDirection === "asc" ? comparison : -comparison;
    });
  }, [filteredFacts, sortField, sortDirection]);

  // Paginate sorted facts
  const paginatedFacts = useMemo(() => {
    const startIndex = page * pageSize;
    return sortedFacts.slice(startIndex, startIndex + pageSize);
  }, [sortedFacts, page, pageSize]);

  const handleSort = (field: SortField) => {
    if (!sortable) return;

    if (sortField === field) {
      // Cycle through: asc -> desc -> null
      if (sortDirection === "asc") {
        setSortDirection("desc");
      } else if (sortDirection === "desc") {
        setSortField(null);
        setSortDirection(null);
      } else {
        setSortDirection("asc");
      }
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  const handlePageChange = (event: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleSearchChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchTerm(event.target.value);
    setPage(0); // Reset to first page when searching
  };

  const clearSearch = () => {
    setSearchTerm("");
    setPage(0);
  };

  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <SortIcon fontSize="small" />;
    if (sortDirection === "asc") return <SortAscIcon fontSize="small" />;
    if (sortDirection === "desc") return <SortDescIcon fontSize="small" />;
    return <SortIcon fontSize="small" />;
  };

  const handleFactClick = (factUid: Uid) => {
    if (onFactClick) {
      onFactClick(factUid);
    }
  };

  if (facts.length === 0) {
    return (
      <Box sx={panelStyles.section}>
        <Typography variant="body2" sx={{ opacity: 0.6, fontStyle: "italic" }}>
          No related facts found
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={panelStyles.section}>
      <Typography
        variant="subtitle2"
        sx={{ fontSize: "0.9rem", marginBottom: 1 }}
      >
        Related Facts ({facts.length})
      </Typography>

      {/* Search filter */}
      {filterable && (
        <TextField
          placeholder="Search facts..."
          value={searchTerm}
          onChange={handleSearchChange}
          size="small"
          fullWidth
          sx={{
            marginBottom: 2,
            "& .MuiOutlinedInput-root": {
              backgroundColor: "rgba(255, 255, 255, 0.05)",
              color: "white",
              fontSize: "0.75rem",
            },
            "& .MuiOutlinedInput-notchedOutline": {
              borderColor: "rgba(255, 255, 255, 0.23)",
            },
          }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon
                  sx={{ color: "rgba(255, 255, 255, 0.5)", fontSize: "1rem" }}
                />
              </InputAdornment>
            ),
            endAdornment: searchTerm && (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  onClick={clearSearch}
                  sx={{ color: "rgba(255, 255, 255, 0.5)" }}
                >
                  <ClearIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ),
          }}
        />
      )}

      {/* Facts table */}
      <TableContainer
        sx={{ maxHeight: 400, border: "1px solid rgba(255, 255, 255, 0.12)" }}
      >
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell
                sx={{
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  color: "white",
                  fontSize: "0.65rem",
                  fontWeight: 600,
                  padding: "4px 8px",
                }}
              >
                Fact UID
              </TableCell>

              <TableCell
                sx={{
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  color: "white",
                  fontSize: "0.65rem",
                  fontWeight: 600,
                  padding: "4px 8px",
                  cursor: sortable ? "pointer" : "default",
                }}
                onClick={() => handleSort("lh_object_name")}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  Left Entity
                  {sortable && getSortIcon("lh_object_name")}
                </Box>
              </TableCell>

              <TableCell
                sx={{
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  color: "white",
                  fontSize: "0.65rem",
                  fontWeight: 600,
                  padding: "4px 8px",
                  cursor: sortable ? "pointer" : "default",
                }}
                onClick={() => handleSort("rel_type_name")}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  Relation
                  {sortable && getSortIcon("rel_type_name")}
                </Box>
              </TableCell>

              <TableCell
                sx={{
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  color: "white",
                  fontSize: "0.65rem",
                  fontWeight: 600,
                  padding: "4px 8px",
                  cursor: sortable ? "pointer" : "default",
                }}
                onClick={() => handleSort("rh_object_name")}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  Right Entity
                  {sortable && getSortIcon("rh_object_name")}
                </Box>
              </TableCell>

              <TableCell
                sx={{
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  color: "white",
                  fontSize: "0.65rem",
                  fontWeight: 600,
                  padding: "4px 8px",
                  cursor: sortable ? "pointer" : "default",
                }}
                onClick={() => handleSort("collection_name")}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  Collection
                  {sortable && getSortIcon("collection_name")}
                </Box>
              </TableCell>
            </TableRow>
          </TableHead>

          <TableBody>
            {paginatedFacts.map((fact) => (
              <TableRow
                key={fact.fact_uid}
                sx={{
                  "&:nth-of-type(odd)": {
                    backgroundColor: "rgba(255, 255, 255, 0.02)",
                  },
                  "&:hover": {
                    backgroundColor: "rgba(255, 255, 255, 0.05)",
                  },
                }}
              >
                <TableCell sx={{ padding: "4px 8px" }}>
                  <UIDChip uid={fact.fact_uid} copyable={!!onFactClick} />
                </TableCell>

                <TableCell sx={{ padding: "4px 8px" }}>
                  <Typography
                    variant="body2"
                    sx={{ fontSize: "0.65rem", color: "white" }}
                  >
                    {fact.lh_object_name}
                  </Typography>
                </TableCell>

                <TableCell sx={{ padding: "4px 8px" }}>
                  <Typography
                    variant="body2"
                    sx={{
                      fontSize: "0.65rem",
                      color: "#CE93D8", // Light purple for relations
                      fontWeight: 500,
                    }}
                  >
                    {fact.rel_type_name}
                  </Typography>
                </TableCell>

                <TableCell sx={{ padding: "4px 8px" }}>
                  <Typography
                    variant="body2"
                    sx={{ fontSize: "0.65rem", color: "white" }}
                  >
                    {fact.rh_object_name}
                  </Typography>
                </TableCell>

                <TableCell sx={{ padding: "4px 8px" }}>
                  {fact.collection_uid && fact.collection_name ? (
                    <CollectionChips
                      collections={[
                        {
                          uid: fact.collection_uid,
                          name: fact.collection_name,
                        },
                      ]}
                      editable={false}
                    />
                  ) : (
                    <Typography
                      variant="body2"
                      sx={{
                        fontSize: "0.6rem",
                        fontStyle: "italic",
                        opacity: 0.5,
                      }}
                    >
                      None
                    </Typography>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      {/* Pagination */}
      {sortedFacts.length > pageSize && (
        <TablePagination
          component="div"
          count={sortedFacts.length}
          page={page}
          onPageChange={handlePageChange}
          rowsPerPage={pageSize}
          rowsPerPageOptions={[pageSize]}
          sx={{
            color: "white",
            "& .MuiTablePagination-toolbar": {
              minHeight: "40px",
            },
            "& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows":
              {
                fontSize: "0.65rem",
              },
            "& .MuiIconButton-root": {
              color: "white",
            },
          }}
        />
      )}
    </Box>
  );
};
