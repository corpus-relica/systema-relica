import React, { useState } from "react";
import { PortalUserActions } from "@relica/websocket-contracts";

import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Switch from "@mui/material/Switch";
import FormControlLabel from "@mui/material/FormControlLabel";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TablePagination from "@mui/material/TablePagination";
import Typography from "@mui/material/Typography";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";

import { portalSocket } from "../../../socket";
import { useStores } from "../../../context/RootStoreContext";
import { useRelationInstances } from "../hooks/useRelationInstances";
import type { Uid } from "@relica/types";

const PAGE_SIZE = 25;

const headerCellSx = {
  fontWeight: 600,
  fontSize: "0.65rem",
  color: "text.secondary",
  backgroundColor: "background.default",
  borderColor: "divider",
  py: 0.5,
};

const bodyCellSx = {
  fontSize: "0.65rem",
  py: 0.5,
  borderColor: "divider",
};

interface RelationUsagesProps {
  uid: Uid;
}

// #948: paginated list of facts USING this relation kind as predicate, each
// loadable into the 3D graph (server re-fetches by factUid, scoped).
const RelationUsages: React.FC<RelationUsagesProps> = ({ uid }) => {
  const rootStore = useStores();
  const [includeCone, setIncludeCone] = useState(true);
  const [page, setPage] = useState(1); // 1-based, matches the REST contract

  const { isLoading, error, data } = useRelationInstances(uid, {
    includeCone,
    page,
    pageSize: PAGE_SIZE,
  });

  const facts = data?.facts ?? [];
  const totalCount = data?.totalCount ?? 0;

  const handleLoadFact = (factUid: Uid) => {
    portalSocket.send(PortalUserActions.LOAD_FACT_INSTANCE, {
      factUid,
      userId: rootStore.authStore.userId,
      environmentId: rootStore.environmentId,
    });
  };

  return (
    <Box sx={{ p: 2 }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          mb: 1,
        }}
      >
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          Fact instances
        </Typography>
        <FormControlLabel
          control={
            <Switch
              size="small"
              checked={includeCone}
              onChange={(e) => {
                setIncludeCone(e.target.checked);
                setPage(1);
              }}
            />
          }
          label={<Typography variant="caption">Include subtypes</Typography>}
        />
      </Box>

      {isLoading && (
        <Typography variant="body2" sx={{ fontSize: "0.75rem", opacity: 0.7 }}>
          Loading fact instances...
        </Typography>
      )}

      {error && (
        <Typography
          variant="body2"
          sx={{ fontSize: "0.75rem", color: "error.main" }}
        >
          Failed to load fact instances: {(error as Error).message}
        </Typography>
      )}

      {!isLoading && !error && facts.length === 0 && (
        <Typography
          variant="body2"
          sx={{ fontStyle: "italic", opacity: 0.5, fontSize: "0.75rem" }}
        >
          No fact instances found.
        </Typography>
      )}

      {!isLoading && !error && facts.length > 0 && (
        <>
          <TableContainer
            sx={{
              maxHeight: 400,
              backgroundColor: "background.default",
              borderRadius: 1,
            }}
          >
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  {["LH Object", "Relation", "RH Object", ""].map(
                    (label, i) => (
                      <TableCell key={i} sx={headerCellSx}>
                        {label}
                      </TableCell>
                    ),
                  )}
                </TableRow>
              </TableHead>
              <TableBody>
                {facts.map((fact: any, index: number) => (
                  <TableRow
                    key={fact.fact_uid ?? index}
                    sx={{
                      backgroundColor:
                        index % 2 === 0 ? "action.hover" : "transparent",
                      "&:hover": { backgroundColor: "action.selected" },
                    }}
                  >
                    <TableCell sx={{ ...bodyCellSx, color: "text.primary" }}>
                      {fact.lh_object_name}
                    </TableCell>
                    <TableCell sx={{ ...bodyCellSx, color: "text.secondary" }}>
                      {fact.rel_type_name}
                    </TableCell>
                    <TableCell sx={{ ...bodyCellSx, color: "text.primary" }}>
                      {fact.rh_object_name}
                    </TableCell>
                    <TableCell sx={{ ...bodyCellSx, width: 40 }}>
                      <IconButton
                        size="small"
                        onClick={() => handleLoadFact(fact.fact_uid)}
                        title="Load fact into graph"
                      >
                        <AddCircleOutlineIcon sx={{ fontSize: "0.9rem" }} />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={totalCount}
            page={page - 1}
            onPageChange={(_, newPage) => setPage(newPage + 1)}
            rowsPerPage={PAGE_SIZE}
            rowsPerPageOptions={[PAGE_SIZE]}
            sx={{
              ".MuiTablePagination-toolbar": { minHeight: 36 },
              ".MuiTablePagination-displayedRows": { fontSize: "0.65rem" },
            }}
          />
        </>
      )}
    </Box>
  );
};

export default RelationUsages;
