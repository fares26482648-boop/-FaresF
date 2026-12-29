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
    const v = Math.min(2.6, data.__envBase * level);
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

        // Deep charcoal cyclorama base for rich dark reflections along flanks & lower bumpers
        vec3 c = mix(vec3(0.06, 0.075, 0.10), vec3(0.02, 0.026, 0.040), smoothstep(0.0, 0.65, up));
        vec3 floorCol = mix(vec3(0.075, 0.08, 0.092), vec3(0.012, 0.014, 0.018), smoothstep(0.0, 0.5, dn));
        c = d.y >= 0.0 ? c : floorCol;

        // Crisp continuous horizon cyclorama rim band that carves body shoulder creases
        float horizonLine = exp(-pow((d.y - 0.03) * 28.0, 2.0));
        c += vec3(0.85, 0.94, 1.12) * horizonLine;
        float horizonDark = exp(-pow((d.y + 0.025) * 32.0, 2.0));
        c = mix(c, vec3(0.008, 0.010, 0.015), horizonDark * 0.85);

        // Overhead broad curved automotive lightbank (soft elongated highlight down hood & roof)
        float bankMain = smoothstep(0.28, 0.04, abs(d.x - 0.06)) * smoothstep(0.32, 0.58, d.y) * smoothstep(0.99, 0.72, d.y);
        c += vec3(4.2, 4.35, 4.65) * bankMain;

        // Dual sleek side softbox strips for unmistakable coupe/SUV flank highlights
        float leftStrip = smoothstep(0.09, 0.014, abs(d.x + 0.58)) * smoothstep(0.10, 0.34, d.y) * smoothstep(0.88, 0.56, d.y);
        float rightStrip = smoothstep(0.09, 0.014, abs(d.x - 0.62)) * smoothstep(0.12, 0.36, d.y) * smoothstep(0.88, 0.56, d.y);
        c += vec3(2.8, 3.2, 4.0) * leftStrip;
        c += vec3(3.4, 3.05, 2.65) * rightStrip;

        // Front warm key softbox & rear cool rim accent
        float frontKey = max(dot(d, normalize(vec3(0.42, 0.42, -0.80))), 0.0);
        float rearRim = max(dot(d, normalize(vec3(-0.55, 0.28, 0.78))), 0.0);
        c += vec3(3.8, 3.6, 3.25) * pow(frontKey, 24.0);
        c += vec3(1.15, 1.85, 3.1) * pow(rearRim, 16.0);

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

