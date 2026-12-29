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
    const v = Math.min(3.2, data.__envBase * level);
    mat.envMapIntensity = v;
    data.__envLast = v;
  }
}

/**
 * Generates an AAA automotive photography studio HDR environment (dark cyclorama walls,
 * smooth overhead arched softbox strips, warm key panel & cool horizon rim) for crisp,
 * dramatic showroom thumbnails in the Lobby and Garage.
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

        // Deep charcoal cyclorama base for liquid-smooth dark reflections along flanks & lower bumpers
        vec3 c = mix(vec3(0.052, 0.068, 0.095), vec3(0.015, 0.022, 0.036), smoothstep(0.0, 0.65, up));
        vec3 floorCol = mix(vec3(0.095, 0.102, 0.118), vec3(0.010, 0.012, 0.017), smoothstep(0.0, 0.48, dn));
        float floorBounce = exp(-pow((dn - 0.055) * 16.0, 2.0));
        floorCol += vec3(0.24, 0.27, 0.34) * floorBounce;
        c = d.y >= 0.0 ? c : floorCol;

        // Razor-crisp horizon cyclorama break-line that carves every fender & door shoulder crease
        float horizonLine = exp(-pow((d.y - 0.026) * 34.0, 2.0));
        c += vec3(1.45, 1.55, 1.75) * horizonLine;
        float horizonDark = exp(-pow((d.y + 0.020) * 42.0, 2.0));
        c = mix(c, vec3(0.005, 0.007, 0.012), horizonDark * 0.90);

        // Broad overhead curved automotive softbox bank (smooth liquid highlight down hood, roof & decklid)
        float bankMain = smoothstep(0.32, 0.03, abs(d.x - 0.04)) * smoothstep(0.30, 0.56, d.y) * smoothstep(0.99, 0.72, d.y);
        c += vec3(5.6, 5.75, 6.1) * bankMain;
        float bankSplit = smoothstep(0.11, 0.015, abs(d.x - 0.34)) * smoothstep(0.42, 0.68, d.y) * smoothstep(0.96, 0.76, d.y);
        c += vec3(3.2, 3.55, 4.2) * bankSplit;

        // Dual sculpted side softbox strips for unmistakable coupe/muscle flank reflections
        float leftStrip = smoothstep(0.10, 0.012, abs(d.x + 0.58)) * smoothstep(0.08, 0.32, d.y) * smoothstep(0.88, 0.54, d.y);
        float rightStrip = smoothstep(0.10, 0.012, abs(d.x - 0.62)) * smoothstep(0.10, 0.34, d.y) * smoothstep(0.88, 0.54, d.y);
        c += vec3(3.6, 4.1, 5.2) * leftStrip;
        c += vec3(4.4, 3.9, 3.3) * rightStrip;

        // Front warm key softbox & crisp rear cool rim accent + lower silhouette kick
        float frontKey = max(dot(d, normalize(vec3(0.44, 0.42, -0.79))), 0.0);
        float rearRim = max(dot(d, normalize(vec3(-0.56, 0.28, 0.77))), 0.0);
        float lowKick = smoothstep(0.045, 0.008, abs(d.y + 0.11)) * (0.4 + 0.6 * abs(d.x));
        c += vec3(5.2, 4.85, 4.35) * pow(frontKey, 28.0);
        c += vec3(1.65, 2.55, 4.2) * pow(rearRim, 18.0);
        c += vec3(0.65, 0.76, 0.96) * lowKick;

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

