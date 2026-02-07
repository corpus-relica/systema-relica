/**
 * 3D Graph UI Color Theme System
 * 
 * Centralized color management with support for light and dark themes.
 * All colors are organized by semantic meaning and support theme switching.
 */

// ===== THEME DEFINITIONS =====

export interface GraphTheme {
  // Text Colors
  textDefault: string;
  textHighlight: string;
  textUltimateHighlight: string;
  
  // Link Colors
  linkDefault: string;
  linkHover: string;
  linkSelected: string;
  linkUnary: string;
  
  // Node Colors
  nodeDefault: string;
  nodeHover: string;
  nodeSelected: string;
  nodeFocus: string;
  
  // Background Colors
  backgroundPrimary: string;
  backgroundSecondary: string;
  backgroundTertiary: string;
  
  // UI Element Colors
  torus: string;
  torusThin: string;
  cone: string;
  cylinder: string;
  
  // Accent Colors
  accentPrimary: string;
  accentSecondary: string;
  accentTertiary: string;
  
  // Semantic Colors
  success: string;
  warning: string;
  error: string;
  info: string;
}

// ===== LIGHT THEME =====

export const LIGHT_THEME: GraphTheme = {
  // Text Colors
  textDefault: "#2D3748",          // Dark gray for readability
  textHighlight: "#1A202C",        // Darker gray for emphasis
  textUltimateHighlight: "#000000", // Pure black for maximum contrast
  
  // Link Colors
  linkDefault: "#4A5568",          // Medium gray
  linkHover: "#E53E3E",            // Red for hover state
  linkSelected: "#3182CE",         // Blue for selection
  linkUnary: "#805AD5",            // Purple for unary/self-referential
  
  // Node Colors
  nodeDefault: "#718096",          // Light gray
  nodeHover: "#E53E3E",            // Red for hover
  nodeSelected: "#3182CE",         // Blue for selection
  nodeFocus: "#38A169",            // Green for focus
  
  // Background Colors
  backgroundPrimary: "#FFFFFF",    // Pure white
  backgroundSecondary: "#F7FAFC",  // Very light gray
  backgroundTertiary: "#EDF2F7",   // Light gray
  
  // UI Element Colors
  torus: "#FFFF00",                // Yellow for visibility
  torusThin: "#4A5568",            // Match link default
  cone: "#4A5568",                 // Match link default
  cylinder: "#4A5568",             // Match link default
  
  // Accent Colors
  accentPrimary: "#3182CE",        // Blue
  accentSecondary: "#805AD5",      // Purple
  accentTertiary: "#38A169",       // Green
  
  // Semantic Colors
  success: "#38A169",              // Green
  warning: "#D69E2E",              // Orange
  error: "#E53E3E",                // Red
  info: "#3182CE",                 // Blue
};

// ===== DARK THEME =====

export const DARK_THEME: GraphTheme = {
  // Text Colors
  textDefault: "#E2E8F0",          // Light gray for readability
  textHighlight: "#F7FAFC",        // Lighter gray for emphasis
  textUltimateHighlight: "#FFFFFF", // Pure white for maximum contrast
  
  // Link Colors
  linkDefault: "#A0AEC0",          // Medium light gray
  linkHover: "#FC8181",            // Light red for hover state
  linkSelected: "#63B3ED",         // Light blue for selection
  linkUnary: "#B794F6",            // Light purple for unary/self-referential
  
  // Node Colors
  nodeDefault: "#718096",          // Medium gray
  nodeHover: "#FC8181",            // Light red for hover
  nodeSelected: "#63B3ED",         // Light blue for selection
  nodeFocus: "#68D391",            // Light green for focus
  
  // Background Colors
  backgroundPrimary: "#1A202C",    // Dark gray
  backgroundSecondary: "#2D3748",  // Medium dark gray
  backgroundTertiary: "#4A5568",   // Lighter dark gray
  
  // UI Element Colors
  torus: "#FBD38D",                // Light yellow for visibility
  torusThin: "#A0AEC0",            // Match link default
  cone: "#A0AEC0",                 // Match link default
  cylinder: "#A0AEC0",             // Match link default
  
  // Accent Colors
  accentPrimary: "#63B3ED",        // Light blue
  accentSecondary: "#B794F6",      // Light purple
  accentTertiary: "#68D391",       // Light green
  
  // Semantic Colors
  success: "#68D391",              // Light green
  warning: "#F6AD55",              // Light orange
  error: "#FC8181",                // Light red
  info: "#63B3ED",                 // Light blue
};

// ===== THEME MANAGEMENT =====

export type ThemeMode = 'light' | 'dark';

let currentTheme: GraphTheme = LIGHT_THEME;
let currentThemeMode: ThemeMode = 'light';

/**
 * Get the current active theme
 */
export function getCurrentTheme(): GraphTheme {
  return currentTheme;
}

/**
 * Get the current theme mode
 */
export function getCurrentThemeMode(): ThemeMode {
  return currentThemeMode;
}

/**
 * Set the active theme
 */
export function setTheme(theme: GraphTheme, mode: ThemeMode): void {
  currentTheme = theme;
  currentThemeMode = mode;
}

/**
 * Switch to light theme
 */
export function setLightTheme(): void {
  setTheme(LIGHT_THEME, 'light');
}

/**
 * Switch to dark theme
 */
export function setDarkTheme(): void {
  setTheme(DARK_THEME, 'dark');
}

/**
 * Toggle between light and dark themes
 */
export function toggleTheme(): void {
  if (currentThemeMode === 'light') {
    setDarkTheme();
  } else {
    setLightTheme();
  }
}

/**
 * Auto-detect system theme preference
 */
export function setSystemTheme(): void {
  if (typeof window !== 'undefined' && window.matchMedia) {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (prefersDark) {
      setDarkTheme();
    } else {
      setLightTheme();
    }
  }
}

// ===== BACKWARD COMPATIBILITY =====
// Export legacy constants for existing code

/** @deprecated Use getCurrentTheme().textDefault instead */
export const TEXT_DEFAULT_COLOR = "#FFFFFF";

/** @deprecated Use getCurrentTheme().textHighlight instead */
export const TEXT_HIGHLIGHT_COLOR = "#FFFFFF";

/** @deprecated Use getCurrentTheme().textUltimateHighlight instead */
export const TEXT_ULTIMATE_HIGHLIGHT_COLOR = "#FFFFFF";

// ===== THEME-AWARE COLOR GETTERS =====

/**
 * Get theme-aware text colors
 */
export const getTextColors = () => ({
  default: getCurrentTheme().textDefault,
  highlight: getCurrentTheme().textHighlight,
  ultimateHighlight: getCurrentTheme().textUltimateHighlight,
});

/**
 * Get theme-aware link colors
 */
export const getLinkColors = () => ({
  default: getCurrentTheme().linkDefault,
  hover: getCurrentTheme().linkHover,
  selected: getCurrentTheme().linkSelected,
  unary: getCurrentTheme().linkUnary,
});

/**
 * Get theme-aware node colors
 */
export const getNodeColors = () => ({
  default: getCurrentTheme().nodeDefault,
  hover: getCurrentTheme().nodeHover,
  selected: getCurrentTheme().nodeSelected,
  focus: getCurrentTheme().nodeFocus,
});

/**
 * Get theme-aware UI element colors
 */
export const getUIColors = () => ({
  torus: getCurrentTheme().torus,
  torusThin: getCurrentTheme().torusThin,
  cone: getCurrentTheme().cone,
  cylinder: getCurrentTheme().cylinder,
});

/**
 * Get theme-aware semantic colors
 */
export const getSemanticColors = () => ({
  success: getCurrentTheme().success,
  warning: getCurrentTheme().warning,
  error: getCurrentTheme().error,
  info: getCurrentTheme().info,
});

// ===== INITIALIZATION =====
// Auto-detect system theme on module load
if (typeof window !== 'undefined') {
  setSystemTheme();
}
