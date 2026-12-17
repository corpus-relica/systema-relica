import React from "react";
import { bars } from "./format";

/** 24 hourly bars, the current hour on the right; as wide as its box. */
const Sparkline: React.FC<{
  values: number[];
  color: string;
  width?: number;
  height?: number;
  label: string;
}> = ({ values, color, width = 168, height = 28, label }) => (
  <svg
    width="100%"
    height={height}
    viewBox={`0 0 ${width} ${height}`}
    preserveAspectRatio="none"
    role="img"
    aria-label={label}
  >
    <line
      x1={0}
      x2={width}
      y1={height - 0.5}
      y2={height - 0.5}
      stroke="currentColor"
      strokeOpacity={0.15}
    />
    {bars(values, width, height).map((bar, i) => (
      <rect
        key={i}
        x={bar.x}
        y={bar.y}
        width={bar.w}
        height={bar.h}
        fill={color}
        opacity={i === values.length - 1 ? 1 : 0.7}
      />
    ))}
  </svg>
);

export default Sparkline;
