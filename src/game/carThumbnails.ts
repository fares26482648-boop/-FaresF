import * as THREE from 'three';
import { buildDetailedCar, createSharedCarAssets, type SharedCarAssets } from './carBuilder';
import { createShowroomStudioEnvironment } from './carEnv';
import type { CarSpec } from './types';

/**
 * صور السيارات الحقيقية للكروت:
 * بنرندر نفس موديل الـ3D (GLB) اللي بتتسوق بيه في اللعبة مرة واحدة بزاوية أمامية جانبية
 * على خلفية شفافة، وبنخزّن الصورة في الذاكرة عشان تتعرض في أي كارت بدون إعادة تحميل.
 */
const THUMB_W = 640;
const THUMB_H = 400;
const BUILD_TIMEOUT_MS = 9000;

let renderer: THREE.WebGLRenderer | null = null;
let envTexture: THREE.Texture | null = null;
let assets: SharedCarAssets | null = null;
let queue: Promise<unknown> = Promise.resolve();
const cache = new Map<string, Promise<string | null>>();

function ensureRenderer(): THREE.WebGLRenderer {
  if (renderer) return renderer;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(THUMB_W, THUMB_H, false);
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.94;
  envTexture = createShowroomStudioEnvironment(r);
  assets = createSharedCarAssets(8);
  renderer = r;
  return r;
}

async function renderThumb(spec: CarSpec, colorHex: string): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  const r = ensureRenderer();
  const sharedAssets = assets as SharedCarAssets;

  const scene = new THREE.Scene();
  scene.environment = envTexture;
  scene.environmentIntensity = 0.72;
  scene.add(new THREE.HemisphereLight(0xdceeff, 0x1a2230, 0.42));
  const key = new THREE.DirectionalLight(0xfff5e6, 1.35);
  key.position.set(-4.8, 6.4, -5.0);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xaad4ff, 0.72);
  rim.position.set(5.8, 3.4, 4.6);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xc8d4e4, 0.38);
  fill.position.set(4.4, 2.2, -4.2);
  scene.add(fill);

  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });
  const built = buildDetailedCar(spec, sharedAssets, {
    colorHex,
    onReady: () => resolveReady(),
  });
  built.setEnvMap(envTexture);
  scene.add(built.group);
  await Promise.race([
    ready,
    new Promise<void>((resolve) => window.setTimeout(resolve, BUILD_TIMEOUT_MS)),
  ]);

  // Remove effects that would distort the framing (beams, flames, underglow, big shadow plane).
  const strip: (THREE.Object3D | null | undefined)[] = [
    built.shadowPlane,
    built.underglow,
    built.tailGroundGlow,
    ...built.headBeams,
    ...built.headGroundPools,
    ...built.flames,
    ...built.backfireFlashes,
  ];
  for (const obj of strip) obj?.parent?.remove(obj);

  built.group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(built.bodyTiltGroup);
  if (box.isEmpty()) {
    built.dispose();
    return null;
  }
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  // Soft contact shadow under the car.
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.max(size.x, size.z) * 1.35, Math.max(size.x, size.z) * 0.75),
    new THREE.MeshBasicMaterial({
      map: sharedAssets.contactShadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(center.x, box.min.y + 0.01, center.z);
  scene.add(shadow);

  const fov = 28;
  const camera = new THREE.PerspectiveCamera(fov, THUMB_W / THUMB_H, 0.1, 500);
  const radius = size.length() / 2;
  const dist = (radius / Math.sin(THREE.MathUtils.degToRad(fov / 2))) * 0.82;
  // The car's nose points toward -Z in the game, so view it from the front-side three-quarter.
  const dir = new THREE.Vector3(0.8, 0.3, -1).normalize();
  camera.position.copy(center).addScaledVector(dir, dist);
  camera.lookAt(center.x, center.y - size.y * 0.04, center.z);

  r.render(scene, camera);
  let url: string | null = null;
  try {
    url = r.domElement.toDataURL('image/webp', 0.92);
  } catch {
    url = null;
  }

  scene.remove(shadow);
  shadow.geometry.dispose();
  (shadow.material as THREE.Material).dispose();
  scene.remove(built.group);
  built.dispose();
  return url;
}

export function getCarThumbnail(spec: CarSpec, colorHex: string): Promise<string | null> {
  const key = `${spec.id}|${colorHex.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // One render at a time so a long list never spikes memory / frame time.
  const job = queue.then(() => renderThumb(spec, colorHex)).catch(() => null);
  queue = job;
  cache.set(key, job);
  return job;
}
