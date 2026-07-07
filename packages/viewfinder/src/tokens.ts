// Relica Viewfinder — Design Tokens
// "Precision Instrument" aesthetic: dense, sharp, intentional.
// Entity colors are the brand identity against blue-black chrome.

// ── Typography ──────────────────────────────────────────────
export const FONT_SANS = '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif';
export const FONT_MONO = '"JetBrains Mono", "IBM Plex Mono", ui-monospace, monospace';

// ── Entity type colors (quintessential categories) ─────────
export const ENTITY_COLORS = {
  'physical-object': '#8d70c9',
  aspect: '#49adad',
  role: '#ca5686',
  relation: '#c7703f',
  occurrence: '#7fa44a',
  state: '#607D8B',
  information: '#4a86c5',
  anything: '#795548',
} as const;

// ── Dark palette ────────────────────────────────────────────
export const DARK = {
  bg:        '#0c0d14',
  surface1:  '#14151f',
  surface2:  '#1c1d2b',
  surface3:  '#252738',
  panel:     '#1c1d2b',
  overlay:   'rgba(6, 6, 12, 0.85)',
  border:    'rgba(255, 255, 255, 0.06)',
  borderMed: 'rgba(255, 255, 255, 0.10)',
  borderStr: 'rgba(255, 255, 255, 0.18)',
  text:      '#e2e3e8',
  textSec:   '#8b8fa3',
  textMuted: '#565b73',
  hover:     'rgba(255, 255, 255, 0.04)',
  selected:  'rgba(141, 112, 201, 0.10)',
} as const;

// ── Light palette ───────────────────────────────────────────
export const LIGHT = {
  bg:        '#f4f4f1',
  surface1:  '#ffffff',
  surface2:  '#fafaf8',
  surface3:  '#eeeee9',
  panel:     '#ffffff',
  overlay:   'rgba(244, 244, 241, 0.90)',
  border:    'rgba(0, 0, 0, 0.08)',
  borderMed: 'rgba(0, 0, 0, 0.12)',
  borderStr: 'rgba(0, 0, 0, 0.20)',
  text:      '#1a1a2e',
  textSec:   '#5c5c7a',
  textMuted: '#9494aa',
  hover:     'rgba(0, 0, 0, 0.03)',
  selected:  'rgba(141, 112, 201, 0.08)',
} as const;

// ── Semantic / status ───────────────────────────────────────
export const STATUS_SUCCESS = '#66bb6a';
export const STATUS_SUCCESS_BG = 'rgba(102, 187, 106, 0.12)';
export const STATUS_ERROR = '#ef5350';
export const STATUS_ERROR_BG = 'rgba(239, 83, 80, 0.12)';
export const STATUS_WARNING = '#ffa726';
export const STATUS_WARNING_BG = 'rgba(255, 167, 38, 0.12)';
export const STATUS_INFO = '#90CAF9';

// ── Primary action ──────────────────────────────────────────
export const PRIMARY_MAIN = '#7c6bc4';
export const PRIMARY_LIGHT = '#9d8fda';
export const PRIMARY_DARK = '#5a4a9e';

// ── Accent (DSL / code) ────────────────────────────────────
export const ACCENT_KEYWORD = '#CE93D8';
export const ACCENT_KEYWORD_BG = 'rgba(206, 147, 216, 0.08)';

// ── Legacy compat (consumed by existing components) ────────
export const SURFACE_DEFAULT = DARK.bg;
export const SURFACE_PANEL = DARK.panel;
export const SURFACE_RAISED = DARK.hover;
export const SURFACE_OVERLAY_HEAVY = 'rgba(6, 6, 12, 0.92)';
export const SURFACE_OVERLAY_MEDIUM = DARK.overlay;
export const SURFACE_OVERLAY_LIGHT = 'rgba(6, 6, 12, 0.5)';
export const SURFACE_CODE_BLOCK = 'rgba(0, 0, 0, 0.25)';
export const SURFACE_TABLE_ROW = 'rgba(0, 0, 0, 0.15)';
export const BORDER_SUBTLE = DARK.border;
export const BORDER_DEFAULT = DARK.borderMed;
export const BORDER_MEDIUM = DARK.borderMed;
export const BORDER_STRONG = DARK.borderStr;
export const TEXT_PRIMARY = DARK.text;
export const TEXT_BODY = DARK.text;
export const TEXT_SECONDARY = DARK.textSec;
export const TEXT_MUTED = DARK.textSec;
export const TEXT_DISABLED = DARK.textMuted;
export const TEXT_PLACEHOLDER = DARK.textMuted;
export const HOVER_HIGHLIGHT = DARK.hover;
export const HOVER_HIGHLIGHT_STRONG = 'rgba(255, 255, 255, 0.08)';
export const SELECTED_BG = DARK.selected;
