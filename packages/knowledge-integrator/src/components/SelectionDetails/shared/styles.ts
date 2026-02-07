// Consistent styling system for selection detail panels
// Uses Material-UI sx prop approach for convenience

import { SxProps, Theme } from "@mui/material/styles";

// Panel layout styles
export const panelStyles = {
  container: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    height: "100%",
    backgroundColor: "#515151",
    color: "white",
  } as SxProps<Theme>,

  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 2,
    borderBottom: "1px solid rgba(255, 255, 255, 0.12)",
  } as SxProps<Theme>,

  content: {
    flex: 1,
    overflow: "auto",
    padding: 1,
  } as SxProps<Theme>,

  section: {
    margin: 1,
    padding: 1,
    border: "1px solid rgba(255, 255, 255, 0.23)",
    borderRadius: 1,
  } as SxProps<Theme>,
};

// Entity badge color mapping
export const entityColors = {
  "physical-object": "#8d70c9",
  aspect: "#49adad",
  role: "#ca5686",
  relation: "#c7703f",
  occurrence: "#7fa44a",
  state: "#607D8B", // Blue Grey
  anything: "#795548", // Brown
} as const;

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
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    borderRadius: "4px",
    fontSize: "0.6rem",
    fontFamily: "monospace",
    cursor: "pointer",
    "&:hover": {
      backgroundColor: "rgba(255, 255, 255, 0.2)",
    },
  },

  factTriple: {
    display: "flex",
    alignItems: "center",
    gap: 1,
    padding: 1,
    border: "1px solid rgba(255, 255, 255, 0.12)",
    borderRadius: 1,
    margin: 0.5,
  },

  propertyRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "4px 8px",
    "&:nth-of-type(even)": {
      backgroundColor: "rgba(255, 255, 255, 0.05)",
    },
  },

  validationIndicator: {
    display: "inline-flex",
    alignItems: "center",
    gap: 0.5,
    fontSize: "0.75rem",
  },
} as const;

// Status colors
export const statusColors = {
  loading: "#FFC107", // Amber
  success: "#4CAF50", // Green
  error: "#F44336", // Red
  warning: "#FF9800", // Orange
} as const;
