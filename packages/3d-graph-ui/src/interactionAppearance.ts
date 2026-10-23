import type { EdgeAppearance } from "./layouts/types";

/**
 * Emphasize interaction without replacing a strategy's semantic color. An
 * edge whose end is hovered or selected is drawn fully, at its own width
 * (#1401: a faint edge between compartments shows while you look at it).
 */
export function edgeInteraction(
  base: EdgeAppearance,
  hovered: boolean,
  selected: boolean,
  endActive = false,
): EdgeAppearance {
  return {
    ...base,
    width: base.width * (selected ? 2.5 : hovered ? 1.5 : 1),
    opacity: hovered || selected || endActive ? 1 : base.opacity,
  };
}
