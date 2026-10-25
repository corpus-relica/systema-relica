import React, { useRef, useState, useMemo, useEffect } from "react";
import * as THREE from "three";
import { observer } from "mobx-react";
import { useFrame } from "@react-three/fiber";
import { Billboard, Text } from "@react-three/drei";
import { useStores } from "./context/RootStoreContext";
import type PositionStore from "./stores/PositionStore";
import type LayoutOutput from "./layouts/LayoutOutput";
import { edgeInteraction } from "./interactionAppearance";
import { instanceOpacityMaterial } from "./instanceOpacity";
import { EdgeData } from "./types";
import {
  MEDIUM_RADIUS,
  CONE_RADIUS,
  CONE_HEIGHT,
  CONE_SEGMENTS,
  CYLINDER_SEGMENTS,
  CYLINDER_SEGMENTS_COMPLEX,
  TEXT_FONT_SIZE,
  TEXT_Z_OFFSET,
} from "./constants";
import { TEXT_HIGHLIGHT_COLOR } from "./colors";
import type CameraDepthLens from "./camera/CameraDepthLens";
import {
  CURVE_SEGMENTS,
  linkUidAt,
  writeProjectedLinks,
} from "./ProjectedLinks";

// #908 Task 3: ALL binary edges render as three InstancedMeshes — visible
// shafts (unit cylinder, per-instance width/length/orientation via matrix,
// per-instance palette color), an invisible fat hit-cylinder set (three.js
// raycasting ignores `visible=false`, the same trick the old per-edge hit
// mesh relied on), and arrowhead cones. Replaces ~3×E meshes with 3 draw
// calls (one of which never renders).
//
// Positions are read imperatively from the shared displayed position array inside
// useFrame — shared scratch objects are correct here (nothing crosses into
// JSX props, so the #907 reference-diffing trap does not apply).

const MIN_LENGTH = 0.001;
const INITIAL_EDGE_CAPACITY = 256;

const UP = new THREE.Vector3(0, 1, 0);
const _src = new THREE.Vector3();
const _tgt = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat = new THREE.Matrix4();
const _color = new THREE.Color();

/** Shared geometry path used by the frame loop and regression tests. */
export function writeLinkInstances(
  list: readonly EdgeData[],
  count: number,
  positions: PositionStore,
  output: LayoutOutput,
  hoveredLink: number | null,
  selectedEdge: number | null,
  shaft: THREE.InstancedMesh,
  hit: THREE.InstancedMesh,
  cone: THREE.InstancedMesh,
  alpha: THREE.InstancedBufferAttribute[],
  hoveredNode: number | null = null,
  selectedNode: number | null = null,
  projection?: CameraDepthLens,
) {
  if (projection?.enabled) {
    writeProjectedLinks(
      list,
      count,
      output,
      hoveredLink,
      selectedEdge,
      shaft,
      hit,
      cone,
      alpha,
      hoveredNode,
      selectedNode,
      projection,
    );
    return;
  }
  const P = positions.positions;

  let translucent = false;
  for (let i = 0; i < count; i++) {
    const e = list[i];
    const s = positions.slotOf(e.source);
    const t = positions.slotOf(e.target);
    const base = output.edges.get(e.id);
    if (s === undefined || t === undefined || !base) {
      _mat.makeScale(0, 0, 0);
      shaft.setMatrixAt(i, _mat);
      hit.setMatrixAt(i, _mat);
      cone.setMatrixAt(i, _mat);
      continue;
    }
    _src.set(P[s * 3], P[s * 3 + 1], P[s * 3 + 2]);
    _tgt.set(P[t * 3], P[t * 3 + 1], P[t * 3 + 2]);
    _dir.subVectors(_tgt, _src);
    const dist = _dir.length() || MIN_LENGTH;
    _dir.divideScalar(dist);
    _quat.setFromUnitVectors(UP, _dir);
    _mid.addVectors(_src, _tgt).multiplyScalar(0.5);

    const hovered = hoveredLink === e.id;
    const selected = selectedEdge === e.id;
    const appearance = edgeInteraction(
      base,
      hovered,
      selected,
      [hoveredNode, selectedNode].some(
        (uid) => uid !== null && (uid === e.source || uid === e.target),
      ),
    );
    const width = appearance.width;
    translucent ||= appearance.opacity < 1;
    const sourceExtent = output.nodes.get(e.source)?.extent ?? 0;
    const targetExtent = output.nodes.get(e.target)?.extent ?? 0;
    // Asymmetric node extents shift the shortened shaft's midpoint.
    _mid
      .copy(_src)
      .addScaledVector(_dir, (dist + sourceExtent - targetExtent) * 0.5);

    _scale.set(
      width,
      Math.max(dist - sourceExtent - targetExtent, MIN_LENGTH),
      width,
    );
    _mat.compose(_mid, _quat, _scale);
    shaft.setMatrixAt(i, _mat);

    _scale.set(
      Math.max(1, width / MEDIUM_RADIUS),
      Math.max(dist - sourceExtent - targetExtent, MIN_LENGTH),
      Math.max(1, width / MEDIUM_RADIUS),
    );
    _mat.compose(_mid, _quat, _scale);
    hit.setMatrixAt(i, _mat);

    _pos.copy(_tgt).addScaledVector(_dir, -targetExtent);
    const arrowScale = Math.max(0.2, width / 0.05);
    _scale.set(arrowScale, arrowScale, arrowScale);
    _mat.compose(_pos, _quat, _scale);
    cone.setMatrixAt(i, _mat);

    _color.set(appearance.color);
    alpha[0].setX(i, appearance.opacity);
    alpha[1].setX(i, appearance.opacity);
    shaft.setColorAt(i, _color);
    cone.setColorAt(i, _color);
  }

  alpha.forEach((attribute) => {
    attribute.needsUpdate = true;
  });
  for (const mesh of [shaft, cone]) {
    const material = mesh.material as THREE.MeshBasicMaterial;
    if (material.transparent !== translucent) {
      material.transparent = translucent;
      material.depthWrite = !translucent;
      material.needsUpdate = true;
    }
  }
  shaft.count = count;
  hit.count = count;
  cone.count = count;
  shaft.instanceMatrix.needsUpdate = true;
  hit.instanceMatrix.needsUpdate = true;
  cone.instanceMatrix.needsUpdate = true;
  if (shaft.instanceColor) shaft.instanceColor.needsUpdate = true;
  if (cone.instanceColor) cone.instanceColor.needsUpdate = true;
  // InstancedMesh.raycast early-outs on a boundingSphere it computes ONCE
  // (lazily, at the first raycast) and never invalidates on matrix writes —
  // left stale it freezes at the first-mousemove layout (or a degenerate
  // origin point if that beats the first matrix write), silently killing
  // edge hover/click forever (#917). Null it whenever matrices change so
  // the next raycast recomputes; rendering never reads it (frustumCulled
  // is false on all three meshes).
  shaft.boundingSphere = null;
  hit.boundingSphere = null;
  cone.boundingSphere = null;
}

const LinksInstanced: React.FC = observer(() => {
  const rootStore = useStores();
  const {
    edgeData,
    output,
    displayPositions: positions,
    viewProjection,
    cameraLens,
  } = rootStore;
  const segments = cameraLens ? CURVE_SEGMENTS : 1;
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;

  // Structural edge list (binary only — self-loops are UnaryLink territory).
  // Rebuilt on observer re-renders (edge add/remove/re-express); the ref hands
  // the CURRENT list to useFrame and to instanceId→uid hover resolution.
  const edges: EdgeData[] = [];
  edgeData.forEach((e) => {
    if (e.source !== e.target) edges.push(e);
  });

  const edgesRef = useRef<EdgeData[]>(edges);
  edgesRef.current = edges;
  // Any observer render may mean new structure/colors — refresh buffers on
  // the next frame even if the sim is asleep (React updates auto-invalidate).
  const dirtyRef = useRef(true);
  dirtyRef.current = true;

  // Instance capacity grows by doubling; meshes are re-created (keyed) on
  // growth. Render-phase setState is the sanctioned derived-state pattern.
  const [capacity, setCapacity] = useState(INITIAL_EDGE_CAPACITY);
  if (edges.length > capacity) {
    setCapacity((cap) => Math.max(cap * 2, edges.length));
  }

  const shaftRef = useRef<THREE.InstancedMesh>(null);
  const hitRef = useRef<THREE.InstancedMesh>(null);
  const coneRef = useRef<THREE.InstancedMesh>(null);

  // One userData for N instances — hover resolves uid via instanceId (#908 T2)
  const linkUserData = useMemo(
    () => ({
      type: "link",
      resolveUid: (instanceId: number) =>
        linkUidAt(edgesRef.current, instanceId, segmentsRef.current),
    }),
    [],
  );
  const coneUserData = useMemo(
    () => ({
      type: "link",
      resolveUid: (instanceId: number) =>
        linkUidAt(edgesRef.current, instanceId),
    }),
    [],
  );

  useEffect(() => {
    // matrices/colors mutate every sim tick — hint the GPU
    [shaftRef, hitRef, coneRef].forEach((ref) => {
      ref.current?.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    });
    dirtyRef.current = true;
  }, [capacity, segments]);

  const materials = useMemo(
    () => [instanceOpacityMaterial(), instanceOpacityMaterial()],
    [],
  );
  useEffect(
    () => () => materials.forEach((material) => material.dispose()),
    [materials],
  );
  const alpha = useMemo(
    () => [
      new THREE.InstancedBufferAttribute(
        new Float32Array(capacity * segments).fill(1),
        1,
      ),
      new THREE.InstancedBufferAttribute(new Float32Array(capacity).fill(1), 1),
    ],
    [capacity, segments],
  );
  const lastOutputRevision = useRef(-1);
  const lastVersion = useRef(-1);
  const lastLensRevision = useRef(-1);
  const lastHovered = useRef<number | null>(null);
  const lastSelected = useRef<number | null>(null);
  const lastHoveredNode = useRef<number | null>(null);
  const lastSelectedNode = useRef<number | null>(null);

  useFrame(() => {
    const shaft = shaftRef.current;
    const hit = hitRef.current;
    const cone = coneRef.current;
    if (!shaft || !hit || !cone) return;

    // observable reads inside useFrame are untracked — hover/selection are
    // therefore change-detected HERE (they don't re-render this observer, so
    // dirtyRef alone would miss them and the recolor would be skipped).
    const version = positions.positionsVersion;
    const lensRevision = cameraLens ? viewProjection.revision : -1;
    const hoveredLink = rootStore.hoveredLink;
    const selectedEdge = rootStore.selectedEdge;
    const hoveredNode = rootStore.hoveredNode;
    const selectedNode = rootStore.selectedNode;
    if (
      !dirtyRef.current &&
      version === lastVersion.current &&
      lensRevision === lastLensRevision.current &&
      output.revision === lastOutputRevision.current &&
      hoveredLink === lastHovered.current &&
      selectedEdge === lastSelected.current &&
      hoveredNode === lastHoveredNode.current &&
      selectedNode === lastSelectedNode.current
    ) {
      return;
    }
    lastVersion.current = version;
    lastLensRevision.current = lensRevision;
    lastOutputRevision.current = output.revision;
    lastHovered.current = hoveredLink;
    lastSelected.current = selectedEdge;
    lastHoveredNode.current = hoveredNode;
    lastSelectedNode.current = selectedNode;
    dirtyRef.current = false;

    const list = edgesRef.current;
    const count = Math.min(list.length, capacity);
    writeLinkInstances(
      list,
      count,
      positions,
      output,
      hoveredLink,
      selectedEdge,
      shaft,
      hit,
      cone,
      alpha,
      hoveredNode,
      selectedNode,
      cameraLens ? viewProjection : undefined,
    );
  });

  return (
    <>
      <instancedMesh
        key={`shaft-${capacity}-${segments}`}
        ref={shaftRef}
        // @ts-ignore r3f accepts undefined geometry/material args for children
        args={[undefined, undefined, capacity * segments]}
        frustumCulled={false}
        userData={linkUserData}
        material={materials[0]}
      >
        <cylinderGeometry args={[1, 1, 1, CYLINDER_SEGMENTS]}>
          <primitive attach="attributes-instanceOpacity" object={alpha[0]} />
        </cylinderGeometry>
      </instancedMesh>
      <instancedMesh
        key={`hit-${capacity}-${segments}`}
        ref={hitRef}
        // @ts-ignore
        args={[undefined, undefined, capacity * segments]}
        frustumCulled={false}
        userData={linkUserData}
        visible={false}
      >
        <cylinderGeometry
          args={[MEDIUM_RADIUS, MEDIUM_RADIUS, 1, CYLINDER_SEGMENTS_COMPLEX]}
        />
        <meshBasicMaterial />
      </instancedMesh>
      <instancedMesh
        key={`cone-${capacity}`}
        ref={coneRef}
        // @ts-ignore
        args={[undefined, undefined, capacity]}
        frustumCulled={false}
        userData={coneUserData}
        material={materials[1]}
      >
        <coneGeometry args={[CONE_RADIUS, CONE_HEIGHT, CONE_SEGMENTS]}>
          <primitive attach="attributes-instanceOpacity" object={alpha[1]} />
        </coneGeometry>
      </instancedMesh>
    </>
  );
});

// Hover/selection label for ONE binary edge — the only per-edge React piece
// left. Position follows the edge midpoint imperatively (ref + useFrame), so
// label text/mount is React's job but per-frame motion never re-renders.
export const LinkLabel: React.FC<{ uid: number | null }> = observer(
  ({ uid }) => {
    const { edgeData, positions, cameraLens, viewProjection } = useStores();
    const groupRef = useRef<THREE.Group>(null);

    const edge = uid != null ? edgeData.get(uid) : undefined;

    useFrame(() => {
      if (!groupRef.current || !edge) return;
      const s = positions.slotOf(edge.source);
      const t = positions.slotOf(edge.target);
      if (s === undefined || t === undefined) return;
      const P = positions.positions;
      const middle = {
        x: (P[s * 3] + P[t * 3]) * 0.5,
        y: (P[s * 3 + 1] + P[t * 3 + 1]) * 0.5,
        z: (P[s * 3 + 2] + P[t * 3 + 2]) * 0.5,
      };
      const p = cameraLens ? viewProjection.project(middle) : middle;
      groupRef.current.position.set(p.x, p.y, p.z);
    });

    if (!edge || edge.source === edge.target) return null;

    const userData = { uid: edge.id, type: "link" };

    return (
      <Billboard ref={groupRef} follow>
        <Text
          userData={userData}
          fontSize={TEXT_FONT_SIZE}
          color={TEXT_HIGHLIGHT_COLOR}
          anchorX="center"
          anchorY="middle"
          position={[0, 0, TEXT_Z_OFFSET]}
        >
          {edge.label}
        </Text>
      </Billboard>
    );
  },
);

export default LinksInstanced;
