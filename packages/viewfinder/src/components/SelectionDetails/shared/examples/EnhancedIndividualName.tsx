import React, { useState, useEffect } from "react";
import { Box, TextField, IconButton, Stack, Typography } from "@mui/material";
import {
  Check as CheckIcon,
  Edit as EditIcon,
  Close as CloseIcon,
} from "@mui/icons-material";
import { updateModelName } from "../../../../CCClient";
import { UIDChip, ValidationIndicator } from "../index";
import { panelStyles } from "../styles";
import type { Uid } from "@relica/types";

interface EnhancedIndividualNameProps {
  uid: Uid;
  name: string;
  editable?: boolean;
}

/**
 * Enhanced version of IndividualName demonstrating shared component integration.
 *
 * Improvements over original:
 * - Uses shared UIDChip for consistent UID display
 * - ValidationIndicator for loading/success/error states
 * - Consistent styling with panelStyles
 * - Better TypeScript typing
 * - Improved accessibility
 */
const EnhancedIndividualName: React.FC<EnhancedIndividualNameProps> = ({
  uid,
  name,
  editable = true,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [newName, setNewName] = useState(name);
  const [displayName, setDisplayName] = useState(name);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNewName(name);
    setDisplayName(name);
  }, [name]);

  const handleEdit = () => {
    setIsEditing(true);
    setError(null);
  };

  const handleCancel = () => {
    setIsEditing(false);
    setNewName(displayName);
    setError(null);
  };

  const handleSave = async () => {
    if (!newName.trim()) {
      setError("Name cannot be empty");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await updateModelName(uid, newName);
      setDisplayName(result.lh_object_name);
      setIsEditing(false);
    } catch (err) {
      setError("Failed to update name");
      console.error("Name update error:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const renderEditMode = () => (
    <Stack spacing={1}>
      <TextField
        value={newName}
        onChange={(e) => setNewName(e.target.value)}
        label="Entity Name"
        variant="outlined"
        size="small"
        fullWidth
        error={!!error}
        helperText={error}
        disabled={isLoading}
        sx={{
          "& .MuiOutlinedInput-root": {
            backgroundColor: "rgba(255, 255, 255, 0.05)",
            color: "white",
          },
          "& .MuiOutlinedInput-notchedOutline": {
            borderColor: "rgba(255, 255, 255, 0.23)",
          },
          "& .MuiFormLabel-root": {
            color: "rgba(255, 255, 255, 0.7)",
          },
          "& .MuiFormHelperText-root": {
            color: "#F44336",
          },
        }}
      />

      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <IconButton
          onClick={handleSave}
          disabled={isLoading}
          sx={{ color: "#4CAF50" }}
        >
          <CheckIcon />
        </IconButton>
        <IconButton
          onClick={handleCancel}
          disabled={isLoading}
          sx={{ color: "#F44336" }}
        >
          <CloseIcon />
        </IconButton>
      </Stack>
    </Stack>
  );

  const renderDisplayMode = () => (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
      <Box sx={{ flex: 1 }}>
        <Typography
          variant="body2"
          sx={{ fontSize: "0.75rem", marginBottom: 0.5 }}
        >
          Name:
        </Typography>
        <Typography
          variant="body1"
          sx={{
            fontSize: "0.875rem",
            fontWeight: 500,
            color: "white",
          }}
        >
          {displayName}
        </Typography>
      </Box>

      {editable && (
        <IconButton
          onClick={handleEdit}
          size="small"
          sx={{ color: "rgba(255, 255, 255, 0.7)" }}
        >
          <EditIcon fontSize="small" />
        </IconButton>
      )}
    </Box>
  );

  return (
    <Box sx={panelStyles.section}>
      {/* Header with UID and status */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 1,
        }}
      >
        <UIDChip uid={uid} label="Entity" copyable={true} />

        {isLoading && (
          <ValidationIndicator
            status="loading"
            message="Updating..."
            tooltip="Saving name changes"
          />
        )}

        {error && <ValidationIndicator status="error" tooltip={error} />}
      </Box>

      {/* Name content */}
      {isEditing ? renderEditMode() : renderDisplayMode()}
    </Box>
  );
};

export default EnhancedIndividualName;
