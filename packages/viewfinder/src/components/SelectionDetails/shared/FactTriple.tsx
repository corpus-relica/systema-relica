import React from "react";
import { Box, Typography } from "@mui/material";
import { ArrowForward as ArrowIcon } from "@mui/icons-material";
import { FactTripleProps } from "./types";
import { componentStyles } from "./styles";
import { EntityBadge } from "./EntityBadge";
import { UIDChip } from "./UIDChip";

/**
 * FactTriple displays facts in consistent LH→REL→RH format.
 *
 * Features:
 * - Visual left-hand → relation → right-hand layout
 * - Entity badges for consistent entity display
 * - Clickable entities (optional)
 * - Fact UID display for debugging
 * - Hover states and interaction feedback
 */
// Human-readable role caption; null when the role slot is empty (#949).
const formatRole = (
  role?: { uid?: number | null; name?: string | null } | null,
): string | null => {
  if (!role) return null;
  const { uid, name } = role;
  if (name && uid != null) return `role: ${name} (${uid})`;
  if (name) return `role: ${name}`;
  if (uid != null) return `role: ${uid}`;
  return null;
};

export const FactTriple: React.FC<FactTripleProps> = ({
  leftEntity,
  relation,
  rightEntity,
  leftRole,
  rightRole,
  factUid,
  onEntityClick,
}) => {
  const handleEntityClick = (uid: number) => {
    if (onEntityClick) {
      onEntityClick(uid);
    }
  };

  const EntityComponent: React.FC<{
    entity: { uid: number; name: string };
    role?: { uid?: number | null; name?: string | null } | null;
    isClickable: boolean;
  }> = ({ entity, role, isClickable }) => {
    const roleCaption = formatRole(role);
    return (
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
        }}
      >
        <Box
          onClick={
            isClickable ? () => handleEntityClick(entity.uid) : undefined
          }
          sx={{
            cursor: isClickable ? "pointer" : "default",
            "&:hover": isClickable
              ? {
                  "& .entity-badge": {
                    transform: "scale(1.02)",
                    transition: "transform 0.1s ease-in-out",
                  },
                }
              : {},
          }}
        >
          <EntityBadge
            entity={{
              uid: entity.uid,
              name: entity.name,
              nature: "individual", // Default - would be enhanced with real data
              category: "anything", // Default - would be enhanced with real data
            }}
            size="small"
            showIcon={false}
            sx={{ className: "entity-badge" }}
          />
        </Box>
        {roleCaption && (
          <Typography
            variant="caption"
            sx={{ opacity: 0.7, fontSize: "0.65rem", mt: 0.25 }}
          >
            {roleCaption}
          </Typography>
        )}
      </Box>
    );
  };

  const RelationComponent: React.FC<{
    relation: { uid: number; name: string };
    isClickable: boolean;
  }> = ({ relation, isClickable }) => (
    <Box
      onClick={isClickable ? () => handleEntityClick(relation.uid) : undefined}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 0.5,
        cursor: isClickable ? "pointer" : "default",
        padding: "2px 6px",
        borderRadius: "4px",
        backgroundColor: "rgba(156, 39, 176, 0.1)", // Purple tint for relations
        border: "1px solid rgba(156, 39, 176, 0.3)",
        "&:hover": isClickable
          ? {
              backgroundColor: "rgba(156, 39, 176, 0.2)",
            }
          : {},
      }}
    >
      <Typography
        variant="body2"
        sx={{
          fontSize: "0.75rem",
          fontWeight: 500,
          color: "#CE93D8", // Light purple
        }}
      >
        {relation.name}
      </Typography>
    </Box>
  );

  return (
    <Box sx={componentStyles.factTriple}>
      {/* Fact UID (if provided) */}
      {factUid && (
        <Box sx={{ alignSelf: "flex-start", marginBottom: 0.5 }}>
          <UIDChip uid={factUid} label="Fact" />
        </Box>
      )}

      {/* Triple display */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          width: "100%",
          flexWrap: "wrap",
        }}
      >
        {/* Left-hand entity */}
        <EntityComponent
          entity={leftEntity}
          role={leftRole}
          isClickable={!!onEntityClick}
        />

        {/* Arrow */}
        <ArrowIcon
          sx={{
            color: "rgba(255, 255, 255, 0.6)",
            fontSize: "1rem",
          }}
        />

        {/* Relation */}
        <RelationComponent relation={relation} isClickable={!!onEntityClick} />

        {/* Arrow */}
        <ArrowIcon
          sx={{
            color: "rgba(255, 255, 255, 0.6)",
            fontSize: "1rem",
          }}
        />

        {/* Right-hand entity */}
        <EntityComponent
          entity={rightEntity}
          role={rightRole}
          isClickable={!!onEntityClick}
        />
      </Box>

      {/* Additional fact metadata could go here */}
      {(leftEntity.uid || relation.uid || rightEntity.uid) && (
        <Box
          sx={{
            display: "flex",
            gap: 0.5,
            marginTop: 0.5,
            opacity: 0.7,
            fontSize: "0.6rem",
          }}
        >
          <Typography variant="caption" sx={{ fontFamily: "monospace" }}>
            ({leftEntity.uid} → {relation.uid} → {rightEntity.uid})
          </Typography>
        </Box>
      )}
    </Box>
  );
};
