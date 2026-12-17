import React from "react";
import {
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Box,
  Typography,
  CircularProgress,
} from "@mui/material";
import { Folder as CollectionIcon } from "@mui/icons-material";
import { Collection, useAllCollections } from "../hooks/useCollections";
import { isUid, type Uid } from "@relica/types";

interface CollectionDropdownProps {
  selectedCollectionUid?: Uid | null;
  onChange: (collectionUid: Uid | null) => void;
  disabled?: boolean;
  label?: string;
  /** The collections to offer; every collection the caller sees if absent. */
  collections?: Collection[];
  /** Offer "no collection" (null); FactPanel offers it to admins (#1051). */
  allowNone?: boolean;
  noneLabel?: string;
}

/**
 * CollectionDropdown provides a simple dropdown for single collection selection.
 * Immediately calls onChange when selection changes (no confirmation needed).
 */
export const CollectionDropdown: React.FC<CollectionDropdownProps> = ({
  selectedCollectionUid,
  onChange,
  disabled = false,
  label = "Collection",
  collections,
  allowNone = true,
  noneLabel = "No collection",
}) => {
  const { data: fetchedCollections = [], isLoading } = useAllCollections();
  const allCollections = collections ?? fetchedCollections;

  const handleChange = (event: any) => {
    const value = event.target.value;
    // Handle empty value as null (no collection)
    const collectionUid: Uid | null = isUid(value) ? value : null;
    onChange(collectionUid);
  };

  return (
    <Box>
      <FormControl
        fullWidth
        size="small"
        disabled={disabled || isLoading}
        sx={{
          "& .MuiInputLabel-root": {
            color: "rgba(255, 255, 255, 0.7)",
            fontSize: "0.875rem",
          },
          "& .MuiInputLabel-root.Mui-focused": {
            color: "rgba(255, 255, 255, 0.9)",
          },
          "& .MuiOutlinedInput-root": {
            color: "white",
            fontSize: "0.875rem",
            "& fieldset": {
              borderColor: "rgba(255, 255, 255, 0.23)",
            },
            "&:hover fieldset": {
              borderColor: "rgba(255, 255, 255, 0.4)",
            },
            "&.Mui-focused fieldset": {
              borderColor: "rgba(76, 175, 80, 0.8)",
            },
          },
          "& .MuiSelect-icon": {
            color: "rgba(255, 255, 255, 0.7)",
          },
        }}
      >
        <InputLabel id="collection-select-label">{label}</InputLabel>
        <Select
          labelId="collection-select-label"
          value={selectedCollectionUid || ""}
          label={label}
          onChange={handleChange}
          MenuProps={{
            PaperProps: {
              sx: {
                backgroundColor: "#424242",
                color: "white",
                border: "1px solid rgba(255, 255, 255, 0.23)",
                maxHeight: 200,
              },
            },
          }}
        >
          {/* None/Empty option */}
          {allowNone && (
            <MenuItem value="" sx={{ fontSize: "0.875rem" }}>
              <Box sx={{ display: "flex", alignItems: "center" }}>
                <Typography
                  variant="body2"
                  sx={{ fontStyle: "italic", opacity: 0.7 }}
                >
                  {noneLabel}
                </Typography>
              </Box>
            </MenuItem>
          )}

          {/* Loading state */}
          {isLoading && (
            <MenuItem disabled sx={{ fontSize: "0.875rem" }}>
              <CircularProgress size="1rem" sx={{ marginRight: 1 }} />
              Loading collections...
            </MenuItem>
          )}

          {/* Collection options */}
          {!isLoading &&
            allCollections.map((collection) => (
              <MenuItem
                key={collection.uid}
                value={collection.uid}
                sx={{
                  fontSize: "0.875rem",
                  "&:hover": {
                    backgroundColor: "rgba(76, 175, 80, 0.2)",
                  },
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center" }}>
                  <CollectionIcon
                    sx={{ fontSize: "1rem", marginRight: 1, opacity: 0.7 }}
                  />
                  {collection.name}
                </Box>
              </MenuItem>
            ))}

          {/* Empty state */}
          {!isLoading && allCollections.length === 0 && (
            <MenuItem disabled sx={{ fontSize: "0.875rem" }}>
              <Typography
                variant="body2"
                sx={{ fontStyle: "italic", opacity: 0.7 }}
              >
                No collections available
              </Typography>
            </MenuItem>
          )}
        </Select>
      </FormControl>
    </Box>
  );
};
