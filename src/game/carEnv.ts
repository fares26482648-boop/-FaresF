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
    const v = data.__envBase * level;
    mat.envMapIntensity = v;
    data.__envLast = v;
  }
}
