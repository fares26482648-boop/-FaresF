import * as THREE from 'three';

/**
 * Three.js ignores `material.envMapIntensity` whenever the reflection comes from `scene.environment`
 * (it uses `scene.environmentIntensity` instead). So the per-material reflection tuning of the cars
 * never applied and the shaded side of the body looked almost black.
 * This helper gives car materials the environment map explicitly, which makes their own
 * `envMapIntensity` count again, and scales it with the time of day.
 */
interface CarEnvCache {
  mats: THREE.MeshStandardMaterial[];
  age: number;
  lastEnv: THREE.Texture | null;
  lastLevel: number;
}

const caches = new WeakMap<THREE.Object3D, CarEnvCache>();
const REFRESH_EVERY = 300;

function collect(root: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const seen = new Set<THREE.MeshStandardMaterial>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of list) {
      if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) seen.add(m as THREE.MeshStandardMaterial);
    }
  });
  return [...seen];
}

export interface SharedCarEnvUniforms {
  uEnvSkyTop: { value: THREE.Color };
  uEnvSkyHoriz: { value: THREE.Color };
  uEnvGround: { value: THREE.Color };
  uEnvHorizGlow: { value: THREE.Color };
  uEnvStrength: { value: number };
  uEnvNight: { value: number };
}

/**
 * Shared live uniforms referenced by custom car glass/paint/Camaro/HiAce GLSL shaders.
 * Mutated in-place (zero per-frame allocations, zero shader recompiles) when time-of-day,
 * weather, or Garage Showroom mode changes.
 */
export const sharedCarEnvUniforms: SharedCarEnvUniforms = {
  uEnvSkyTop: { value: new THREE.Color(0.18, 0.44, 0.90) },
  uEnvSkyHoriz: { value: new THREE.Color(0.72, 0.82, 0.94) },
  uEnvGround: { value: new THREE.Color(0.16, 0.17, 0.20) },
  uEnvHorizGlow: { value: new THREE.Color(0.95, 0.92, 0.86) },
  uEnvStrength: { value: 1.0 },
  uEnvNight: { value: 0.0 },
};

export function updateSharedCarEnvUniforms(state: {
  nightBlend: number;
  goldenBlend: number;
  showroom?: boolean;
  rainIntensity?: number;
  sandIntensity?: number;
}): void {
  const nb = Math.max(0, Math.min(1, state.nightBlend));
  const gb = Math.max(0, Math.min(1, state.goldenBlend)) * (1 - nb);
  const db = Math.max(0, 1 - nb - gb);
  const rain = Math.max(0, Math.min(1, state.rainIntensity ?? 0));
  const sand = Math.max(0, Math.min(1, state.sandIntensity ?? 0));

  if (state.showroom) {
    // Crisp dark photography cyclorama with restrained neutral overhead softbox reflection
    sharedCarEnvUniforms.uEnvSkyTop.value.setRGB(0.14, 0.17, 0.23);
    sharedCarEnvUniforms.uEnvSkyHoriz.value.setRGB(0.42, 0.46, 0.52);
    sharedCarEnvUniforms.uEnvGround.value.setRGB(0.05, 0.06, 0.07);
    sharedCarEnvUniforms.uEnvHorizGlow.value.setRGB(0.68, 0.66, 0.62);
    sharedCarEnvUniforms.uEnvStrength.value = 0.50;
    sharedCarEnvUniforms.uEnvNight.value = 0.0;
    return;
  }

  let topR = 0.12 * db + 0.16 * gb + 0.025 * nb;
  let topG = 0.28 * db + 0.20 * gb + 0.05 * nb;
  let topB = 0.56 * db + 0.38 * gb + 0.14 * nb;

  let horR = 0.46 * db + 0.64 * gb + 0.10 * nb;
  let horG = 0.54 * db + 0.42 * gb + 0.15 * nb;
  let horB = 0.64 * db + 0.28 * gb + 0.26 * nb;

  let gndR = 0.12 * db + 0.14 * gb + 0.03 * nb;
  let gndG = 0.13 * db + 0.11 * gb + 0.04 * nb;
  let gndB = 0.15 * db + 0.10 * gb + 0.06 * nb;

  let glowR = 0.66 * db + 0.72 * gb + 0.28 * nb;
  let glowG = 0.64 * db + 0.48 * gb + 0.40 * nb;
  let glowB = 0.60 * db + 0.26 * gb + 0.58 * nb;

  if (rain > 0.01) {
    const rk = rain * 0.55;
    topR = topR * (1 - rk) + 0.24 * rk;
    topG = topG * (1 - rk) + 0.28 * rk;
    topB = topB * (1 - rk) + 0.34 * rk;
    horR = horR * (1 - rk) + 0.36 * rk;
    horG = horG * (1 - rk) + 0.40 * rk;
    horB = horB * (1 - rk) + 0.46 * rk;
    glowR = glowR * (1 - rk) + 0.44 * rk;
    glowG = glowG * (1 - rk) + 0.48 * rk;
    glowB = glowB * (1 - rk) + 0.54 * rk;
  }

  if (sand > 0.01) {
    const sk = sand * 0.62;
    topR = topR * (1 - sk) + 0.50 * sk;
    topG = topG * (1 - sk) + 0.38 * sk;
    topB = topB * (1 - sk) + 0.24 * sk;
    horR = horR * (1 - sk) + 0.58 * sk;
    horG = horG * (1 - sk) + 0.44 * sk;
    horB = horB * (1 - sk) + 0.28 * sk;
  }

  sharedCarEnvUniforms.uEnvSkyTop.value.setRGB(topR, topG, topB);
  sharedCarEnvUniforms.uEnvSkyHoriz.value.setRGB(horR, horG, horB);
  sharedCarEnvUniforms.uEnvGround.value.setRGB(gndR, gndG, gndB);
  sharedCarEnvUniforms.uEnvHorizGlow.value.setRGB(glowR, glowG, glowB);
  sharedCarEnvUniforms.uEnvStrength.value = 0.48 * db + 0.52 * gb + (0.42 + rain * 0.08) * nb;
  sharedCarEnvUniforms.uEnvNight.value = nb;
}

export function invalidateCarEnvironment(root: THREE.Object3D | null | undefined) {
  if (!root) return;
  caches.delete(root);
}

export function syncCarEnvironment(root: THREE.Object3D | null | undefined, env: THREE.Texture | null, level: number) {
  if (!root) return;
  let cache = caches.get(root);
  if (!cache || cache.age >= REFRESH_EVERY) {
    cache = { mats: collect(root), age: 0, lastEnv: null, lastLevel: -1 };
    caches.set(root, cache);
  }
  cache.age++;
  if (cache.age > 1 && cache.lastEnv === env && Math.abs(cache.lastLevel - level) < 0.004) {
    return;
  }
  cache.lastEnv = env;
  cache.lastLevel = level;
  for (const mat of cache.mats) {
    if (mat.envMap !== env) {
      mat.envMap = env;
      mat.needsUpdate = true;
    }
    if (!env) continue;
    const data = mat.userData as { __envBase?: number; __envLast?: number };
    // If the car code wrote a new intensity since our last scaling, treat it as the new base value.
    if (data.__envBase === undefined || data.__envLast === undefined || Math.abs(mat.envMapIntensity - data.__envLast) > 1e-6) {
      data.__envBase = mat.envMapIntensity;
    }
    const v = Math.min(1.25, data.__envBase * level);
    mat.envMapIntensity = v;
    data.__envLast = v;
  }
}

/**
 * Generates an AAA automotive photography studio HDR environment (dark cyclorama walls,
 * calm overhead softbox strips, warm key panel & cool horizon rim) for crisp,
 * true-to-color showroom presentation in the live Garage/Lobby and card thumbnails.
 */
export function createShowroomStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 64, 48);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        float dn = max(-d.y, 0.0);

        // Deep neutral charcoal cyclorama for natural dark reflections along flanks & lower bumpers
        vec3 c = mix(vec3(0.052, 0.060, 0.078), vec3(0.018, 0.022, 0.032), smoothstep(0.0, 0.65, up));
        vec3 floorCol = mix(vec3(0.085, 0.090, 0.102), vec3(0.012, 0.015, 0.020), smoothstep(0.0, 0.48, dn));
        float floorBounce = exp(-pow((dn - 0.055) * 16.0, 2.0));
        floorCol += vec3(0.10, 0.11, 0.14) * floorBounce;
        c = d.y >= 0.0 ? c : floorCol;

        // Subtle horizon cyclorama break-line that carves every fender & door shoulder crease
        float horizonLine = exp(-pow((d.y - 0.026) * 32.0, 2.0));
        c += vec3(0.46, 0.49, 0.54) * horizonLine;
        float horizonDark = exp(-pow((d.y + 0.020) * 40.0, 2.0));
        c = mix(c, vec3(0.008, 0.010, 0.014), horizonDark * 0.85);

        // Restrained overhead curved automotive softbox bank (preserves true pigment & white detail)
        float bankMain = smoothstep(0.30, 0.04, abs(d.x - 0.04)) * smoothstep(0.32, 0.56, d.y) * smoothstep(0.99, 0.72, d.y);
        c += vec3(1.50, 1.54, 1.62) * bankMain;
        float bankSplit = smoothstep(0.10, 0.018, abs(d.x - 0.34)) * smoothstep(0.42, 0.68, d.y) * smoothstep(0.96, 0.76, d.y);
        c += vec3(0.92, 1.00, 1.15) * bankSplit;

        // Dual sculpted side softbox strips
        float leftStrip = smoothstep(0.10, 0.016, abs(d.x + 0.58)) * smoothstep(0.08, 0.32, d.y) * smoothstep(0.88, 0.54, d.y);
        float rightStrip = smoothstep(0.10, 0.016, abs(d.x - 0.62)) * smoothstep(0.10, 0.34, d.y) * smoothstep(0.88, 0.54, d.y);
        c += vec3(0.92, 1.04, 1.24) * leftStrip;
        c += vec3(1.08, 0.98, 0.88) * rightStrip;

        // Front warm key softbox & crisp rear cool rim accent + lower silhouette kick
        float frontKey = max(dot(d, normalize(vec3(0.44, 0.42, -0.79))), 0.0);
        float rearRim = max(dot(d, normalize(vec3(-0.56, 0.28, 0.77))), 0.0);
        float lowKick = smoothstep(0.045, 0.008, abs(d.y + 0.11)) * (0.4 + 0.6 * abs(d.x));
        c += vec3(1.25, 1.18, 1.08) * pow(frontKey, 24.0);
        c += vec3(0.58, 0.76, 1.12) * pow(rearRim, 16.0);
        c += vec3(0.22, 0.26, 0.34) * lowKick;

        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.002).texture;
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return tex;
}


