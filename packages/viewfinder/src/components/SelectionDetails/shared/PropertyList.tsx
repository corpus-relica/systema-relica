import { isUid } from "@relica/types";
import React, { useState } from "react";
import {
  Box,
  Typography,
  TextField,
  IconButton,
  List,
  ListItem,
  Chip,
} from "@mui/material";
import {
  Edit as EditIcon,
  Check as CheckIcon,
  Close as CloseIcon,
} from "@mui/icons-material";
import { PropertyListProps } from "./types";
import { componentStyles, panelStyles } from "./styles";
import { UIDChip } from "./UIDChip";

/**
 * PropertyList displays key-value properties in a consistent format.
 *
 * Features:
 * - Flexible property types (text, number, uid, list)
 * - Inline editing for editable properties
 * - Alternating row styling for readability
 * - Special handling for UIDs and lists
 * - Consistent spacing and typography
 */
export const PropertyList: React.FC<PropertyListProps> = ({
  properties,
  onPropertyUpdate,
}) => {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState<string>("");

  const handleEdit = (key: string, currentValue: string | number) => {
    setEditingKey(key);
    setEditValue(currentValue.toString());
  };

  const handleSave = async (key: string) => {
    if (onPropertyUpdate) {
      const property = properties.find((p) => p.key === key);
      let processedValue: any = editValue;

      // Convert value based on property type
      if (property?.type === "number") {
        processedValue = parseFloat(editValue) || 0;
      }

      await onPropertyUpdate(key, processedValue);
    }
    setEditingKey(null);
    setEditValue("");
  };

  const handleCancel = () => {
    setEditingKey(null);
    setEditValue("");
  };

  const renderValue = (property: PropertyListProps["properties"][0]) => {
    const { key, value, type } = property;
    const isEditing = editingKey === key;

    if (isEditing) {
      return (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flex: 1 }}>
          <TextField
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            size="small"
            fullWidth
            type={type === "number" ? "number" : "text"}
            sx={{
              "& .MuiOutlinedInput-root": {
                backgroundColor: "rgba(255, 255, 255, 0.05)",
                color: "white",
                fontSize: "0.75rem",
                height: "28px",
              },
              "& .MuiOutlinedInput-notchedOutline": {
                borderColor: "rgba(255, 255, 255, 0.23)",
              },
            }}
          />
          <IconButton
            size="small"
            onClick={() => handleSave(key)}
            sx={{ color: "#4CAF50", padding: "2px" }}
          >
            <CheckIcon fontSize="small" />
          </IconButton>
          <IconButton
            size="small"
            onClick={handleCancel}
            sx={{ color: "#F44336", padding: "2px" }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
      );
    }

    // Handle different value types
    if (type === "uid" && isUid(value)) {
      return <UIDChip uid={value} />;
    }

    if (type === "list" && Array.isArray(value)) {
      return (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
          {value.map((item, index) => (
            <Chip
              key={index}
              label={item}
              size="small"
              sx={{
                backgroundColor: "rgba(255, 255, 255, 0.1)",
                color: "white",
                fontSize: "0.65rem",
                height: "20px",
              }}
            />
          ))}
        </Box>
      );
    }

    if (React.isValidElement(value)) {
      return value;
    }

    return (
      <Typography
        variant="body2"
        sx={{
          fontSize: "0.75rem",
          color: "white",
          wordBreak: "break-word",
          flex: 1,
        }}
      >
        {value?.toString() || "—"}
      </Typography>
    );
  };

  if (properties.length === 0) {
    return (
      <Box sx={panelStyles.section}>
        <Typography variant="body2" sx={{ opacity: 0.6, fontStyle: "italic" }}>
          No properties available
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
        Properties
      </Typography>

      <List disablePadding>
        {properties.map((property, index) => {
          const { key, editable = false } = property;
          const isEditing = editingKey === key;

          return (
            <ListItem
              key={key}
              disablePadding
              sx={{
                ...componentStyles.propertyRow,
                minHeight: "32px",
                flexDirection: "row",
                alignItems: "center",
                gap: 1,
              }}
            >
              {/* Property key */}
              <Typography
                variant="body2"
                sx={{
                  fontSize: "0.75rem",
                  fontWeight: 500,
                  color: "rgba(255, 255, 255, 0.8)",
                  minWidth: "80px",
                  flexShrink: 0,
                }}
              >
                {key}:
              </Typography>

              {/* Property value */}
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  flex: 1,
                  gap: 0.5,
                }}
              >
                {renderValue(property)}

                {/* Edit button */}
                {editable && !isEditing && onPropertyUpdate && (
                  <IconButton
                    size="small"
                    onClick={() =>
                      handleEdit(key, property.value as string | number)
                    }
                    sx={{
                      color: "rgba(255, 255, 255, 0.6)",
                      padding: "2px",
                      "&:hover": {
                        color: "white",
                        backgroundColor: "rgba(255, 255, 255, 0.1)",
                      },
                    }}
                  >
                    <EditIcon sx={{ fontSize: "0.75rem" }} />
                  </IconButton>
                )}
              </Box>
            </ListItem>
          );
        })}
      </List>
    </Box>
  );
};
