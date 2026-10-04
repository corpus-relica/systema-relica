import * as THREE from "three";

/** MeshBasicMaterial's built-in RGB instance color has no alpha in this version. */
export function instanceOpacityMaterial(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float instanceOpacity;\nvarying float vInstanceOpacity;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvInstanceOpacity = instanceOpacity;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying float vInstanceOpacity;",
      )
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.a *= vInstanceOpacity;",
      );
  };
  material.customProgramCacheKey = () => "graph-instance-opacity-v1";
  return material;
}
