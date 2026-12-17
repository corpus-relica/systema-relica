import type { Uid } from "@relica/types";
import * as THREE from "three";
import type { EdgeData, Position } from "./types";
import type LayoutOutput from "./layouts/LayoutOutput";
import type CameraDepthLens from "./camera/CameraDepthLens";
import { edgeInteraction } from "./interactionAppearance";
import { MEDIUM_RADIUS } from "./constants";

export const CURVE_SEGMENTS = 16;
export const linkUidAt = (
  edges: readonly EdgeData[],
  instance: number,
  segments = 1,
) => edges[Math.floor(instance / segments)]?.id;
const up = new THREE.Vector3(0, 1, 0),
  a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  direction = new THREE.Vector3(),
  middle = new THREE.Vector3(),
  size = new THREE.Vector3();
const quaternion = new THREE.Quaternion(),
  matrix = new THREE.Matrix4(),
  color = new THREE.Color();
const samples: Position[] = Array.from({ length: CURVE_SEGMENTS + 1 }, () => ({
  x: 0,
  y: 0,
  z: 0,
}));
const cumulative = new Float64Array(CURVE_SEGMENTS + 1);

/** Project the existing straight edge through the focus lens, never construct
 * a new layout path. One instanced shaft/hit segment per sample and arrow per fact.
 * Trim by displayed arc length, keeping arrowheads and picking on the curve.
 */
export function writeProjectedLinks(
  edges: readonly EdgeData[],
  count: number,
  output: LayoutOutput,
  hovered: Uid | null,
  selected: Uid | null,
  shaft: THREE.InstancedMesh,
  hit: THREE.InstancedMesh,
  cone: THREE.InstancedMesh,
  alpha: THREE.InstancedBufferAttribute[],
  hoveredNode: Uid | null,
  selectedNode: Uid | null,
  projection: CameraDepthLens,
) {
  let translucent = false;
  for (let i = 0; i < count; i++) {
    const edge = edges[i],
      source = projection.source.getPositionOf(edge.source),
      target = projection.source.getPositionOf(edge.target),
      base = output.edges.get(edge.id);
    if (!source || !target || !base) {
      matrix.makeScale(0, 0, 0);
      for (let j = 0; j < CURVE_SEGMENTS; j++) {
        shaft.setMatrixAt(i * CURVE_SEGMENTS + j, matrix);
        hit.setMatrixAt(i * CURVE_SEGMENTS + j, matrix);
      }
      cone.setMatrixAt(i, matrix);
      continue;
    }
    cumulative[0] = 0;
    for (let j = 0; j <= CURVE_SEGMENTS; j++) {
      const t = j / CURVE_SEGMENTS;
      samples[j] = projection.project({
        x: source.x + (target.x - source.x) * t,
        y: source.y + (target.y - source.y) * t,
        z: source.z + (target.z - source.z) * t,
      });
      if (j)
        cumulative[j] =
          cumulative[j - 1] +
          Math.hypot(
            samples[j].x - samples[j - 1].x,
            samples[j].y - samples[j - 1].y,
            samples[j].z - samples[j - 1].z,
          );
    }
    const start =
      (output.nodes.get(edge.source)?.extent ?? 0) *
      projection.scaleAt(edge.source);
    const end =
      cumulative[CURVE_SEGMENTS] -
      (output.nodes.get(edge.target)?.extent ?? 0) *
        projection.scaleAt(edge.target);
    const appearance = edgeInteraction(
      base,
      hovered === edge.id,
      selected === edge.id,
      [hoveredNode, selectedNode].some(
        (uid) => uid !== null && (uid === edge.source || uid === edge.target),
      ),
    );
    translucent ||= appearance.opacity < 1;
    color.set(appearance.color);
    let arrow = false;
    for (let j = 0; j < CURVE_SEGMENTS; j++) {
      const index = i * CURVE_SEGMENTS + j,
        lo = Math.max(start, cumulative[j]),
        hi = Math.min(end, cumulative[j + 1]);
      const span = cumulative[j + 1] - cumulative[j];
      if (hi <= lo || span < 1e-9) {
        matrix.makeScale(0, 0, 0);
        shaft.setMatrixAt(index, matrix);
        hit.setMatrixAt(index, matrix);
        continue;
      }
      a.copy(samples[j]).lerp(
        b.copy(samples[j + 1]),
        (lo - cumulative[j]) / span,
      );
      b.copy(samples[j]).lerp(
        middle.copy(samples[j + 1]),
        (hi - cumulative[j]) / span,
      );
      direction.subVectors(b, a).normalize();
      quaternion.setFromUnitVectors(up, direction);
      middle.addVectors(a, b).multiplyScalar(0.5);
      size.set(appearance.width, hi - lo, appearance.width);
      matrix.compose(middle, quaternion, size);
      shaft.setMatrixAt(index, matrix);
      const hitWidth = Math.max(1, appearance.width / MEDIUM_RADIUS);
      size.set(hitWidth, hi - lo, hitWidth);
      matrix.compose(middle, quaternion, size);
      hit.setMatrixAt(index, matrix);
      alpha[0].setX(index, appearance.opacity);
      shaft.setColorAt(index, color);
      // The last visible segment supplies the arrow position and tangent.
      const arrowScale = Math.max(0.2, appearance.width / 0.05);
      size.setScalar(arrowScale);
      matrix.compose(b, quaternion, size);
      cone.setMatrixAt(i, matrix);
      arrow = true;
    }
    if (!arrow) {
      matrix.makeScale(0, 0, 0);
      cone.setMatrixAt(i, matrix);
    }
    alpha[1].setX(i, appearance.opacity);
    cone.setColorAt(i, color);
  }
  shaft.count = hit.count = count * CURVE_SEGMENTS;
  cone.count = count;
  for (const attribute of alpha) attribute.needsUpdate = true;
  for (const mesh of [shaft, cone]) {
    const material = mesh.material as THREE.MeshBasicMaterial;
    if (material.transparent !== translucent) {
      material.transparent = translucent;
      material.depthWrite = !translucent;
      material.needsUpdate = true;
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  for (const mesh of [shaft, hit, cone]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingSphere = null;
  }
}
