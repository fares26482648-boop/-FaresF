// مياه واقعية: أمواج متحركة، عمق فيروزي للأزرق الغامق، زبد على الشاطئ وانعكاس السماء.
import * as THREE from 'three';

/**
 * Sea and river material. Waves are computed from world position, so every water mesh
 * lines up seamlessly. The coast formulas mirror getMedCoastZ / getRedSeaCoastX.
 */
export function createRealWaterMaterial(time: { value: number }, sea: boolean) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0.08 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWaterXZ;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWaterXZ = (modelMatrix * vec4(transformed, 1.0)).xz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        varying vec2 vWaterXZ;
        float wHash(vec2 p) { p = fract(p * vec2(0.3183099, 0.3678794)); p *= 17.0; return fract(p.x * p.y * (p.x + p.y)); }
        float wNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + 1.0), f.x), f.y);
        }
        // Slope of one travelling wave train, faded out before it gets too small to draw
        vec2 wWave(vec2 p, vec2 dir, float len, float steep, float speed, float dist) {
          float k = 6.2831853 / len;
          float warp = wNoise(p / (len * 1.3)) * 6.0 + wNoise(p / (len * 0.45)) * 2.2;
          float fade = 1.0 - smoothstep(len * 14.0, len * 45.0, dist);
          return dir * cos(dot(p, dir) * k + uTime * speed + warp) * steep * fade;
        }
        float wShore() {
          float x = vWaterXZ.x, z = vWaterXZ.y;
          float med = -3780.0 + sin(x * 0.00105) * 64.0 + cos(x * 0.0026) * 32.0
            - ((x > -1620.0 && x < -1120.0) ? 46.0 : 0.0);
          if (z < -1500.0 && x < 1700.0) return med - z;
          float red = 2120.0 + clamp((z + 1160.0) / 2080.0, 0.0, 1.0) * 710.0
            + max(0.0, z - 920.0) * 0.22 + sin(z * 0.0015) * 56.0;
          if (z > -1160.0) return x - red;
          return max(med - z, 45.0);
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float wDist = length(vViewPosition);
        vec2 wSlope = wWave(vWaterXZ, normalize(vec2(0.3, 1.0)), 38.0, ${sea ? '0.11' : '0.04'}, 1.1, wDist)
          + wWave(vWaterXZ, normalize(vec2(-0.6, 0.8)), 17.0, ${sea ? '0.10' : '0.05'}, 1.5, wDist)
          + wWave(vWaterXZ, normalize(vec2(0.9, 0.4)), 7.3, 0.08, 2.1, wDist)
          + wWave(vWaterXZ, normalize(vec2(-0.2, -1.0)), 3.1, 0.07, 2.9, wDist)
          + wWave(vWaterXZ, normalize(vec2(0.7, -0.7)), 1.4, 0.05, 3.8, wDist);
        normal = normalize((viewMatrix * vec4(-wSlope.x, 1.0, -wSlope.y, 0.0)).xyz);`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `{
          float shore = ${sea ? 'wShore()' : '60.0'};
          float depth = smoothstep(0.0, 170.0, shore);
          vec3 shallow = ${sea ? 'vec3(0.02, 0.42, 0.40)' : 'vec3(0.045, 0.17, 0.13)'};
          vec3 deep = ${sea ? 'vec3(0.004, 0.075, 0.17)' : 'vec3(0.012, 0.085, 0.11)'};
          diffuseColor.rgb = mix(shallow, deep, depth);
          diffuseColor.rgb *= 0.9 + 0.2 * wNoise(vWaterXZ / 90.0 + uTime * 0.02);
          // Grazing angles mirror the sky
          float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.56, 0.76), fres * 0.8);
          ${
            sea
              ? `// Breaking surf: bands that roll in toward the beach, broken up by noise
          float surf = 1.0 - smoothstep(4.0, 52.0, shore);
          float band = smoothstep(0.55, 0.95, sin(shore * 0.42 + uTime * 1.7 + wNoise(vWaterXZ / 14.0) * 4.0) * 0.5 + 0.5);
          float froth = wNoise(vWaterXZ * 0.9 + uTime * 0.6);
          float foam = surf * step(0.0, shore) * clamp(band * 0.8 + froth * 0.7 - 0.35, 0.0, 1.0);
          foam += (1.0 - smoothstep(0.0, 5.0, shore)) * step(0.0, shore) * froth;
          foam = clamp(foam, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.94, 0.95), foam);
          roughnessFactor = mix(roughnessFactor, 0.85, foam);`
              : ''
          }
        }
        #include <lights_physical_fragment>`
      );
  };
  mat.customProgramCacheKey = () => (sea ? 'real-sea' : 'real-river');
  return mat;
}
