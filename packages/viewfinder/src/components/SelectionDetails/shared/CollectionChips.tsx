import React, { useState } from "react";
import {
  Box,
  Chip,
  IconButton,
  Menu,
  MenuItem,
  Typography,
  Tooltip,
  CircularProgress,
} from "@mui/material";
import {
  Add as AddIcon,
  Close as RemoveIcon,
  Folder as CollectionIcon,
} from "@mui/icons-material";
import { CollectionChipsProps } from "./types";
import { useAllCollections } from "../hooks/useCollections";
import type { Uid } from "@relica/types";

/**
 * CollectionChips displays and manages collection assignments for entities.
 *
 * Features:
 * - Visual collection chips with names
 * - Add/remove collection functionality
 * - Collection selection dropdown
 * - Consistent styling with entity badges
 * - Hover states and interaction feedback
 */
export const CollectionChips: React.FC<CollectionChipsProps> = ({
  collections,
  editable = false,
  onAdd,
  onRemove,
}) => {
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);

  // Fetch all available collections
  const { data: availableCollections = [], isLoading: collectionsLoading } =
    useAllCollections();

  const handleAddClick = (event: React.MouseEvent<HTMLElement>) => {
    if (editable && onAdd) {
      setAnchorEl(event.currentTarget);
    }
  };

  const handleCollectionSelect = (collectionUid: Uid) => {
    if (onAdd) {
      onAdd(collectionUid);
    }
    setAnchorEl(null);
  };

  const handleRemove = (collectionUid: Uid) => {
    if (editable && onRemove) {
      onRemove(collectionUid);
    }
  };

  const handleMenuClose = () => {
    setAnchorEl(null);
  };

  // Filter out collections that are already assigned
  const assignedUids = collections.map((c) => c.uid);
  const availableForAdd = availableCollections.filter(
    (c) => !assignedUids.includes(c.uid),
  );

  return (
    <Box>
      <Typography
        variant="body2"
        sx={{
          fontSize: "0.75rem",
          fontWeight: 500,
          marginBottom: 0.5,
          color: "rgba(255, 255, 255, 0.8)",
        }}
      >
        Collections:
      </Typography>

      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          gap: 0.5,
          alignItems: "center",
        }}
      >
        {/* Collection chips */}
        {collections.map((collection) => (
          <Chip
            key={collection.uid}
            icon={<CollectionIcon sx={{ fontSize: "0.75rem" }} />}
            label={collection.name}
            size="small"
            onDelete={editable ? () => handleRemove(collection.uid) : undefined}
            deleteIcon={
              editable ? (
                <Tooltip title={`Remove from ${collection.name}`}>
                  <RemoveIcon sx={{ fontSize: "0.75rem" }} />
                </Tooltip>
              ) : undefined
            }
            sx={{
              backgroundColor: "rgba(76, 175, 80, 0.2)", // Green tint
              color: "#A5D6A7", // Light green
              border: "1px solid rgba(76, 175, 80, 0.4)",
              "& .MuiChip-deleteIcon": {
                color: "#A5D6A7",
                "&:hover": {
                  color: "#FFCDD2", // Light red on hover
                },
              },
              "&:hover": {
                backgroundColor: "rgba(76, 175, 80, 0.3)",
              },
            }}
          />
        ))}

        {/* Add collection button */}
        {editable && onAdd && (
          <>
            <Tooltip
              title={
                collectionsLoading
                  ? "Loading collections..."
                  : availableForAdd.length > 0
                    ? "Add to collection"
                    : "No collections available"
              }
            >
              <span>
                <IconButton
                  size="small"
                  onClick={handleAddClick}
                  disabled={collectionsLoading || availableForAdd.length === 0}
                  sx={{
                    backgroundColor: "rgba(255, 255, 255, 0.1)",
                    color: "white",
                    padding: "2px",
                    "&:hover": {
                      backgroundColor: "rgba(255, 255, 255, 0.2)",
                    },
                    "&:disabled": {
                      color: "rgba(255, 255, 255, 0.3)",
                    },
                  }}
                >
                  {collectionsLoading ? (
                    <CircularProgress
                      size="0.75rem"
                      sx={{ color: "inherit" }}
                    />
                  ) : (
                    <AddIcon sx={{ fontSize: "0.75rem" }} />
                  )}
                </IconButton>
              </span>
            </Tooltip>

            {/* Collection selection menu */}
            <Menu
              anchorEl={anchorEl}
              open={Boolean(anchorEl)}
              onClose={handleMenuClose}
              PaperProps={{
                sx: {
                  backgroundColor: "#424242",
                  color: "white",
                  border: "1px solid rgba(255, 255, 255, 0.23)",
                },
              }}
            >
              <MenuItem disabled sx={{ fontSize: "0.75rem", opacity: 0.7 }}>
                Add to collection:
              </MenuItem>
              {collectionsLoading ? (
                <MenuItem disabled sx={{ fontSize: "0.75rem", opacity: 0.7 }}>
                  <CircularProgress size="0.75rem" sx={{ marginRight: 1 }} />
                  Loading collections...
                </MenuItem>
              ) : availableForAdd.length === 0 ? (
                <MenuItem disabled sx={{ fontSize: "0.75rem", opacity: 0.7 }}>
                  No collections available
                </MenuItem>
              ) : (
                availableForAdd.map((collection) => (
                  <MenuItem
                    key={collection.uid}
                    onClick={() => handleCollectionSelect(collection.uid)}
                    sx={{
                      fontSize: "0.75rem",
                      "&:hover": {
                        backgroundColor: "rgba(76, 175, 80, 0.2)",
                      },
                    }}
                  >
                    <CollectionIcon
                      sx={{ fontSize: "0.75rem", marginRight: 1 }}
                    />
                    {collection.name}
                  </MenuItem>
                ))
              )}
            </Menu>
          </>
        )}

        {/* Empty state */}
        {collections.length === 0 && (
          <Typography
            variant="body2"
            sx={{
              fontSize: "0.6rem",
              fontStyle: "italic",
              opacity: 0.6,
              color: "rgba(255, 255, 255, 0.5)",
            }}
          >
            No collections assigned
          </Typography>
        )}
      </Box>
    </Box>
  );
};
