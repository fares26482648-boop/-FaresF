import * as THREE from 'three';

/**
 * Animated sea driven by the 20-frame "ocean wave" model (credits in public/models/CREDITS.md).
 * The frames are baked into a tiling atlas: R = height, G/B = slope.
 */
export interface SeaWaves {
  /** Turns an existing water material into the moving sea. */
  apply: (mat: THREE.MeshStandardMaterial, deep: number, shallow: number) => void;
  update: (now: number, camX: number, camZ: number) => void;
}

const HEADER = `
uniform sampler2D uWaves;
uniform float uSeaTime;
varying vec3 vSeaW;
vec3 seaFrame(vec2 p, float f) {
  vec2 cell = vec2(mod(f, 5.0), floor(f / 5.0));
  vec2 px = cell * 130.0 + 1.0 + fract(p) * 128.0;
  return texture2D(uWaves, vec2(px.x / 650.0, 1.0 - px.y / 520.0)).rgb * 2.0 - 1.0;
}
vec3 seaSample(vec2 p, float t) {
  float f = mod(t * 5.0, 20.0);
  float f0 = floor(f);
  return mix(seaFrame(p, f0), seaFrame(p, mod(f0 + 1.0, 20.0)), f - f0);
}
`;

// The coast formulas mirror getMedCoastZ / getRedSeaCoastX
const SHORE = `
float seaShore() {
  float x = vSeaW.x, z = vSeaW.z;
  float med = -3780.0 + sin(x * 0.00105) * 64.0 + cos(x * 0.0026) * 32.0
    - ((x > -1620.0 && x < -1120.0) ? 46.0 : 0.0);
  if (z < -1500.0 && x < 1700.0) return med - z;
  float red = 2120.0 + clamp((z + 1160.0) / 2080.0, 0.0, 1.0) * 710.0
    + max(0.0, z - 920.0) * 0.22 + sin(z * 0.0015) * 56.0;
  if (z > -1160.0) return x - red;
  return max(med - z, 45.0);
}
`;

const PATCH_SIZE = 360;
const PATCH_SEGMENTS = 96;
const PATCH_Y = -0.3;

export function createSeaWaves(
  scene: THREE.Scene,
  track: <T extends { dispose: () => void }>(d: T) => T,
  isWater: (x: number, z: number) => boolean,
  isRiver: (x: number, z: number) => boolean
): SeaWaves {
  const atlas = track(new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}sea/waves.png`));
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.generateMipmaps = false;
  atlas.minFilter = THREE.LinearFilter;
  const uniforms = { uWaves: { value: atlas }, uSeaTime: { value: 0 } };

  const inject = (mat: THREE.MeshStandardMaterial, deep: number, shallow: number, patch: boolean) => {
    const colors = { uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) } };
    mat.normalMap = null;
    mat.color.set(0xffffff);
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms, colors);
      shader.vertexShader =
        HEADER +
        (patch ? 'attribute vec2 sea;\nvarying vec2 vSea;\n' : '') +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vSeaW = (modelMatrix * vec4(transformed, 1.0)).xyz;
           ${
             patch
               ? `vSea = sea;
                  float edge = 1.0 - smoothstep(0.7, 1.0, max(abs(position.x), abs(position.z)) / ${(PATCH_SIZE / 2).toFixed(1)});
                  float lift = seaSample(vSeaW.xz / 23.0, uSeaTime).r;
                  transformed.y += lift * 0.2 * edge - (1.0 - sea.x) * 6.0;`
               : ''
           }`
        );
      shader.fragmentShader =
        HEADER +
        SHORE +
        'uniform vec3 uDeep;\nuniform vec3 uShallow;\n' +
        (patch ? 'varying vec2 vSea;\n' : '') +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             ${patch ? 'if (vSea.x < 0.98) discard;' : ''}
             float seaDist = length(cameraPosition - vSeaW);
             vec3 a = seaSample(vSeaW.xz / 46.0, uSeaTime);
             mat2 turn = mat2(0.825, 0.565, -0.565, 0.825);
             vec3 b = seaSample(turn * vSeaW.xz / 157.0, uSeaTime * 0.62);
             float nearFade = 1.0 / (1.0 + seaDist / 420.0);
             float farFade = 1.0 / (1.0 + seaDist / 1600.0);
             vec2 slope = a.gb * 0.49 * nearFade + (b.gb * turn) * 0.42 * farFade;
             vec3 seaNormal = normalize(vec3(-slope.x, 1.0, -slope.y));
             float crest = a.r * 0.6 * nearFade + b.r * 0.55;
             vec3 water = mix(uDeep, ${patch ? 'mix(uShallow, vec3(0.03, 0.2, 0.36), vSea.y)' : 'uShallow'}, smoothstep(-0.34, 0.42, crest));
             float foam = smoothstep(0.42, 0.72, crest) * nearFade;
             // Surf rolls in toward the beach, driven by the same wave frames
             float shore = seaShore();
             float surf = step(0.0, shore) * (1.0 - smoothstep(4.0, 46.0, shore));
             float band = smoothstep(0.5, 0.95, sin(shore * 0.42 + uSeaTime * 1.7 + a.r * 5.0) * 0.5 + 0.5);
             foam = clamp(foam * 0.7 + surf * band * 0.85, 0.0, 1.0);
             diffuseColor.rgb = mix(water, vec3(0.86, 0.95, 0.97), foam);`
          )
          .replace(
            '#include <normal_fragment_maps>',
            'normal = normalize((viewMatrix * vec4(seaNormal, 0.0)).xyz);'
          )
          .replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\ntotalEmissiveRadiance += water * 0.08;'
          );
    };
    mat.customProgramCacheKey = () => (patch ? 'sea-patch' : 'sea-flat');
    mat.needsUpdate = true;
  };

  // A fine grid that follows the camera, so nearby waves really rise and fall.
  const geo = track(new THREE.PlaneGeometry(PATCH_SIZE, PATCH_SIZE, PATCH_SEGMENTS, PATCH_SEGMENTS));
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const sea = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  geo.setAttribute('sea', sea);
  const patchMat = track(new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0.25 }));
  inject(patchMat, 0x043f5c, 0x0f9fb4, true);
  const patch = new THREE.Mesh(geo, patchMat);
  patch.frustumCulled = false;
  patch.visible = false;
  scene.add(patch);

  let cx = Infinity;
  let cz = Infinity;
  const rebuild = () => {
    let any = false;
    for (let i = 0; i < pos.count; i++) {
      const x = cx + pos.getX(i);
      const z = cz + pos.getZ(i);
      const wet =
        isWater(x, z) && isWater(x + 4, z) && isWater(x - 4, z) && isWater(x, z + 4) && isWater(x, z - 4);
      if (wet) any = true;
      sea.setXY(i, wet ? 1 : 0, wet && isRiver(x, z) ? 1 : 0);
    }
    sea.needsUpdate = true;
    patch.position.set(cx, PATCH_Y, cz);
    patch.visible = any;
  };

  return {
    apply: (mat, deep, shallow) => inject(mat, deep, shallow, false),
    update: (now, camX, camZ) => {
      uniforms.uSeaTime.value = now % 4000;
      const nx = Math.round(camX / 30) * 30;
      const nz = Math.round(camZ / 30) * 30;
      if (nx !== cx || nz !== cz) {
        cx = nx;
        cz = nz;
        rebuild();
      }
    },
  };
}
