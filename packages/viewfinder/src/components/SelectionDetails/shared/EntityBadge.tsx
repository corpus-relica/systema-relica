import React from "react";
import { Box, Typography } from "@mui/material";
import {
  AccountBox as PhysicalObjectIcon,
  Brush as AspectIcon,
  Person as RoleIcon,
  Hub as RelationIcon,
  Event as OccurrenceIcon,
  Settings as StateIcon,
  Article as InformationIcon,
  Help as AnythingIcon,
} from "@mui/icons-material";
import { EntityBadgeProps } from "./types";
import { entityColors, natureStyles, componentStyles } from "./styles";

// Icon mapping for entity categories
const categoryIcons = {
  "physical-object": PhysicalObjectIcon,
  aspect: AspectIcon,
  role: RoleIcon,
  relation: RelationIcon,
  occurrence: OccurrenceIcon,
  state: StateIcon,
  information: InformationIcon,
  anything: AnythingIcon,
} as const;

/**
 * EntityBadge displays entity information with type-colored styling and category icons.
 *
 * Features:
 * - Color-coded by entity category
 * - Typography styled by entity nature (kind, individual, qualification)
 * - Optional category icon
 * - Responsive sizing (small, medium, large)
 * - UID display for debugging
 */
export const EntityBadge: React.FC<EntityBadgeProps> = ({
  entity,
  size = "medium",
  showIcon = true,
}) => {
  const { uid, name, nature, category } = entity;

  // Get category color and icon
  const categoryColor =
    entityColors[category as keyof typeof entityColors] ||
    entityColors.anything;
  const IconComponent =
    categoryIcons[category as keyof typeof categoryIcons] || AnythingIcon;

  // Size mappings
  const sizeStyles = {
    small: {
      fontSize: "0.625rem",
      padding: "1px 4px",
      iconSize: "12px",
    },
    medium: {
      fontSize: "0.75rem",
      padding: "2px 8px",
      iconSize: "16px",
    },
    large: {
      fontSize: "0.875rem",
      padding: "4px 12px",
      iconSize: "20px",
    },
  };

  const currentSize = sizeStyles[size];

  return (
    // `entity-badge` is the hook FactTriple's hover rule styles (#1369).
    <Box
      className="entity-badge"
      data-testid="entity-badge"
      sx={{
        ...componentStyles.entityBadge,
        backgroundColor: categoryColor,
        color: "white",
        fontSize: currentSize.fontSize,
        padding: currentSize.padding,
      }}
    >
      {showIcon && (
        <IconComponent
          sx={{
            fontSize: currentSize.iconSize,
            opacity: 0.9,
          }}
        />
      )}

      <Typography
        variant="body2"
        sx={{
          ...natureStyles[nature],
          fontSize: "inherit",
          color: "inherit",
        }}
      >
        {name}
      </Typography>

      {/* Show UID in development or for debugging. As it is: a number's UID
          already starts with # (#34E-1), so no # is added. */}
      {process.env.NODE_ENV === "development" && (
        <Typography
          variant="body2"
          sx={{
            fontSize: "0.6em",
            opacity: 0.7,
            marginLeft: 0.5,
            fontFamily: "monospace",
          }}
        >
          {uid}
        </Typography>
      )}
    </Box>
  );
};
