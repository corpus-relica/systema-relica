import type { Uid } from "@relica/types";
import React, { useEffect, useState, useRef } from "react";

import { Canvas, useThree } from "@react-three/fiber";
import { Stats, Stars } from "@react-three/drei";
import type { Fact } from "@relica/types";
import { NodeAffordance, ResolveEntities } from "./types";
import { entityLabel, relationLabel } from "./factLabels";
import GraphRenderer from "./GraphRenderer";
import type { LayoutSelection } from "./layouts/types";
import type LayoutViewState from "./layouts/LayoutViewState";

import RootStoreContext from "./context/RootStoreContext";
import RootStore from "./stores/RootStore";
import { reaction } from "mobx";
import { observer } from "mobx-react";

export interface AppProps {
  /** Resolve semantic metadata independently of the displayed facts. */
  resolveEntities: ResolveEntities;
  facts: Fact[];
  /** Named selection; equivalent normalized options preserve the active layout. */
  layout?: LayoutSelection;
  /** Optional session-memory retention for one logical view. Never metadata scope. */
  viewState?: LayoutViewState;
  /** View distortion only; true selects the original depth lens. */
  cameraLens?: boolean | import("./camera/CameraDepthLens").CameraLensMode;
  /** Match distance fading to the host surface behind the transparent canvas. */
  distanceFadeColor?: string;
  onNodeClick: (id: Uid) => void | null;
  onStageClick: () => void | null;
  onNodeRightClick: (uid: Uid | null, e: MouseEvent) => void | null;
  onEdgeRollOver?: (id: Uid) => void | null;
  onEdgeRollOut?: (id: Uid) => void | null;
  onEdgeClick?: (id: Uid) => void | null;
  onEdgeRightClick?: (uid: Uid | null, e: MouseEvent) => void | null;
  selectedNode: Uid | null;
  selectedEdge: Uid | null;
  paletteMap: Map<Uid, string> | null;
  /** Mount the drei FPS/stats widget (default: false) */
  showStats?: boolean;
  /**
   * #1013: icons shown on a node label while it is hovered. The graph renders
   * and hit-tests them; a left-click on one fires onNodeAffordance with the
   * icon's id instead of onNodeClick. Right-click is unaffected.
   */
  nodeAffordances?: NodeAffordance[];
  onNodeAffordance?: (
    uid: Uid,
    affordanceId: string,
    e: MouseEvent,
  ) => void | null;
}

interface MouseEvent {
  preventDefault(): void;
  altKey: boolean;
  button: number;
  buttons: number;
  clientX: number;
  clientY: number;
  ctrlKey: boolean;
  metaKey: boolean;
  movementX: number;
  movementY: number;
  pageX: number;
  pageY: number;
  relatedTarget: EventTarget | null;
  screenX: number;
  screenY: number;
  shiftKey: boolean;
  type: string;
}

// #908 Task 8: draw-call probe for the O(1)-draw-calls acceptance criterion —
// rides the showStats opt-in, logs renderer.info every few seconds.
const RenderInfoProbe: React.FC = () => {
  const { gl } = useThree();
  useEffect(() => {
    const timer = setInterval(() => {
      console.log(
        "[3d-graph-ui] draw calls:",
        gl.info.render.calls,
        "triangles:",
        gl.info.render.triangles,
      );
    }, 5000);
    return () => clearInterval(timer);
  }, [gl]);
  return null;
};

const App: React.FC<AppProps> = observer(
  ({
    resolveEntities,
    facts,
    layout,
    viewState,
    cameraLens = false,
    distanceFadeColor = "#000000",
    onNodeClick,
    onNodeRightClick,
    onStageClick,
    onEdgeRollOver,
    onEdgeRollOut,
    onEdgeClick,
    onEdgeRightClick,
    selectedNode,
    selectedEdge,
    paletteMap,
    showStats = false,
    nodeAffordances,
    onNodeAffordance,
  }: AppProps) => {
    const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
    const containerRef = useRef(null);

    // #907 Task 7: store is per-mount (was a module singleton — state survived
    // unmounts by accident, two graph instances were impossible, and the prop
    // writes below ran in the render body, i.e. MobX mutations during React
    // render). Cross-mount positions use the optional viewState checkpoint handle;
    // there is no global UID cache.
    const [rootStore] = useState(() => new RootStore());

    useEffect(() => {
      rootStore.setCameraLens(cameraLens);
    }, [rootStore, cameraLens]);
    useEffect(() => {
      rootStore.setDistanceFadeColor(distanceFadeColor);
    }, [rootStore, distanceFadeColor]);

    // Save the old view before the facts effect observes incoming membership.
    useEffect(() => {
      rootStore.layoutController.bindView(viewState);
      rootStore.viewProjection.reset();
    }, [rootStore, viewState]);

    useEffect(() => {
      rootStore.start(false);
      return () => rootStore.stop();
    }, [rootStore]);

    useEffect(() => {
      const preference = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      );
      const update = () =>
        rootStore.layoutController.setReducedMotion(
          preference?.matches ?? false,
        );
      update();
      preference?.addEventListener("change", update);
      return () => preference?.removeEventListener("change", update);
    }, [rootStore]);

    // Edge hover is resolved internally (raycast → store.hoveredLink); this
    // reaction surfaces it to the public rollover callbacks, which had been
    // accepted-but-never-called since the #907/#908 rewrite (#917).
    useEffect(() => {
      return reaction(
        () => rootStore.hoveredLink,
        (uid, prev) => {
          if (prev != null && onEdgeRollOut) onEdgeRollOut(prev);
          if (uid != null && onEdgeRollOver) onEdgeRollOver(uid);
        },
      );
    }, [rootStore, onEdgeRollOver, onEdgeRollOut]);

    // Callback replacement preserves metadata; authenticated-user changes remount
    // this component in the host. Lifecycle setup also supports StrictMode replay.
    useEffect(() => {
      rootStore.metadataStore.setResolver(resolveEntities);
    }, [rootStore, resolveEntities]);

    useEffect(() => {
      rootStore.metadataStore.start();
      return () => rootStore.metadataStore.stop();
    }, [rootStore]);

    useEffect(
      () =>
        // Viewfinder mutates an observable map in place as relations arrive.
        // Track its entries, not just the prop identity; dispose on replacement.
        reaction(
          () => Array.from(paletteMap ?? []),
          (entries) => rootStore.setPaletteMap(new Map(entries)),
          { fireImmediately: true },
        ),
      [rootStore, paletteMap],
    );

    useEffect(() => {
      rootStore.setNodeAffordances(nodeAffordances);
    }, [rootStore, nodeAffordances]);

    useEffect(() => {
      rootStore.setSelectedNode(selectedNode);
    }, [rootStore, selectedNode]);

    useEffect(() => {
      rootStore.setSelectedEdge(selectedEdge);
    }, [rootStore, selectedEdge]);

    useEffect(() => {
      rootStore.batchGraphUpdate(() => {
        // O(N+E+F) sync (#907 Task 6): membership Sets up front — this was
        // facts.find() inside per-edge and per-node loops (O(E×F + N×F)), and it
        // fires on nearly every FactDataStore mutation (the facts array identity
        // is replaced wholesale upstream).
        const factUids = new Set<Uid>();
        const endpointUids = new Set<Uid>();
        facts.forEach((fact: Fact) => {
          factUids.add(fact.fact_uid);
          endpointUids.add(fact.lh_object_uid);
          endpointUids.add(fact.rh_object_uid);
        });

        // remove old facts
        rootStore.edgeData.forEach((edge) => {
          if (!factUids.has(edge.id)) {
            rootStore.removeEdge(edge.id);
          }
        });
        // find orphan nodes
        for (let k of rootStore.nodeData.keys()) {
          if (!endpointUids.has(k)) {
            rootStore.removeNode(k);
          }
        }

        // update existing facts
        // add new facts and nodes
        facts.forEach((fact: Fact) => {
          const {
            fact_uid,
            lh_object_uid,
            lh_object_name,
            rh_object_uid,
            rh_object_name,
            rel_type_uid,
            rel_type_name,
          } = fact;

          // #919: each fact carries its own spawn anchor — a missing endpoint
          // materializes at the other endpoint's position (if already placed)
          // instead of the graph centre, so expansions (subtypes / cone /
          // all-related) bloom out of the node they were loaded from. Cone
          // loads chain hop-by-hop because existence is checked per fact.
          const lhExisted = rootStore.nodeData.has(lh_object_uid);
          const rhExisted = rootStore.nodeData.has(rh_object_uid);
          // A fact with no name for an end labels a new node "Entity N", and
          // leaves an existing node's label (set by another fact) alone.
          if (!lhExisted) {
            rootStore.addNode(
              {
                id: lh_object_uid,
                name: entityLabel(lh_object_uid, lh_object_name),
                val: 0.25,
              },
              rhExisted ? rh_object_uid : undefined,
            );
          } else if (lh_object_name != null) {
            rootStore.updateNodeName(lh_object_uid, lh_object_name);
          }
          if (!rhExisted && rh_object_uid !== lh_object_uid) {
            // lh is guaranteed present by now — a both-new pair seeds together
            rootStore.addNode(
              {
                id: rh_object_uid,
                name: entityLabel(rh_object_uid, rh_object_name),
                val: 0.25,
              },
              lh_object_uid,
            );
          } else if (rhExisted && rh_object_name != null) {
            rootStore.updateNodeName(rh_object_uid, rh_object_name);
          }
          if (!rootStore.edgeData.has(fact_uid)) {
            rootStore.addEdge(fact);
          } else {
            // Upsert label, topology AND relation type — a re-expression (#832)
            // can swap lh/rh (re-seat endpoints) and a relation-type swap (#838)
            // can change rel_type_uid (which drives the edge colour), not just the
            // label.
            rootStore.reExpressEdge(
              fact_uid,
              relationLabel(rel_type_uid, rel_type_name),
              lh_object_uid,
              rh_object_uid,
              rel_type_uid,
            );
          }
        });
        rootStore.metadataStore.syncDisplayed(endpointUids);
      });
    }, [rootStore, facts, viewState]);

    useEffect(() => {
      rootStore.layoutController.activate(
        layout?.name ?? "spherical",
        layout?.options,
      );
    }, [rootStore, layout, viewState]);

    useEffect(() => {
      const handleResize = () => {
        if (containerRef.current) {
          const { width, height } =
            //@ts-ignore
            containerRef.current.getBoundingClientRect();
          setDimensions({ width, height });
        }
      };

      handleResize(); // Call it initially
      window.addEventListener("resize", handleResize);
      const resize =
        typeof ResizeObserver === "undefined"
          ? null
          : new ResizeObserver(handleResize);
      if (containerRef.current) resize?.observe(containerRef.current);

      return () => {
        window.removeEventListener("resize", handleResize);
        resize?.disconnect();
      };
    }, []);

    const mouse = useRef({ x: 0, y: 0 });
    const handleMouseDown = (e: MouseEvent) => {
      // record the press position so mouse-up can distinguish click from drag
      mouse.current = { x: e.clientX, y: e.clientY };
    };

    const handleMouseUp = (e: MouseEvent) => {
      const hoveredNodeUID = rootStore.hoveredNode;
      const hoveredLinkUID = rootStore.hoveredLink;
      const hoveredAffordance = rootStore.hoveredAffordance;
      const { button } = e;
      const dx = e.clientX - mouse.current.x;
      const dy = e.clientY - mouse.current.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const dragged = d > 2;
      switch (button) {
        case 0:
          // #1013: an icon under the cursor takes the left-click before the
          // node it sits on (hoveredNode is still set — see GraphRenderer).
          if (!dragged && hoveredAffordance && onNodeAffordance) {
            onNodeAffordance(hoveredAffordance.uid, hoveredAffordance.id, e);
          } else if (!dragged && hoveredNodeUID && onNodeClick) {
            onNodeClick(hoveredNodeUID);
          } else if (!dragged && hoveredLinkUID && onEdgeClick) {
            onEdgeClick(hoveredLinkUID);
          } else if (
            !dragged &&
            !hoveredNodeUID &&
            !hoveredLinkUID &&
            onStageClick
          ) {
            onStageClick();
          }
          break;
        case 2:
          if (!dragged && hoveredNodeUID && onNodeRightClick) {
            onNodeRightClick(hoveredNodeUID, e);
          } else if (!dragged && hoveredLinkUID && onEdgeRightClick) {
            onEdgeRightClick(hoveredLinkUID, e);
          } else if (!dragged && !hoveredNodeUID && !hoveredLinkUID) {
            onNodeRightClick && onNodeRightClick(null, e);
            onEdgeRightClick && onEdgeRightClick(null, e);
          }
          break;
      }
    };

    const AppContent = (
      <RootStoreContext.Provider value={rootStore}>
        <div
          ref={containerRef}
          style={{
            width: "100%",
            height: "100%",
          }}
        >
          <div style={{ width: dimensions.width, height: dimensions.height }}>
            <Canvas
              // Render on demand only (#907 Task 4): frames are requested by
              // the sim tick (store.invalidateFrame), mousemove (raycast hook),
              // OrbitControls and React tree updates — idle GPU cost is zero.
              // Accepted trade-off: the Stars twinkle freezes while idle.
              frameloop="demand"
              camera={{
                fov: 75,
                near: 0.01,
                far: 10000,
                position: [0, 0, 45],
              }}
              style={{ width: dimensions.width, height: dimensions.height }}
              onMouseDown={handleMouseDown}
              onMouseUp={handleMouseUp}
            >
              <GraphRenderer />
              {showStats && <Stats />}
              {showStats && <RenderInfoProbe />}
              {/*<directionalLight
                color="orange"
                intensity={0.35}
                position={new THREE.Vector3(0, -1, 0)}
              />
              <directionalLight color="blue" intensity={0.35} />
              <ambientLight color="white" intensity={0.8} />*/}
              <ambientLight color="#404040" />
              {/*<directionalLight
                color="white"
                intensity={1.5}
                position={new THREE.Vector3(1, 1, 1)}
              />
              <directionalLight
                color="white"
                intensity={4.5}
                position={new THREE.Vector3(0, 1, 0)}
              />*/}
              <Stars
                radius={100}
                depth={375}
                count={1000}
                factor={4}
                saturation={0}
                fade
                speed={2}
              />
            </Canvas>
          </div>
        </div>
      </RootStoreContext.Provider>
    );

    return AppContent;
  },
);

export default App;
