import React, { useEffect, useState, useRef } from "react";
// @ts-ignore
import * as THREE from "three";

import { Canvas, useThree } from "@react-three/fiber";
import { Stats, Stars } from "@react-three/drei";
import { NodeData, EdgeData, Fact } from "./types";
import GraphRenderer from "./GraphRenderer";

import RootStoreContext, { useStores } from "./context/RootStoreContext";
import RootStore from "./stores/RootStore";
import { observer } from "mobx-react";
import { toJS } from "mobx";

// Import overlay system components
import { OverlayProvider, OverlayRenderer, Overlay3DRenderer } from "./overlays";

export interface AppProps {
  categories: Array<{ uid: number; name: string; descendants: Array<number> }>;
  facts: Fact[];
  onNodeClick: (id: number) => void | null;
  onStageClick: () => void | null;
  onNodeRightClick: (uid: number | null, e: MouseEvent) => void | null;
  onEdgeRollOver?: (id: number) => void | null;
  onEdgeRollOut?: (id: number) => void | null;
  onEdgeClick?: (id: number) => void | null;
  onEdgeRightClick?: (uid: number | null, e: MouseEvent) => void | null;
  selectedNode: number | null;
  selectedEdge: number | null;
  paletteMap: Map<number, string> | null;
  /** Enable overlay system (default: false for backward compatibility) */
  enableOverlays?: boolean;
  /** Mount the drei FPS/stats widget (default: false) */
  showStats?: boolean;
}

interface MouseEvent {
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
        gl.info.render.triangles
      );
    }, 5000);
    return () => clearInterval(timer);
  }, [gl]);
  return null;
};

const App: React.FC<AppProps> = observer(
  ({
    categories,
    facts,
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
    enableOverlays = false,
    showStats = false,
  }: AppProps) => {
    const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
    const containerRef = useRef(null);

    // #907 Task 7: store is per-mount (was a module singleton — state survived
    // unmounts by accident, two graph instances were impossible, and the prop
    // writes below ran in the render body, i.e. MobX mutations during React
    // render). Layout persistence across remounts is preserved deliberately
    // via nodePositionCache (flushed on unmount, seeded in addEntity).
    const [rootStore] = useState(() => new RootStore());

    useEffect(() => {
      return () => {
        // #908 Task 1: the typed array is the position truth now
        rootStore.simulationStore.flushPositionsToCache();
      };
    }, [rootStore]);

    // Prop→store syncs. Declared BEFORE the facts sync effect: on first mount
    // effects run in declaration order, so categories/palette are in place
    // before nodes/edges are added and colored.
    useEffect(() => {
      if (categories.length > 0) rootStore.setCategories(categories);
    }, [rootStore, categories]);

    useEffect(() => {
      rootStore.setPaletteMap(paletteMap);
    }, [rootStore, paletteMap]);

    useEffect(() => {
      rootStore.setSelectedNode(selectedNode);
    }, [rootStore, selectedNode]);

    useEffect(() => {
      rootStore.setSelectedEdge(selectedEdge);
    }, [rootStore, selectedEdge]);

    useEffect(() => {
      // O(N+E+F) sync (#907 Task 6): membership Sets up front — this was
      // facts.find() inside per-edge and per-node loops (O(E×F + N×F)), and it
      // fires on nearly every FactDataStore mutation (the facts array identity
      // is replaced wholesale upstream).
      const factUids = new Set<number>();
      const endpointUids = new Set<number>();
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

        if (!rootStore.nodeData.has(lh_object_uid)) {
          rootStore.addNode({
            id: lh_object_uid,
            name: lh_object_name,
            val: 0.25,
          });
        } else {
          rootStore.updateNodeName(lh_object_uid, lh_object_name);
        }
        if (!rootStore.nodeData.has(rh_object_uid)) {
          rootStore.addNode({
            id: rh_object_uid,
            name: rh_object_name,
            val: 0.25,
          });
        } else {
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
            rel_type_name,
            lh_object_uid,
            rh_object_uid,
            rel_type_uid
          );
        }
      });
    }, [rootStore, facts]);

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

      return () => {
        window.removeEventListener("resize", handleResize);
      };
    }, []);

    const mouse = useRef({ x: 0, y: 0 });
    const handleMouseDown = (e: MouseEvent) => {
      const { button } = e;
      mouse.current = { x: e.clientX, y: e.clientY };
      switch (button) {
        case 0:
          console.log("mouse down Left click");
          break;
        case 1:
          console.log("mouse down Middle click");
          break;
        case 2:
          console.log("mouse down Right click");
          break;
        default:
          console.log("mouse down Unknown click");
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      const hoveredNodeUID = rootStore.hoveredNode;
      const hoveredLinkUID = rootStore.hoveredLink;
      const { button } = e;
      const dx = e.clientX - mouse.current.x;
      const dy = e.clientY - mouse.current.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const dragged = d > 2;
      switch (button) {
        case 0:
          console.log("mouse up Left click");
          if (!dragged && hoveredNodeUID && onNodeClick) {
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
        case 1:
          console.log("mouse up Middle click");
          break;
        case 2:
          console.log("mouse up Right click", hoveredNodeUID, hoveredLinkUID);
          if (!dragged && hoveredNodeUID && onNodeRightClick) {
            onNodeRightClick(hoveredNodeUID, e);
          } else if (!dragged && hoveredLinkUID && onEdgeRightClick) {
            onEdgeRightClick(hoveredLinkUID, e);
          } else if (!dragged && !hoveredNodeUID && !hoveredLinkUID) {
            onNodeRightClick && onNodeRightClick(null, e);
            onEdgeRightClick && onEdgeRightClick(null, e);
          }
          break;
        default:
          console.log("mouse up Unknown click");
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
              onPointerDown={() => rootStore.setIsRunning(false)}
              onWheel={() => rootStore.setIsRunning(false)}
              onMouseDown={handleMouseDown}
              onMouseUp={handleMouseUp}
              onClick={(e) => {
                console.log("MIKEYFICKEY CLICK!!");
                console.log(e);
              }}
            >
              <GraphRenderer enableOverlays={enableOverlays} />
              {enableOverlays && <Overlay3DRenderer />}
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
              <fog attach="fog" args={["#000000", 25, 100]} />
            </Canvas>
          </div>
          {/* Render overlay system outside Canvas - handles both HTML and 3D overlays */}
          {enableOverlays && (
            <>
              <OverlayRenderer />
            </>
          )}
        </div>
      </RootStoreContext.Provider>
    );

    // Conditionally wrap with OverlayProvider if overlays are enabled
    if (enableOverlays) {
      return (
        <OverlayProvider>
          {AppContent}
        </OverlayProvider>
      );
    } else {
      return AppContent;
    }
  }
);

export default App;
