// Shared wind uniforms + shader patches that sway vegetation in the vertex shader.
// Turning wind off sets the strength to 0 (no shader recompilation).

export const windUniforms = {
  uWindTime: { value: 0 },
  uWindStrength: { value: 1 },
};

export function updateWind(dt) {
  windUniforms.uWindTime.value += dt;
}

/**
 * Patch a Lambert/Standard material so vertices sway with height.
 * @param {object} opts  { batched: BatchedMesh (true) or InstancedMesh (false),
 *                         height: reference height for the bend, amount: metres at that height,
 *                         fadeStart/fadeEnd: shrink instances with camera distance (0 = off) }
 */
export function addWind(material, opts = {}) {
  const { batched = true, height = 10, amount = 0.3, fadeStart = 0, fadeEnd = 0 } = opts;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    const instanceMat = batched ? 'batchingMatrix' : 'instanceMatrix';
    const guard = batched ? 'USE_BATCHING' : 'USE_INSTANCING';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uWindTime;
        uniform float uWindStrength;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 iPos = vec3(0.0);
          #ifdef ${guard}
            iPos = ${instanceMat}[3].xyz;
          #endif
          vec3 wPos = (modelMatrix * vec4(iPos, 1.0)).xyz;
          float phase = dot(wPos.xz, vec2(0.071, 0.053));
          float h = max(position.y, 0.0) / ${height.toFixed(2)};
          float bend = h * h * ${amount.toFixed(3)} * uWindStrength;
          // slow gusts + fast flutter
          float gust = sin(uWindTime * 0.9 + phase) * 0.6 + sin(uWindTime * 2.3 + phase * 1.7) * 0.4;
          float flutter = sin(uWindTime * 6.0 + phase * 5.0 + position.x * 3.0) * 0.15;
          transformed.x += bend * (gust + flutter);
          transformed.z += bend * 0.6 * sin(uWindTime * 1.3 + phase * 1.3);
          ${fadeEnd > 0 ? `
          float camDist = distance(wPos.xz, cameraPosition.xz);
          transformed *= 1.0 - smoothstep(${fadeStart.toFixed(1)}, ${fadeEnd.toFixed(1)}, camDist);` : ''}
        }`);
  };
  material.customProgramCacheKey = () => `wind-${batched}-${height}-${amount}-${fadeStart}-${fadeEnd}`;
  return material;
}
