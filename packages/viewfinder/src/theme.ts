import { createTheme, type ThemeOptions } from "@mui/material/styles";
import {
  DARK,
  LIGHT,
  ENTITY_COLORS,
  FONT_SANS,
  FONT_MONO,
  PRIMARY_MAIN,
  PRIMARY_LIGHT,
  PRIMARY_DARK,
  STATUS_SUCCESS,
  STATUS_ERROR,
  STATUS_WARNING,
  STATUS_INFO,
} from "./tokens";

declare module "@mui/material/styles" {
  interface Palette {
    entityColors: typeof ENTITY_COLORS;
    mono: string;
  }
  interface PaletteOptions {
    entityColors?: typeof ENTITY_COLORS;
    mono?: string;
  }
}

// ── Shared base ────────────────────────────────────────────
const baseOptions: ThemeOptions = {
  typography: {
    fontFamily: FONT_SANS,
    fontSize: 13,
    h1: { fontSize: "1.75rem", fontWeight: 600, letterSpacing: "-0.02em" },
    h2: { fontSize: "1.4rem", fontWeight: 600, letterSpacing: "-0.01em" },
    h3: { fontSize: "1.15rem", fontWeight: 600, letterSpacing: "-0.01em" },
    h4: { fontSize: "1rem", fontWeight: 600 },
    h5: { fontSize: "0.875rem", fontWeight: 600 },
    h6: { fontSize: "0.8rem", fontWeight: 600 },
    subtitle1: { fontSize: "0.85rem", fontWeight: 500 },
    subtitle2: {
      fontSize: "0.75rem",
      fontWeight: 600,
      letterSpacing: "0.04em",
      textTransform: "uppercase" as const,
    },
    body1: { fontSize: "0.8125rem", lineHeight: 1.5 },
    body2: { fontSize: "0.75rem", lineHeight: 1.5 },
    caption: { fontSize: "0.6875rem", lineHeight: 1.4 },
    button: { fontSize: "0.75rem", fontWeight: 500, letterSpacing: "0.01em" },
  },
  shape: { borderRadius: 6 },
  mixins: {
    toolbar: {
      minHeight: 44,
      "@media (min-width:600px)": { minHeight: 44 },
    },
  },
  spacing: 8,
};

// ── Shared component overrides ─────────────────────────────
function buildComponents(
  p: typeof DARK | typeof LIGHT,
  mode: "dark" | "light",
) {
  return {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          fontFamily: FONT_SANS,
          WebkitFontSmoothing: "antialiased",
          MozOsxFontSmoothing: "grayscale",
        },
        "code, pre, .mono": {
          fontFamily: FONT_MONO,
        },
      },
    },
    MuiAppBar: {
      styleOverrides: {
        root: {
          backgroundColor: p.surface2,
          backgroundImage: "none",
          borderBottom: `1px solid ${p.border}`,
          boxShadow: "none",
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: {
          backgroundColor: p.surface1,
          borderRight: `1px solid ${p.border}`,
          width: 220,
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
        },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: p.border,
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: "none" as const,
          fontWeight: 500,
          borderRadius: 5,
          padding: "5px 14px",
        },
        sizeSmall: {
          padding: "3px 10px",
          fontSize: "0.7rem",
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          borderRadius: 6,
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          fontFamily: FONT_SANS,
          fontWeight: 500,
          borderRadius: 4,
          height: 22,
          fontSize: "0.65rem",
        },
        sizeSmall: {
          height: 18,
          fontSize: "0.6rem",
        },
      },
    },
    MuiTextField: {
      defaultProps: {
        variant: "outlined" as const,
        size: "small" as const,
      },
      styleOverrides: {
        root: {
          "& .MuiOutlinedInput-root": {
            fontSize: "0.8rem",
            borderRadius: 5,
          },
          "& .MuiInputLabel-root": {
            fontSize: "0.8rem",
          },
        },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          borderRadius: 5,
          margin: "1px 6px",
          padding: "4px 10px",
          "&.Mui-selected": {
            backgroundColor: p.selected,
            borderLeft: `2px solid ${PRIMARY_MAIN}`,
            paddingLeft: 8,
          },
          "&.Mui-selected:hover": {
            backgroundColor: p.selected,
          },
          "&:hover": {
            backgroundColor: p.hover,
          },
        },
      },
    },
    MuiListItemIcon: {
      styleOverrides: {
        root: {
          minWidth: 32,
          color: p.textMuted,
        },
      },
    },
    MuiListItemText: {
      styleOverrides: {
        primary: {
          fontSize: "0.78rem",
          fontWeight: 450,
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: "none" as const,
          fontSize: "0.75rem",
          fontWeight: 500,
          minHeight: 36,
          padding: "6px 14px",
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: {
          minHeight: 36,
        },
        indicator: {
          height: 2,
          backgroundColor: PRIMARY_MAIN,
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: {
          fontSize: "0.72rem",
          borderColor: p.border,
          padding: "5px 10px",
        },
        head: {
          fontWeight: 600,
          fontSize: "0.65rem",
          letterSpacing: "0.03em",
          textTransform: "uppercase" as const,
          color: p.textMuted,
          backgroundColor:
            mode === "dark" ? "rgba(0,0,0,0.2)" : "rgba(0,0,0,0.03)",
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          backgroundColor: p.surface2,
          border: `1px solid ${p.border}`,
          backgroundImage: "none",
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          fontSize: "0.7rem",
          fontFamily: FONT_SANS,
          borderRadius: 4,
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          fontSize: "0.75rem",
          borderRadius: 5,
        },
        // Server errors list one reason per line, e.g. each fact Archivist
        // rejected (#1101); JSX text is unaffected
        message: {
          whiteSpace: "pre-line",
        },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          textTransform: "none" as const,
          fontSize: "0.65rem",
          padding: "3px 10px",
          borderColor: p.border,
        },
      },
    },
  } as ThemeOptions["components"];
}

// ── Dark theme ─────────────────────────────────────────────
export const darkTheme = createTheme({
  ...baseOptions,
  palette: {
    mode: "dark",
    primary: { main: PRIMARY_MAIN, light: PRIMARY_LIGHT, dark: PRIMARY_DARK },
    secondary: { main: "#ce93d8" },
    background: { default: DARK.bg, paper: DARK.panel },
    divider: DARK.border,
    text: {
      primary: DARK.text,
      secondary: DARK.textSec,
      disabled: DARK.textMuted,
    },
    success: { main: STATUS_SUCCESS },
    error: { main: STATUS_ERROR },
    warning: { main: STATUS_WARNING },
    info: { main: STATUS_INFO },
    entityColors: ENTITY_COLORS,
    mono: FONT_MONO,
    action: {
      hover: DARK.hover,
      selected: DARK.selected,
    },
  },
  components: buildComponents(DARK, "dark"),
});

// ── Light theme ────────────────────────────────────────────
export const lightTheme = createTheme({
  ...baseOptions,
  palette: {
    mode: "light",
    primary: { main: PRIMARY_DARK, light: PRIMARY_MAIN, dark: "#4a3a8e" },
    secondary: { main: "#9c27b0" },
    background: { default: LIGHT.bg, paper: LIGHT.panel },
    divider: LIGHT.border,
    text: {
      primary: LIGHT.text,
      secondary: LIGHT.textSec,
      disabled: LIGHT.textMuted,
    },
    success: { main: "#43a047" },
    error: { main: "#d32f2f" },
    warning: { main: "#ed6c02" },
    info: { main: "#0288d1" },
    entityColors: ENTITY_COLORS,
    mono: FONT_MONO,
    action: {
      hover: LIGHT.hover,
      selected: LIGHT.selected,
    },
  },
  components: buildComponents(LIGHT, "light"),
});

export default darkTheme;
