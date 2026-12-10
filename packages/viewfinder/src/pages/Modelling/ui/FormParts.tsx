import React from "react";
import { Box, Typography, Chip, IconButton } from "@mui/material";
import { Search as SearchIcon } from "@mui/icons-material";
import { isUid, type Uid } from "@relica/types";

/**
 * Small pieces the kind forms share (#1110, #1114): a picked entity, a
 * titled section, a pick field and a row frame.
 */

/** The picked entity of a fact-search result (#1104). */
export const picked = (result: any): { uid: Uid; name: string } | null =>
  result && isUid(result.lh_object_uid) && result.lh_object_name
    ? {
        uid: result.lh_object_uid,
        name: result.lh_object_name as string,
      }
    : null;

/** A titled block of rows, with its count. */
export const Section = ({
  icon: Icon,
  title,
  description,
  count,
  children,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  count: number;
  children: React.ReactNode;
}) => (
  <Box
    sx={{
      p: 1.5,
      borderRadius: 1,
      bgcolor: "background.paper",
      border: "1px solid",
      borderColor: "divider",
    }}
  >
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
      <Icon fontSize="small" color="primary" />
      <Typography variant="subtitle2" fontWeight="medium">
        {title}
      </Typography>
      {count > 0 && (
        <Chip
          label={count}
          size="small"
          color="primary"
          variant="outlined"
          sx={{ ml: "auto", height: 20, fontSize: "0.75rem" }}
        />
      )}
    </Box>
    <Typography
      variant="caption"
      color="text.secondary"
      sx={{ display: "block", mb: 1 }}
    >
      {description}
    </Typography>
    {children}
  </Box>
);

/** A picked entity on one line, with its search button. */
export const PickField = ({
  uid,
  name,
  placeholder,
  onSearch,
  disabled = false,
}: {
  /** Null until something is picked. */
  uid: Uid | null;
  name: string;
  placeholder: string;
  onSearch: () => void;
  disabled?: boolean;
}) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: 1, flex: 1 }}>
    <Typography
      variant="caption"
      sx={{ minWidth: 50, color: "text.secondary", fontFamily: "monospace" }}
    >
      {uid || "---"}
    </Typography>
    <Typography
      variant="body2"
      color={name ? "text.primary" : "text.secondary"}
      sx={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}
    >
      {name || placeholder}
    </Typography>
    <IconButton
      size="small"
      onClick={onSearch}
      disabled={disabled}
      sx={{ p: 0.5 }}
    >
      <SearchIcon fontSize="small" />
    </IconButton>
  </Box>
);

/** The frame around one row of a list. */
export const rowSx = {
  p: 1,
  borderRadius: 1,
  border: "1px solid",
  borderColor: "divider",
};
