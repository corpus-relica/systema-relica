import type { Uid } from "@relica/types";
import React, { useEffect, useRef } from "react";
import { Html } from "@react-three/drei";
import { observer } from "mobx-react";
import RootStoreContext, { useStores } from "./context/RootStoreContext";
import { NodeAffordance } from "./types";

export interface AffordanceStripProps {
  uid: Uid;
  labelWidth: number;
  labelHeight: number;
}

// Screen-space sizes (px) — the strip does not scale with the label.
const ICON_PX = 18;
const ICON_GAP_PX = 4;
// The strip's box reaches back over the label's projected edge by this much
// so the cursor never crosses dead canvas between label and icon.
const BRIDGE_PX = 16;
// Keep under MUI's modal/menu layer (1300) — the context menu must win.
const Z_INDEX_RANGE = [100, 0];

// #1013: hover-revealed action icons as a DOM strip (drei Html) anchored at
// the label's top-right corner. Mounted by NodeLabel as a child of its
// Billboard group, so the anchor follows the label imperatively while the
// icons themselves stay pixel-sized. Being DOM, the icons get real pointer
// events: each icon's enter/leave sets hoveredAffordance, which App's
// mouse-up (the strip sits inside the Canvas wrapper, so clicks bubble
// there) routes to onNodeAffordance. The strip never learns what an id means.
//
// Hover continuity: the strip registers its element in the store and the
// canvas raycast checks `matches(":hover")` on it before acting — see
// RootStore.affordanceStripEl for why this is a live query, not a flag.
const AffordanceStrip: React.FC<AffordanceStripProps> = observer(
  ({ uid, labelWidth, labelHeight }) => {
    const rootStore = useStores();
    if (rootStore.nodeAffordances.length === 0) return null;

    return (
      <Html
        // label plane is centred at y=0.07 (Node.tsx); anchor at its top-right
        position={[labelWidth / 2, 0.07 + labelHeight / 2, 0]}
        zIndexRange={Z_INDEX_RANGE}
        style={{ pointerEvents: "auto" }}
      >
        {/* Html renders its children in a SEPARATE React root (createRoot, no
            context bridge) — the store context must be re-provided inside. */}
        <RootStoreContext.Provider value={rootStore}>
          <StripContent uid={uid} />
        </RootStoreContext.Provider>
      </Html>
    );
  },
);

// Rendered inside Html's portal root (React 18 createRoot, i.e. asynchronously
// from the parent's commit), so the element registration effect lives here
// where the ref is guaranteed populated on mount and the cleanup runs on the
// strip's own unmount — including the unload-under-pointer case.
const StripContent: React.FC<{ uid: Uid }> = observer(({ uid }) => {
  const {
    nodeAffordances,
    hoveredAffordance,
    setHoveredAffordance,
    unsetHoveredAffordance,
    setAffordanceStripElement,
  } = useStores();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAffordanceStripElement(ref.current);
    return () => setAffordanceStripElement(null);
  }, [setAffordanceStripElement]);

  return (
    <div
      ref={ref}
      style={{
        display: "flex",
        alignItems: "center",
        gap: ICON_GAP_PX,
        padding: `6px 6px 6px ${BRIDGE_PX}px`,
        marginLeft: -BRIDGE_PX,
        transform: "translateY(-50%)",
        userSelect: "none",
        whiteSpace: "nowrap",
      }}
    >
      {nodeAffordances.map((a: NodeAffordance) => {
        const hot =
          hoveredAffordance !== null &&
          hoveredAffordance.uid === uid &&
          hoveredAffordance.id === a.id;
        return (
          <button
            key={a.id}
            type="button"
            title={a.title}
            aria-label={a.title ?? a.id}
            onPointerEnter={() => setHoveredAffordance(uid, a.id)}
            onPointerLeave={unsetHoveredAffordance}
            style={{
              width: ICON_PX,
              height: ICON_PX,
              padding: 0,
              border: "none",
              borderRadius: "50%",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: ICON_PX * 0.8,
              lineHeight: 1,
              cursor: "pointer",
              background: hot ? "#c0392b" : "#555",
              color: hot ? "#fff" : "#ddd",
              boxShadow: "0 1px 2px rgba(0,0,0,0.4)",
            }}
          >
            {a.glyph}
          </button>
        );
      })}
    </div>
  );
});

export default AffordanceStrip;
