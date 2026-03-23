import React, { useState } from "react";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CancelIcon from "@mui/icons-material/Cancel";
import { useQuery } from "@tanstack/react-query";
import { EntityActions } from "@relica/websocket-contracts";
import { portalWs } from "../../../socket";
import type { StepViewModel } from "@relica/types";

interface PendingCommitReviewProps {
  viewModel: StepViewModel;
  isLoading: boolean;
  onBack: () => void;
  onCommit: (collectionUid: number, collectionName: string) => void;
  onAbort: () => void;
}

/**
 * Review screen before persisting draft facts/entities to the KG.
 *
 * Displays:
 *  - Draft facts as a table (lh / rel / rh)
 *  - Draft entities as chip list
 *  - Collection selector
 *  - Commit / Back / Abort actions
 */
export const PendingCommitReview: React.FC<PendingCommitReviewProps> = ({
  viewModel,
  isLoading,
  onBack,
  onCommit,
  onAbort,
}) => {
  const { draftFacts, draftEntities } = viewModel;

  const [selectedCollection, setSelectedCollection] = useState<{
    uid: number;
    name: string;
  } | null>(null);

  const { data: collections, isLoading: collectionsLoading } = useQuery({
    queryKey: ["collections"],
    queryFn: () => portalWs.sendRequest(EntityActions.COLLECTIONS_GET, {}),
  });

  const collectionOptions: { uid: number; name: string }[] = (
    collections ?? []
  ).map((c: any) => ({ uid: c.uid ?? c.collection_uid, name: c.name ?? c.collection_name }));

  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        Review &amp; Commit
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Review the entities and facts created in this session before committing
        them to the knowledge graph.
      </Typography>

      {/* Draft entities */}
      {draftEntities.length > 0 && (
        <Box sx={{ mb: 3 }}>
          <Typography variant="subtitle2" gutterBottom>
            New Entities ({draftEntities.length})
          </Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {draftEntities.map((entity) => (
              <Chip
                key={entity.uid}
                label={entity.name}
                size="small"
                sx={{
                  bgcolor: "warning.light",
                  color: "warning.contrastText",
                }}
              />
            ))}
          </Stack>
        </Box>
      )}

      {/* Draft facts table */}
      {draftFacts.length > 0 && (
        <Box sx={{ mb: 3 }}>
          <Typography variant="subtitle2" gutterBottom>
            Facts ({draftFacts.length})
          </Typography>
          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>LH UID</TableCell>
                  <TableCell>Subject</TableCell>
                  <TableCell>Rel UID</TableCell>
                  <TableCell>Relation</TableCell>
                  <TableCell>RH UID</TableCell>
                  <TableCell>Object</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {draftFacts.map((fact) => (
                  <TableRow key={fact.draftId}>
                    <TableCell sx={{ color: "text.secondary", fontFamily: "monospace", fontSize: "0.75rem" }}>{fact.lh_object_uid}</TableCell>
                    <TableCell>{fact.lh_object_name}</TableCell>
                    <TableCell sx={{ color: "text.secondary", fontFamily: "monospace", fontSize: "0.75rem" }}>{fact.rel_type_uid}</TableCell>
                    <TableCell>{fact.rel_type_name}</TableCell>
                    <TableCell sx={{ color: "text.secondary", fontFamily: "monospace", fontSize: "0.75rem" }}>{fact.rh_object_uid}</TableCell>
                    <TableCell>{fact.rh_object_name}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Box>
      )}

      {draftFacts.length === 0 && draftEntities.length === 0 && (
        <Alert severity="info" sx={{ mb: 3 }}>
          No facts or entities were created in this session.
        </Alert>
      )}

      <Divider sx={{ my: 2 }} />

      {/* Collection selector */}
      <Box sx={{ mb: 3 }}>
        <Typography variant="subtitle2" gutterBottom>
          Target Collection
        </Typography>
        <Autocomplete
          size="small"
          loading={collectionsLoading}
          options={collectionOptions}
          value={selectedCollection}
          getOptionLabel={(opt) => opt.name}
          isOptionEqualToValue={(a, b) => a.uid === b.uid}
          onChange={(_e, val) => setSelectedCollection(val)}
          renderInput={(params) => (
            <TextField
              {...params}
              placeholder="Select collection..."
            />
          )}
          sx={{ maxWidth: 400 }}
        />
      </Box>

      {/* Actions */}
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button
          variant="outlined"
          color="error"
          startIcon={<CancelIcon />}
          onClick={onAbort}
          disabled={isLoading}
        >
          Abort
        </Button>
        <Button
          variant="outlined"
          startIcon={<ArrowBackIcon />}
          onClick={onBack}
          disabled={isLoading}
        >
          Back
        </Button>
        <Button
          variant="contained"
          startIcon={
            isLoading ? (
              <CircularProgress size={16} color="inherit" />
            ) : (
              <CheckIcon />
            )
          }
          onClick={() => {
            if (selectedCollection) {
              onCommit(selectedCollection.uid, selectedCollection.name);
            }
          }}
          disabled={isLoading || !selectedCollection}
        >
          Commit
        </Button>
      </Stack>
    </Box>
  );
};
