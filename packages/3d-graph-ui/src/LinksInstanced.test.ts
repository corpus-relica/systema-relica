import type { Uid } from "@relica/types";
import * as THREE from "three";
import { writeLinkInstances } from "./LinksInstanced";
import { instanceOpacityMaterial } from "./instanceOpacity";
import PositionStore from "./stores/PositionStore";
import LayoutOutput from "./layouts/LayoutOutput";
import type { EdgeData, NodeData } from "./types";
import CameraDepthLens from "./camera/CameraDepthLens";
import { CURVE_SEGMENTS, linkUidAt } from "./ProjectedLinks";
jest.mock("@react-three/drei", () => ({
  Billboard: () => null,
  Text: () => null,
}));

it.each(["depth", "center"] as const)(
  "projects existing edge geometry and picking through %s lens without writing layout positions",
  (mode) => {
    const raw = new PositionStore();
    const nodes = new Map<Uid, NodeData>(
      ["1", "2", "3"].map((id) => [id, { id, name: "", val: 1 }]),
    );
    nodes.forEach((node) => raw.add(node.id));
    raw.write("1", { x: 42, y: -24, z: 0 });
    raw.write("2", { x: 42, y: 24, z: 0 });
    raw.write("3", { x: 0, y: 40, z: 0 });
    const original = raw.capture(),
      sourceRevision = raw.positionsVersion;
    const lens = new CameraDepthLens(raw, () => ({
      center: { x: 0, y: 0, z: 0 },
      radius: 61.8,
    }));
    lens.setMode(mode);
    lens.setEnabled(true);
    lens.updateCamera(
      { x: 0, y: 60, z: 60 },
      { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 },
      180,
    );
    const edge: EdgeData = {
      id: "91",
      source: "1",
      target: "2",
      type: "1",
      label: "",
    };
    const output = new LayoutOutput(raw, {
      nodes,
      edges: new Map([["91", edge]]),
    });
    for (const uid of nodes.keys())
      output.node(uid, {
        scale: 1,
        extent: 0,
        background: "blue",
        text: "white",
        border: null,
      });
    output.edge("91", { width: 0.05, color: "lime", opacity: 1 });
    const mesh = (count: number) =>
      new THREE.InstancedMesh(
        new THREE.CylinderGeometry(1, 1, 1, 4),
        instanceOpacityMaterial(),
        count,
      );
    const shaft = mesh(CURVE_SEGMENTS),
      hit = mesh(CURVE_SEGMENTS),
      cone = mesh(1);
    const alpha = [
      new THREE.InstancedBufferAttribute(new Float32Array(CURVE_SEGMENTS), 1),
      new THREE.InstancedBufferAttribute(new Float32Array(1), 1),
    ];
    writeLinkInstances(
      [edge],
      1,
      lens.positions,
      output,
      null,
      null,
      shaft,
      hit,
      cone,
      alpha,
      null,
      null,
      lens,
    );
    const matrix = new THREE.Matrix4(),
      center = new THREE.Vector3(),
      rotation = new THREE.Quaternion(),
      size = new THREE.Vector3();
    shaft.getMatrixAt(7, matrix);
    matrix.decompose(center, rotation, size);
    const middle = lens.project({ x: 42, y: 0, z: 0 });
    const chordMiddle = new THREE.Vector3()
      .copy(lens.positions.getPositionOf("1")!)
      .add(new THREE.Vector3().copy(lens.positions.getPositionOf("2")!))
      .multiplyScalar(0.5);
    expect(
      new THREE.Vector3().copy(middle).distanceTo(chordMiddle),
    ).toBeGreaterThan(mode === "depth" ? 0.5 : 0.1);
    expect(center.distanceTo(new THREE.Vector3().copy(middle))).toBeLessThan(4);
    hit.updateMatrixWorld();
    const hits = new THREE.Raycaster(
      center.clone().add(new THREE.Vector3(0, 0, 10)),
      new THREE.Vector3(0, 0, -1),
    ).intersectObject(hit);
    expect(hits.length).toBeGreaterThan(0);
    expect(linkUidAt([edge], hits[0].instanceId!, CURVE_SEGMENTS)).toBe("91");
    cone.getMatrixAt(0, matrix);
    matrix.decompose(center, rotation, size);
    expect(
      center.distanceTo(
        new THREE.Vector3().copy(lens.positions.getPositionOf("2")!),
      ),
    ).toBeLessThan(1e-4);
    expect(raw.capture()).toEqual(original);
    expect(raw.positionsVersion).toBe(sourceRevision);
    for (const item of [shaft, hit, cone]) {
      item.geometry.dispose();
      (item.material as THREE.Material).dispose();
    }
  },
);

it("writes variable extent, width and opacity into real instanced geometry; picking follows dense removal", () => {
  const positions = new PositionStore();
  const nodes = new Map<Uid, NodeData>(
    ["1", "2", "3"].map((id) => [id, { id, name: String(id), val: 0.25 }]),
  );
  nodes.forEach((n) => positions.add(n.id));
  positions.write("1", { x: 0, y: 0, z: 0 });
  positions.write("2", { x: 10, y: 0, z: 0 });
  positions.write("3", { x: 20, y: 0, z: 0 });
  const edges = new Map<Uid, EdgeData>([
    ["10", { id: "10", source: "1", target: "2", type: "1", label: "" }],
    ["11", { id: "11", source: "2", target: "3", type: "1", label: "" }],
  ]);
  const output = new LayoutOutput(positions, { nodes, edges });
  for (const uid of nodes.keys())
    output.node(uid, {
      scale: 1,
      extent: Number(uid),
      background: "blue",
      text: "white",
      border: null,
    });
  output.edge("10", { width: 0.2, color: "lime", opacity: 0.25 });
  output.edge("11", { width: 0.1, color: "red", opacity: 1 });
  const shaft = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 3),
    instanceOpacityMaterial(),
    2,
  );
  const hit = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.5, 0.5, 1),
    new THREE.MeshBasicMaterial(),
    2,
  );
  const cone = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.2, 1, 4),
    instanceOpacityMaterial(),
    2,
  );
  const alpha = [0, 1].map(
    () => new THREE.InstancedBufferAttribute(new Float32Array(2), 1),
  );
  const list = [...edges.values()];
  writeLinkInstances(
    list,
    2,
    positions,
    output,
    null,
    null,
    shaft,
    hit,
    cone,
    alpha,
  );
  const matrix = new THREE.Matrix4(),
    position = new THREE.Vector3(),
    scale = new THREE.Vector3(),
    rotation = new THREE.Quaternion();
  shaft.getMatrixAt(0, matrix);
  matrix.decompose(position, rotation, scale);
  expect(position.x).toBeCloseTo(4.5);
  expect(scale.y).toBeCloseTo(7);
  expect(scale.x).toBeCloseTo(0.2);
  expect(alpha[0].getX(0)).toBe(0.25);
  expect(alpha[0].getX(1)).toBe(1);
  expect((shaft.material as THREE.Material).transparent).toBe(true);
  const color = new THREE.Color();
  shaft.getColorAt(0, color);
  expect(color.getHexString()).toBe("00ff00");
  // Middle UID removal swaps tail into its slot. Re-expression keeps the fact UID.
  positions.remove("2");
  nodes.delete("2");
  list[0] = { ...list[0], target: "3" };
  shaft.computeBoundingSphere();
  writeLinkInstances(
    list,
    1,
    positions,
    output,
    "10",
    null,
    shaft,
    hit,
    cone,
    alpha,
  );
  shaft.getMatrixAt(0, matrix);
  matrix.decompose(position, rotation, scale);
  expect(position.x).toBeCloseTo(9);
  expect(scale.y).toBeCloseTo(16);
  expect(scale.x).toBeCloseTo(0.3);
  expect(alpha[0].getX(0)).toBe(1);
  expect(shaft.count).toBe(1);
  expect(shaft.boundingSphere).toBeNull();
  shaft.getColorAt(0, color);
  expect(color.getHexString()).toBe("00ff00");
  expect((shaft.material as THREE.Material).transparent).toBe(false);
  for (const mesh of [shaft, hit, cone]) {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }
});
it("adds per-instance alpha to the installed Three basic shader without dropping color", () => {
  const material = instanceOpacityMaterial();
  const shader = {
    vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
    uniforms: {},
  };
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  expect(shader.vertexShader).toContain("vInstanceOpacity = instanceOpacity;");
  expect(shader.fragmentShader).toContain(
    "diffuseColor.a *= vInstanceOpacity;",
  );
  expect(shader.fragmentShader).toContain("#include <color_fragment>");
  material.dispose();
});

it("renders and raycasts a crossing fact directly from quintessential output", async () => {
  const { quintessentialDefinition } = await import(
    "./layouts/QuintessentialLayoutStrategy"
  );
  const nodes = new Map<Uid, NodeData>(
    ["1", "2"].map((id) => [id, { id, name: "", val: 0.25 }]),
  );
  const fact: EdgeData = {
    id: "123",
    source: "1",
    target: "2",
    type: "4907",
    label: "crossing",
  };
  const edges = new Map([[fact.id, fact]]);
  const positions = new PositionStore();
  nodes.forEach((n) => positions.add(n.id));
  const output = new LayoutOutput(positions, { nodes, edges });
  const strategy = quintessentialDefinition.create(
    quintessentialDefinition.parseOptions(undefined),
  );
  strategy.initialize({
    nodes,
    edges,
    metadata: new Map([
      ["1", { uid: "1", nature: "individual", category: "physical-object" }],
      ["2", { uid: "2", nature: "kind", category: "occurrence" }],
    ]),
    seeds: new Map(["1", "2"].map((uid) => [uid, { x: 0, y: 0, z: 0 }])),
    palette: () => new Map([["4907", "lime"]]),
  });
  strategy.writeOutput(output);
  const shaft = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 3),
    instanceOpacityMaterial(),
    1,
  );
  const hit = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.5, 0.5, 1),
    new THREE.MeshBasicMaterial(),
    1,
  );
  const cone = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.2, 1, 4),
    instanceOpacityMaterial(),
    1,
  );
  const alpha = [0, 1].map(
    () => new THREE.InstancedBufferAttribute(new Float32Array(1), 1),
  );
  writeLinkInstances(
    [fact],
    1,
    positions,
    output,
    null,
    null,
    shaft,
    hit,
    cone,
    alpha,
  );
  const transform = new THREE.Matrix4(),
    center = new THREE.Vector3(),
    scale = new THREE.Vector3(),
    rotation = new THREE.Quaternion();
  shaft.getMatrixAt(0, transform);
  transform.decompose(center, rotation, scale);
  // The two ends sit in different compartments; the shaft spans them.
  const a = new THREE.Vector3().copy(positions.getPositionOf("1")!),
    b = new THREE.Vector3().copy(positions.getPositionOf("2")!);
  const middle = a.clone().add(b).multiplyScalar(0.5);
  expect(a.y).not.toBe(b.y);
  expect(center.distanceTo(middle)).toBeLessThan(1e-3);
  expect(scale.y).toBeCloseTo(a.distanceTo(b) - 2 * 1.618, 3);
  expect(alpha[0].getX(0)).toBeCloseTo(0.2);
  hit.updateMatrixWorld();
  const across = new THREE.Vector3()
    .crossVectors(b.clone().sub(a), new THREE.Vector3(0, 1, 0))
    .normalize();
  const hits = new THREE.Raycaster(
    middle.clone().addScaledVector(across, 10),
    across.clone().negate(),
  ).intersectObject(hit);
  expect(hits.length).toBeGreaterThan(0);
  expect([fact][hits[0].instanceId!].id).toBe("123");
  writeLinkInstances(
    [fact],
    1,
    positions,
    output,
    null,
    "123",
    shaft,
    hit,
    cone,
    alpha,
  );
  expect(alpha[0].getX(0)).toBe(1);
  const color = new THREE.Color();
  shaft.getColorAt(0, color);
  expect(color.getHexString()).toBe("00ff00");
  strategy.dispose();
  for (const mesh of [shaft, hit, cone]) {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }
});

it("draws a faint edge fully while either end is hovered or selected (#1401)", () => {
  const positions = new PositionStore();
  const nodes = new Map<Uid, NodeData>(
    ["1", "2", "3"].map((id) => [id, { id, name: String(id), val: 0.25 }]),
  );
  nodes.forEach((n) => positions.add(n.id));
  positions.write("1", { x: 0, y: 0, z: 0 });
  positions.write("2", { x: 10, y: 0, z: 0 });
  positions.write("3", { x: 20, y: 0, z: 0 });
  const edges = new Map<Uid, EdgeData>([
    ["10", { id: "10", source: "1", target: "2", type: "1", label: "" }],
    ["11", { id: "11", source: "2", target: "3", type: "1", label: "" }],
  ]);
  const output = new LayoutOutput(positions, { nodes, edges });
  for (const uid of nodes.keys())
    output.node(uid, {
      scale: 1,
      extent: 1,
      background: "blue",
      text: "white",
      border: null,
    });
  output.edge("10", { width: 0.05, color: "lime", opacity: 0.2 });
  output.edge("11", { width: 0.05, color: "red", opacity: 0.2 });
  const mesh = (material: THREE.Material) =>
    new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1, 1, 1, 3),
      material,
      2,
    );
  const shaft = mesh(instanceOpacityMaterial()),
    hit = mesh(new THREE.MeshBasicMaterial()),
    cone = mesh(instanceOpacityMaterial());
  const alpha = [0, 1].map(
    () => new THREE.InstancedBufferAttribute(new Float32Array(2), 1),
  );
  const write = (hoveredNode: Uid | null, selectedNode: Uid | null) => {
    writeLinkInstances(
      [...edges.values()],
      2,
      positions,
      output,
      null,
      null,
      shaft,
      hit,
      cone,
      alpha,
      hoveredNode,
      selectedNode,
    );
    return [alpha[0].getX(0), alpha[0].getX(1), alpha[1].getX(0)];
  };
  expect(write(null, null)).toEqual([
    Math.fround(0.2),
    Math.fround(0.2),
    Math.fround(0.2),
  ]);
  // Hovering node 1 shows its edge, shaft and arrowhead, not the other one.
  expect(write("1", null)).toEqual([1, Math.fround(0.2), 1]);
  // Either end counts; selection counts like hover.
  expect(write(null, "3")).toEqual([Math.fround(0.2), 1, Math.fround(0.2)]);
  expect(write("2", null)).toEqual([1, 1, 1]);
  // Shown fully, not thickened.
  const matrix = new THREE.Matrix4(),
    position = new THREE.Vector3(),
    scale = new THREE.Vector3(),
    rotation = new THREE.Quaternion();
  shaft.getMatrixAt(0, matrix);
  matrix.decompose(position, rotation, scale);
  expect(scale.x).toBeCloseTo(0.05);
});
