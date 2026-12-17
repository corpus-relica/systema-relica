import { SxProps, Theme } from "@mui/material/styles";
import {
  ENTITY_COLORS,
  SURFACE_PANEL,
  SURFACE_RAISED,
  BORDER_DEFAULT,
  BORDER_STRONG,
  HOVER_HIGHLIGHT,
  HOVER_HIGHLIGHT_STRONG,
  FONT_MONO,
} from "../../../tokens";

export const panelStyles = {
  container: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    height: "100%",
    backgroundColor: SURFACE_PANEL,
    color: "white",
  } as SxProps<Theme>,

  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 2,
    borderBottom: `1px solid ${BORDER_DEFAULT}`,
  } as SxProps<Theme>,

  content: {
    flex: 1,
    overflow: "auto",
    padding: 1,
  } as SxProps<Theme>,

  section: {
    margin: 1,
    padding: 1,
    border: `1px solid ${BORDER_STRONG}`,
    borderRadius: 1,
  } as SxProps<Theme>,
};

export const entityColors = ENTITY_COLORS;

// Entity nature styles
export const natureStyles = {
  kind: {
    fontWeight: 600,
    fontStyle: "normal",
  },
  individual: {
    fontWeight: 400,
    fontStyle: "italic",
  },
  qualification: {
    fontWeight: 400,
    fontStyle: "normal",
    textDecoration: "underline",
  },
} as const;

// Component-specific styles
export const componentStyles = {
  entityBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 0.5,
    padding: "2px 8px",
    borderRadius: "12px",
    fontSize: "0.75rem",
    fontWeight: 500,
  },

  uidChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 0.5,
    padding: "1px 6px",
    backgroundColor: HOVER_HIGHLIGHT,
    borderRadius: "4px",
    fontSize: "0.6rem",
    fontFamily: FONT_MONO,
    cursor: "pointer",
    "&:hover": {
      backgroundColor: HOVER_HIGHLIGHT_STRONG,
    },
  },

  factTriple: {
    display: "flex",
    alignItems: "center",
    gap: 1,
    padding: 1,
    border: `1px solid ${BORDER_DEFAULT}`,
    borderRadius: 1,
    margin: 0.5,
  },

  propertyRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "4px 8px",
    "&:nth-of-type(even)": {
      backgroundColor: SURFACE_RAISED,
    },
  },

  validationIndicator: {
    display: "inline-flex",
    alignItems: "center",
    gap: 0.5,
    fontSize: "0.75rem",
  },
} as const;

export const panelTabSx = {
  borderBottom: 1,
  borderColor: "divider",
  minHeight: 36,
  px: 1,
  ".MuiTab-root": {
    color: "text.secondary",
    minHeight: 36,
    py: 0.5,
    fontSize: "0.75rem",
  },
  ".Mui-selected": { color: "text.primary" },
} as const;

export const statusColors = {
  loading: "#FFC107",
  success: "#4CAF50",
  error: "#F44336",
  warning: "#FF9800",
} as const;
