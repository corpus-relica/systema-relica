import type { Uid } from "@relica/types";
import React, { useRef, useEffect } from "react";
// @ts-ignore
import * as THREE from "three";
import { observer } from "mobx-react";
import { useThree } from "@react-three/fiber";
import CameraDriver from "./camera/CameraDriver";

import { useStores } from "./context/RootStoreContext";

import { NodeData, EdgeData } from "./types";

import NodeLabel from "./Node";
import PositionsDriver from "./PositionsDriver";
import LinksInstanced, { LinkLabel } from "./LinksInstanced";
import UnaryLink, { UnaryCluster } from "./UnaryLink";

import LayoutGuides from "./LayoutGuides";
import { edgeInteraction } from "./interactionAppearance";

import useMouseRaycast from "./useMouseRaycast";
import { uidFraction } from "./uidSeed";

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

const GraphRenderer: React.FC = observer(() => {
  const {
    nodeData,
    edgeData,
    selectedEdge,
    output,
    hoveredLink,
    setHoveredLink,
    unsetHoveredLink,
    hoveredNode,
    setHoveredNode,
    unsetHoveredNode,
    isPointerOnAffordanceStrip,
    setInvalidate,
  } = useStores();
  const { invalidate } = useThree();

  // frameloop="demand" (#907 Task 4): hand r3f's invalidate to the store so
  // the sim's own rAF loop can request canvas frames per physics tick.
  useEffect(() => {
    setInvalidate(invalidate);
    return () => setInvalidate(null);
  }, [invalidate, setInvalidate]);

  // Scope hover raycasting to the graph subtree — excludes Stars/fog (#907 Task 3)
  const graphGroupRef = useRef<THREE.Group>(null);

  useMouseRaycast(
    (intersected: any) => {
      // #1013: the pointer is on a label's DOM affordance strip — whatever the
      // ray finds under it is irrelevant, and acting on it would unmount the
      // strip mid-hover. Asked of the element's live :hover state, so a strip
      // torn down under the pointer can't leave this stuck.
      if (isPointerOnAffordanceStrip()) return;
      if (intersected) {
        // #908 Task 2: instanced meshes carry ONE userData for N instances —
        // they stamp userData.resolveUid(instanceId) instead of a per-object
        // userData.uid; per-object pieces (labels, unary links) keep .uid.
        const ud = intersected.object.userData;
        const uid: Uid | undefined =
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
            console.warn(
              "[3d-graph-ui] raycast hit object with unknown userData.type:",
              ud.type,
            );
        }
      } else {
        // No object is currently intersected by the mouse
        if (hoveredLink !== null) {
          unsetHoveredLink();
        }
        if (hoveredNode !== null) {
          unsetHoveredNode();
        }
      }
    },
    { root: graphGroupRef },
  );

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
          const base = output.edges.get(id);
          if (!base) return null;
          const appearance = edgeInteraction(
            base,
            hovered,
            selectedEdge === id,
          );
          // A stable offset per node: "0." + a UID is NaN for "#34E-1" (#33).
          const offset = uidFraction(source);
          return (
            <UnaryLink
              hovered={hovered}
              pos={[0, 0, 0]}
              linksLength={links.length}
              key={id}
              idx={idx}
              offset={offset}
              id={id}
              appearance={appearance}
              nodeExtent={output.nodes.get(source)?.extent ?? 0}
              label={label}
            />
          );
        })}
      </UnaryCluster>
    );
  });

  return (
    <>
      <CameraDriver />
      <group ref={graphGroupRef}>
        <PositionsDriver />
        <LayoutGuides />
        {Array.from(nodeData.values()).map((node: NodeData) => {
          const { id, name }: NodeData = node;
          const appearance = output.nodes.get(id);
          if (!appearance) return null;
          return (
            <NodeLabel
              key={id}
              id={id}
              name={name}
              appearance={appearance}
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
