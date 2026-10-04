import type { EdgeAppearance } from "./layouts/types";

/** Emphasize interaction without replacing a strategy's semantic color. */
export function edgeInteraction(
  base: EdgeAppearance,
  hovered: boolean,
  selected: boolean,
): EdgeAppearance {
  return {
    ...base,
    width: base.width * (selected ? 2.5 : hovered ? 1.5 : 1),
    opacity: hovered || selected ? 1 : base.opacity,
  };
}
