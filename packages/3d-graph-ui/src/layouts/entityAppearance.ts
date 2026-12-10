import { ANYTHING, type Uid } from "@relica/types";
import type { EntityMetadata } from "../types";
import type { NodeAppearance } from "./types";

export const CATEGORY_COLORS: Readonly<
  Record<EntityMetadata["category"], string>
> = Object.freeze({
  "physical-object": "#8d70c9",
  occurrence: "#7fa44a",
  role: "#ca5686",
  information: "#4a86c5",
  aspect: "#49adad",
  relation: "#c7703f",
  state: "#607D8B",
  anything: "#C5A58D",
});

/** Shared semantic label vocabulary; each strategy chooses when/how to use it. */
export function entityAppearance(
  uid: Uid,
  data: EntityMetadata | undefined,
  scale: number,
): NodeAppearance {
  const color =
    uid === ANYTHING ? "#fff" : data ? CATEGORY_COLORS[data.category] : "#999";
  return {
    ...(data?.nature === "individual"
      ? { background: "#08090D", text: color, border: color }
      : { background: color, text: "#333", border: null }),
    scale,
    extent: 1.618 * scale,
  };
}
