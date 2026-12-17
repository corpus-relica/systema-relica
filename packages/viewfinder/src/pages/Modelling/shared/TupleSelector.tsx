import React from "react";
import {
  Box,
  Typography,
  IconButton,
  Button,
  Stack,
  Chip,
  Divider,
} from "@mui/material";
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  Search as SearchIcon,
  Link as LinkIcon,
  AddCircle as AddCircleIcon,
} from "@mui/icons-material";
import type { Uid } from "@relica/types";

/**
 * TupleSelector Component
 *
 * Handles nested array structure for involvements as defined in schemas.ts:
 * - Array<Array<[entity, relation]>> for grouped involvements
 *
 * Example structure:
 * [
 *   [[entity1, relation1], [entity2, relation2]], // Group 1
 *   [[entity3, relation3]]                        // Group 2
 * ]
 */

interface TuplePair {
  entity: { uid: Uid | null; name: string };
  relation: { uid: Uid | null; name: string };
}

interface TupleGroup {
  pairs: TuplePair[];
}

interface TupleSelectorProps {
  groups: TupleGroup[];
  onUpdate: (groups: TupleGroup[]) => void;
  onEntitySearch: (groupIndex: number, pairIndex: number) => void;
  onRelationSearch: (groupIndex: number, pairIndex: number) => void;
  entityLabel?: string;
  relationLabel?: string;
  groupLabel?: string;
  compact?: boolean;
  title?: string;
  description?: string;
}

export const TupleSelector: React.FC<TupleSelectorProps> = ({
  groups = [],
  onUpdate,
  onEntitySearch,
  onRelationSearch,
  entityLabel = "Entity",
  relationLabel = "Relation",
  groupLabel = "Involvement Group",
  compact = false,
  title,
  description,
}) => {
  const addGroup = () => {
    const newGroups = [
      ...groups,
      {
        pairs: [
          {
            entity: { uid: null, name: "" },
            relation: { uid: null, name: "" },
          },
        ],
      },
    ];
    onUpdate(newGroups);
  };

  const removeGroup = (groupIndex: number) => {
    const newGroups = groups.filter((_, i) => i !== groupIndex);
    onUpdate(newGroups);
  };

  const addPair = (groupIndex: number) => {
    const newGroups = [...groups];
    newGroups[groupIndex].pairs.push({
      entity: { uid: null, name: "" },
      relation: { uid: null, name: "" },
    });
    onUpdate(newGroups);
  };

  const removePair = (groupIndex: number, pairIndex: number) => {
    const newGroups = [...groups];
    newGroups[groupIndex].pairs = newGroups[groupIndex].pairs.filter(
      (_, i) => i !== pairIndex,
    );
    if (newGroups[groupIndex].pairs.length === 0) {
      // Remove empty group
      newGroups.splice(groupIndex, 1);
    }
    onUpdate(newGroups);
  };

  if (compact) {
    // Compact mode for better space utilization
    return (
      <Box>
        {title && (
          <Typography variant="subtitle2" fontWeight="medium" sx={{ mb: 1 }}>
            {title}
          </Typography>
        )}
        {description && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: "block", mb: 1 }}
          >
            {description}
          </Typography>
        )}

        <Stack spacing={1}>
          {groups.map((group, groupIndex) => (
            <Box
              key={groupIndex}
              sx={{
                p: 1,
                borderRadius: 1,
                bgcolor: "background.paper",
                border: "1px solid",
                borderColor: "divider",
              }}
            >
              <Box
                sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}
              >
                <Typography variant="caption" color="text.secondary">
                  {groupLabel} {groupIndex + 1}
                </Typography>
                <IconButton
                  size="small"
                  onClick={() => removeGroup(groupIndex)}
                  sx={{ ml: "auto", p: 0.25 }}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Box>

              <Stack spacing={0.5}>
                {group.pairs.map((pair, pairIndex) => (
                  <Box
                    key={pairIndex}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 0.5,
                      p: 0.5,
                      borderRadius: 0.5,
                      bgcolor: "action.hover",
                    }}
                  >
                    {/* Entity */}
                    <Box
                      sx={{
                        flex: 1,
                        display: "flex",
                        alignItems: "center",
                        gap: 0.5,
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{
                          minWidth: 40,
                          fontFamily: "monospace",
                          color: "text.secondary",
                        }}
                      >
                        {pair.entity.uid || "---"}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{
                          flex: 1,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {pair.entity.name || entityLabel}
                      </Typography>
                      <IconButton
                        size="small"
                        onClick={() => onEntitySearch(groupIndex, pairIndex)}
                        sx={{ p: 0.25 }}
                      >
                        <SearchIcon sx={{ fontSize: 14 }} />
                      </IconButton>
                    </Box>

                    <LinkIcon sx={{ fontSize: 14, color: "text.secondary" }} />

                    {/* Relation */}
                    <Box
                      sx={{
                        flex: 1,
                        display: "flex",
                        alignItems: "center",
                        gap: 0.5,
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{
                          minWidth: 40,
                          fontFamily: "monospace",
                          color: "text.secondary",
                        }}
                      >
                        {pair.relation.uid || "---"}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{
                          flex: 1,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {pair.relation.name || relationLabel}
                      </Typography>
                      <IconButton
                        size="small"
                        onClick={() => onRelationSearch(groupIndex, pairIndex)}
                        sx={{ p: 0.25 }}
                      >
                        <SearchIcon sx={{ fontSize: 14 }} />
                      </IconButton>
                    </Box>

                    <IconButton
                      size="small"
                      onClick={() => removePair(groupIndex, pairIndex)}
                      sx={{ p: 0.25 }}
                    >
                      <DeleteIcon sx={{ fontSize: 14 }} />
                    </IconButton>
                  </Box>
                ))}

                <Button
                  size="small"
                  startIcon={<AddIcon />}
                  onClick={() => addPair(groupIndex)}
                  variant="text"
                  sx={{ justifyContent: "flex-start", fontSize: "0.75rem" }}
                >
                  Add Pair
                </Button>
              </Stack>
            </Box>
          ))}

          <Button
            size="small"
            startIcon={<AddCircleIcon />}
            onClick={addGroup}
            variant="outlined"
            sx={{ justifyContent: "flex-start" }}
          >
            Add {groupLabel}
          </Button>
        </Stack>
      </Box>
    );
  }

  // Full-size mode
  return (
    <Box>
      {title && (
        <Typography variant="h6" gutterBottom>
          {title}
        </Typography>
      )}
      {description && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {description}
        </Typography>
      )}

      <Stack spacing={2}>
        {groups.map((group, groupIndex) => (
          <Box
            key={groupIndex}
            sx={{
              p: 2,
              borderRadius: 1,
              border: "1px solid",
              borderColor: "divider",
              bgcolor: "background.paper",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", mb: 2 }}>
              <Typography variant="subtitle1">
                {groupLabel} {groupIndex + 1}
              </Typography>
              <IconButton
                size="small"
                onClick={() => removeGroup(groupIndex)}
                sx={{ ml: "auto" }}
              >
                <DeleteIcon />
              </IconButton>
            </Box>

            <Stack spacing={1} divider={<Divider flexItem />}>
              {group.pairs.map((pair, pairIndex) => (
                <Box
                  key={pairIndex}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 2,
                    p: 1,
                  }}
                >
                  {/* Entity Section */}
                  <Box sx={{ flex: 1 }}>
                    <Typography variant="caption" color="text.secondary">
                      {entityLabel}
                    </Typography>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                      <Chip
                        label={pair.entity.uid || "No UID"}
                        size="small"
                        variant="outlined"
                      />
                      <Typography variant="body2">
                        {pair.entity.name || `Select ${entityLabel}`}
                      </Typography>
                      <IconButton
                        size="small"
                        onClick={() => onEntitySearch(groupIndex, pairIndex)}
                      >
                        <SearchIcon />
                      </IconButton>
                    </Box>
                  </Box>

                  <LinkIcon color="action" />

                  {/* Relation Section */}
                  <Box sx={{ flex: 1 }}>
                    <Typography variant="caption" color="text.secondary">
                      {relationLabel}
                    </Typography>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                      <Chip
                        label={pair.relation.uid || "No UID"}
                        size="small"
                        variant="outlined"
                      />
                      <Typography variant="body2">
                        {pair.relation.name || `Select ${relationLabel}`}
                      </Typography>
                      <IconButton
                        size="small"
                        onClick={() => onRelationSearch(groupIndex, pairIndex)}
                      >
                        <SearchIcon />
                      </IconButton>
                    </Box>
                  </Box>

                  <IconButton
                    onClick={() => removePair(groupIndex, pairIndex)}
                    color="error"
                  >
                    <DeleteIcon />
                  </IconButton>
                </Box>
              ))}

              <Button
                startIcon={<AddIcon />}
                onClick={() => addPair(groupIndex)}
                variant="text"
              >
                Add Pair to Group
              </Button>
            </Stack>
          </Box>
        ))}

        <Button
          startIcon={<AddCircleIcon />}
          onClick={addGroup}
          variant="outlined"
        >
          Add New {groupLabel}
        </Button>
      </Stack>
    </Box>
  );
};

export default TupleSelector;
