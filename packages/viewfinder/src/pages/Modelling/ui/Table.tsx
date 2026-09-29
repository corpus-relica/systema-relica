import React, { useState, useRef, useMemo } from "react";
import { AgGridReact } from "ag-grid-react"; // React Data Grid Component
import {
  IconButton,
  Menu,
  MenuItem,
  FormControlLabel,
  Checkbox,
  Box,
  Tooltip,
  Divider,
} from "@mui/material";
import { ViewColumn as ViewColumnIcon } from "@mui/icons-material";
import "ag-grid-community/styles/ag-grid.css"; // Mandatory CSS required by the grid
import "ag-grid-community/styles/ag-theme-balham.css"; // Optional Theme applied to the grid
import type { FactValidationError } from "@relica/websocket-contracts";
import { PREVIEW_INDEX } from "../../../hooks/modellingPreview";

interface DenseTableProps {
  rows: any[];
  height?: number;
  // Archivist's rejections by index into `rows` (#1105): those rows are
  // tinted, and the Archivist column and tooltips give the reason.
  rejections?: Map<number, FactValidationError>;
}

const REJECTED_BACKGROUND = "rgba(211, 47, 47, 0.14)";

const UID_WIDTH = 70; // Fixed width for UID columns
const NAME_WIDTH = 160; // Fixed width for Name columns

export default function DenseTable({
  rows,
  height = 500,
  rejections,
}: DenseTableProps) {
  const mainGridRef = useRef<any>(null);
  const metaGridRef = useRef<any>(null);
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [columnVisibility, setColumnVisibility] = useState({
    full_definition: false,
    uom_uid: false,
    uom_name: false,
    remarks: false,
    approval_status: false,
    effective_from: false,
    latest_update: false,
    author: false,
    reference: false,
  });
  // Define subtle background colors for column groupings
  const columnGroupColors = {
    leftHand: "rgba(33, 150, 243, 0.04)", // Very subtle blue tint
    relation: "rgba(76, 175, 80, 0.04)", // Very subtle green tint
    rightHand: "rgba(156, 39, 176, 0.04)", // Very subtle purple tint
  };

  // Main panel columns (fixed 6 columns)
  const mainColumns = [
    {
      field: "lh_object_uid",
      width: UID_WIDTH,
      headerName: "LH UID",
      resizable: false,
      cellStyle: {
        backgroundColor: columnGroupColors.leftHand,
        borderRight: "1px solid rgba(0,0,0,0.05)",
      },
    },
    {
      field: "lh_object_name",
      tooltipField: "lh_object_name",
      headerName: "Left Hand",
      width: NAME_WIDTH,
      resizable: false,
      cellStyle: {
        textOverflow: "ellipsis",
        overflow: "hidden",
        backgroundColor: columnGroupColors.leftHand,
        borderRight: "2px solid rgba(0,0,0,0.12)",
      },
    },
    {
      field: "rel_type_uid",
      width: UID_WIDTH,
      headerName: "Rel UID",
      resizable: false,
      cellStyle: {
        backgroundColor: columnGroupColors.relation,
        borderRight: "1px solid rgba(0,0,0,0.05)",
      },
    },
    {
      field: "rel_type_name",
      tooltipField: "rel_type_name",
      headerName: "Relation",
      width: NAME_WIDTH,
      resizable: false,
      cellStyle: {
        textOverflow: "ellipsis",
        overflow: "hidden",
        backgroundColor: columnGroupColors.relation,
        borderRight: "2px solid rgba(0,0,0,0.12)",
      },
    },
    {
      field: "rh_object_uid",
      width: UID_WIDTH,
      headerName: "RH UID",
      resizable: false,
      cellStyle: {
        backgroundColor: columnGroupColors.rightHand,
        borderRight: "1px solid rgba(0,0,0,0.05)",
      },
    },
    {
      field: "rh_object_name",
      tooltipField: "rh_object_name",
      headerName: "Right Hand",
      width: NAME_WIDTH,
      resizable: false,
      cellStyle: {
        textOverflow: "ellipsis",
        overflow: "hidden",
        backgroundColor: columnGroupColors.rightHand,
      },
    },
  ];

  // Rows carry their preview index on a copy, so marks survive sorting.
  const indexedRows = useMemo(
    () => rows.map((row, index) => ({ ...row, [PREVIEW_INDEX]: index })),
    [rows]
  );
  const reasonOf = (data: any): string | undefined =>
    rejections?.get(data?.[PREVIEW_INDEX])?.message;
  const markedMainColumns = mainColumns.map((col: any) => ({
    ...col,
    cellStyle: (params: any) =>
      reasonOf(params.data)
        ? { ...col.cellStyle, backgroundColor: REJECTED_BACKGROUND }
        : col.cellStyle,
    tooltipValueGetter: (params: any) =>
      reasonOf(params.data) ??
      (col.tooltipField ? params.data?.[col.tooltipField] : undefined),
  }));
  const archivistColumn = {
    headerName: "Archivist",
    colId: "archivist",
    width: 260,
    hide: !rejections?.size,
    valueGetter: (params: any) => reasonOf(params.data) ?? "",
    tooltipValueGetter: (params: any) => reasonOf(params.data),
    cellStyle: (params: any) =>
      reasonOf(params.data)
        ? {
            backgroundColor: REJECTED_BACKGROUND,
            textOverflow: "ellipsis",
            overflow: "hidden",
          }
        : undefined,
  };

  // Metadata panel columns (with visibility toggles)
  const [metaColumns, setMetaColumns] = useState([
    {
      field: "partial_definition",
      tooltipField: "partial_definition",
      headerName: "Definition",
      width: 250,
      resizable: true,
      minWidth: 150,
      cellStyle: { textOverflow: "ellipsis", overflow: "hidden" },
    },
    {
      field: "full_definition",
      tooltipField: "full_definition",
      headerName: "Full Def",
      width: 200,
      hide: !columnVisibility.full_definition,
      resizable: true,
      cellStyle: { textOverflow: "ellipsis", overflow: "hidden" },
    },
    {
      field: "uom_uid",
      headerName: "UOM UID",
      width: 80,
      hide: !columnVisibility.uom_uid,
    },
    {
      field: "uom_name",
      headerName: "UOM",
      width: 120,
      hide: !columnVisibility.uom_name,
    },
    {
      field: "remarks",
      headerName: "Remarks",
      width: 200,
      hide: !columnVisibility.remarks,
      cellStyle: { textOverflow: "ellipsis", overflow: "hidden" },
    },
    {
      field: "approval_status",
      headerName: "Status",
      width: 100,
      hide: !columnVisibility.approval_status,
    },
    {
      field: "effective_from",
      headerName: "Effective",
      width: 120,
      hide: !columnVisibility.effective_from,
    },
    {
      field: "latest_update",
      headerName: "Updated",
      width: 120,
      hide: !columnVisibility.latest_update,
    },
    {
      field: "author",
      headerName: "Author",
      width: 120,
      hide: !columnVisibility.author,
    },
    {
      field: "reference",
      headerName: "Reference",
      width: 150,
      hide: !columnVisibility.reference,
    },
  ]);

  // Grid options for more compact display
  const defaultColDef = {
    sortable: true,
    filter: true,
    resizable: true,
    suppressSizeToFit: false,
  };

  // Handle column visibility menu
  const handleMenuOpen = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleMenuClose = () => {
    setAnchorEl(null);
  };

  const handleColumnToggle = (field: string) => {
    const newVisibility = {
      ...columnVisibility,
      [field]: !columnVisibility[field as keyof typeof columnVisibility],
    };
    setColumnVisibility(newVisibility);

    // Update metadata column definitions to reflect visibility changes
    setMetaColumns((prevDefs) =>
      prevDefs.map((col) => {
        if (col.field === field) {
          return {
            ...col,
            hide: !newVisibility[field as keyof typeof columnVisibility],
          };
        }
        return col;
      })
    );
  };

  return (
    <Box sx={{ display: "flex", height: height, gap: 1 }}>
      {/* Main Panel - Fixed 6 columns */}
      <Box
        sx={{
          width: "700px",
          flexShrink: 0,
          border: "1px solid",
          borderColor: "divider",
          borderRadius: 1,
        }}
      >
        <div
          className="ag-theme-balham"
          style={{
            height: "100%",
            fontSize: "0.6em",
            "--ag-header-height": "32px",
            "--ag-row-height": "28px",
            "--ag-cell-horizontal-padding": "4px",
          }}
        >
          <AgGridReact
            ref={mainGridRef}
            rowData={indexedRows}
            columnDefs={markedMainColumns}
            defaultColDef={{
              sortable: true,
              filter: true,
              suppressSizeToFit: false,
            }}
            tooltipShowDelay={0}
            tooltipMouseTrack={true}
            tooltipHideDelay={20000}
            animateRows={true}
            rowSelection="single"
            suppressColumnVirtualisation={true}
            suppressRowClickSelection={true}
            enableCellTextSelection={true}
            headerHeight={32}
            rowHeight={28}
            suppressHorizontalScroll={true}
            suppressRowHoverHighlight={false}
          />
        </div>
      </Box>

      {/* Divider */}
      <Divider orientation="vertical" flexItem />

      {/* Metadata Panel - Scrollable with column visibility */}
      <Box
        sx={{
          flex: 1,
          position: "relative",
          border: "1px solid",
          borderColor: "divider",
          borderRadius: 1,
          overflow: "hidden",
        }}
      >
        {/* Column Visibility Button */}
        <Box sx={{ position: "absolute", top: 4, right: 4, zIndex: 1 }}>
          <Tooltip title="Show/Hide Columns">
            <IconButton
              size="small"
              onClick={handleMenuOpen}
              sx={{
                backgroundColor: "background.paper",
                border: "1px solid",
                borderColor: "divider",
                "&:hover": { backgroundColor: "action.hover" },
              }}
            >
              <ViewColumnIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Menu
            anchorEl={anchorEl}
            open={Boolean(anchorEl)}
            onClose={handleMenuClose}
            PaperProps={{
              sx: { maxHeight: 400, width: 250 },
            }}
          >
            <MenuItem disabled>
              <strong>Optional Metadata Columns</strong>
            </MenuItem>
            <MenuItem onClick={() => handleColumnToggle("full_definition")}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={columnVisibility.full_definition}
                    size="small"
                  />
                }
                label="Full Definition"
                sx={{ width: "100%" }}
              />
            </MenuItem>
            <MenuItem onClick={() => handleColumnToggle("uom_uid")}>
              <FormControlLabel
                control={
                  <Checkbox checked={columnVisibility.uom_uid} size="small" />
                }
                label="UOM UID"
                sx={{ width: "100%" }}
              />
            </MenuItem>
            <MenuItem onClick={() => handleColumnToggle("uom_name")}>
              <FormControlLabel
                control={
                  <Checkbox checked={columnVisibility.uom_name} size="small" />
                }
                label="UOM Name"
                sx={{ width: "100%" }}
              />
            </MenuItem>
            <MenuItem onClick={() => handleColumnToggle("remarks")}>
              <FormControlLabel
                control={
                  <Checkbox checked={columnVisibility.remarks} size="small" />
                }
                label="Remarks"
                sx={{ width: "100%" }}
              />
            </MenuItem>
            <MenuItem onClick={() => handleColumnToggle("approval_status")}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={columnVisibility.approval_status}
                    size="small"
                  />
                }
                label="Approval Status"
                sx={{ width: "100%" }}
              />
            </MenuItem>
            <MenuItem onClick={() => handleColumnToggle("effective_from")}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={columnVisibility.effective_from}
                    size="small"
                  />
                }
                label="Effective From"
                sx={{ width: "100%" }}
              />
            </MenuItem>
            <MenuItem onClick={() => handleColumnToggle("latest_update")}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={columnVisibility.latest_update}
                    size="small"
                  />
                }
                label="Latest Update"
                sx={{ width: "100%" }}
              />
            </MenuItem>
            <MenuItem onClick={() => handleColumnToggle("author")}>
              <FormControlLabel
                control={
                  <Checkbox checked={columnVisibility.author} size="small" />
                }
                label="Author"
                sx={{ width: "100%" }}
              />
            </MenuItem>
            <MenuItem onClick={() => handleColumnToggle("reference")}>
              <FormControlLabel
                control={
                  <Checkbox checked={columnVisibility.reference} size="small" />
                }
                label="Reference"
                sx={{ width: "100%" }}
              />
            </MenuItem>
          </Menu>
        </Box>

        {/* Metadata AG Grid */}
        <div
          className="ag-theme-balham"
          style={{
            height: "100%",
            fontSize: "0.6em",
            "--ag-header-height": "32px",
            "--ag-row-height": "28px",
            "--ag-cell-horizontal-padding": "4px",
          }}
        >
          <AgGridReact
            ref={metaGridRef}
            rowData={indexedRows}
            columnDefs={[archivistColumn, ...metaColumns]}
            defaultColDef={defaultColDef}
            tooltipShowDelay={0}
            tooltipMouseTrack={true}
            tooltipHideDelay={20000}
            animateRows={true}
            rowSelection="single"
            suppressColumnVirtualisation={false}
            suppressRowClickSelection={true}
            enableCellTextSelection={true}
            headerHeight={32}
            rowHeight={28}
            suppressRowHoverHighlight={false}
            // Auto-size columns on first data load
            onFirstDataRendered={(params) => {
              // Size columns to fit available width
              params.api.sizeColumnsToFit();
            }}
          />
        </div>
      </Box>
    </Box>
  );
}
