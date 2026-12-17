import React, { useEffect, useMemo, useRef, useState } from "react";
import { AgGridReact } from "ag-grid-react"; // React Data Grid Component
import { Box, IconButton, Typography } from "@mui/material";
import { Close as CloseIcon } from "@mui/icons-material";
import "ag-grid-community/styles/ag-grid.css"; // Mandatory CSS required by the grid
import "ag-grid-community/styles/ag-theme-balham.css"; // Optional Theme applied to the grid
import type { FactValidationError } from "@relica/websocket-contracts";
import {
  PREVIEW_INDEX,
  detailsOf,
  isNewUid,
} from "../../../hooks/modellingPreview";

interface DenseTableProps {
  rows: any[];
  height?: number;
  // Archivist's rejections by index into `rows` (#1105): those rows are
  // tinted, and the Archivist column and tooltips give the reason.
  rejections?: Map<number, FactValidationError>;
}

const REJECTED_BACKGROUND = "rgba(211, 47, 47, 0.14)";
const EXISTING_BACKGROUND = "rgba(0, 0, 0, 0.06)";
const SELECTED_BACKGROUND = "rgba(25, 118, 210, 0.12)";

const UID_WIDTH = 70; // Fixed width for UID columns
const HINT_HEIGHT = 22; // The line under the grid
const DETAILS_HEIGHT = 120; // The open row's fields, at most 45% of the table

/**
 * The preview's facts (#1105, #1110): the triple across the full width, and
 * a row's other fields (definitions, cardinalities, unit, …) under the grid
 * when the row is clicked, so nothing is cut off at the side.
 */
export default function DenseTable({
  rows,
  height = 500,
  rejections,
}: DenseTableProps) {
  const gridRef = useRef<any>(null);
  const [selected, setSelected] = useState<number | null>(null);

  // A new preview keeps the open row only while it still exists.
  useEffect(() => {
    if (selected !== null && selected >= rows.length) setSelected(null);
  }, [rows, selected]);

  // The grid repaints a cell's style only when asked.
  useEffect(() => {
    gridRef.current?.api?.refreshCells({ force: true });
  }, [selected]);

  // Define subtle background colors for column groupings
  const columnGroupColors = {
    leftHand: "rgba(33, 150, 243, 0.04)", // Very subtle blue tint
    relation: "rgba(76, 175, 80, 0.04)", // Very subtle green tint
    rightHand: "rgba(156, 39, 176, 0.04)", // Very subtle purple tint
  };

  const nameColumn = (field: string, headerName: string, color: string) => ({
    field,
    tooltipField: field,
    headerName,
    flex: 1,
    minWidth: 90,
    cellStyle: {
      textOverflow: "ellipsis",
      overflow: "hidden",
      backgroundColor: color,
      borderRight: "2px solid rgba(0,0,0,0.12)",
    },
  });
  const uidColumn = (field: string, headerName: string, color: string) => ({
    field,
    headerName,
    width: UID_WIDTH,
    cellStyle: {
      backgroundColor: color,
      borderRight: "1px solid rgba(0,0,0,0.05)",
    },
  });
  // An entity's UID is tagged new (a temporary UID this submit replaces)
  // or existing (#1126: e.g. a period that starts at a point already in
  // the graph). Relations always exist, so their UIDs aren't tagged.
  const entityUidColumn = (
    field: string,
    nameField: string,
    headerName: string,
    color: string,
  ) => {
    const column = uidColumn(field, headerName, color);
    return {
      ...column,
      tooltipValueGetter: (params: any) =>
        isNewUid(params.value)
          ? `New: this submit makes ${params.data?.[nameField] ?? "it"}`
          : `Exists already: ${params.data?.[nameField] ?? ""} (${
              params.value
            })`,
      uidCellStyle: (value: unknown) =>
        isNewUid(value)
          ? column.cellStyle
          : { ...column.cellStyle, backgroundColor: EXISTING_BACKGROUND },
    };
  };

  // The triple, across the full width
  const mainColumns = [
    entityUidColumn(
      "lh_object_uid",
      "lh_object_name",
      "LH UID",
      columnGroupColors.leftHand,
    ),
    nameColumn("lh_object_name", "Left Hand", columnGroupColors.leftHand),
    uidColumn("rel_type_uid", "Rel UID", columnGroupColors.relation),
    nameColumn("rel_type_name", "Relation", columnGroupColors.relation),
    entityUidColumn(
      "rh_object_uid",
      "rh_object_name",
      "RH UID",
      columnGroupColors.rightHand,
    ),
    nameColumn("rh_object_name", "Right Hand", columnGroupColors.rightHand),
  ];

  // Rows carry their preview index on a copy, so marks survive sorting.
  const indexedRows = useMemo(
    () => rows.map((row, index) => ({ ...row, [PREVIEW_INDEX]: index })),
    [rows],
  );
  const reasonOf = (data: any): string | undefined =>
    rejections?.get(data?.[PREVIEW_INDEX])?.message;
  const markedMainColumns = mainColumns.map(
    ({ uidCellStyle, ...col }: any) => ({
      ...col,
      cellStyle: (params: any) =>
        reasonOf(params.data)
          ? { ...col.cellStyle, backgroundColor: REJECTED_BACKGROUND }
          : params.data?.[PREVIEW_INDEX] === selected
            ? { ...col.cellStyle, backgroundColor: SELECTED_BACKGROUND }
            : uidCellStyle
              ? uidCellStyle(params.value)
              : col.cellStyle,
      tooltipValueGetter: (params: any) =>
        reasonOf(params.data) ??
        (col.tooltipValueGetter
          ? col.tooltipValueGetter(params)
          : col.tooltipField
            ? params.data?.[col.tooltipField]
            : undefined),
    }),
  );
  const archivistColumn = {
    headerName: "Archivist",
    colId: "archivist",
    flex: 1,
    minWidth: 120,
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

  const openRow = selected === null ? null : indexedRows[selected] ?? null;
  const details = openRow ? detailsOf(openRow) : [];
  const reason = openRow ? reasonOf(openRow) : undefined;
  const detailsHeight = Math.round(Math.min(DETAILS_HEIGHT, height * 0.45));
  const gridHeight = height - HINT_HEIGHT - (openRow ? detailsHeight : 0);

  return (
    <Box sx={{ height, display: "flex", flexDirection: "column" }}>
      <Box
        sx={{
          height: gridHeight,
          border: "1px solid",
          borderColor: "divider",
          borderRadius: 1,
        }}
      >
        <div
          className="ag-theme-balham"
          style={
            {
              height: "100%",
              fontSize: "0.6em",
              "--ag-header-height": "32px",
              "--ag-row-height": "28px",
              "--ag-cell-horizontal-padding": "4px",
            } as React.CSSProperties
          }
        >
          <AgGridReact
            ref={gridRef}
            rowData={indexedRows}
            columnDefs={[...markedMainColumns, archivistColumn]}
            defaultColDef={{ sortable: true, filter: true, resizable: true }}
            tooltipShowDelay={0}
            tooltipMouseTrack={true}
            tooltipHideDelay={20000}
            animateRows={true}
            enableCellTextSelection={true}
            headerHeight={32}
            rowHeight={28}
            suppressRowHoverHighlight={false}
            rowStyle={{ cursor: "pointer" }}
            onRowClicked={(event) => {
              const index = event.data?.[PREVIEW_INDEX];
              if (typeof index === "number") {
                setSelected(index === selected ? null : index);
              }
            }}
          />
        </div>
      </Box>

      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ height: HINT_HEIGHT, lineHeight: `${HINT_HEIGHT}px`, px: 0.5 }}
      >
        {openRow
          ? `Fact ${selected! + 1}: ${openRow.lh_object_name ?? ""} ${
              openRow.rel_type_name ?? ""
            } ${openRow.rh_object_name ?? ""}`
          : rows.length
            ? "Grey UIDs exist already. Click a row to see its other fields"
            : ""}
      </Typography>

      {openRow && (
        <Box
          sx={{
            height: detailsHeight,
            position: "relative",
            overflow: "auto",
            border: "1px solid",
            borderColor: "divider",
            borderRadius: 1,
            px: 1,
            py: 0.5,
          }}
        >
          <IconButton
            size="small"
            aria-label="Close the fact's fields"
            onClick={() => setSelected(null)}
            sx={{ position: "absolute", top: 2, right: 2 }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
          {reason && (
            <Typography variant="caption" color="error" display="block">
              Archivist: {reason}
            </Typography>
          )}
          {details.length ? (
            <Box
              component="dl"
              sx={{
                m: 0,
                display: "grid",
                gridTemplateColumns: "max-content 1fr",
                columnGap: 1.5,
                rowGap: 0.25,
                pr: 4,
              }}
            >
              {details.map(([label, value]) => (
                <React.Fragment key={label}>
                  <Typography
                    component="dt"
                    variant="caption"
                    color="text.secondary"
                  >
                    {label}
                  </Typography>
                  <Typography
                    component="dd"
                    variant="caption"
                    sx={{ m: 0, wordBreak: "break-word" }}
                  >
                    {value}
                  </Typography>
                </React.Fragment>
              ))}
            </Box>
          ) : (
            <Typography variant="caption" color="text.secondary">
              No other fields on this fact.
            </Typography>
          )}
        </Box>
      )}
    </Box>
  );
}
