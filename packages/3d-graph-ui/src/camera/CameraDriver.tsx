import { useEffect, useRef } from "react";
import { OrbitControls } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { PerspectiveCamera, Fog } from "three";
import { observer } from "mobx-react";
import { useStores } from "../context/RootStoreContext";
import GraphCamera, { CameraControls } from "./GraphCamera";

const CameraDriver = observer(() => {
  const {
    layoutController: controller,
    selectedNode,
    viewProjection,
    cameraLens,
    distanceFadeColor,
  } = useStores();
  const { camera, scene, size } = useThree();
  const controls = useRef<CameraControls | null>(null);
  const driver = useRef<GraphCamera | null>(null);
  const previous = useRef({
    revision: -1,
    width: 0,
    height: 0,
    selected: selectedNode,
  });
  const revision = controller.layoutRevision;
  const reduced = controller.reducedMotion;
  useEffect(() => {
    const oldFog = scene.fog;
    const fog = new Fog("#000000", 100, 1000);
    scene.fog = fog;
    const next = new GraphCamera(
      controller,
      camera as PerspectiveCamera,
      controls.current!,
      fog,
      viewProjection,
    );
    driver.current = next;
    controller.setCameraStep(next.step);
    next.fit();
    return () => {
      controller.setCameraStep(null);
      driver.current = null;
      scene.fog = oldFog;
    };
  }, [camera, controller, scene, viewProjection]);
  useEffect(() => {
    if (scene.fog instanceof Fog) scene.fog.color.set(distanceFadeColor);
    controller.requestCamera();
  }, [scene, controller, distanceFadeColor]);
  useEffect(() => {
    const old = previous.current;
    if (
      old.revision !== revision ||
      old.width !== size.width ||
      old.height !== size.height
    )
      driver.current?.fit();
    else if (old.selected !== selectedNode) driver.current?.focus(selectedNode);
    previous.current = {
      revision,
      width: size.width,
      height: size.height,
      selected: selectedNode,
    };
    controller.requestCamera();
  }, [
    controller,
    revision,
    selectedNode,
    size.width,
    size.height,
    reduced,
    cameraLens,
  ]);
  return (
    <OrbitControls
      ref={controls as never}
      onStart={() => driver.current?.interrupt()}
      onChange={() => controller.requestCamera()}
    />
  );
});
export default CameraDriver;
