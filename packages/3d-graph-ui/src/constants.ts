/**
 * 3D Graph UI Constants
 * 
 * Centralized configuration for geometric calculations, visual parameters,
 * and physics constants used throughout the 3D graph components.
 */

// ===== GEOMETRIC CONSTANTS =====

/** Golden ratio for line offset calculations */
export const GOLDEN_RATIO = 1.618;

/** Line offset length - distance to shorten lines on each end */
export const LINE_OFFSET_LENGTH = GOLDEN_RATIO;

/** Cylinder offset length - distance to shorten cylinders on each end */
export const CYLINDER_OFFSET_LENGTH = GOLDEN_RATIO;

// ===== RADIUS AND SIZE CONSTANTS =====

/** Primary radius for loops, torus geometry, and ellipse curves */
export const PRIMARY_RADIUS = 2;

/** Small radius for thin torus geometry */
export const SMALL_RADIUS = 0.05;

/** Medium radius for standard torus geometry */
export const MEDIUM_RADIUS = 0.5;

/** Tube radius for 3D line representations */
export const TUBE_RADIUS = 0.1;

/** Cone radius for arrow heads */
export const CONE_RADIUS = 0.2;

/** Cone height for arrow heads */
export const CONE_HEIGHT = 1;

/** Cone segments for arrow head geometry */
export const CONE_SEGMENTS = 4;

// ===== GEOMETRY SEGMENTS =====

/** Radial segments for cylindrical geometry */
export const RADIAL_SEGMENTS = 8;

/** Tubular segments for curved line geometry */
export const TUBULAR_SEGMENTS = 8;

/** Torus minor segments (cross-section) */
export const TORUS_MINOR_SEGMENTS = 12;

/** Torus major segments (around the ring) */
export const TORUS_MAJOR_SEGMENTS = 48;

/** Cylinder segments for simple geometry */
export const CYLINDER_SEGMENTS = 3;

/** Cylinder segments for complex geometry */
export const CYLINDER_SEGMENTS_COMPLEX = 5;

/** Ellipse curve points for smooth curves */
export const ELLIPSE_CURVE_POINTS = 32;

// ===== POSITION OFFSETS =====

/** X offset for unary link positioning */
export const UNARY_LINK_X_OFFSET = -2.35;

/** Y offset for unary link positioning */
export const UNARY_LINK_Y_OFFSET = 0.55;

/** Z offset for unary link positioning (typically 0) */
export const UNARY_LINK_Z_OFFSET = 0;

/** Billboard position offset for unary links */
export const UNARY_BILLBOARD_X_OFFSET = -4.35;

/** Billboard position Y offset for unary links */
export const UNARY_BILLBOARD_Y_OFFSET = 0.53;

/** Cone position X offset for arrow heads */
export const CONE_X_OFFSET = -0.7;

/** Cone position Y offset for arrow heads */
export const CONE_Y_OFFSET = 1.65;

// ===== ROTATION CONSTANTS =====

/** Rotation factor for torus geometry (fraction of full rotation) */
export const TORUS_ROTATION_FACTOR = 0.08;

/** Arc length factor for partial torus (fraction of full circle) */
export const TORUS_ARC_FACTOR = 0.84;

/** Arc length factor for thin torus */
export const THIN_TORUS_ARC_FACTOR = 0.8;

/** Cone rotation factor as fraction of full rotation */
export const CONE_ROTATION_FACTOR = 0.61;

/** Ellipse start angle factor for LoopLink */
export const ELLIPSE_START_ANGLE_FACTOR = 0;

/** Ellipse end angle factor for LoopLink (1.5 * PI) */
export const ELLIPSE_END_ANGLE_FACTOR = 1.5;

// ===== VISUAL CONSTANTS =====

/** Text font size for labels */
export const TEXT_FONT_SIZE = 0.75;

/** Z-position offset for text to prevent z-fighting */
export const TEXT_Z_OFFSET = 1;

/** Visibility threshold values */
export const INVISIBLE_ALPHA = 0;
export const VISIBLE_ALPHA = 1;

// ===== PERFORMANCE CONSTANTS =====

/** Target FPS for performance benchmarks */
export const TARGET_FPS = 60;

/** Benchmark test sizes (number of edges/facts) */
export const BENCHMARK_SMALL = 100;
export const BENCHMARK_MEDIUM = 500;
export const BENCHMARK_LARGE = 1000;

// ===== MATHEMATICAL CONSTANTS =====

/** Full circle in radians (2 * Math.PI) */
export const FULL_CIRCLE = 2 * Math.PI;

/** Half circle in radians (Math.PI) */
export const HALF_CIRCLE = Math.PI;

/** Quarter circle in radians (Math.PI / 2) */
export const QUARTER_CIRCLE = Math.PI / 2;

// ===== COMPUTED CONSTANTS =====

/** Pre-computed torus arc length */
export const TORUS_ARC_LENGTH = FULL_CIRCLE * TORUS_ARC_FACTOR;

/** Pre-computed thin torus arc length */
export const THIN_TORUS_ARC_LENGTH = FULL_CIRCLE * THIN_TORUS_ARC_FACTOR;

/** Pre-computed torus rotation angle */
export const TORUS_ROTATION_ANGLE = FULL_CIRCLE * TORUS_ROTATION_FACTOR;

/** Pre-computed cone rotation angle */
export const CONE_ROTATION_ANGLE = FULL_CIRCLE * CONE_ROTATION_FACTOR;

/** Pre-computed ellipse end angle for LoopLink */
export const ELLIPSE_END_ANGLE = ELLIPSE_END_ANGLE_FACTOR * Math.PI;