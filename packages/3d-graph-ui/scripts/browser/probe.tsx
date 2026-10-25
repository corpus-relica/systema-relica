import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { useStores } from "./src/context/RootStoreContext";
export const metrics = {
  renders: [] as { at: number; ms: number; calls: number }[],
  mounted: 0,
};
let latest: any;
export function useProbe() {
  const { gl, camera } = useThree();
  const store = useStores();
  useEffect(() => {
    latest = { gl, store };
    metrics.mounted++;
    const original = gl.render;
    const fixed = new URLSearchParams(location.search).has("fixed");
    const comparisonCamera = camera.clone();
    comparisonCamera.position.set(160, 110, 160);
    comparisonCamera.lookAt(0, 0, 0);
    comparisonCamera.near = 0.1;
    comparisonCamera.far = 2000;
    comparisonCamera.updateProjectionMatrix();
    gl.render = function (...args) {
      const start = performance.now();
      original.call(this, args[0], fixed ? comparisonCamera : args[1]);
      metrics.renders.push({
        at: start,
        ms: performance.now() - start,
        calls: gl.info.render.calls,
      });
      if (metrics.renders.length > 12000) metrics.renders.shift();
    };
    return () => {
      gl.render = original;
      metrics.mounted--;
      latest = null;
    };
  }, [gl, camera, store]);
}
export function wake() {
  if (latest?.store.layoutController) latest.store.layoutController.wake();
  else latest?.store.wake();
}
export function pause() {
  latest?.store.layoutController?.pause();
}
export function snapshot(start: number) {
  const rows = metrics.renders.filter((r) => r.at >= start);
  const sorted = rows.map((r) => r.ms).sort((a, b) => a - b);
  const gaps = rows
    .slice(1)
    .map((r, i) => r.at - rows[i].at)
    .sort((a, b) => a - b);
  const pick = (a: number[], f: number) =>
    a[Math.min(a.length - 1, Math.floor(a.length * f))] ?? null;
  return {
    fixed_render_camera: new URLSearchParams(location.search).has("fixed"),
    seconds: (performance.now() - start) / 1000,
    frames: rows.length,
    render_submit_cpu_median_ms: pick(sorted, 0.5),
    render_submit_cpu_p95_ms: pick(sorted, 0.95),
    rendered_frame_gap_median_ms: pick(gaps, 0.5),
    rendered_frame_gap_p95_ms: pick(gaps, 0.95),
    last_draw_calls: rows.at(-1)?.calls ?? null,
    state:
      latest?.store.layoutController?.state ??
      (latest?.store.isRunning ? "running" : "idle"),
    geometries: latest?.gl.info.memory.geometries ?? null,
    textures: latest?.gl.info.memory.textures ?? null,
    mounted: metrics.mounted,
    js_heap_used_bytes: (performance as any).memory?.usedJSHeapSize ?? null,
    userAgent: navigator.userAgent,
    viewport: [innerWidth, innerHeight],
    dpr: devicePixelRatio,
  };
}
