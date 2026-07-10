import React, { useRef, useEffect } from "react";
// @ts-ignore
import * as THREE from "three";
import { observer } from "mobx-react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";

import { useStores } from "./context/RootStoreContext";

import { NodeData, EdgeData } from "./types";

import NodeLabel from "./Node";
import PositionsDriver from "./PositionsDriver";
import LinksInstanced, { LinkLabel } from "./LinksInstanced";
import UnaryLink, { UnaryCluster } from "./UnaryLink";

import useMouseRaycast from "./useMouseRaycast";

export interface GraphRendererProps {
  /** Enable overlay integration (default: false) */
  enableOverlays?: boolean;
}

const CAMERA_TARGET_DISTANCE = 20;
const CAMERA_MAX_DISTANCE = 85;
const CAMERA_MIN_DISTANCE = 15;

// camera-follow scratch vectors — never cross into JSX props
const _target = new THREE.Vector3();
const _follow = new THREE.Vector3();

type GroupedEdges = {
  [key: string]: EdgeData[];
};

function groupEdgesBySourceAndTarget(edges: EdgeData[]): GroupedEdges {
  const groupedEdges: GroupedEdges = {};

  edges.forEach((edge) => {
    const key: string = `${edge.source}-${edge.target}`;
    if (!groupedEdges[key]) {
      groupedEdges[key] = [];
    }
    groupedEdges[key].push(edge);
  });

  return groupedEdges;
}

const GraphRenderer: React.FC<GraphRendererProps> = observer(({ enableOverlays = false }) => {
  const {
    wake: wakeSimulation,
    nodeData,
    edgeData,
    isRunning,
    selectedNode,
    selectedEdge,
    paletteMap,
    hoveredLink,
    setHoveredLink,
    unsetHoveredLink,
    getNodeColor,
    hoveredNode,
    setHoveredNode,
    unsetHoveredNode,
    setInvalidate,
    simulationStore,
  } = useStores();
  const { camera, invalidate } = useThree();

  // frameloop="demand" (#907 Task 4): hand r3f's invalidate to the store so
  // the sim's own rAF loop can request canvas frames per physics tick.
  useEffect(() => {
    setInvalidate(invalidate);
    return () => setInvalidate(null);
  }, [invalidate, setInvalidate]);

  // Scope hover raycasting to the graph subtree — excludes Stars/fog (#907 Task 3)
  const graphGroupRef = useRef<THREE.Group>(null);

  useMouseRaycast((intersected: any) => {
    if (intersected) {
      // #908 Task 2: instanced meshes carry ONE userData for N instances —
      // they stamp userData.resolveUid(instanceId) instead of a per-object
      // userData.uid; per-object pieces (labels, unary links) keep .uid.
      const ud = intersected.object.userData;
      const uid: number | undefined =
        typeof ud.resolveUid === "function" && intersected.instanceId != null
          ? ud.resolveUid(intersected.instanceId)
          : ud.uid;
      switch (ud.type) {
        case "node":
          if (uid !== undefined && hoveredNode !== uid) {
            setHoveredNode(uid);
            unsetHoveredLink();
          }
          break;
        case "link":
          if (uid !== undefined && hoveredLink !== uid) {
            setHoveredLink(uid);
            unsetHoveredNode();
          }
          break;
        default:
          console.log("Unknown object type");
      }
    } else {
      // No object is currently intersected by the mouse
      // console.log("No intersections");
      if (hoveredLink !== null) {
        unsetHoveredLink();
      }
      if (hoveredNode !== null) {
        unsetHoveredNode();
      }
    }
  }, { root: graphGroupRef });

  //@ts-ignore
  const controlsRef = useRef<OrbitControls>(null);

  // Initialize graph overlays if enabled (dynamic import to avoid circular dependencies)
  const [graphOverlays, setGraphOverlays] = React.useState<any>(null);
  
  React.useEffect(() => {
    if (enableOverlays) {
      import("./overlays/hooks/useGraphOverlays").then(({ useGraphOverlays }) => {
        // This is a bit of a hack, but we need to avoid circular imports
        // In a real implementation, the overlay hooks would be used directly in the component
        console.log('Overlay system enabled for GraphRenderer');
      });
    }
  }, [enableOverlays]);

  useEffect(() => {
    // selecting a node wakes the sim so the camera-follow below runs
    if (selectedNode) wakeSimulation();
  }, [selectedNode]);

  // Camera follow (#908 Task 6): reads the selected node's position from the
  // typed array — the per-frame MobX position clones are gone.
  useFrame(() => {
    if (!isRunning) return;
    if (!selectedNode) return;

    const p = simulationStore.getPositionOf(selectedNode);
    if (!p) return;
    const { x, y, z } = p;

    // Place the camera past the node, on the ray from the origin through it
    _target.set(x, y, z);
    const targetDistance = _target.length();
    _follow
      .copy(_target)
      .normalize()
      .multiplyScalar(targetDistance + CAMERA_TARGET_DISTANCE);

    camera.position.lerp(_follow, 0.05);
    controlsRef.current.target.lerp(_target, 0.1);
  });

  // #908 Task 3: unary/binary split by uid identity, not position equality —
  // also fixes the latent first-frame misclassification where every edge sat
  // at the origin default and classified as unary. Binary edges render via
  // LinksInstanced; only self-loops remain per-object.
  const uni: EdgeData[] = [];
  Array.from(edgeData.values()).forEach((link: EdgeData) => {
    if (link.source === link.target) uni.push(link);
  });

  //need to group the unariy links by their source and target,
  // i.e. there may be multiople unary relations on a single node.
  const groupedUni: GroupedEdges = groupEdgesBySourceAndTarget(uni);
  // #908 Task 7: each node's self-loop cluster renders node-RELATIVE inside a
  // UnaryCluster group that the imperative frame loop positions from the
  // typed array — no render-time position reads.
  const selfLinks = Object.keys(groupedUni).map((key: string) => {
    const links: EdgeData[] = groupedUni[key] as EdgeData[];
    const nodeUid = links[0].source;
    return (
      <UnaryCluster key={key} nodeUid={nodeUid}>
        {links.map((link: EdgeData, idx: number) => {
          const { id, type, label, source }: EdgeData = link;
          const hovered: boolean = hoveredLink === id;
          const color: string = hovered
            ? "red"
            : paletteMap.get(type) || "white";
          const offset = parseFloat("0." + source);
          return (
            <UnaryLink
              hovered={hovered}
              pos={[0, 0, 0]}
              linksLength={links.length}
              key={id}
              idx={idx}
              offset={offset}
              id={id}
              color={color}
              label={label}
            />
          );
        })}
      </UnaryCluster>
    );
  });

  return (
    <>
      <OrbitControls
        ref={controlsRef}
        maxDistance={CAMERA_MAX_DISTANCE}
        minDistance={CAMERA_MIN_DISTANCE}
      />
      <group ref={graphGroupRef}>
      <PositionsDriver />
      {Array.from(nodeData.values()).map((node: NodeData) => {
        const { id, name }: NodeData = node;
        const color: string = getNodeColor(id);
        return (
          <NodeLabel
            key={id}
            id={id}
            name={name}
            color={color}
            hovered={hoveredNode === id}
          />
        );
      })}
      <LinksInstanced />
      <LinkLabel uid={hoveredLink} />
      {selectedEdge !== hoveredLink && <LinkLabel uid={selectedEdge} />}
      {selfLinks}
      </group>
    </>
  );
});

export default GraphRenderer;
