import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  DataEditor,
  GridCell,
  GridColumn,
  GridCellKind,
  type Theme,
} from "@glideapps/glide-data-grid";
import { useDataProvider, useNotify } from "react-admin";
import {
  Box,
  Typography,
  IconButton,
  Button,
  CircularProgress,
} from "@mui/material";
import { ChevronLeft, ChevronRight } from "@mui/icons-material";
import { useCollapsingGroups } from "./useCollapsingGroups";
import {
  SURFACE_DEFAULT,
  SURFACE_PANEL,
  BORDER_SUBTLE,
  BORDER_DEFAULT,
  TEXT_PRIMARY,
  TEXT_MUTED,
  TEXT_PLACEHOLDER,
  TEXT_DISABLED,
  PRIMARY_MAIN,
  SELECTED_BG,
} from "../tokens";
import "@glideapps/glide-data-grid/dist/index.css";
import type { Uid } from "@relica/types";

// Every column here has an id (a Kind field) and the cell kind it shows.
type KindColumn = GridColumn & {
  id: string;
  kind: GridCellKind.Number | GridCellKind.Text;
};

interface Kind {
  uid: Uid;
  lh_object_name: string;
  definition?: string;
  [key: string]: any;
}

interface KindsListProps {
  height?: number;
}

const darkGridTheme: Theme = {
  accentColor: PRIMARY_MAIN,
  accentFg: TEXT_PRIMARY,
  accentLight: SELECTED_BG,

  textDark: TEXT_PRIMARY,
  textMedium: TEXT_MUTED,
  textLight: TEXT_PLACEHOLDER,
  textBubble: TEXT_PRIMARY,

  bgIconHeader: TEXT_MUTED,
  fgIconHeader: TEXT_PRIMARY,
  textHeader: TEXT_MUTED,
  textGroupHeader: TEXT_DISABLED,
  textHeaderSelected: TEXT_PRIMARY,

  bgCell: SURFACE_DEFAULT,
  bgCellMedium: "#1a1a1a",
  bgHeader: SURFACE_PANEL,
  bgHeaderHasFocus: "#5a5a5a",
  bgHeaderHovered: "#606060",

  bgBubble: "#333333",
  bgBubbleSelected: SURFACE_PANEL,

  headerIconSize: 20,
  markerFontStyle: "9px",

  bgSearchResult: "rgba(255, 249, 227, 0.15)",

  borderColor: BORDER_SUBTLE,
  horizontalBorderColor: BORDER_SUBTLE,
  drilldownBorder: "rgba(255, 255, 255, 0)",

  linkColor: PRIMARY_MAIN,

  cellHorizontalPadding: 8,
  cellVerticalPadding: 3,

  headerFontStyle: "600 13px",
  baseFontStyle: "9px",
  editorFontSize: "9px",
  lineHeight: 1.4,
  fontFamily:
    "Inter, Roboto, -apple-system, BlinkMacSystemFont, avenir next, avenir, segoe ui, helvetica neue, helvetica, Ubuntu, noto, arial, sans-serif",
};

export const KindsList: React.FC<KindsListProps> = ({ height = 600 }) => {
  const [data, setData] = useState<Kind[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [sortField, setSortField] = useState("lh_object_name");
  const [sortOrder, setSortOrder] = useState<"ASC" | "DESC">("ASC");

  const dataProvider = useDataProvider();
  const notify = useNotify();

  const columns: KindColumn[] = useMemo(
    () => [
      {
        title: "fact_uid",
        id: "fact_uid",
        width: 80,
        kind: GridCellKind.Text,
        group: "core",
      },
      {
        title: "lh_object_uid",
        id: "lh_object_uid",
        width: 80,
        kind: GridCellKind.Text,
        group: "core",
      },
      {
        title: "lh_object_name",
        id: "lh_object_name",
        // width: 250,
        kind: GridCellKind.Text,
        group: "core",
      },
      {
        title: "rel_type_uid",
        id: "rel_type_uid",
        width: 80,
        kind: GridCellKind.Text,
        group: "core",
      },
      {
        title: "rel_type_name",
        id: "rel_type_name",
        width: 250,
        kind: GridCellKind.Text,
        group: "core",
      },
      {
        title: "rh_object_uid",
        id: "rh_object_uid",
        width: 80,
        kind: GridCellKind.Text,
        group: "core",
      },
      {
        title: "rh_object_name",
        id: "rh_object_name",
        // width: 250,
        kind: GridCellKind.Text,
        group: "core",
      },
      {
        title: "Partial Definition",
        id: "partial_definition",
        grow: 1, // Allow this column to grow and fill available space
        kind: GridCellKind.Text,
        group: "core",
      },
      {
        title: "Full Definition",
        id: "full_definition",
        grow: 1, // Allow this column to grow and fill available space
        kind: GridCellKind.Text,
        group: "core",
      },
    ],
    [],
  );

  const collapseArgs = useCollapsingGroups({
    columns: columns,
    theme: darkGridTheme,
    freezeColumns: 0,
  });

  console.log("!!!!!!!!!!!!!!!!!!!########### Collapse Args:", collapseArgs);

  const loadData = useCallback(
    async (pageNum: number = page) => {
      setLoading(true);
      try {
        const result = await dataProvider.getList("db/kinds", {
          pagination: { page: pageNum, perPage: pageSize },
          sort: { field: sortField, order: sortOrder },
          filter: {},
        });

        setData(result.data);
        setTotal(result.total ?? 0);
      } catch (error) {
        console.error("Failed to load kinds:", error);
        notify("Failed to load kinds data", { type: "error" });
      } finally {
        setLoading(false);
      }
    },
    [dataProvider, page, pageSize, sortField, sortOrder, notify],
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const getCellContent = useCallback(
    (cell: readonly [number, number]): GridCell => {
      const [col, row] = cell;
      const item = data[row];

      if (!item) {
        return {
          kind: GridCellKind.Loading,
          allowOverlay: false,
        };
      }

      const column = columns[col];
      const value = item[column.id] || "";

      console.log("COL:", col);

      switch (column.kind) {
        case GridCellKind.Number:
          return {
            kind: GridCellKind.Number,
            data: typeof value === "number" ? value : parseInt(value) || 0,
            displayData: String(value),
            allowOverlay: false,
          };
        case GridCellKind.Text:
        default:
          return {
            kind: GridCellKind.Text,
            data: String(value),
            displayData: String(value),
            allowOverlay: true,
            // allowWrapping: col === 7 || col === 8, // Allow wrapping for definition columns
            allowWrapping: true,
          };
      }
    },
    [data, columns],
  );

  const onHeaderClicked = useCallback(
    (col: number, event: any) => {
      const column = columns[col];
      if (column.id === sortField) {
        setSortOrder(sortOrder === "ASC" ? "DESC" : "ASC");
      } else {
        setSortField(column.id);
        setSortOrder("ASC");
      }
      setPage(1); // Reset to first page when sorting changes
    },
    [columns, sortField, sortOrder],
  );

  const totalPages = Math.ceil(total / pageSize);

  const generatePageNumbers = useCallback(() => {
    const pages = [];
    const maxVisible = 7; // Maximum number of page buttons to show

    if (totalPages <= maxVisible) {
      // Show all pages if total is small
      for (let i = 1; i <= totalPages; i++) {
        pages.push(i);
      }
    } else {
      // Smart pagination with ellipsis
      if (page <= 4) {
        // Show: 1, 2, 3, 4, 5, ..., last
        for (let i = 1; i <= 5; i++) {
          pages.push(i);
        }
        pages.push("...");
        pages.push(totalPages);
      } else if (page >= totalPages - 3) {
        // Show: 1, ..., last-4, last-3, last-2, last-1, last
        pages.push(1);
        pages.push("...");
        for (let i = totalPages - 4; i <= totalPages; i++) {
          pages.push(i);
        }
      } else {
        // Show: 1, ..., current-1, current, current+1, ..., last
        pages.push(1);
        pages.push("...");
        for (let i = page - 1; i <= page + 1; i++) {
          pages.push(i);
        }
        pages.push("...");
        pages.push(totalPages);
      }
    }

    return pages;
  }, [page, totalPages]);

  const handlePageChange = useCallback(
    (newPage: number) => {
      if (newPage >= 1 && newPage <= totalPages && newPage !== page) {
        setPage(newPage);
      }
    },
    [page, totalPages],
  );

  return (
    <Box
      sx={{
        width: "100%",
        height: `${height}px`,
        border: `1px solid ${BORDER_DEFAULT}`,
        borderRadius: 1,
        overflow: "hidden",
      }}
    >
      <Box
        sx={{
          px: 2,
          py: 1,
          borderBottom: `1px solid ${BORDER_DEFAULT}`,
          backgroundColor: SURFACE_PANEL,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <Typography variant="subtitle1" sx={{ fontWeight: 500 }}>
          Kinds ({loading ? "..." : total})
        </Typography>
        <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
          <Typography variant="body2" color="text.secondary">
            Sort: {sortField} {sortOrder === "ASC" ? "↑" : "↓"}
          </Typography>
          {loading && <CircularProgress size={16} />}
        </Box>
      </Box>

      <DataEditor
        {...collapseArgs}
        getCellContent={getCellContent}
        // columns={columns}
        rows={data.length}
        width="100%"
        height={height - 110} // Account for header and pagination height
        onHeaderClicked={onHeaderClicked}
        smoothScrollX={true}
        smoothScrollY={true}
        isDraggable={false}
        rowHeight={50}
        headerHeight={36}
        // theme={{
        //   accentColor: "#1976d2",
        //   accentLight: "#e3f2fd",
        //   textDark: "#313139",
        //   textMedium: "#737383",
        //   textLight: "#b2b2c0",
        //   textBubble: "#313139",
        //   bgIconHeader: "#737383",
        //   fgIconHeader: "#ffffff",
        //   textHeader: "#313139",
        //   textHeaderSelected: "#000000",
        //   bgCell: "#ffffff",
        //   bgCellMedium: "#fafafb",
        //   bgHeader: "#f7f7f8",
        //   bgHeaderHasFocus: "#e9e9ea",
        //   bgHeaderHovered: "#efeff1",
        //   bgBubble: "#212121",
        //   bgBubbleSelected: "#000000",
        //   bgSearchResult: "#fff9c4",
        //   borderColor: "rgba(115, 116, 131, 0.16)",
        //   drilldownBorder: "rgba(0, 0, 0, 0)",
        //   linkColor: "#1976d2",
        //   headerFontStyle: "600 13px",
        //   baseFontStyle: "13px",
        //   fontFamily: "Inter, Roboto, -apple-system, BlinkMacSystemFont, avenir next, avenir, segoe ui, helvetica neue, helvetica, Cantarell, Ubuntu, noto, arial, sans-serif",
        // }}
      />

      {/* Pagination */}
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          px: 2,
          py: 1,
          borderTop: `1px solid ${BORDER_DEFAULT}`,
          backgroundColor: SURFACE_PANEL,
          minHeight: 40,
        }}
      >
        <Typography variant="body2" color="text.secondary">
          Page {page} of {totalPages} ({total} total items)
        </Typography>

        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <IconButton
            size="small"
            onClick={() => handlePageChange(page - 1)}
            disabled={page === 1}
          >
            <ChevronLeft fontSize="small" />
          </IconButton>

          {generatePageNumbers().map((pageNum, index) => (
            <Button
              key={index}
              size="small"
              variant={pageNum === page ? "contained" : "text"}
              disabled={pageNum === "..."}
              onClick={() =>
                typeof pageNum === "number"
                  ? handlePageChange(pageNum)
                  : undefined
              }
              sx={{
                minWidth: 32,
                px: 1,
                fontSize: "0.8rem",
                ...(pageNum === "..." && {
                  color: TEXT_DISABLED,
                  pointerEvents: "none",
                }),
              }}
            >
              {pageNum}
            </Button>
          ))}

          <IconButton
            size="small"
            onClick={() => handlePageChange(page + 1)}
            disabled={page === totalPages}
          >
            <ChevronRight fontSize="small" />
          </IconButton>
        </Box>
      </Box>
    </Box>
  );
};

export default KindsList;
