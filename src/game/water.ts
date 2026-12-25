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
        vec2 wSlope = wWave(vWaterXZ, normalize(vec2(0.3, 1.0)), 38.0, ${sea ? '0.13' : '0.05'}, 1.15, wDist)
          + wWave(vWaterXZ, normalize(vec2(-0.6, 0.8)), 17.0, ${sea ? '0.11' : '0.06'}, 1.55, wDist)
          + wWave(vWaterXZ, normalize(vec2(0.9, 0.4)), 7.3, 0.095, 2.15, wDist)
          + wWave(vWaterXZ, normalize(vec2(-0.2, -1.0)), 3.1, 0.085, 2.95, wDist)
          + wWave(vWaterXZ, normalize(vec2(0.7, -0.7)), 1.35, 0.068, 3.85, wDist)
          + wWave(vWaterXZ, normalize(vec2(-0.85, -0.35)), 0.68, 0.048, 4.9, wDist);
        normal = normalize((viewMatrix * vec4(-wSlope.x, 1.0, -wSlope.y, 0.0)).xyz);`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `{
          float shore = ${sea ? 'wShore()' : '60.0'};
          float depth = smoothstep(0.0, 185.0, shore);
          vec3 shallow = ${sea ? 'vec3(0.025, 0.48, 0.46)' : 'vec3(0.045, 0.19, 0.15)'};
          vec3 deep = ${sea ? 'vec3(0.003, 0.062, 0.165)' : 'vec3(0.010, 0.075, 0.105)'};
          diffuseColor.rgb = mix(shallow, deep, depth);
          diffuseColor.rgb *= 0.88 + 0.24 * wNoise(vWaterXZ / 85.0 + uTime * 0.022);
          // Physical Schlick Fresnel sky mirror + subtle water-crest subsurface turquoise glow
          float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float fres = 0.02 + 0.98 * pow(1.0 - ndv, 4.4);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.38, 0.62, 0.84), fres * 0.86);
          float crestGlow = smoothstep(0.11, 0.26, length(wSlope)) * (1.0 - depth * 0.55);
          diffuseColor.rgb += vec3(0.03, 0.16, 0.18) * crestGlow;
          roughnessFactor = ${sea ? '0.075' : '0.095'};
          ${
            sea
              ? `// Breaking surf: layered lacy foam ribbons rolling in toward the shoreline
          float surf = 1.0 - smoothstep(4.0, 58.0, shore);
          float band = smoothstep(0.52, 0.94, sin(shore * 0.44 + uTime * 1.8 + wNoise(vWaterXZ / 13.0) * 4.4) * 0.5 + 0.5);
          float froth = wNoise(vWaterXZ * 0.95 + uTime * 0.65);
          float lace = wNoise(vWaterXZ * 2.2 - uTime * 0.4);
          float foam = surf * step(0.0, shore) * clamp(band * 0.82 + froth * 0.64 + lace * 0.22 - 0.44, 0.0, 1.0);
          foam += (1.0 - smoothstep(0.0, 5.5, shore)) * step(0.0, shore) * froth;
          foam = clamp(foam, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.97), foam);
          roughnessFactor = mix(roughnessFactor, 0.86, foam);`
              : ''
          }
        }
        #include <lights_physical_fragment>`
      );
  };
  mat.customProgramCacheKey = () => (sea ? 'real-sea' : 'real-river');
  return mat;
}
