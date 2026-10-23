/**
 * Heights inside a quintessential compartment's cylinder (#1401). Kinds and
 * values stand by their depth below the category root, which the backend
 * sends with their metadata; individuals stand as their mode says.
 */

/**
 * Individuals level with their kind, free inside their cylinder, or on one
 * disc at mid-height.
 */
export const INDIVIDUAL_MODES = ["kind", "force", "flat"] as const;
export type IndividualMode = (typeof INDIVIDUAL_MODES)[number];

/**
 * A cylinder is five sixths of the level spacing tall, so a sixth stays clear
 * between a compartment and a lone child straight below it, and between the
 * column's planes.
 */
export const cylinderHeight = (spacing: number) => (spacing * 5) / 6;

/**
 * How far above or below mid-height a node's centre may stand: half the
 * cylinder less the node's extent, so a node never pokes out. A cylinder too
 * low for its nodes has no band, and everything stands at mid-height.
 */
export const bandOf = (spacing: number, extent: number) =>
  Math.max(0, cylinderHeight(spacing) / 2 - extent);

/**
 * Height above mid-height for a thing `depth` steps below its category root,
 * when the deepest thing shown in the cylinder is `scale` deep. The root
 * stands at the top and the deepest at the floor, with even steps between, so
 * the depths shown always fill the cylinder. Anything deeper than the scale
 * stands on the floor.
 */
export function heightOf(depth: number, scale: number, band: number): number {
  const fraction =
    scale > 0 ? Math.min(depth, scale) / scale : depth > 0 ? 1 : 0;
  return band - fraction * 2 * band;
}
