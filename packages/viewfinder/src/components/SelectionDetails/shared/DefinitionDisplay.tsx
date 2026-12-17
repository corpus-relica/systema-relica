import React, { useState, useEffect } from "react";
import {
  Box,
  Typography,
  TextField,
  IconButton,
  Stack,
  Divider,
} from "@mui/material";
import {
  Edit as EditIcon,
  Check as CheckIcon,
  Close as CloseIcon,
  ArrowLeft as ArrowLeftIcon,
  ArrowRight as ArrowRightIcon,
} from "@mui/icons-material";
import { DefinitionDisplayProps } from "./types";
import { panelStyles } from "./styles";
import { UIDChip } from "./UIDChip";

/**
 * DefinitionDisplay shows formatted definition text with edit capabilities.
 *
 * Features:
 * - View/edit mode toggle (matching existing Definition.tsx pattern)
 * - Pagination for multiple definitions
 * - Partial and full definition fields
 * - Consistent styling with panel theme
 * - Edit state management and validation
 */
export const DefinitionDisplay: React.FC<DefinitionDisplayProps> = ({
  definitions,
  editable = false,
  onUpdate,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [editPartial, setEditPartial] = useState("");
  const [editFull, setEditFull] = useState("");

  const currentDef = definitions[currentIndex];

  useEffect(() => {
    if (isEditing && currentDef) {
      setEditPartial(currentDef.partial_definition);
      setEditFull(currentDef.full_definition);
    }
  }, [isEditing, currentDef]);

  const handleEdit = () => {
    setIsEditing(true);
  };

  const handleCancel = () => {
    setIsEditing(false);
    setEditPartial("");
    setEditFull("");
  };

  const handleSave = async () => {
    if (onUpdate && currentDef && currentDef.fact_uid !== null) {
      await onUpdate(currentDef.fact_uid, editPartial, editFull);
      setIsEditing(false);
      setEditPartial("");
      setEditFull("");
    }
  };

  const handlePrevious = () => {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    }
  };

  const handleNext = () => {
    if (currentIndex < definitions.length - 1) {
      setCurrentIndex(currentIndex + 1);
    }
  };

  if (!currentDef) {
    return (
      <Box sx={panelStyles.section}>
        <Typography variant="body2" sx={{ opacity: 0.6, fontStyle: "italic" }}>
          No definitions available
        </Typography>
      </Box>
    );
  }

  const paginationText = `${currentIndex + 1} / ${definitions.length}`;

  return (
    <Box sx={panelStyles.section}>
      {/* Header with pagination and actions */}
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 1,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography
            variant="subtitle2"
            sx={{ fontSize: "0.9rem", fontWeight: 600 }}
          >
            Definition {paginationText}
          </Typography>
          {currentDef.fact_uid !== null && (
            <UIDChip uid={currentDef.fact_uid} label="Fact" />
          )}
        </Box>

        <Stack direction="row" spacing={0.5} alignItems="center">
          {/* Edit/Save/Cancel buttons */}
          {editable && !isEditing && (
            <IconButton
              size="small"
              onClick={handleEdit}
              sx={{ color: "white" }}
            >
              <EditIcon fontSize="small" />
            </IconButton>
          )}

          {isEditing && (
            <>
              <IconButton
                size="small"
                onClick={handleSave}
                sx={{ color: "#4CAF50" }}
              >
                <CheckIcon fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                onClick={handleCancel}
                sx={{ color: "#F44336" }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </>
          )}

          {/* Pagination buttons */}
          {definitions.length > 1 && (
            <>
              <Divider
                orientation="vertical"
                flexItem
                sx={{ margin: "0 4px" }}
              />
              <IconButton
                size="small"
                onClick={handlePrevious}
                disabled={currentIndex === 0}
                sx={{ color: "white" }}
              >
                <ArrowLeftIcon fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                onClick={handleNext}
                disabled={currentIndex === definitions.length - 1}
                sx={{ color: "white" }}
              >
                <ArrowRightIcon fontSize="small" />
              </IconButton>
            </>
          )}
        </Stack>
      </Box>

      {/* Content */}
      {isEditing ? (
        <Stack spacing={2}>
          <Box>
            <Typography
              variant="body2"
              sx={{ fontSize: "0.75rem", marginBottom: 0.5 }}
            >
              Partial Definition:
            </Typography>
            <TextField
              multiline
              rows={3}
              fullWidth
              value={editPartial}
              onChange={(e) => setEditPartial(e.target.value)}
              variant="outlined"
              size="small"
              sx={{
                "& .MuiOutlinedInput-root": {
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  color: "white",
                  fontSize: "0.75rem",
                },
                "& .MuiOutlinedInput-notchedOutline": {
                  borderColor: "rgba(255, 255, 255, 0.23)",
                },
              }}
            />
          </Box>

          <Box>
            <Typography
              variant="body2"
              sx={{ fontSize: "0.75rem", marginBottom: 0.5 }}
            >
              Full Definition:
            </Typography>
            <TextField
              multiline
              rows={4}
              fullWidth
              value={editFull}
              onChange={(e) => setEditFull(e.target.value)}
              variant="outlined"
              size="small"
              sx={{
                "& .MuiOutlinedInput-root": {
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  color: "white",
                  fontSize: "0.75rem",
                },
                "& .MuiOutlinedInput-notchedOutline": {
                  borderColor: "rgba(255, 255, 255, 0.23)",
                },
              }}
            />
          </Box>
        </Stack>
      ) : (
        <Box>
          <Typography
            variant="body2"
            sx={{
              fontSize: "0.75rem",
              lineHeight: 1.4,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {currentDef.full_definition || currentDef.partial_definition}
          </Typography>

          {/* Show partial definition if different from full */}
          {currentDef.partial_definition &&
            currentDef.full_definition &&
            currentDef.partial_definition !== currentDef.full_definition && (
              <Box sx={{ marginTop: 1, opacity: 0.8 }}>
                <Typography
                  variant="body2"
                  sx={{ fontSize: "0.65rem", fontWeight: 500 }}
                >
                  Partial:
                </Typography>
                <Typography
                  variant="body2"
                  sx={{
                    fontSize: "0.65rem",
                    fontStyle: "italic",
                    marginLeft: 1,
                  }}
                >
                  {currentDef.partial_definition}
                </Typography>
              </Box>
            )}
        </Box>
      )}
    </Box>
  );
};
