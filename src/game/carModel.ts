import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { configureSafeGltfTextures } from './safeGltfLoader';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarSpec } from './types';
import type { SharedCarAssets, WheelAssembly } from './carBuilder';
import { sharedCarEnvUniforms } from './carEnv';

THREE.Cache.enabled = true;

const cache = new Map<string, Promise<GLTF>>();
const resolvedGltfCache = new Map<string, GLTF>();
const failedUrls = new Set<string>();
const templateCache = new Map<string, PreprocessedCarTemplate>();
const sharedTrafficMatCache = new Map<string, THREE.Material>();
const sharedWheelGeoCache = new Map<string, CachedWheelGeoBundle>();
const wheelMatCacheByAssets = new WeakMap<SharedCarAssets, Map<string, THREE.Material>>();
interface FallbackSharedMatsBundle {
  tireMat: THREE.MeshStandardMaterial;
  rimSilver: THREE.MeshPhysicalMaterial;
  rimBlack: THREE.MeshPhysicalMaterial;
  rimGold: THREE.MeshPhysicalMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  darkTrimMat: THREE.MeshStandardMaterial;
  matteBlackMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  amberMat: THREE.MeshStandardMaterial;
  cyanLedMat: THREE.MeshStandardMaterial;
  tailBaseMat: THREE.MeshStandardMaterial;
}

let fallbackWheelGeoCache: {
  tireGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  spokesGeo: THREE.BufferGeometry;
  hubGeo: THREE.BufferGeometry;
  rotorGeo: THREE.BufferGeometry;
} | null = null;
const fallbackSharedMatsByAssets = new WeakMap<SharedCarAssets, FallbackSharedMatsBundle>();
let defaultFallbackSharedMats: FallbackSharedMatsBundle | null = null;
let cachedMetroSignTex: THREE.CanvasTexture | null = null;
let cachedTaxiSignTex: THREE.CanvasTexture | null = null;
let cachedTaxiCheckerTex: THREE.CanvasTexture | null = null;

let sharedLoader: GLTFLoader | null = null;
const preloadQueue: string[] = [];
const preloadQueuedSet = new Set<string>();
let activePreloadCount = 0;

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = configureSafeGltfTextures(new GLTFLoader());
    const draco = new DRACOLoader();
    draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    sharedLoader.setDRACOLoader(draco);
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

type PaintCalibrationKind = 'hero' | 'muscle' | 'fleet' | 'utility' | 'standard';

interface CalibratedPaintParams {
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  envMapIntensity: number;
  flakeStrength: number;
}

/**
 * Physically grounded per-color & per-car automotive paint calibration.
 * Prevents white cars from turning grey/chrome in sun and keeps black cars
 * deep piano-black with sculptural edge highlights even at night or in the garage.
 */
function computeCalibratedPaintParams(
  color: THREE.Color,
  kind: PaintCalibrationKind,
  lightweight: boolean
): CalibratedPaintParams {
  const maxC = Math.max(color.r, color.g, color.b);
  const minC = Math.min(color.r, color.g, color.b);
  const sat = maxC - minC;
  const lum = color.r * 0.299 + color.g * 0.587 + color.b * 0.114;

  const isLightNeutral = lum >= 0.62 && sat <= 0.18;
  const isDeepBlack = lum <= 0.095;
  const isMetallicSilver = !isLightNeutral && !isDeepBlack && lum >= 0.34 && sat <= 0.14;

  let metalness: number;
  let roughness: number;
  let clearcoatRoughness: number;
  let envMapIntensity: number;
  let flakeStrength: number;

  if (kind === 'fleet' || kind === 'utility') {
    // Commercial / fleet enamel lacquer (HiAce, Ambulance, Bus, TukTuk)
    metalness = isLightNeutral ? 0.04 : isDeepBlack ? 0.14 : isMetallicSilver ? 0.42 : 0.12;
    roughness = isLightNeutral ? 0.28 : isDeepBlack ? 0.22 : 0.25;
    clearcoatRoughness = isLightNeutral ? 0.095 : 0.075;
    envMapIntensity = isLightNeutral ? 0.42 : isDeepBlack ? 0.56 : 0.52;
    flakeStrength = 0;
  } else if (kind === 'hero' || kind === 'muscle') {
    // Supercar & muscle automotive lacquer (true pigment color, restrained reflection)
    if (isLightNeutral) {
      metalness = 0.06;
      roughness = 0.24;
      clearcoatRoughness = 0.075;
      envMapIntensity = 0.46;
      flakeStrength = 0;
    } else if (isDeepBlack) {
      metalness = 0.22;
      roughness = 0.18;
      clearcoatRoughness = 0.048;
      envMapIntensity = 0.66;
      flakeStrength = 0.02;
    } else if (isMetallicSilver) {
      metalness = 0.52;
      roughness = 0.21;
      clearcoatRoughness = 0.055;
      envMapIntensity = 0.68;
      flakeStrength = 0.025;
    } else {
      metalness = kind === 'muscle' ? 0.26 : 0.24;
      roughness = 0.20;
      clearcoatRoughness = 0.055;
      envMapIntensity = 0.60;
      flakeStrength = 0.025;
    }
  } else {
    // Standard street cars (Megane, fallback)
    if (isLightNeutral) {
      metalness = 0.05;
      roughness = 0.26;
      clearcoatRoughness = 0.085;
      envMapIntensity = 0.44;
      flakeStrength = 0;
    } else if (isDeepBlack) {
      metalness = 0.18;
      roughness = 0.21;
      clearcoatRoughness = 0.055;
      envMapIntensity = 0.58;
      flakeStrength = 0.015;
    } else {
      metalness = isMetallicSilver ? 0.46 : 0.18;
      roughness = 0.23;
      clearcoatRoughness = 0.065;
      envMapIntensity = 0.54;
      flakeStrength = 0.018;
    }
  }

  if (lightweight) {
    return {
      metalness,
      roughness: Math.min(0.42, roughness + 0.12),
      clearcoat: 0,
      clearcoatRoughness,
      envMapIntensity: Math.max(0.32, envMapIntensity * 0.75),
      flakeStrength: 0,
    };
  }

  return {
    metalness,
    roughness,
    clearcoat: kind === 'fleet' || kind === 'utility' ? 0.68 : 0.84,
    clearcoatRoughness,
    envMapIntensity,
    flakeStrength,
  };
}

/**
 * Physically-inspired laminated automotive glass shader (zero extra transmission render pass).
 * Keeps glass clear straight-on so cabins remain readable while ramping opacity and crisp
 * live time-of-day/showroom sky-horizon specular reflection at grazing angles via Schlick Fresnel.
 */
function applyAutomotiveGlassShader(
  mat: THREE.MeshPhysicalMaterial,
  opts: {
    baseAlpha?: number;
    edgeAlpha?: number;
    fresnelTint?: number;
    sheenBoost?: number;
    cacheTag?: string;
  } = {}
): void {
  const baseAlpha = opts.baseAlpha ?? 0.30;
  const edgeAlpha = opts.edgeAlpha ?? 0.92;
  const fresnelTint = new THREE.Color(opts.fresnelTint ?? 0xbcd8f8);
  const sheenBoost = opts.sheenBoost ?? 0.48;
  const tag = opts.cacheTag ?? 'auto';
  mat.customProgramCacheKey = () => `aaa-auto-glass-v3-${tag}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlassBaseA = { value: baseAlpha };
    shader.uniforms.uGlassEdgeA = { value: edgeAlpha };
    shader.uniforms.uGlassSheen = { value: sheenBoost };
    shader.uniforms.uGlassTint = { value: fresnelTint };
    shader.uniforms.uEnvSkyTop = sharedCarEnvUniforms.uEnvSkyTop;
    shader.uniforms.uEnvSkyHoriz = sharedCarEnvUniforms.uEnvSkyHoriz;
    shader.uniforms.uEnvGround = sharedCarEnvUniforms.uEnvGround;
    shader.uniforms.uEnvHorizGlow = sharedCarEnvUniforms.uEnvHorizGlow;
    shader.uniforms.uEnvStrength = sharedCarEnvUniforms.uEnvStrength;
    shader.vertexShader =
      `varying vec3 vAaaGlassWPos;\nvarying vec3 vAaaGlassWNorm;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 _agWp = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           _agWp = instanceMatrix * _agWp;
         #endif
         vAaaGlassWPos = (modelMatrix * _agWp).xyz;
         vAaaGlassWNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader =
      `varying vec3 vAaaGlassWPos;\nvarying vec3 vAaaGlassWNorm;\nuniform float uGlassBaseA;\nuniform float uGlassEdgeA;\nuniform float uGlassSheen;\nuniform vec3 uGlassTint;\nuniform vec3 uEnvSkyTop;\nuniform vec3 uEnvSkyHoriz;\nuniform vec3 uEnvGround;\nuniform vec3 uEnvHorizGlow;\nuniform float uEnvStrength;\n` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
           vec3 gN = normalize(vAaaGlassWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
           vec3 gV = normalize(cameraPosition - vAaaGlassWPos);
           float gNdotV = clamp(dot(gN, gV), 0.0, 1.0);
           // Physically grounded Schlick Fresnel for laminated automotive glass (IOR ~1.52 -> F0 ~0.045)
           float gSchlick = 0.045 + 0.955 * pow(1.0 - gNdotV, 4.2);
           vec3 gR = reflect(-gV, gN);
           vec3 gSky = mix(uEnvSkyHoriz, uEnvSkyTop, smoothstep(0.03, 0.68, max(gR.y, 0.0)));
           vec3 gGnd = mix(uEnvGround, uEnvGround * 0.25, smoothstep(0.0, 0.36, max(-gR.y, 0.0)));
           float gHorizon = exp(-pow((gR.y - 0.02) * 14.0, 2.0));
           vec3 gEnvCol = (gR.y >= 0.0 ? gSky : gGnd) + uEnvHorizGlow * gHorizon * 0.36;
           gEnvCol = mix(gEnvCol, uGlassTint * (0.28 + 0.72 * uEnvStrength), 0.16);
           float gAlpha = mix(uGlassBaseA, uGlassEdgeA, clamp(gSchlick * 1.15, 0.0, 1.0));
           diffuseColor.a = max(diffuseColor.a, gAlpha);
           outgoingLight += gEnvCol * (gSchlick * uGlassSheen * uEnvStrength);
         }
         #include <opaque_fragment>`
      );
  };
  mat.needsUpdate = true;
}

/**
 * Physically-grounded dual-layer automotive metallic paint shader:
 * - Two-tone metallic flop operates on the basecoat albedo (#include <color_fragment>)
 *   so clearcoat Fresnel specular reflections remain pure and razor-bright at grazing angles.
 * - Live world-reflected sky-edge lift + anti-aliased dual-scale micro-flake pearlescence
 *   (zero voxel cubes, zero shimmering at distance, reacts to night/golden/showroom lighting).
 */
function applyMetallicPaintFlopShader(
  mat: THREE.MeshPhysicalMaterial,
  opts: {
    flopStrength?: number;
    flakeStrength?: number;
    cacheTag?: string;
  } = {}
): void {
  const flopStrength = opts.flopStrength ?? 0.18;
  const flakeStrength = opts.flakeStrength ?? 0.072;
  const tag = opts.cacheTag ?? 'std';
  const flakeUniform = { value: flakeStrength };
  mat.userData.__uFlakeStr = flakeUniform;
  mat.customProgramCacheKey = () => `aaa-metal-flop-v3-${tag}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlopStr = { value: flopStrength };
    shader.uniforms.uFlakeStr = flakeUniform;
    shader.uniforms.uEnvSkyTop = sharedCarEnvUniforms.uEnvSkyTop;
    shader.uniforms.uEnvSkyHoriz = sharedCarEnvUniforms.uEnvSkyHoriz;
    shader.uniforms.uEnvStrength = sharedCarEnvUniforms.uEnvStrength;
    shader.vertexShader =
      `varying vec3 vAaaPaintObjPos;\nvarying vec3 vAaaPaintWPos;\nvarying vec3 vAaaPaintWNorm;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vAaaPaintObjPos = position;
         vec4 _apWp = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           _apWp = instanceMatrix * _apWp;
         #endif
         vAaaPaintWPos = (modelMatrix * _apWp).xyz;
         vAaaPaintWNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader =
      `varying vec3 vAaaPaintObjPos;\nvarying vec3 vAaaPaintWPos;\nvarying vec3 vAaaPaintWNorm;\nuniform float uFlopStr;\nuniform float uFlakeStr;\nuniform vec3 uEnvSkyTop;\nuniform vec3 uEnvSkyHoriz;\nuniform float uEnvStrength;\n` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           {
             vec3 pN0 = normalize(vAaaPaintWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
             vec3 pV0 = normalize(cameraPosition - vAaaPaintWPos);
             float pNV0 = clamp(dot(pN0, pV0), 0.0, 1.0);
             // Two-tone metallic basecoat flop: never boosts albedo above 1.0 so colors stay true and grounded
             float pFlopBase = mix(1.0 - uFlopStr * 0.85, 1.0, pow(pNV0, 0.78));
             diffuseColor.rgb *= pFlopBase;
           }`
        )
        .replace(
          '#include <opaque_fragment>',
          `{
             vec3 pN = normalize(vAaaPaintWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
             vec3 pV = normalize(cameraPosition - vAaaPaintWPos);
             float pNdotV = clamp(dot(pN, pV), 0.0, 1.0);
             float pFres = 0.04 + 0.96 * pow(1.0 - pNdotV, 4.4);
             vec3 pR = reflect(-pV, pN);
             vec3 pSkyLift = mix(uEnvSkyHoriz * 0.62, uEnvSkyTop * 0.92, smoothstep(0.0, 0.58, max(pR.y, 0.0)));
             outgoingLight += pSkyLift * (pFres * 0.035 * uEnvStrength);
             float pDistFade = smoothstep(26.0, 3.8, length(vViewPosition));
             if (pDistFade > 0.01 && uFlakeStr > 0.001) {
               // Subtle dual-scale pearlescent micro-flake (no blinding white sparkle)
               float f1 = sin(vAaaPaintObjPos.x * 510.0 + sin(vAaaPaintObjPos.y * 440.0) * 1.4) * sin(vAaaPaintObjPos.z * 530.0 + cos(vAaaPaintObjPos.x * 390.0) * 1.3);
               float f2 = sin(vAaaPaintObjPos.y * 620.0 - vAaaPaintObjPos.z * 480.0) * cos(vAaaPaintObjPos.x * 580.0 + vAaaPaintObjPos.y * 410.0);
               float pSparkle = smoothstep(0.68, 0.99, f1 * 0.58 + f2 * 0.48) * pow(pNdotV, 1.8);
               outgoingLight += mix(diffuseColor.rgb, vec3(0.96, 0.96, 0.94), 0.35) * (pSparkle * uFlakeStr * pDistFade * (0.45 + 0.55 * uEnvStrength));
             }
           }
           #include <opaque_fragment>`
        );
  };
  mat.needsUpdate = true;
}

// Phones have a fraction of a desktop GPU's memory bandwidth: a single 4096x4096 body atlas (+ mipmaps) is ~85 MB of VRAM
// while a phone screen can never show more than ~2048 texels across a whole car. The engine sets this cap on phones so
// oversized GLB textures are resampled once at load time (high-quality resize, no colour/alpha conversion).
let glbTextureCap = 0;
export function setGlbTextureCap(maxDim: number): void {
  glbTextureCap = maxDim > 0 ? Math.floor(maxDim) : 0;
}

async function capGltfTextures(gltf: GLTF, cap: number): Promise<void> {
  if (!cap || typeof createImageBitmap !== 'function') return;
  const seen = new Set<THREE.Texture>();
  const jobs: Promise<void>[] = [];
  const shrink = async (tx: THREE.Texture) => {
    const img = tx.image as (ImageBitmap | HTMLImageElement | HTMLCanvasElement | undefined);
    if (!img) return;
    const w = (img as ImageBitmap).width || (img as HTMLImageElement).naturalWidth || 0;
    const h = (img as ImageBitmap).height || (img as HTMLImageElement).naturalHeight || 0;
    if (Math.max(w, h) <= cap) return;
    const k = cap / Math.max(w, h);
    try {
      const bmp = await createImageBitmap(img, {
        resizeWidth: Math.max(1, Math.round(w * k)),
        resizeHeight: Math.max(1, Math.round(h * k)),
        resizeQuality: 'high',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
      tx.image = bmp;
      tx.needsUpdate = true;
    } catch {
      /* keep the original texture if the browser cannot resample it */
    }
  };
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      for (const key in mat) {
        const tx = (mat as unknown as Record<string, unknown>)[key];
        if (tx instanceof THREE.Texture && !(tx as THREE.CubeTexture).isCubeTexture && !seen.has(tx)) {
          seen.add(tx);
          jobs.push(shrink(tx));
        }
      }
    }
  });
  await Promise.all(jobs);
}

export function loadGlbModel(url: string): Promise<GLTF> {
  if (failedUrls.has(url)) {
    return Promise.reject(new Error(`Model previously failed to load: ${url}`));
  }
  let p = cache.get(url);
  if (!p) {
    const resolvedUrl = /^https?:\/\//i.test(url) ? url : `${import.meta.env.BASE_URL}${url}`;
    p = getLoader()
      .loadAsync(resolvedUrl)
      .then(async (gltf) => {
        await capGltfTextures(gltf, glbTextureCap);
        resolvedGltfCache.set(url, gltf);
        // Compute bounding spheres once on the canonical asset so clones inherit them
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.geometry && !m.geometry.boundingSphere) {
            m.geometry.computeBoundingSphere();
          }
        });
        return gltf;
      })
      .catch((err) => {
        failedUrls.add(url);
        cache.delete(url);
        throw err;
      });
    cache.set(url, p);
  }
  return p;
}

export function isCarModelReady(url: string): boolean {
  return Boolean(url && resolvedGltfCache.has(url));
}

export function waitForCarModelReady(url: string, timeoutMs = 4500): Promise<boolean> {
  if (!url) return Promise.resolve(true);
  if (resolvedGltfCache.has(url)) return Promise.resolve(true);
  if (failedUrls.has(url)) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, timeoutMs);
    loadGlbModel(url)
      .then(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(true);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(false);
        }
      });
  });
}

/** Immediately bumps a car model URL to load now (e.g. when user opens Garage/Lobby preview). */
export function prioritizeCarModel(url: string): void {
  if (!url || resolvedGltfCache.has(url)) return;
  failedUrls.delete(url);
  void loadGlbModel(url).catch(() => undefined);
}

function scheduleIdleStep(fn: () => void, delayMs = 120) {
  if (typeof window === 'undefined') return;
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof ric === 'function') {
    window.setTimeout(() => ric(fn, { timeout: 450 }), delayMs);
  } else {
    window.setTimeout(fn, delayMs);
  }
}

function drainPreloadQueue() {
  while (activePreloadCount < 2 && preloadQueue.length > 0) {
    const next = preloadQueue.shift()!;
    preloadQueuedSet.delete(next);
    if (!next || resolvedGltfCache.has(next)) continue;
    failedUrls.delete(next);
    activePreloadCount++;
    loadGlbModel(next)
      .catch(() => undefined)
      .finally(() => {
        activePreloadCount = Math.max(0, activePreloadCount - 1);
        if (preloadQueue.length > 0) {
          scheduleIdleStep(drainPreloadQueue, 80);
        }
      });
  }
}

/** Preloads essential URLs now and drains remaining optional car GLBs sequentially in idle frames. */
export function preloadCarModels(urls: string[], deferredUrls: string[] = []): void {
  for (const url of urls) {
    if (url) {
      failedUrls.delete(url);
      void loadGlbModel(url).catch(() => undefined);
    }
  }
  for (const url of deferredUrls) {
    if (!url || resolvedGltfCache.has(url) || preloadQueuedSet.has(url)) continue;
    preloadQueuedSet.add(url);
    preloadQueue.push(url);
  }
  if (preloadQueue.length > 0 && activePreloadCount < 2) {
    scheduleIdleStep(drainPreloadQueue, 240);
  }
}

export function getCarTargetLength(spec: CarSpec): number {
  return spec.targetLengthM ?? Math.abs(spec.wheelBaseRear - spec.wheelBaseFront) + 1.8;
}

function getModelRotationY(url: string): number {
  // The Ford Raptor asset faces the opposite longitudinal direction from the game vehicle convention.
  if (url.includes('2024_ford_f-150_raptor_r')) return Math.PI;
  if (url.includes('2009_renault_megane_grand_tour')) return Math.PI;
  if (url.includes('2003_ford_e-450_ambulance')) return Math.PI;
  if (url.includes('2017_lotus_exige_cup_380')) return Math.PI;
  if (url.includes('2018_aston_martin_vantage_gte')) return Math.PI;
  if (url.includes('2020_jeep_gladiator')) return Math.PI;
  if (url.includes('low_poly_autorickshaw_aka_tuktuk')) return Math.PI;
  if (url.includes('auto_rickshawtuk-tuk_model_lookdepth')) return Math.PI / 2;
  if (url.includes('brisbane_metro_lhd')) return Math.PI / 2;
  return 0; // camaro and hiace natively face -Z
}

function findModelWheels(carScene: THREE.Object3D): {
  fl?: THREE.Object3D;
  fr?: THREE.Object3D;
  rl?: THREE.Object3D;
  rr?: THREE.Object3D;
} {
  let fl = carScene.getObjectByName('wheel_fl');
  let fr = carScene.getObjectByName('wheel_fr');
  let rl = carScene.getObjectByName('wheel_rl');
  let rr = carScene.getObjectByName('wheel_rr');

  if (!fl) {
    fl = carScene.getObjectByName('wheel_0');
    fr = carScene.getObjectByName('wheel_2');
    rl = carScene.getObjectByName('wheel_1');
    rr = carScene.getObjectByName('wheel_3');
  }

  return { fl: fl || undefined, fr: fr || undefined, rl: rl || undefined, rr: rr || undefined };
}

interface WheelRigPlan {
  wheel: WheelAssembly;
  hub: THREE.Vector3;
  actualRadius: number;
  wheelWidth: number;
  parts: THREE.Object3D[];
  caliperParts: THREE.Object3D[];
  steerOnlyParts?: THREE.Object3D[];
}

interface ExtractedWheelSlot {
  side: -1 | 1;
  isFront: boolean;
  hub: THREE.Vector3;
  radius: number;
  width: number;
}

interface CachedWheelPlanTemplate {
  side: -1 | 1;
  isFront: boolean;
  isFrontCenter?: boolean;
  isExtraAxle?: boolean;
  hub: THREE.Vector3;
  actualRadius: number;
  wheelWidth: number;
  partIds: string[];
  caliperPartIds: string[];
  steerOnlyPartIds: string[];
}

interface PreprocessedCarTemplate {
  scene: THREE.Group;
  isCamaro: boolean;
  isLowPolyTukTuk: boolean;
  isTripoTukTuk: boolean;
  isBrisbaneBus: boolean;
  isThreeWheeler: boolean;
  wheelPlans: CachedWheelPlanTemplate[];
  extractedSlots: ExtractedWheelSlot[];
}

function createExtraWheelAssembly(
  parentGroup: THREE.Group,
  isFront: boolean,
  side: -1 | 1,
  radius: number,
  assets: SharedCarAssets | undefined,
  disposableGeos: THREE.BufferGeometry[],
  disposableMats: THREE.Material[]
): WheelAssembly {
  const steerPivot = new THREE.Group();
  const suspPivot = new THREE.Group();
  const spinGroup = new THREE.Group();

  const blurGeo = new THREE.RingGeometry(radius * 0.16, radius * 0.88, 24);
  blurGeo.rotateY((side * Math.PI) / 2);
  disposableGeos.push(blurGeo);

  const blurMat = new THREE.MeshBasicMaterial({
    map: assets?.wheelBlurTex ?? null,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  disposableMats.push(blurMat);

  const blurDisc = new THREE.Mesh(blurGeo, blurMat);
  blurDisc.visible = false;
  spinGroup.add(blurDisc);

  suspPivot.add(spinGroup);
  steerPivot.add(suspPivot);
  parentGroup.add(steerPivot);

  return {
    steerPivot,
    suspPivot,
    spinGroup,
    blurDisc,
    blurMat,
    baseY: radius,
    xLocal: 0,
    zLocal: 0,
    actualRadius: radius,
    isFront,
    side,
  };
}

function splitMeshByTriangleRegion(
  mesh: THREE.Mesh,
  carScene: THREE.Object3D,
  classifyCentroid: (cx: number, cy: number, cz: number) => string | null
): Map<string, THREE.Mesh> {
  const result = new Map<string, THREE.Mesh>();
  const geo = mesh.geometry;
  const posAttr = geo.getAttribute('position');
  if (!posAttr || !mesh.parent) return result;

  carScene.updateMatrixWorld(true);
  mesh.updateWorldMatrix(true, false);
  const toScene = mesh.matrixWorld;
  const normAttr = geo.getAttribute('normal');
  const uvAttr = geo.getAttribute('uv');
  const idxAttr = geo.getIndex();
  const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount === 0) return result;

  const getIndex = (ti: number) => (idxAttr ? idxAttr.getX(ti) : ti);
  const buckets = new Map<string, number[]>();
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = getIndex(t * 3);
    const i1 = getIndex(t * 3 + 1);
    const i2 = getIndex(t * 3 + 2);
    va.fromBufferAttribute(posAttr, i0).applyMatrix4(toScene);
    vb.fromBufferAttribute(posAttr, i1).applyMatrix4(toScene);
    vc.fromBufferAttribute(posAttr, i2).applyMatrix4(toScene);
    const cx = (va.x + vb.x + vc.x) / 3;
    const cy = (va.y + vb.y + vc.y) / 3;
    const cz = (va.z + vb.z + vc.z) / 3;
    const key = classifyCentroid(cx, cy, cz);
    if (!key) continue;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(t);
  }

  if (buckets.size === 0) return result;

  for (const [key, tris] of buckets.entries()) {
    const newCount = tris.length * 3;
    const newPos = new Float32Array(newCount * 3);
    const newNorm = normAttr ? new Float32Array(newCount * 3) : null;
    const newUv = uvAttr ? new Float32Array(newCount * 2) : null;

    for (let i = 0; i < tris.length; i++) {
      const t = tris[i];
      for (let k = 0; k < 3; k++) {
        const srcIdx = getIndex(t * 3 + k);
        const dstIdx = i * 3 + k;
        newPos[dstIdx * 3] = posAttr.getX(srcIdx);
        newPos[dstIdx * 3 + 1] = posAttr.getY(srcIdx);
        newPos[dstIdx * 3 + 2] = posAttr.getZ(srcIdx);
        if (newNorm && normAttr) {
          newNorm[dstIdx * 3] = normAttr.getX(srcIdx);
          newNorm[dstIdx * 3 + 1] = normAttr.getY(srcIdx);
          newNorm[dstIdx * 3 + 2] = normAttr.getZ(srcIdx);
        }
        if (newUv && uvAttr) {
          newUv[dstIdx * 2] = uvAttr.getX(srcIdx);
          newUv[dstIdx * 2 + 1] = uvAttr.getY(srcIdx);
        }
      }
    }

    const subGeo = new THREE.BufferGeometry();
    subGeo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
    if (newNorm) subGeo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
    else subGeo.computeVertexNormals();
    if (newUv) subGeo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
    subGeo.computeBoundingBox();
    subGeo.computeBoundingSphere();

    const subMesh = new THREE.Mesh(subGeo, mesh.material);
    subMesh.name = `${mesh.name}__${key}`;
    subMesh.position.copy(mesh.position);
    subMesh.quaternion.copy(mesh.quaternion);
    subMesh.scale.copy(mesh.scale);
    subMesh.castShadow = mesh.castShadow;
    subMesh.receiveShadow = mesh.receiveShadow;
    mesh.parent.add(subMesh);
    result.set(key, subMesh);
  }

  mesh.visible = false;
  return result;
}

function planMultiPartWheelPartsByQuadrant(
  carScene: THREE.Object3D,
  wheelMatcher: (node: THREE.Object3D) => boolean,
  hubBoundsMatcher?: (node: THREE.Object3D) => boolean,
  caliperMatcher?: (node: THREE.Object3D) => boolean
): {
  side: -1 | 1;
  isFront: boolean;
  hub: THREE.Vector3;
  actualRadius: number;
  wheelWidth: number;
  parts: THREE.Object3D[];
  caliperParts: THREE.Object3D[];
}[] {
  const wheelParts: THREE.Object3D[] = [];
  const caliperAll: THREE.Object3D[] = [];
  carScene.traverse((child) => {
    if (wheelMatcher(child)) wheelParts.push(child);
    else if (caliperMatcher?.(child)) caliperAll.push(child);
  });
  if (wheelParts.length < 4) return [];

  const buckets = new Map<string, THREE.Object3D[]>();
  const box = new THREE.Box3();
  const center = new THREE.Vector3();

  for (const part of wheelParts) {
    box.setFromObject(part);
    if (box.isEmpty()) continue;
    box.getCenter(center);
    const side = center.x < 0 ? -1 : 1;
    const isFront = center.z < 0;
    const key = `${side}_${isFront ? 'F' : 'R'}`;
    const list = buckets.get(key) || [];
    list.push(part);
    buckets.set(key, list);
  }

  if (buckets.size < 4) return [];

  const caliperBuckets = new Map<string, THREE.Object3D[]>();
  for (const cNode of caliperAll) {
    box.setFromObject(cNode);
    if (box.isEmpty()) continue;
    box.getCenter(center);
    const side = center.x < 0 ? -1 : 1;
    const isFront = center.z < 0;
    const key = `${side}_${isFront ? 'F' : 'R'}`;
    const list = caliperBuckets.get(key) || [];
    list.push(cNode);
    caliperBuckets.set(key, list);
  }

  const plans: {
    side: -1 | 1;
    isFront: boolean;
    hub: THREE.Vector3;
    actualRadius: number;
    wheelWidth: number;
    parts: THREE.Object3D[];
    caliperParts: THREE.Object3D[];
  }[] = [];
  const size = new THREE.Vector3();
  for (const [key, list] of buckets.entries()) {
    const side: -1 | 1 = key.startsWith('-1_') ? -1 : 1;
    const isFront = key.endsWith('_F');

    const hubSources = hubBoundsMatcher ? list.filter(hubBoundsMatcher) : list;
    const boundsList = hubSources.length > 0 ? hubSources : list;

    const combined = new THREE.Box3();
    for (const part of boundsList) {
      combined.expandByObject(part);
    }
    const hub = new THREE.Vector3();
    combined.getCenter(hub);
    combined.getSize(size);
    const actualRadius = Math.max(0.22, Math.max(size.y, size.z) * 0.5);
    const wheelWidth = Math.max(0.18, size.x);

    plans.push({
      side,
      isFront,
      hub,
      actualRadius,
      wheelWidth,
      parts: list,
      caliperParts: caliperBuckets.get(key) || [],
    });
  }
  return plans;
}

function extractBakedWheelSlotsFromMesh(mesh: THREE.Mesh, carScene: THREE.Object3D): ExtractedWheelSlot[] {
  const geo = mesh.geometry;
  const posAttr = geo.getAttribute('position');
  if (!posAttr) return [];

  carScene.updateMatrixWorld(true);
  mesh.updateWorldMatrix(true, false);
  const toScene = mesh.matrixWorld;
  const normAttr = geo.getAttribute('normal');
  const uvAttr = geo.getAttribute('uv');
  const idxAttr = geo.getIndex();

  const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount < 16) return [];

  const getIndex = (ti: number) => (idxAttr ? idxAttr.getX(ti) : ti);

  const vCount = posAttr.count;
  const sceneX = new Float32Array(vCount);
  const sceneY = new Float32Array(vCount);
  const sceneZ = new Float32Array(vCount);
  const tmpV = new THREE.Vector3();

  const parent = new Int32Array(vCount);
  for (let i = 0; i < vCount; i++) parent[i] = i;
  const find = (x: number) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  const spatialMap = new Map<string, number>();
  for (let i = 0; i < vCount; i++) {
    tmpV.fromBufferAttribute(posAttr, i).applyMatrix4(toScene);
    sceneX[i] = tmpV.x;
    sceneY[i] = tmpV.y;
    sceneZ[i] = tmpV.z;
    const key = `${Math.round(tmpV.x * 500)}_${Math.round(tmpV.y * 500)}_${Math.round(tmpV.z * 500)}`;
    const prev = spatialMap.get(key);
    if (prev !== undefined) unite(i, prev);
    else spatialMap.set(key, i);
  }

  for (let t = 0; t < triCount; t++) {
    const a = getIndex(t * 3);
    const b = getIndex(t * 3 + 1);
    const c = getIndex(t * 3 + 2);
    unite(a, b);
    unite(b, c);
  }

  const compTris = new Map<number, number[]>();
  const compStats = new Map<
    number,
    { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
  >();

  for (let t = 0; t < triCount; t++) {
    const a = getIndex(t * 3);
    const b = getIndex(t * 3 + 1);
    const c = getIndex(t * 3 + 2);
    const root = find(a);
    let list = compTris.get(root);
    if (!list) {
      list = [];
      compTris.set(root, list);
      compStats.set(root, {
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
      });
    }
    list.push(t);
    const st = compStats.get(root)!;
    for (const vi of [a, b, c]) {
      const vx = sceneX[vi];
      const vy = sceneY[vi];
      const vz = sceneZ[vi];
      if (vx < st.minX) st.minX = vx;
      if (vx > st.maxX) st.maxX = vx;
      if (vy < st.minY) st.minY = vy;
      if (vy > st.maxY) st.maxY = vy;
      if (vz < st.minZ) st.minZ = vz;
      if (vz > st.maxZ) st.maxZ = vz;
    }
  }

  const wheelRoots = new Set<number>();
  const extractedByQuadrant = new Map<string, ExtractedWheelSlot>();

  for (const [root, st] of compStats.entries()) {
    const dx = st.maxX - st.minX;
    const dy = st.maxY - st.minY;
    const dz = st.maxZ - st.minZ;
    const cx = (st.minX + st.maxX) * 0.5;
    const cy = (st.minY + st.maxY) * 0.5;
    const cz = (st.minZ + st.maxZ) * 0.5;

    const isWheelShape =
      st.minY < 0.14 &&
      dy >= 0.42 &&
      dy <= 1.05 &&
      dz >= 0.42 &&
      dz <= 1.05 &&
      Math.abs(dy - dz) < 0.16 &&
      dx >= 0.12 &&
      dx <= 0.65 &&
      Math.abs(cx) > 0.4 &&
      Math.abs(cz) > 0.6;

    if (isWheelShape) {
      wheelRoots.add(root);
      const side: -1 | 1 = cx < 0 ? -1 : 1;
      const isFront = cz < 0;
      const key = `${side}_${isFront ? 'F' : 'R'}`;
      if (!extractedByQuadrant.has(key)) {
        extractedByQuadrant.set(key, {
          side,
          isFront,
          hub: new THREE.Vector3(cx, cy, cz),
          radius: Math.max(dy, dz) * 0.5,
          width: dx,
        });
      }
    }
  }

  if (extractedByQuadrant.size < 4) return [];

  const keptTris: number[] = [];
  for (const [root, tris] of compTris.entries()) {
    if (!wheelRoots.has(root)) {
      for (const ti of tris) keptTris.push(ti);
    }
  }

  if (keptTris.length === 0) {
    mesh.visible = false;
  } else {
    const newCount = keptTris.length * 3;
    const newPos = new Float32Array(newCount * 3);
    const newNorm = normAttr ? new Float32Array(newCount * 3) : null;
    const newUv = uvAttr ? new Float32Array(newCount * 2) : null;

    for (let i = 0; i < keptTris.length; i++) {
      const t = keptTris[i];
      for (let k = 0; k < 3; k++) {
        const srcIdx = getIndex(t * 3 + k);
        const dstIdx = i * 3 + k;
        newPos[dstIdx * 3] = posAttr.getX(srcIdx);
        newPos[dstIdx * 3 + 1] = posAttr.getY(srcIdx);
        newPos[dstIdx * 3 + 2] = posAttr.getZ(srcIdx);
        if (newNorm && normAttr) {
          newNorm[dstIdx * 3] = normAttr.getX(srcIdx);
          newNorm[dstIdx * 3 + 1] = normAttr.getY(srcIdx);
          newNorm[dstIdx * 3 + 2] = normAttr.getZ(srcIdx);
        }
        if (newUv && uvAttr) {
          newUv[dstIdx * 2] = uvAttr.getX(srcIdx);
          newUv[dstIdx * 2 + 1] = uvAttr.getY(srcIdx);
        }
      }
    }

    const strippedGeo = new THREE.BufferGeometry();
    strippedGeo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
    if (newNorm) strippedGeo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
    else strippedGeo.computeVertexNormals();
    if (newUv) strippedGeo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
    strippedGeo.computeBoundingBox();
    strippedGeo.computeBoundingSphere();
    mesh.geometry = strippedGeo;
  }

  return Array.from(extractedByQuadrant.values());
}

function extractTripoTukTukWheels(carScene: THREE.Object3D): ExtractedWheelSlot[] {
  const bFront = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  const bRearL = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  const bRearR = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };

  const tmpV = new THREE.Vector3();
  const meshes: THREE.Mesh[] = [];
  carScene.updateMatrixWorld(true);

  carScene.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh || !m.visible || !/tripo_node/i.test(m.name)) return;
    meshes.push(m);
    const pos = m.geometry.getAttribute('position');
    if (!pos) return;
    const mat = m.matrixWorld;
    for (let i = 0; i < pos.count; i++) {
      tmpV.fromBufferAttribute(pos, i).applyMatrix4(mat);
      if (tmpV.y > 0.44) continue;
      if (tmpV.z < -0.62 && Math.abs(tmpV.x) < 0.24) {
        if (tmpV.x < bFront.minX) bFront.minX = tmpV.x;
        if (tmpV.x > bFront.maxX) bFront.maxX = tmpV.x;
        if (tmpV.y < bFront.minY) bFront.minY = tmpV.y;
        if (tmpV.y > bFront.maxY) bFront.maxY = tmpV.y;
        if (tmpV.z < bFront.minZ) bFront.minZ = tmpV.z;
        if (tmpV.z > bFront.maxZ) bFront.maxZ = tmpV.z;
      } else if (tmpV.z > 0.62 && tmpV.x < -0.24) {
        if (tmpV.x < bRearL.minX) bRearL.minX = tmpV.x;
        if (tmpV.x > bRearL.maxX) bRearL.maxX = tmpV.x;
        if (tmpV.y < bRearL.minY) bRearL.minY = tmpV.y;
        if (tmpV.y > bRearL.maxY) bRearL.maxY = tmpV.y;
        if (tmpV.z < bRearL.minZ) bRearL.minZ = tmpV.z;
        if (tmpV.z > bRearL.maxZ) bRearL.maxZ = tmpV.z;
      } else if (tmpV.z > 0.62 && tmpV.x > 0.24) {
        if (tmpV.x < bRearR.minX) bRearR.minX = tmpV.x;
        if (tmpV.x > bRearR.maxX) bRearR.maxX = tmpV.x;
        if (tmpV.y < bRearR.minY) bRearR.minY = tmpV.y;
        if (tmpV.y > bRearR.maxY) bRearR.maxY = tmpV.y;
        if (tmpV.z < bRearR.minZ) bRearR.minZ = tmpV.z;
        if (tmpV.z > bRearR.maxZ) bRearR.maxZ = tmpV.z;
      }
    }
  });

  if (!Number.isFinite(bFront.minX) || !Number.isFinite(bRearL.minX) || !Number.isFinite(bRearR.minX)) {
    return [];
  }

  const frontSlot: ExtractedWheelSlot = {
    side: -1,
    isFront: true,
    hub: new THREE.Vector3(0, 0.25, (bFront.minZ + bFront.maxZ) * 0.5 + 0.04),
    radius: 0.25,
    width: 0.17,
  };
  const rearLSlot: ExtractedWheelSlot = {
    side: -1,
    isFront: false,
    hub: new THREE.Vector3((bRearL.minX + bRearL.maxX) * 0.5 - 0.02, 0.25, (bRearL.minZ + bRearL.maxZ) * 0.5),
    radius: 0.25,
    width: 0.18,
  };
  const rearRSlot: ExtractedWheelSlot = {
    side: 1,
    isFront: false,
    hub: new THREE.Vector3((bRearR.minX + bRearR.maxX) * 0.5 + 0.02, 0.25, (bRearR.minZ + bRearR.maxZ) * 0.5),
    radius: 0.25,
    width: 0.18,
  };

  const wells = [
    { hub: frontSlot.hub, rSq: 0.29 * 0.29, halfW: 0.14 },
    { hub: rearLSlot.hub, rSq: 0.29 * 0.29, halfW: 0.15 },
    { hub: rearRSlot.hub, rSq: 0.29 * 0.29, halfW: 0.15 },
  ];

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  for (const m of meshes) {
    const geo = m.geometry;
    const pos = geo.getAttribute('position');
    if (!pos) continue;
    const norm = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    const idx = geo.getIndex();
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    const getI = (ti: number) => (idx ? idx.getX(ti) : ti);
    const toScene = m.matrixWorld;

    const kept: number[] = [];
    for (let t = 0; t < triCount; t++) {
      va.fromBufferAttribute(pos, getI(t * 3)).applyMatrix4(toScene);
      vb.fromBufferAttribute(pos, getI(t * 3 + 1)).applyMatrix4(toScene);
      vc.fromBufferAttribute(pos, getI(t * 3 + 2)).applyMatrix4(toScene);
      const cx = (va.x + vb.x + vc.x) / 3;
      const cy = (va.y + vb.y + vc.y) / 3;
      const cz = (va.z + vb.z + vc.z) / 3;

      let insideWell = false;
      if (cy < 0.44) {
        for (const w of wells) {
          if (Math.abs(cx - w.hub.x) <= w.halfW) {
            const dy = cy - w.hub.y;
            const dz = cz - w.hub.z;
            if (dy * dy + dz * dz <= w.rSq) {
              insideWell = true;
              break;
            }
          }
        }
      }
      if (!insideWell) kept.push(t);
    }

    if (kept.length < triCount && kept.length > 0) {
      const newCount = kept.length * 3;
      const newPos = new Float32Array(newCount * 3);
      const newNorm = norm ? new Float32Array(newCount * 3) : null;
      const newUv = uv ? new Float32Array(newCount * 2) : null;
      for (let i = 0; i < kept.length; i++) {
        const t = kept[i];
        for (let k = 0; k < 3; k++) {
          const sIdx = getI(t * 3 + k);
          const dIdx = i * 3 + k;
          newPos[dIdx * 3] = pos.getX(sIdx);
          newPos[dIdx * 3 + 1] = pos.getY(sIdx);
          newPos[dIdx * 3 + 2] = pos.getZ(sIdx);
          if (newNorm && norm) {
            newNorm[dIdx * 3] = norm.getX(sIdx);
            newNorm[dIdx * 3 + 1] = norm.getY(sIdx);
            newNorm[dIdx * 3 + 2] = norm.getZ(sIdx);
          }
          if (newUv && uv) {
            newUv[dIdx * 2] = uv.getX(sIdx);
            newUv[dIdx * 2 + 1] = uv.getY(sIdx);
          }
        }
      }
      const nextGeo = new THREE.BufferGeometry();
      nextGeo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
      if (newNorm) nextGeo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
      else nextGeo.computeVertexNormals();
      if (newUv) nextGeo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
      nextGeo.computeBoundingBox();
      nextGeo.computeBoundingSphere();
      m.geometry = nextGeo;
    }
  }

  return [frontSlot, rearLSlot, rearRSlot];
}

/**
 * Repairs only missing or invalid imported normals. Vertex positions and model hierarchy
 * are deliberately left untouched so vehicle silhouettes and original body panels remain intact.
 */
function ensureCarGeometryIntegrity(carScene: THREE.Object3D): void {
  carScene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    if (!position || position.count < 3) return;

    const normal = geometry.getAttribute('normal');
    let invalidNormals = !normal || normal.count !== position.count;
    if (!invalidNormals && normal) {
      // Sample the complete normal buffer: malformed normals cause noisy/patchy lighting.
      for (let i = 0; i < normal.count; i++) {
        const x = normal.getX(i);
        const y = normal.getY(i);
        const z = normal.getZ(i);
        const lenSq = x * x + y * y + z * z;
        if (!Number.isFinite(lenSq) || lenSq < 0.25 || lenSq > 2.25) {
          invalidNormals = true;
          break;
        }
      }
    }

    if (invalidNormals) geometry.computeVertexNormals();
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  });
}

/**
 * Builds & caches the preprocessed canonical CarTemplate ONCE per (url, targetLen).
 * All heavy Union-Find wheel extraction, triangle splitting, bounding-box normalization,
 * and node tagging run a single time on first load, so every subsequent clone is O(N) & < 1ms.
 */
function getPreprocessedCarTemplate(url: string, gltf: GLTF, spec: CarSpec): PreprocessedCarTemplate {
  const targetLen = getCarTargetLength(spec);
  const templateKey = `${url}__${targetLen.toFixed(3)}__${spec.id === 'chevrolet_camaro_1le' ? 'c' : 'g'}`;
  const cached = templateCache.get(templateKey);
  if (cached) return cached;

  const carScene = gltf.scene.clone(true) as THREE.Group;
  ensureCarGeometryIntegrity(carScene);

  if (url.includes('2003_ford_e-450_ambulance')) {
    const dupLod = carScene.getObjectByName('LOD');
    if (dupLod && dupLod.parent) dupLod.parent.remove(dupLod);
  } else if (url.includes('auto_rickshawtuk-tuk_model_lookdepth')) {
    const garbage: THREE.Object3D[] = [];
    carScene.traverse((child) => {
      if (
        /^(?:pPlane|pCylinder|pCube|directionalLight|areaLight|camera)/i.test(child.name) ||
        /polySurface(?:83|109|110|117|121)(?:_|$)/i.test(child.name) ||
        (child as THREE.Light).isLight ||
        (child as THREE.Camera).isCamera
      ) {
        garbage.push(child);
      }
    });
    for (const g of garbage) g.parent?.remove(g);
  }

  // Normalize orientation, length, centering, and grounding once
  const rotY = getModelRotationY(url);
  // Preserve the Ford GLB's authored upright axis. Only correct its heading;
  // applying an X-axis quarter-turn tips the truck onto its front/side.
  carScene.position.set(0, 0, 0);
  carScene.rotation.set(0, rotY, 0);
  carScene.scale.setScalar(1);
  carScene.updateMatrixWorld(true);

  const orientedBox = new THREE.Box3().setFromObject(carScene);
  const orientedSize = new THREE.Vector3();
  orientedBox.getSize(orientedSize);
  const currentLen = orientedSize.z > 0.001 ? orientedSize.z : 4.6;
  const scale = targetLen / currentLen;
  carScene.scale.setScalar(scale);
  carScene.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(carScene);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  carScene.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);
  carScene.matrixAutoUpdate = true;
  carScene.matrixWorldAutoUpdate = true;
  carScene.updateMatrixWorld(true);

  const isCamaro = spec.id === 'chevrolet_camaro_1le' && Boolean(carScene.getObjectByName('body'));
  const isSingleMeshBakedWheels =
    url.includes('2009_renault_megane_grand_tour') ||
    url.includes('2003_ford_e-450_ambulance') ||
    url.includes('hiace');
  const isLowPolyTukTuk = url.includes('low_poly_autorickshaw_aka_tuktuk');
  const isTripoTukTuk = url.includes('auto_rickshawtuk-tuk_model_lookdepth');
  const isBrisbaneBus = url.includes('brisbane_metro_lhd');

  const rawPlans: {
    side: -1 | 1;
    isFront: boolean;
    isFrontCenter?: boolean;
    isExtraAxle?: boolean;
    hub: THREE.Vector3;
    actualRadius: number;
    wheelWidth: number;
    parts: THREE.Object3D[];
    caliperParts: THREE.Object3D[];
    steerOnlyParts?: THREE.Object3D[];
  }[] = [];
  let extractedSlots: ExtractedWheelSlot[] = [];

  if (isCamaro) {
    const wSize = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      const wNode = carScene.getObjectByName(`wheel_${i}`);
      if (!wNode) continue;
      const hub = new THREE.Vector3();
      wNode.getWorldPosition(hub);
      const wBox = new THREE.Box3().setFromObject(wNode);
      wBox.getSize(wSize);
      rawPlans.push({
        side: hub.x < 0 ? -1 : 1,
        isFront: hub.z < 0,
        hub,
        actualRadius: Math.max(0.26, Math.max(wSize.y, wSize.z) * 0.5),
        wheelWidth: Math.max(0.2, wSize.x),
        parts: [wNode],
        caliperParts: [],
      });
    }
  } else if (url.includes('2017_lotus_exige_cup_380')) {
    rawPlans.push(
      ...planMultiPartWheelPartsByQuadrant(
        carScene,
        (node) =>
          (node as THREE.Mesh).isMesh &&
          (/^(?:wheel_(?:FL|FR|RL|RR)_.+_0)$/i.test(node.name) ||
            /^mesh_rotor_front_left_a_lod00(?:\.\d+)?_brake_rotor/i.test(node.name)),
        (node) => /^wheel_(FL|FR|RL|RR)_.+_0$/i.test(node.name),
        (node) =>
          (node as THREE.Mesh).isMesh &&
          (/^mesh_caliper_front_left_a_lod00(?:\.\d+)?_brake_caliper/i.test(node.name) ||
            /^mesh_brake_logo_/i.test(node.name))
      )
    );
  } else if (url.includes('2018_aston_martin_vantage_gte')) {
    rawPlans.push(
      ...planMultiPartWheelPartsByQuadrant(
        carScene,
        (node) =>
          (node as THREE.Mesh).isMesh &&
          /^(?:vantage_gte:?)?LOD_A_(TYRE|WHEEL|ROTOR)_mm_(?:tyre|wheel|rotor)\d*_(?:tire|rim|rotor)_\d+$/i.test(
            node.name
          ),
        (node) => /LOD_A_(?:TYRE|WHEEL)/i.test(node.name),
        (node) =>
          (node as THREE.Mesh).isMesh &&
          /^(?:vantage_gte:?)?LOD_A_BRAKE_CALIPER_.*_mm_misc_Misc_\d+$/i.test(node.name)
      )
    );
  } else if (url.includes('2020_jeep_gladiator')) {
    rawPlans.push(
      ...planMultiPartWheelPartsByQuadrant(
        carScene,
        (node) => (node as THREE.Mesh).isMesh && /^polySurface(?:1|4102|4103|6152)_.*Wheel1A/i.test(node.name),
        (node) => /^polySurface(?:1|4102|4103|6152)_/i.test(node.name),
        (node) => (node as THREE.Mesh).isMesh && /CallipersCalliperA_Zone/i.test(node.name)
      )
    );
  } else if (isLowPolyTukTuk) {
    const tireMesh = carScene.getObjectByName('Object_12') as THREE.Mesh | undefined;
    const rimMesh = carScene.getObjectByName('Object_13') as THREE.Mesh | undefined;
    const fender15 = carScene.getObjectByName('Object_15');
    const fork17 = carScene.getObjectByName('Object_17');
    const classify = (cx: number, _cy: number, cz: number) =>
      cz < -0.45 ? 'front' : cx < 0 ? 'rearL' : 'rearR';

    const tireParts = tireMesh ? splitMeshByTriangleRegion(tireMesh, carScene, classify) : new Map<string, THREE.Mesh>();
    const rimParts = rimMesh ? splitMeshByTriangleRegion(rimMesh, carScene, classify) : new Map<string, THREE.Mesh>();

    const entries: { key: 'front' | 'rearL' | 'rearR'; side: -1 | 1; isFront: boolean }[] = [
      { key: 'front', side: -1, isFront: true },
      { key: 'rearL', side: -1, isFront: false },
      { key: 'rearR', side: 1, isFront: false },
    ];
    const wBox = new THREE.Box3();
    const wSize = new THREE.Vector3();
    for (const { key, side, isFront } of entries) {
      const tp = tireParts.get(key);
      const rp = rimParts.get(key);
      const list: THREE.Object3D[] = [];
      if (tp) list.push(tp);
      if (rp) list.push(rp);
      if (list.length === 0) continue;

      wBox.makeEmpty();
      for (const p of list) wBox.expandByObject(p);
      const hub = new THREE.Vector3();
      wBox.getCenter(hub);
      wBox.getSize(wSize);
      if (key === 'front') hub.x = 0;

      rawPlans.push({
        side,
        isFront,
        isFrontCenter: key === 'front',
        hub,
        actualRadius: Math.max(0.22, Math.max(wSize.y, wSize.z) * 0.5),
        wheelWidth: Math.max(0.14, wSize.x),
        parts: list,
        caliperParts: [],
        steerOnlyParts:
          key === 'front' ? [fender15, fork17].filter((n): n is THREE.Object3D => Boolean(n)) : undefined,
      });
    }
  } else if (isTripoTukTuk) {
    extractedSlots = extractTripoTukTukWheels(carScene);
  } else if (isBrisbaneBus) {
    const flNode = carScene.getObjectByName('seg_1_wheel_front_left_exterior_seg1_0');
    const frNode = carScene.getObjectByName('seg_1_wheel_front_right_exterior_seg1_0');
    const rlNode = carScene.getObjectByName('seg_3_wheel_front_left_exterior_seg1_0');
    const rrNode = carScene.getObjectByName('seg_3_wheel_front_right_exterior_seg1_0');
    const mid1Node = carScene.getObjectByName('seg_1_wheel_rear_exterior_seg1_0') as THREE.Mesh | undefined;
    const mid2Node = carScene.getObjectByName('seg_2_wheel_exterior_seg1_0') as THREE.Mesh | undefined;

    const mid1Split = mid1Node
      ? splitMeshByTriangleRegion(mid1Node, carScene, (cx) => (cx < 0 ? 'L' : 'R'))
      : new Map<string, THREE.Mesh>();
    const mid2Split = mid2Node
      ? splitMeshByTriangleRegion(mid2Node, carScene, (cx) => (cx < 0 ? 'L' : 'R'))
      : new Map<string, THREE.Mesh>();

    const addBusPlan = (part: THREE.Object3D | undefined, isFront: boolean, isExtraAxle: boolean, forcedSide?: -1 | 1) => {
      if (!part) return;
      const b = new THREE.Box3().setFromObject(part);
      if (b.isEmpty()) return;
      const hub = new THREE.Vector3();
      const sz = new THREE.Vector3();
      b.getCenter(hub);
      b.getSize(sz);
      const side: -1 | 1 = forcedSide ?? (hub.x < 0 ? -1 : 1);
      rawPlans.push({
        side,
        isFront,
        isExtraAxle,
        hub,
        actualRadius: Math.max(0.28, Math.max(sz.y, sz.z) * 0.5),
        wheelWidth: Math.max(0.2, sz.x),
        parts: [part],
        caliperParts: [],
      });
    };

    addBusPlan(flNode, true, false);
    addBusPlan(frNode, true, false);
    addBusPlan(rlNode, false, false);
    addBusPlan(rrNode, false, false);
    for (const splitMap of [mid1Split, mid2Split]) {
      for (const [key, part] of splitMap.entries()) {
        addBusPlan(part, false, true, key === 'L' ? -1 : 1);
      }
    }
  } else if (url.includes('2024_ford_f-150_raptor_r')) {
    // The asset's wheel nodes are "Raptor:Ani_Wheel_FL82_294" (and "Ani_Disc_Scale_FR7_299" for the front
    // right), so the generic wheel_fl lookup never found them and the authored wheels stayed frozen.
    rawPlans.push(
      ...planMultiPartWheelPartsByQuadrant(
        carScene,
        (node) => /Ani_(?:Wheel|Disc_Scale)_(?:FL|FR|BL|BR)\d*_\d+$/i.test(node.name),
        undefined,
        (node) => /Ani_Wheel_Caliper_(?:FL|FR|BL|BR)\d*_\d+$/i.test(node.name)
      )
    );
  } else if (isSingleMeshBakedWheels) {
    carScene.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh || extractedSlots.length >= 4) return;
      const slots = extractBakedWheelSlotsFromMesh(m, carScene);
      if (slots.length >= 4) extractedSlots = slots;
    });
  } else {
    const foundWheels = findModelWheels(carScene);
    if (foundWheels.fl && foundWheels.fr && foundWheels.rl && foundWheels.rr) {
      const pairs = [
        { node: foundWheels.fl, side: -1 as const, isFront: true },
        { node: foundWheels.fr, side: 1 as const, isFront: true },
        { node: foundWheels.rl, side: -1 as const, isFront: false },
        { node: foundWheels.rr, side: 1 as const, isFront: false },
      ];
      const wSize = new THREE.Vector3();
      for (const { node, side, isFront } of pairs) {
        const wBox = new THREE.Box3().setFromObject(node);
        const hub = new THREE.Vector3();
        wBox.getCenter(hub);
        wBox.getSize(wSize);
        rawPlans.push({
          side,
          isFront,
          hub,
          actualRadius: Math.max(0.24, Math.max(wSize.y, wSize.z) * 0.5),
          wheelWidth: Math.max(0.18, wSize.x),
          parts: [node],
          caliperParts: [],
        });
      }
    }
  }

  // Mark wheel nodes and assign deterministic part IDs across the canonical template
  for (const plan of rawPlans) {
    for (const p of plan.parts) {
      p.traverse((sub) => {
        sub.userData.__isWheelPart = true;
      });
    }
  }

  let nextId = 0;
  const ensurePartId = (obj: THREE.Object3D): string => {
    if (typeof obj.userData.__carPartId === 'string') return obj.userData.__carPartId;
    const id = `p${nextId++}`;
    obj.userData.__carPartId = id;
    return id;
  };

  carScene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry && !m.geometry.boundingSphere) {
      m.geometry.computeBoundingSphere();
    }
  });

  const wheelPlans: CachedWheelPlanTemplate[] = rawPlans.map((plan) => ({
    side: plan.side,
    isFront: plan.isFront,
    isFrontCenter: plan.isFrontCenter,
    isExtraAxle: plan.isExtraAxle,
    hub: plan.hub.clone(),
    actualRadius: plan.actualRadius,
    wheelWidth: plan.wheelWidth,
    partIds: plan.parts.map(ensurePartId),
    caliperPartIds: plan.caliperParts.map(ensurePartId),
    steerOnlyPartIds: (plan.steerOnlyParts || []).map(ensurePartId),
  }));

  const isThreeWheeler = isLowPolyTukTuk || (isTripoTukTuk && extractedSlots.length === 3);
  const template: PreprocessedCarTemplate = {
    scene: carScene,
    isCamaro,
    isLowPolyTukTuk,
    isTripoTukTuk,
    isBrisbaneBus,
    isThreeWheeler,
    wheelPlans,
    extractedSlots,
  };
  templateCache.set(templateKey, template);
  return template;
}

interface CachedWheelGeoBundle {
  tireGeo: THREE.BufferGeometry;
  sidewallGeo: THREE.BufferGeometry | null;
  rimGeo: THREE.BufferGeometry;
  hubGeo: THREE.BufferGeometry;
  rotorGeo: THREE.BufferGeometry;
  caliperGeo: THREE.BufferGeometry;
}

function normalizeForMerge(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = g.index ? g.toNonIndexed() : g;
  if (!nonIdx.getAttribute('normal')) nonIdx.computeVertexNormals();
  if (!nonIdx.getAttribute('uv')) {
    const count = nonIdx.getAttribute('position').count;
    nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const attrName of Object.keys(nonIdx.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      nonIdx.deleteAttribute(attrName);
    }
  }
  return nonIdx;
}

function mergeNormalizedParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  for (const p of parts) p.dispose();
  for (const n of normalized) {
    if (!parts.includes(n)) n.dispose();
  }
  if (!merged) {
    const fallback = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    fallback.computeBoundingSphere();
    return fallback;
  }
  merged.computeBoundingSphere();
  return merged;
}

function getCachedWheelUpgradeGeos(
  R: number,
  W: number,
  side: -1 | 1,
  isCommercial: boolean,
  singleCenterFront: boolean,
  isFront: boolean
): CachedWheelGeoBundle {
  const key = `${R.toFixed(3)}_${W.toFixed(3)}_${side}_${isCommercial ? 1 : 0}_${singleCenterFront ? 1 : 0}_${isFront ? 1 : 0}`;
  const existing = sharedWheelGeoCache.get(key);
  if (existing) return existing;

  const rimR = R * (isCommercial ? 0.56 : 0.66);
  const halfW = W * 0.5;
  const treadHalf = W * 0.43;
  const innerRimR = rimR * 0.96;
  const bulgeW = halfW * 1.052;
  const rimProtectorR = rimR * 1.078;

  // Sculpted 23-point radial cross-section: bead -> rim-protector flange -> proud bulging sidewall -> rounded multi-radius shoulder -> flat crowned tread
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(innerRimR, -halfW * 0.90),
    new THREE.Vector2(rimR * 1.008, -halfW * 0.96),
    new THREE.Vector2(rimProtectorR, -halfW * 1.036),
    new THREE.Vector2(THREE.MathUtils.lerp(rimR, R, 0.22), -bulgeW * 0.985),
    new THREE.Vector2(THREE.MathUtils.lerp(rimR, R, 0.42), -bulgeW),
    new THREE.Vector2(THREE.MathUtils.lerp(rimR, R, 0.62), -bulgeW * 0.988),
    new THREE.Vector2(THREE.MathUtils.lerp(rimR, R, 0.78), -halfW * 1.002),
    new THREE.Vector2(R * 0.942, -treadHalf * 1.075),
    new THREE.Vector2(R * 0.976, -treadHalf * 0.975),
    new THREE.Vector2(R * 0.994, -treadHalf * 0.84),
    new THREE.Vector2(R * 1.001, -treadHalf * 0.45),
    new THREE.Vector2(R * 1.004, 0),
    new THREE.Vector2(R * 1.001, treadHalf * 0.45),
    new THREE.Vector2(R * 0.994, treadHalf * 0.84),
    new THREE.Vector2(R * 0.976, treadHalf * 0.975),
    new THREE.Vector2(R * 0.942, treadHalf * 1.075),
    new THREE.Vector2(THREE.MathUtils.lerp(rimR, R, 0.78), halfW * 1.002),
    new THREE.Vector2(THREE.MathUtils.lerp(rimR, R, 0.62), bulgeW * 0.988),
    new THREE.Vector2(THREE.MathUtils.lerp(rimR, R, 0.42), bulgeW),
    new THREE.Vector2(THREE.MathUtils.lerp(rimR, R, 0.22), bulgeW * 0.985),
    new THREE.Vector2(rimProtectorR, halfW * 1.036),
    new THREE.Vector2(rimR * 1.008, halfW * 0.96),
    new THREE.Vector2(innerRimR, halfW * 0.90),
  ];
  // Assign V coordinate accurately so sidewalls always map to [0..0.22] & [0.78..1.0]
  // and the rolling tread crown always maps cleanly to [0.22..0.78] matching tireTex/tireNormal/tireRoughness.
  const profileV: number[] = [
    0.0, 0.028, 0.064, 0.104, 0.138, 0.170, 0.198,
    0.22, 0.252, 0.295, 0.39, 0.5, 0.61, 0.705, 0.748, 0.78,
    0.802, 0.830, 0.862, 0.896, 0.936, 0.972, 1.0,
  ];
  const tireSegs = 96;
  const tireGeo = new THREE.LatheGeometry(tireProfile, tireSegs);
  {
    const uvAttr = tireGeo.attributes.uv as THREE.BufferAttribute;
    const pCount = tireProfile.length;
    for (let s = 0; s <= tireSegs; s++) {
      for (let i = 0; i < pCount; i++) {
        const idx = s * pCount + i;
        if (idx < uvAttr.count) {
          uvAttr.setY(idx, profileV[i]);
        }
      }
    }
    uvAttr.needsUpdate = true;
  }
  tireGeo.rotateZ(Math.PI / 2);
  tireGeo.computeVertexNormals();
  if (tireGeo.index && tireGeo.attributes.uv && tireGeo.attributes.normal) {
    try {
      tireGeo.computeTangents();
    } catch {
      // ignore if tangent computation is unsupported
    }
  }
  tireGeo.computeBoundingSphere();

  // Contoured curved sidewall overlay matching the exact outer tireProfile bulge (+0.0045 outward)
  // so lettering/ribs never clip or Z-fight into the rubber and never float from front/rear angles.
  const swSides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
  const swParts: THREE.BufferGeometry[] = [];
  const swRadii: [number, number][] = [
    [rimR * 1.008, halfW * 0.96],
    [rimProtectorR, halfW * 1.036],
    [THREE.MathUtils.lerp(rimR, R, 0.22), bulgeW * 0.985],
    [THREE.MathUtils.lerp(rimR, R, 0.42), bulgeW],
    [THREE.MathUtils.lerp(rimR, R, 0.62), bulgeW * 0.988],
    [THREE.MathUtils.lerp(rimR, R, 0.78), halfW * 1.002],
    [R * 0.942, treadHalf * 1.075],
  ];
  const swSegs = 72;
  const swTexOuterR = R * 0.958;
  const swClearance = Math.max(0.004, W * 0.013);
  for (const s of swSides) {
    const rings = swRadii.length;
    const cols = swSegs + 1;
    const posArr = new Float32Array(rings * cols * 3);
    const uvArr = new Float32Array(rings * cols * 2);
    const idxArr: number[] = [];
    for (let ri = 0; ri < rings; ri++) {
      const [rad, absX] = swRadii[ri];
      const xPos = s * (absX + swClearance);
      for (let si = 0; si <= swSegs; si++) {
        const ang = (si / swSegs) * Math.PI * 2;
        const py = Math.sin(ang) * rad;
        const pz = Math.cos(ang) * rad;
        const vi = ri * cols + si;
        posArr[vi * 3] = xPos;
        posArr[vi * 3 + 1] = py;
        posArr[vi * 3 + 2] = pz;
        // Flip U by side so sidewall lettering reads left-to-right (never mirrored) on both sides
        uvArr[vi * 2] = 0.5 - s * (pz / swTexOuterR) * 0.5;
        uvArr[vi * 2 + 1] = 0.5 + (py / swTexOuterR) * 0.5;
      }
    }
    for (let ri = 0; ri < rings - 1; ri++) {
      for (let si = 0; si < swSegs; si++) {
        const a = ri * cols + si;
        const b = (ri + 1) * cols + si;
        const c = (ri + 1) * cols + (si + 1);
        const d = ri * cols + (si + 1);
        if (s > 0) {
          idxArr.push(a, d, b, b, d, c);
        } else {
          idxArr.push(a, b, d, b, c, d);
        }
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    rg.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    rg.setIndex(idxArr);
    rg.computeVertexNormals();
    swParts.push(rg);
  }
  const sidewallGeo = mergeNormalizedParts(swParts);

  const rimParts: THREE.BufferGeometry[] = [];
  const hubParts: THREE.BufferGeometry[] = [];

  // Multi-stepped forged deep-dish alloy barrel (inner bead flange -> drop center -> outer stepped lip)
  const barrelProfile: THREE.Vector2[] = [
    new THREE.Vector2(rimR * 1.015, -halfW * 0.85),
    new THREE.Vector2(rimR * 1.032, -halfW * 0.83),
    new THREE.Vector2(rimR * 0.995, -halfW * 0.74),
    new THREE.Vector2(rimR * 0.968, -halfW * 0.48),
    new THREE.Vector2(rimR * 0.968, halfW * 0.28),
    new THREE.Vector2(rimR * 0.992, halfW * 0.58),
    new THREE.Vector2(rimR * 1.016, halfW * 0.78),
    new THREE.Vector2(rimR * 1.036, halfW * 0.84),
    new THREE.Vector2(rimR * 0.992, halfW * 0.85),
    new THREE.Vector2(rimR * 0.966, halfW * 0.74),
    new THREE.Vector2(rimR * 0.950, halfW * 0.46),
    new THREE.Vector2(rimR * 0.950, -halfW * 0.72),
    new THREE.Vector2(rimR * 0.985, -halfW * 0.85),
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelProfile, 72);
  barrelGeo.rotateZ(Math.PI / 2);
  barrelGeo.computeVertexNormals();
  rimParts.push(barrelGeo);

  const lipSides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
  for (const s of lipSides) {
    const lipGeo = new THREE.TorusGeometry(rimR * 0.998, 0.015, 16, 72);
    lipGeo.rotateY(Math.PI / 2);
    lipGeo.translate(s * (halfW * 0.83), 0, 0);
    rimParts.push(lipGeo);
  }

  const faceX = side * (halfW * (isCommercial ? 0.48 : 0.62));
  const rotorR = rimR * 0.79;
  const rotorX = singleCenterFront ? 0 : faceX - side * 0.048;

  // Keep backing hub/shield cleanly recessed behind the brake rotor so drilled rotors & calipers stay visible on sport rims
  if (isCommercial) {
    const drumGeo = new THREE.CylinderGeometry(rimR * 0.88, rimR * 0.88, W * 0.34, 48);
    drumGeo.rotateZ(Math.PI / 2);
    if (!singleCenterFront) drumGeo.translate(faceX - side * (halfW * 0.44), 0, 0);
    hubParts.push(drumGeo);
  } else {
    const shieldGeo = new THREE.CylinderGeometry(rotorR * 0.97, rotorR * 0.97, 0.018, 48);
    shieldGeo.rotateZ(Math.PI / 2);
    shieldGeo.translate(singleCenterFront ? 0 : rotorX - side * 0.034, 0, 0);
    hubParts.push(shieldGeo);
  }

  if (isCommercial) {
    const dishGeo = new THREE.CylinderGeometry(rimR * 0.94, rimR * 0.52, halfW * 0.44, 48);
    dishGeo.rotateZ(side * (Math.PI / 2));
    dishGeo.translate(faceX, 0, 0);
    rimParts.push(dishGeo);

    const hubDomeGeo = new THREE.CylinderGeometry(rimR * 0.25, rimR * 0.3, 0.06, 28);
    hubDomeGeo.rotateZ(Math.PI / 2);
    hubDomeGeo.translate(faceX + side * 0.05, 0, 0);
    rimParts.push(hubDomeGeo);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const lugGeo = new THREE.CylinderGeometry(0.011, 0.012, 0.028, 6);
      lugGeo.rotateZ(Math.PI / 2);
      lugGeo.translate(faceX + side * 0.036, Math.cos(a) * rimR * 0.42, Math.sin(a) * rimR * 0.42);
      hubParts.push(lugGeo);
    }
  } else {
    // Deep-concave forged split-5 Y-spokes with chamfered spine, stepped barrel seat & recessed lug-bolt pockets
    const spokeLen = rimR * 0.81;
    const midR = rimR * 0.565;
    const spokeSides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
    for (const s of spokeSides) {
      const sx = s * (halfW * 0.62);
      // Recessed forged center barrel hub face
      const hubBowlGeo = new THREE.CylinderGeometry(rimR * 0.29, rimR * 0.37, 0.054, 36);
      hubBowlGeo.rotateZ(Math.PI / 2);
      hubBowlGeo.translate(sx - s * 0.022, 0, 0);
      rimParts.push(hubBowlGeo);

      for (let sp = 0; sp < 5; sp++) {
        const baseAngle = (sp / 5) * Math.PI * 2;
        for (const offset of [-0.175, 0.175]) {
          const a = baseAngle + offset;
          // Tapered chamfered Y-spoke profile angled inward for realistic deep-concave motorsport stance
          const spokeGeo = new THREE.BoxGeometry(0.026, spokeLen, 0.028, 1, 4, 2);
          const pos = spokeGeo.attributes.position as THREE.BufferAttribute;
          for (let vi = 0; vi < pos.count; vi++) {
            const ly = pos.getY(vi);
            const lx = pos.getX(vi);
            const lz = pos.getZ(vi);
            const tOuter = THREE.MathUtils.clamp((ly / spokeLen) + 0.5, 0, 1);
            const zWidthScale = 1.28 - tOuter * 0.54;
            const xThickScale = 1.18 - tOuter * 0.28;
            // Subtle diamond chamfer ridge along outer spoke spine for sharp specular catch-light
            const ridge = Math.abs(lz) < 0.002 ? (lx * s > 0 ? 1.16 : 1.0) : 0.90;
            pos.setZ(vi, lz * zWidthScale);
            pos.setX(vi, lx * xThickScale * ridge);
          }
          spokeGeo.computeVertexNormals();
          spokeGeo.rotateX(offset * 0.52);
          spokeGeo.rotateZ(s * -0.23);
          spokeGeo.rotateX(a);
          spokeGeo.translate(sx + s * 0.012, Math.cos(a) * midR, Math.sin(a) * midR);
          rimParts.push(spokeGeo);
        }
        // Sculpted outer gusset tie connecting each Y-branch near the inner hub
        const bridgeGeo = new THREE.BoxGeometry(0.022, rimR * 0.19, rimR * 0.105);
        bridgeGeo.rotateX(baseAngle);
        bridgeGeo.translate(sx - s * 0.010, Math.cos(baseAngle) * rimR * 0.30, Math.sin(baseAngle) * rimR * 0.30);
        rimParts.push(bridgeGeo);
      }

      // Machined center-lock cap disc + chamfered hex lug bolts
      const centerCapGeo = new THREE.CylinderGeometry(rimR * 0.19, rimR * 0.22, 0.038, 32);
      centerCapGeo.rotateZ(Math.PI / 2);
      centerCapGeo.translate(sx + s * 0.009, 0, 0);
      hubParts.push(centerCapGeo);

      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + Math.PI / 5;
        const lugGeo = new THREE.CylinderGeometry(0.010, 0.011, 0.030, 6);
        lugGeo.rotateZ(Math.PI / 2);
        lugGeo.translate(sx + s * 0.012, Math.cos(a) * rimR * 0.175, Math.sin(a) * rimR * 0.175);
        rimParts.push(lugGeo);
      }
    }
  }

  const rotorGeo = new THREE.CylinderGeometry(rotorR, rotorR, 0.026, 56);
  rotorGeo.rotateZ(Math.PI / 2);
  rotorGeo.translate(rotorX, 0, 0);
  if (rotorGeo.index && rotorGeo.attributes.uv && rotorGeo.attributes.normal) {
    try {
      rotorGeo.computeTangents();
    } catch {
      // ignore if tangent computation is unsupported
    }
  }
  rotorGeo.computeBoundingSphere();

  // Raised machined brake hat ring + chamfered outer barrel lip + rim valve stem + cap
  const brakeHatGeo = new THREE.CylinderGeometry(rimR * 0.34, rimR * 0.36, 0.040, 32);
  brakeHatGeo.rotateZ(Math.PI / 2);
  brakeHatGeo.translate(singleCenterFront ? 0 : rotorX + side * 0.012, 0, 0);
  hubParts.push(brakeHatGeo);

  const hubCollarGeo = new THREE.TorusGeometry(rimR * 0.225, 0.012, 10, 32);
  hubCollarGeo.rotateY(Math.PI / 2);
  hubCollarGeo.translate(singleCenterFront ? 0 : faceX + side * 0.010, 0, 0);
  rimParts.push(hubCollarGeo);

  const valveSides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
  for (const s of valveSides) {
    const outerLipGeo = new THREE.TorusGeometry(rimR * 0.96, 0.012, 10, 56);
    outerLipGeo.rotateY(Math.PI / 2);
    outerLipGeo.translate(s * (halfW * 0.78), 0, 0);
    rimParts.push(outerLipGeo);

    const valveGeo = new THREE.CylinderGeometry(0.0055, 0.0075, 0.032, 8);
    valveGeo.translate(s * (halfW * 0.77), rimR * 0.915, 0);
    rimParts.push(valveGeo);

    const valveCapGeo = new THREE.CylinderGeometry(0.0068, 0.0068, 0.010, 6);
    valveCapGeo.translate(s * (halfW * 0.77), rimR * 0.896, 0);
    hubParts.push(valveCapGeo);
  }

  // Sculpted curved monoblock 6-piston Brembo-style brake caliper hugging the rotor arc
  const calX = rotorX;
  const calArcMid = isFront ? 0.50 : Math.PI - 0.50;
  const calSpan = 0.62;
  const calInR = rotorR * 0.68;
  const calOutR = rotorR * 1.07;
  const calShape = new THREE.Shape();
  calShape.absarc(0, 0, calOutR, calArcMid - calSpan * 0.5, calArcMid + calSpan * 0.5, false);
  calShape.absarc(0, 0, calInR, calArcMid + calSpan * 0.5, calArcMid - calSpan * 0.5, true);
  calShape.closePath();
  const calBodyGeo = new THREE.ExtrudeGeometry(calShape, {
    depth: 0.056,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.009,
    bevelSegments: 2,
    curveSegments: 16,
  });
  calBodyGeo.translate(0, 0, -0.028);
  calBodyGeo.rotateY(-Math.PI / 2);
  calBodyGeo.translate(calX, 0, 0);

  const calParts: THREE.BufferGeometry[] = [calBodyGeo];
  // 3 sculpted opposing hydraulic piston bosses on outer caliper cheek + bleed nipple
  for (const dAng of [-0.20, 0, 0.20]) {
    const a = calArcMid + dAng;
    const pR = rotorR * 0.87;
    const pistonBoss = new THREE.CylinderGeometry(0.018, 0.020, 0.072, 12);
    pistonBoss.rotateZ(Math.PI / 2);
    pistonBoss.translate(calX + side * 0.005, Math.sin(a) * pR, Math.cos(a) * pR);
    calParts.push(pistonBoss);
  }
  const calGeo = mergeNormalizedParts(calParts);
  calGeo.computeBoundingSphere();

  const bundle: CachedWheelGeoBundle = {
    tireGeo,
    sidewallGeo,
    rimGeo: mergeNormalizedParts(rimParts),
    hubGeo: mergeNormalizedParts(hubParts),
    rotorGeo,
    caliperGeo: calGeo,
  };
  sharedWheelGeoCache.set(key, bundle);
  return bundle;
}

function getSharedWheelMaterial(
  assets: SharedCarAssets,
  key: string,
  create: () => THREE.Material
): THREE.Material {
  let map = wheelMatCacheByAssets.get(assets);
  if (!map) {
    map = new Map();
    wheelMatCacheByAssets.set(assets, map);
  }
  let m = map.get(key);
  if (!m) {
    m = create();
    map.set(key, m);
  }
  return m;
}


/**
 * The procedural cockpit camera anchor is placed from the spec's cabin profile, which does not always match the
 * real GLB body: on some cars the eye point ended up inside the roof/headliner shell. Find the lowest body vertex
 * above the driver's head and keep the eye point a little below it.
 */
function fitCockpitAnchorToBody(bodyTiltGroup: THREE.Object3D, wheels: WheelAssembly[]): void {
  const anchor = bodyTiltGroup.getObjectByName('CockpitCameraAnchor');
  if (!anchor) return;
  const seatY = (anchor.userData.seatY as number | undefined) ?? anchor.position.y - 0.72;
  bodyTiltGroup.updateMatrixWorld(true);
  const wheelNodes = new Set<THREE.Object3D>();
  for (const w of wheels) w.steerPivot.traverse((o) => wheelNodes.add(o));
  const inv = new THREE.Matrix4().copy(bodyTiltGroup.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const v = new THREE.Vector3();
  let roofMin = Infinity;
  const headMinY = seatY + 0.38;
  bodyTiltGroup.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry || wheelNodes.has(m)) return;
    for (let p: THREE.Object3D | null = m; p && p !== bodyTiltGroup; p = p.parent) {
      if (p.name === 'ProceduralInteriorCockpit') return;
    }
    const pos = m.geometry.getAttribute('position');
    if (!pos) return;
    rel.multiplyMatrices(inv, m.matrixWorld);
    const stride = Math.max(1, Math.floor(pos.count / 6000));
    for (let i = 0; i < pos.count; i += stride) {
      v.fromBufferAttribute(pos, i).applyMatrix4(rel);
      if (v.y > headMinY && Math.abs(v.x - anchor.position.x) < 0.26 && Math.abs(v.z - anchor.position.z) < 0.4) {
        if (v.y < roofMin) roofMin = v.y;
      }
    }
  });
  if (!Number.isFinite(roofMin)) return;
  const maxEyeY = roofMin - 0.1;
  if (anchor.position.y > maxEyeY) {
    anchor.position.y = Math.max(seatY + 0.34, maxEyeY);
  }
}

/**
 * Stops tires from poking through the body. For every wheel (posed at its real ride height) the body
 * vertices that lie inside the tire's swept cylinder are pushed radially out to the tire radius plus a small
 * clearance, i.e. the wheel arch is "re-cut" around the wheel that is actually installed. Only vertices that
 * really penetrate move; brake parts are ignored. Geometry is cloned first so cached GLTFs stay untouched.
 * The free arch gap that remains is stored per wheel so the suspension can keep the body from diving into it.
 */
function carveWheelArches(
  root: THREE.Object3D,
  wheels: WheelAssembly[],
  disposableGeos: THREE.BufferGeometry[],
  clearance = 0.018
): void {
  const SKIP = /caliper|rotor|brake|disc|disk/i;
  root.updateMatrixWorld(true);
  const wheelNodes = new Set<THREE.Object3D>();
  for (const w of wheels) w.steerPivot.traverse((o) => wheelNodes.add(o));
  const bodyMeshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible || wheelNodes.has(m) || !m.geometry) return;
    if (SKIP.test(m.name) || SKIP.test(m.parent?.name ?? '')) return;
    if (!m.geometry.getAttribute('position')) return;
    bodyMeshes.push(m);
  });
  const cloned = new Set<THREE.Mesh>();
  const inv = new THREE.Matrix4();
  const rel = new THREE.Matrix4();
  const back = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const box = new THREE.Box3();
  const zone = new THREE.Box3();

  for (const w of wheels) {
    const saved = {
      px: w.suspPivot.position.x, py: w.suspPivot.position.y, rz: w.suspPivot.rotation.z,
      sx: w.spinGroup.rotation.x, sy: w.steerPivot.rotation.y,
    };
    w.suspPivot.position.x = 0;
    w.suspPivot.position.y = w.tireContactLift ?? ((w.actualRadius ?? w.baseY) - w.baseY);
    w.suspPivot.rotation.z = 0;
    w.spinGroup.rotation.x = 0;
    // Front wheels are carved at straight-ahead and at both steering locks so the tire never swings into the arch.
    const steerSet = w.isFront ? [0, 0.5, -0.5] : [0];
    for (const steerAng of steerSet) {
    w.steerPivot.rotation.y = steerAng;
    w.steerPivot.updateMatrixWorld(true);
    inv.copy(w.suspPivot.matrixWorld).invert();

    let R = 0;
    w.spinGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.visible || m === w.blurDisc || m === w.contactPatch || !m.geometry) return;
      const pos = m.geometry.getAttribute('position');
      if (!pos) return;
      rel.multiplyMatrices(inv, m.matrixWorld);
      const st = Math.max(1, Math.floor(pos.count / 3000));
      for (let i = 0; i < pos.count; i += st) {
        v.fromBufferAttribute(pos, i).applyMatrix4(rel);
        const r = Math.hypot(v.y, v.z);
        if (r > R) R = r;
      }
    });
    let tx0 = Infinity;
    let tx1 = -Infinity;
    w.spinGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.visible || m === w.blurDisc || m === w.contactPatch || !m.geometry) return;
      const pos = m.geometry.getAttribute('position');
      if (!pos) return;
      rel.multiplyMatrices(inv, m.matrixWorld);
      const st = Math.max(1, Math.floor(pos.count / 3000));
      for (let i = 0; i < pos.count; i += st) {
        v.fromBufferAttribute(pos, i).applyMatrix4(rel);
        if (Math.hypot(v.y, v.z) > 0.93 * R) {
          if (v.x < tx0) tx0 = v.x;
          if (v.x > tx1) tx1 = v.x;
        }
      }
    });
    if (R > 0.05 && Number.isFinite(tx0) && Number.isFinite(tx1)) {
      const rimR = 0.56 * R;
      const target = R + clearance;
      const xa = tx0 - 0.004;
      const xb = tx1 + 0.004;
      zone.min.set(xa, -R - 0.2, -R - 0.2);
      zone.max.set(xb, R + 0.2, R + 0.2);
      let gap = Infinity;
      for (const bm of bodyMeshes) {
        const geo = bm.geometry;
        if (!geo.boundingBox) geo.computeBoundingBox();
        rel.multiplyMatrices(inv, bm.matrixWorld);
        box.copy(geo.boundingBox as THREE.Box3).applyMatrix4(rel);
        if (!box.intersectsBox(zone)) continue;
        let pos = geo.getAttribute('position') as THREE.BufferAttribute;
        let changed = false;
        back.copy(rel).invert();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(rel);
          if (v.x < xa || v.x > xb || v.y < -R * 0.55) continue;
          const r = Math.hypot(v.y, v.z);
          if (r < rimR) continue;
          if (r < target) {
            if (!changed && !cloned.has(bm)) {
              bm.geometry = geo.clone();
              disposableGeos.push(bm.geometry);
              cloned.add(bm);
              pos = bm.geometry.getAttribute('position') as THREE.BufferAttribute;
            }
            const k = target / Math.max(r, 1e-4);
            v.y *= k;
            v.z *= k;
            v.applyMatrix4(back);
            pos.setXYZ(i, v.x, v.y, v.z);
            changed = true;
            gap = Math.min(gap, clearance);
          } else if (v.y > 0.1 * R && r - R < gap) {
            gap = r - R;
          }
        }
        if (changed) {
          pos.needsUpdate = true;
          bm.geometry.computeBoundingBox();
          bm.geometry.computeBoundingSphere();
        }
      }
      if (steerAng === 0) w.archGap = Number.isFinite(gap) ? Math.min(gap, 0.12) : 0.12;
    }
    }
    w.suspPivot.position.x = saved.px;
    w.suspPivot.position.y = saved.py;
    w.suspPivot.rotation.z = saved.rz;
    w.spinGroup.rotation.x = saved.sx;
    w.steerPivot.rotation.y = saved.sy;
    w.steerPivot.updateMatrixWorld(true);
  }
}

function buildHighDetailWheelUpgrade(
  slot: ExtractedWheelSlot,
  wheel: WheelAssembly,
  spec: CarSpec,
  assets: SharedCarAssets | undefined,
  rimFinish: 'silver' | 'black' | 'gold',
  lightweight: boolean,
  disposableMats: THREE.Material[],
  tireMaterials: THREE.MeshStandardMaterial[],
  singleCenterFront = false,
  heroRotorMat?: THREE.MeshStandardMaterial,
  caliperColorOverride?: string
) {
  const R = slot.radius;
  const isCommercial = spec.id.includes('ambulance') || spec.id.includes('hiace');
  const W = singleCenterFront
    ? THREE.MathUtils.clamp(slot.width, 0.14, 0.2)
    : THREE.MathUtils.clamp(slot.width, 0.18, 0.36);

  const geos = getCachedWheelUpgradeGeos(R, W, slot.side, isCommercial, singleCenterFront, slot.isFront);

  let tireMat: THREE.MeshStandardMaterial;
  if (lightweight && assets) {
    tireMat = getSharedWheelMaterial(assets, 'tire_lw', () =>
      new THREE.MeshStandardMaterial({
        map: assets.tireTex,
        normalMap: assets.tireNormal,
        normalScale: new THREE.Vector2(2.45, 2.45),
        roughnessMap: assets.tireRoughness,
        color: 0xffffff,
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.56,
      })
    ) as THREE.MeshStandardMaterial;
  } else {
    const physTire = new THREE.MeshPhysicalMaterial({
      map: assets?.tireTex ?? null,
      normalMap: assets?.tireNormal ?? null,
      normalScale: new THREE.Vector2(2.85, 2.85),
      roughnessMap: assets?.tireRoughness ?? null,
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.40,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color(0x3f4756),
      envMapIntensity: 0.48,
    });
    physTire.userData.baseColor = physTire.color.clone();
    tireMat = physTire;
    disposableMats.push(tireMat);
    tireMaterials.push(tireMat);
  }

  const tireMesh = new THREE.Mesh(geos.tireGeo, tireMat);
  tireMesh.castShadow = !lightweight;
  tireMesh.receiveShadow = true;
  wheel.spinGroup.add(tireMesh);

  if (assets?.sidewallTex && geos.sidewallGeo) {
    let swMat: THREE.MeshStandardMaterial;
    if (lightweight) {
      swMat = getSharedWheelMaterial(assets, 'sw_lw', () =>
        new THREE.MeshStandardMaterial({
          map: assets.sidewallTex,
          normalMap: assets.tireGrainNormal,
          normalScale: new THREE.Vector2(1.05, 1.05),
          transparent: false,
          depthWrite: true,
          alphaTest: 0.12,
          roughness: 0.78,
          metalness: 0.0,
          envMapIntensity: 0.48,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
          side: THREE.DoubleSide,
        })
      ) as THREE.MeshStandardMaterial;
    } else {
      const physSw = new THREE.MeshPhysicalMaterial({
        map: assets.sidewallTex,
        normalMap: assets.tireGrainNormal,
        normalScale: new THREE.Vector2(1.55, 1.55),
        transparent: false,
        depthWrite: true,
        alphaTest: 0.12,
        roughness: 0.76,
        metalness: 0.0,
        sheen: 0.42,
        sheenRoughness: 0.66,
        sheenColor: new THREE.Color(0x424c5c),
        envMapIntensity: 0.48,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: THREE.DoubleSide,
      });
      physSw.userData.baseColor = physSw.color.clone();
      swMat = physSw;
      disposableMats.push(swMat);
      tireMaterials.push(swMat);
    }
    const swMesh = new THREE.Mesh(geos.sidewallGeo, swMat);
    wheel.spinGroup.add(swMesh);
  }

  const rimTint = isCommercial
    ? 0xcbd2dc
    : rimFinish === 'black'
      ? 0x161a21
      : rimFinish === 'gold'
        ? 0xc89d47
        : 0xd4dce6;
  const rimMatKey = `rim_${isCommercial ? 'c' : rimFinish}`;
  const createRimMat = () =>
    new THREE.MeshPhysicalMaterial({
      color: rimTint,
      metalness: isCommercial ? 0.84 : 0.88,
      roughness: rimFinish === 'black' ? 0.24 : isCommercial ? 0.22 : 0.16,
      clearcoat: 0.45,
      clearcoatRoughness: 0.05,
      anisotropy: 0.55,
      envMapIntensity: 0.76,
      side: THREE.DoubleSide,
    });
  const rimMat = assets
    ? getSharedWheelMaterial(assets, rimMatKey, createRimMat)
    : (() => {
        const m = createRimMat();
        disposableMats.push(m);
        return m;
      })();

  const createHubMat = () =>
    new THREE.MeshStandardMaterial({
      color: 0x141820,
      metalness: 0.78,
      roughness: 0.30,
      envMapIntensity: 0.48,
    });
  const darkHubMat = assets
    ? getSharedWheelMaterial(assets, 'dark_hub', createHubMat)
    : (() => {
        const m = createHubMat();
        disposableMats.push(m);
        return m;
      })();

  wheel.spinGroup.add(new THREE.Mesh(geos.rimGeo, rimMat));
  wheel.spinGroup.add(new THREE.Mesh(geos.hubGeo, darkHubMat));

  if (assets) {
    const rotorMat =
      !lightweight && heroRotorMat
        ? heroRotorMat
        : getSharedWheelMaterial(assets, 'wheel_rotor', () =>
            new THREE.MeshPhysicalMaterial({
              map: assets.rotorTex,
              normalMap: assets.rotorNormal,
              normalScale: new THREE.Vector2(2.25, 2.25),
              color: 0xdce2ea,
              metalness: 0.85,
              roughness: 0.30,
              anisotropy: 0.65,
              envMapIntensity: 0.68,
            })
          );
    wheel.spinGroup.add(new THREE.Mesh(geos.rotorGeo, rotorMat));

    const calColor = caliperColorOverride || spec.caliperColor || '#ff1e38';
    const calMat = getSharedWheelMaterial(assets, `cal_${calColor}`, () =>
      new THREE.MeshPhysicalMaterial({
        color: calColor,
        metalness: 0.22,
        roughness: 0.20,
        clearcoat: 0.65,
        clearcoatRoughness: 0.045,
        envMapIntensity: 0.64,
      })
    );
    wheel.suspPivot.add(new THREE.Mesh(geos.caliperGeo, calMat));
  }
}

function hardenAndCloneGlbMaterial(
  srcMat: THREE.Material,
  clonedMap: Map<string, THREE.Material>,
  disposableMats: THREE.Material[],
  preserveOriginalMaterials: boolean,
  targetAniso: number,
  paint: { value: THREE.Color },
  paintMaterials: THREE.MeshStandardMaterial[],
  tailMaterials: THREE.MeshStandardMaterial[],
  tireMaterials: THREE.MeshStandardMaterial[],
  assets?: SharedCarAssets,
  rimFinish: 'silver' | 'black' | 'gold' = 'silver',
  isWheelMesh = false,
  isTukTukTrim = false,
  lightweight = false,
  rotorMaterials?: THREE.MeshStandardMaterial[],
  windowTint?: 'clear' | 'smoke' | 'limo',
  caliperColorOverride?: string,
  specId = ''
): { mat: THREE.Material; isTransparentOverlay: boolean } {
  const localKey = `${srcMat.uuid}_${isWheelMesh ? 'w' : isTukTukTrim ? 't' : 'b'}`;
  const existing = clonedMap.get(localKey);
  if (existing) {
    const nm = (existing.name || '').toLowerCase();
    const isOverlay =
      existing.transparent ||
      /glass|windshield|window|badge|grill|alpha|add|glow|break|nozwrite/i.test(nm);
    return { mat: existing, isTransparentOverlay: isOverlay };
  }

  const rawName = (srcMat.name || '').toLowerCase();
  const isPotentialTailOrGlassTail =
    /taillight|light_red|redlight|rear_light|breaks|red_glass|phong2|phong3|aistandardsurface5|aistandardsurface6/i.test(
      rawName
    ) ||
    (/emiss/i.test(rawName) && !/int|sw_|dash|steer|cabin|lightemissive/i.test(rawName));

  // Share hardened non-tail materials across all lightweight traffic cars when preserveOriginalMaterials is true!
  if (lightweight && preserveOriginalMaterials && !isPotentialTailOrGlassTail) {
    const globalKey = `${srcMat.uuid}_${rimFinish}_${isWheelMesh ? 'w' : isTukTukTrim ? 't' : 'b'}`;
    const shared = sharedTrafficMatCache.get(globalKey);
    if (shared) {
      clonedMap.set(localKey, shared);
      const isOverlay =
        shared.transparent ||
        /glass|windshield|window|badge|grill|alpha|add|glow|break|nozwrite/i.test(rawName);
      return { mat: shared, isTransparentOverlay: isOverlay };
    }
  }

  // Hero cars: plain glTF standard materials are upgraded to physical ones so paint, glass, rims, trim,
  // canopy cloth, and chrome get real automotive clearcoat / sheen without altering any texture or shape.
  const isFordRaptorSpec = specId === 'ford_f150_raptor_2024';
  const isMeganeSpec = specId === 'renault_megane_grand_tour_2009';
  const isAstonSpec = specId === 'aston_martin_vantage_gte_2018';
  const isAmbulanceSpec = specId === 'ford_e450_ambulance_2003';
  const isLotusSpec = specId === 'lotus_exige_cup_380_2017';
  const mat: THREE.Material = (() => {
    const lname = (srcMat.name || '').toLowerCase();
    const shouldUpgradePhysical =
      !lightweight &&
      !isFordRaptorSpec &&
      srcMat.type === 'MeshStandardMaterial' &&
      (/paint|carosserie|body|exterior|color|coat|main|glass|windshield|window|rim|caliper|calliper|chrome|alum|steel|mirror|exhaust|carbon|ambulance|plastic_gloss|cloth|red_glass|material_11|material_16|material_21|^misc$|^light$/i.test(
        lname
      ) ||
        (isAstonSpec && (lname === 'material' || lname === 'material_15')) ||
        (isMeganeSpec && !/43e762e4/.test(lname)));
    if (shouldUpgradePhysical) {
      const upgraded = new THREE.MeshPhysicalMaterial();
      THREE.MeshStandardMaterial.prototype.copy.call(upgraded, srcMat);
      return upgraded;
    }
    return srcMat.clone();
  })();
  clonedMap.set(localKey, mat);
  const trackDisposable = () => disposableMats.push(mat);

  // The Raptor GLB already contains authored PBR materials. Keep their exact
  // colors, texture maps, alpha settings, and surface parameters instead of
  // applying the generic vehicle-material calibration below.
  if (isFordRaptorSpec && preserveOriginalMaterials) {
    trackDisposable();
    const isAuthoredOverlay = Boolean(mat.transparent) ||
      /glass|windshield|window|badge|grill|alpha|add|glow|break|nozwrite/i.test(rawName);
    return { mat, isTransparentOverlay: isAuthoredOverlay };
  }

  if (!(mat instanceof THREE.MeshStandardMaterial)) {
    if (lightweight && preserveOriginalMaterials && !isPotentialTailOrGlassTail) {
      sharedTrafficMatCache.set(
        `${srcMat.uuid}_${rimFinish}_${isWheelMesh ? 'w' : isTukTukTrim ? 't' : 'b'}`,
        mat
      );
    } else {
      trackDisposable();
    }
    return { mat, isTransparentOverlay: Boolean(mat.transparent) };
  }

  const name = (mat.name || '').toLowerCase();
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
    const tex = mat[key] as THREE.Texture | null | undefined;
    if (tex) {
      let dirty = false;
      if (tex.anisotropy !== targetAniso) {
        tex.anisotropy = targetAniso;
        dirty = true;
      }
      if (!tex.generateMipmaps || tex.minFilter !== THREE.LinearMipmapLinearFilter) {
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        dirty = true;
      }
      if (dirty) tex.needsUpdate = true;
    }
  }

  mat.side = THREE.DoubleSide;

  const phys = mat as THREE.MeshPhysicalMaterial;
  const hadTransmission = typeof phys.transmission === 'number' && phys.transmission > 0;
  if (hadTransmission) {
    phys.transmission = 0;
    if ('thickness' in phys) phys.thickness = 0;
    if ('ior' in phys) phys.ior = 1.45;
  }

  const isExplicitOpaque = /black_opaque|surr|opaque|lightemissive|licenseplate|plate/i.test(name);
  const isDecalOrAdditive = /badge|grill|alphaadd|layer92|nozwrite|breaks/i.test(name);
  const isNamedGlass = /glass|windshield|window|light_glass|red_glass/i.test(name);
  const isAnonymousAlphaGlass =
    !isExplicitOpaque && !isDecalOrAdditive && mat.transparent && mat.opacity < 0.96;
  const isGlassLike = (hadTransmission || isNamedGlass || isAnonymousAlphaGlass) && !isExplicitOpaque;

  const saveSharedIfAllowed = (pushedToPerCarArray: boolean) => {
    if (!pushedToPerCarArray && lightweight && preserveOriginalMaterials && !isPotentialTailOrGlassTail) {
      sharedTrafficMatCache.set(
        `${srcMat.uuid}_${rimFinish}_${isWheelMesh ? 'w' : isTukTukTrim ? 't' : 'b'}`,
        mat
      );
    } else {
      trackDisposable();
    }
  };

  if (isGlassLike && !isDecalOrAdditive) {
    mat.transparent = true;
    mat.depthWrite = false;
    const isRedGlass = /red_glass/i.test(name);
    const isLightGlass = /light_glass/i.test(name);
    // Fix pure-black base colors on Aston/Lotus/TukTuk windows so glass shows crisp sky reflections
    if (isLightGlass) {
      mat.color.setHex(0xdcebf6);
      mat.opacity = 0.28;
    } else if (isRedGlass) {
      mat.color.setHex(0x8c1018);
      mat.opacity = 0.48;
    } else if (!lightweight && windowTint) {
      mat.opacity = windowTint === 'limo' ? 0.68 : windowTint === 'clear' ? 0.22 : 0.36;
      if (windowTint === 'limo') mat.color.setHex(0x0c131d);
      else if (windowTint === 'clear') mat.color.setHex(0xd2e4f0);
      else mat.color.setHex(0x1f3040);
    } else {
      const lum = mat.color.r * 0.299 + mat.color.g * 0.587 + mat.color.b * 0.114;
      if (lum < 0.04) mat.color.setHex(0x192838);
      mat.opacity = Math.min(Math.max(mat.opacity || 0.34, 0.28), 0.46);
    }
    // Authentic laminated automotive glass: razor-sharp Fresnel sky/horizon reflections
    mat.roughness = lightweight ? 0.045 : 0.014;
    mat.metalness = isRedGlass ? 0.12 : 0.04;
    if ('clearcoat' in phys) {
      phys.clearcoat = lightweight ? 0 : 1.0;
      phys.clearcoatRoughness = 0.010;
      if ('reflectivity' in phys) phys.reflectivity = 0.96;
      if ('specularIntensity' in phys && !lightweight) phys.specularIntensity = 1.0;
      if ('ior' in phys && !lightweight) phys.ior = 1.52;
      if (!lightweight) {
        applyAutomotiveGlassShader(phys, {
          baseAlpha: isLightGlass ? 0.22 : isRedGlass ? 0.46 : mat.opacity,
          edgeAlpha: isLightGlass ? 0.68 : 0.88,
          fresnelTint: isRedGlass ? 0xdc7a84 : isLightGlass ? 0xd2e2f0 : 0x8eaac4,
          sheenBoost: isLightGlass ? 0.20 : isRedGlass ? 0.16 : 0.26,
          cacheTag: isRedGlass ? 'red' : isLightGlass ? 'light' : 'win',
        });
      }
    }
    phys.envMapIntensity = lightweight ? 0.52 : isRedGlass ? 0.68 : isLightGlass ? 0.78 : 0.84;
    if (isRedGlass) tailMaterials.push(mat);
    mat.needsUpdate = true;
    saveSharedIfAllowed(isRedGlass);
    return { mat, isTransparentOverlay: true };
  }

  if (isDecalOrAdditive && mat.transparent) {
    mat.depthWrite = false;
    const isDecalTail = /taillight|breaks/i.test(name);
    if (isDecalTail) tailMaterials.push(mat);
    mat.needsUpdate = true;
    saveSharedIfAllowed(isDecalTail);
    return { mat, isTransparentOverlay: true };
  }

  mat.transparent = false;
  mat.opacity = 1.0;
  mat.depthWrite = true;
  mat.alphaTest = 0;

  const isTailLight =
    !(isLotusSpec && /^phong2$/i.test(name)) &&
    (/taillight|light_red|redlight|rear_light|breaks|phong2|phong3|aistandardsurface5|aistandardsurface6/i.test(
      name
    ) ||
      (/emiss/i.test(name) && !/int|sw_|dash|steer|cabin|lightemissive/i.test(name)));
  const isHeadLight = /headlight|e_light|lightemissive|phong1|aistandardsurface2/i.test(name);

  if (isTailLight) {
    tailMaterials.push(mat);
  } else if (isHeadLight) {
    mat.emissive.setRGB(0.88, 0.92, 0.98);
    mat.emissiveIntensity = 0.62;
  } else if (!/sw_emiss|emiss_int|seg1_lights|seg2_lights|interior_lights/i.test(name)) {
    mat.emissive.setRGB(0, 0, 0);
    mat.emissiveIntensity = 0;
  }

  const isTireMat = /wheel_tire|^tire$|_tyre/i.test(name) || (isWheelMesh && /tyre|tire/i.test(name));
  const isMixedWheelMat = /3dwheel/i.test(name);
  const isRimMat = /wheel_rim|rim_tint|rim_notint|^material_15$/i.test(name) || (isWheelMesh && /rim/i.test(name));
  const isRotorMat = /brake_rotor|^rotor$/i.test(name);
  const isCaliperMat = /brake_caliper|calliper/i.test(name);

  const recordBasePaint = (rough: number, clearcoat: number, coatRough: number, envInt: number) => {
    mat.userData.__basePaintRough = rough;
    mat.userData.__basePaintCoat = clearcoat;
    mat.userData.__basePaintCoatRough = coatRough;
    mat.userData.__basePaintEnv = envInt;
  };

  if (isTireMat) {
    // True deep matte vulcanized rubber: zero shiny gray sheen
    mat.metalness = 0.0;
    mat.roughness = 0.90;
    if (mat.metalnessMap) mat.metalnessMap = null;
    if (mat.roughnessMap) mat.roughness = 1.0;
    mat.envMapIntensity = 0.18;
    if (!mat.normalMap && assets?.tireGrainNormal) {
      mat.normalMap = assets.tireGrainNormal;
      mat.normalScale = new THREE.Vector2(lightweight ? 1.45 : 2.1, lightweight ? 1.45 : 2.1);
    } else if (mat.normalMap) {
      mat.normalScale = new THREE.Vector2(lightweight ? 2.0 : 2.5, lightweight ? 2.0 : 2.5);
    }
    if (!lightweight) {
      if ('sheen' in phys) {
        phys.sheen = 0.14;
        phys.sheenRoughness = 0.80;
        phys.sheenColor = new THREE.Color(0x282d36);
      }
      mat.userData.baseColor = mat.color.clone();
    }
    if ('clearcoat' in phys) phys.clearcoat = 0;
    if (!isTukTukTrim && !lightweight) tireMaterials.push(mat);
  } else if (isMixedWheelMat) {
    mat.metalness = 0.24;
    mat.roughness = mat.roughnessMap ? 1.0 : 0.56;
    mat.envMapIntensity = 0.48;
    if (!lightweight) {
      if (mat.normalMap) {
        mat.normalScale = new THREE.Vector2(2.0, 2.0);
      } else if (assets?.tireGrainNormal) {
        mat.normalMap = assets.tireGrainNormal;
        mat.normalScale = new THREE.Vector2(1.45, 1.45);
      }
      mat.userData.baseColor = mat.color.clone();
      tireMaterials.push(mat);
    }
  } else if (isRimMat) {
    // Grounded machined alloy rims (clear metallic sheen without mirror white blowout)
    if (mat.roughnessMap) mat.roughnessMap = null;
    if (mat.metalnessMap) mat.metalnessMap = null;
    mat.metalness = 0.88;
    mat.roughness = lightweight
      ? rimFinish === 'black' ? 0.28 : 0.20
      : rimFinish === 'black' ? 0.26 : rimFinish === 'gold' ? 0.18 : 0.16;
    if (!/notint/i.test(name)) {
      if (rimFinish === 'black') mat.color.setHex(0x1a1e25);
      else if (rimFinish === 'gold') mat.color.setHex(0xc99f44);
      else if (rimFinish === 'silver') mat.color.setHex(0xcbd3dc);
    }
    if ('clearcoat' in phys) {
      phys.clearcoat = lightweight ? 0 : 0.45;
      phys.clearcoatRoughness = 0.07;
      if ('anisotropy' in phys && !lightweight) phys.anisotropy = 0.65;
      phys.envMapIntensity = lightweight ? 0.62 : 0.90;
    } else {
      mat.envMapIntensity = 0.62;
    }
  } else if (isRotorMat) {
    // Realistic brushed cast-iron/steel brake disc
    mat.metalness = 0.85;
    mat.roughness = 0.30;
    if (!lightweight && !mat.normalMap && assets?.rotorNormal) {
      mat.normalMap = assets.rotorNormal;
      mat.normalScale = new THREE.Vector2(2.0, 2.0);
    }
    if ('anisotropy' in phys && !lightweight) phys.anisotropy = 0.78;
    mat.envMapIntensity = lightweight ? 0.56 : 0.78;
    if (!lightweight && rotorMaterials) {
      rotorMaterials.push(mat);
    }
  } else if (isCaliperMat) {
    // Enameled Brembo-style brake calipers
    if (mat.roughnessMap) mat.roughnessMap = null;
    if (mat.metalnessMap) mat.metalnessMap = null;
    mat.metalness = 0.22;
    mat.roughness = 0.20;
    if (!lightweight && caliperColorOverride) {
      mat.color.set(caliperColorOverride);
    }
    if ('clearcoat' in phys) {
      phys.clearcoat = lightweight ? 0 : 0.65;
      phys.clearcoatRoughness = 0.06;
      phys.envMapIntensity = lightweight ? 0.52 : 0.72;
    } else {
      mat.envMapIntensity = 0.52;
    }
  } else if (/^badges$/i.test(name) || /^badging_alpha$/i.test(name)) {
    mat.metalness = 0.88;
    mat.roughness = 0.20;
    if ('clearcoat' in phys && !lightweight) {
      phys.clearcoat = 0.5;
      phys.clearcoatRoughness = 0.05;
    }
    mat.envMapIntensity = lightweight ? 0.62 : 0.96;
  } else if (/^material_11$|^material_16$|^material_21$/i.test(name)) {
    // Aston Martin machined aluminum / brushed titanium hardware & aero mounts
    mat.metalness = 0.86;
    mat.roughness = lightweight ? 0.34 : 0.28;
    if ('anisotropy' in phys && !lightweight) phys.anisotropy = 0.60;
    if ('clearcoat' in phys && !lightweight) {
      phys.clearcoat = 0.22;
      phys.clearcoatRoughness = 0.08;
    }
    mat.envMapIntensity = lightweight ? 0.56 : 0.80;
  } else if (/^misc$|^light$/i.test(name)) {
    // Aston Martin misc hardware / reflector housings
    mat.metalness = /^light$/i.test(name) ? 0.78 : 0.45;
    mat.roughness = /^light$/i.test(name) ? 0.16 : 0.38;
    if ('clearcoat' in phys && !lightweight) {
      phys.clearcoat = /^light$/i.test(name) ? 0.55 : 0.22;
      phys.clearcoatRoughness = 0.06;
    }
    mat.envMapIntensity = lightweight ? 0.48 : 0.76;
  } else if (/plastic_dull|glass_surr|rubber|weatherstrip/i.test(name)) {
    // Matte black trim & window rubber surrounds (Lotus & Aston Martin!)
    mat.metalness = 0.02;
    mat.roughness = 0.84;
    if ('clearcoat' in phys) phys.clearcoat = 0;
    mat.envMapIntensity = 0.20;
  } else if (/plastic_gloss/i.test(name)) {
    // Deep automotive piano-black trim & diffuser accents
    mat.metalness = 0.06;
    mat.roughness = lightweight ? 0.28 : 0.18;
    if ('clearcoat' in phys) {
      phys.clearcoat = lightweight ? 0 : 0.72;
      phys.clearcoatRoughness = 0.06;
    }
    mat.envMapIntensity = lightweight ? 0.40 : 0.62;
  } else if (/^cloth$/i.test(name) && isTukTukTrim) {
    // Woven matte canvas tuk-tuk canopy roof (zero plastic shine)
    mat.metalness = 0.0;
    mat.roughness = 0.96;
    if ('clearcoat' in phys) phys.clearcoat = 0;
    if ('sheen' in phys) {
      phys.sheen = 0.32;
      phys.sheenRoughness = 0.86;
      phys.sheenColor = new THREE.Color(0x454c56);
    }
    mat.envMapIntensity = 0.14;
  } else if (/^interior_opaque$|^mat00$|^mat04$/i.test(name) || (/leather|seat|dash/i.test(name) && !lightweight)) {
    // Authentic matte interior leather, alcantara & dash plastics
    mat.metalness = 0.02;
    mat.roughness = 0.82;
    if ('clearcoat' in phys) phys.clearcoat = 0;
    if (!lightweight && assets && !mat.normalMap) {
      mat.normalMap = assets.leatherNormal;
      mat.normalScale = new THREE.Vector2(0.55, 0.55);
    }
    mat.envMapIntensity = 0.18;
  } else if (/^chassis(_opaque)?$/i.test(name)) {
    // Satin powder-coated chassis / underbody carbon-aluminum
    mat.metalness = 0.28;
    mat.roughness = 0.56;
    mat.envMapIntensity = 0.36;
  } else if (/carbon/i.test(name) && !lightweight && assets) {
    if (!mat.map) mat.map = assets.carbonTex;
    if (!mat.normalMap) {
      mat.normalMap = assets.carbonNormal;
      mat.normalScale = new THREE.Vector2(1.1, 1.1);
    }
    mat.metalness = 0.20;
    mat.roughness = 0.28;
    if ('clearcoat' in phys) {
      phys.clearcoat = 0.62;
      phys.clearcoatRoughness = 0.07;
    }
    mat.envMapIntensity = 0.64;
  } else if (/chrome|alum|steel|mirror|exhaust|pipe|badge_metal/i.test(name) && !/tire|tyre|rubber|glass|matte|plastic|interior|seat|dash/i.test(name)) {
    // Calm realistic automotive chrome & brushed stainless exhaust tips
    const isExhaust = /exhaust|pipe/i.test(name);
    mat.metalness = isExhaust ? 0.90 : 0.94;
    mat.roughness = lightweight ? 0.24 : isExhaust ? 0.22 : 0.12;
    if ('clearcoat' in phys) {
      phys.clearcoat = lightweight ? 0 : isExhaust ? 0.18 : 0.38;
      phys.clearcoatRoughness = 0.05;
    }
    mat.envMapIntensity = lightweight ? 0.58 : isExhaust ? 0.84 : 1.02;
  } else if (/jeep_gladiator.*paint_material|jeep_gladiator.*coloured_material/i.test(name)) {
    // Preserve Jeep's original livery & decals with calibrated deep metallic clearcoat & flop
    const p = computeCalibratedPaintParams(mat.color, 'muscle', lightweight);
    mat.metalness = p.metalness;
    mat.roughness = p.roughness;
    mat.userData.__paintKind = 'muscle';
    if ('clearcoat' in phys) {
      phys.clearcoat = p.clearcoat;
      phys.clearcoatRoughness = p.clearcoatRoughness;
      if ('ior' in phys && !lightweight) phys.ior = 1.54;
      if ('reflectivity' in phys) phys.reflectivity = 0.86;
      if ('specularIntensity' in phys && !lightweight) phys.specularIntensity = 0.96;
      phys.envMapIntensity = p.envMapIntensity;
      if (!lightweight) applyMetallicPaintFlopShader(phys, { flopStrength: 0.16, flakeStrength: p.flakeStrength, cacheTag: 'jeep' });
    } else {
      mat.envMapIntensity = p.envMapIntensity;
    }
    recordBasePaint(p.roughness, p.clearcoat, p.clearcoatRoughness, p.envMapIntensity);
    paintMaterials.push(mat);
  } else if (/^exterior_seg[123]?(?:_|$)/i.test(name)) {
    // Brisbane bus exterior: crisp glossy automotive fleet lacquer preserving original colors
    const p = computeCalibratedPaintParams(mat.color, 'fleet', lightweight);
    mat.metalness = p.metalness;
    mat.roughness = p.roughness;
    mat.userData.__paintKind = 'fleet';
    if ('clearcoat' in phys) {
      phys.clearcoat = p.clearcoat;
      phys.clearcoatRoughness = p.clearcoatRoughness;
      phys.envMapIntensity = p.envMapIntensity;
    } else {
      mat.envMapIntensity = p.envMapIntensity;
    }
    recordBasePaint(p.roughness, p.clearcoat, p.clearcoatRoughness, p.envMapIntensity);
    paintMaterials.push(mat);
  } else if (
    // Tailored photorealistic clearcoat upgrades for preserveOriginalMaterials GLB hero cars
    // (NEVER overrides authored mat.color or livery texture map!)
    (isLotusSpec && /^(paint_.*shader_opaque|phong2)$/i.test(name)) ||
    (isAstonSpec && name === 'material') ||
    (isAmbulanceSpec && /^ambulance(_lod)?$/i.test(name)) ||
    (isMeganeSpec && !isGlassLike && !isDecalOrAdditive) ||
    (preserveOriginalMaterials && isTukTukTrim && /^body$/i.test(name))
  ) {
    const paintKind: PaintCalibrationKind =
      isLotusSpec || isAstonSpec ? 'hero' : isAmbulanceSpec ? 'fleet' : isTukTukTrim ? 'utility' : 'standard';
    const sampleCol = isAmbulanceSpec ? new THREE.Color(0xf4f5f7) : mat.color;
    const p = computeCalibratedPaintParams(sampleCol, paintKind, lightweight);
    const isHeroMetal = isLotusSpec || isAstonSpec;
    mat.metalness = p.metalness;
    mat.roughness = p.roughness;
    mat.userData.__paintKind = paintKind;
    if ('clearcoat' in phys) {
      phys.clearcoat = p.clearcoat;
      phys.clearcoatRoughness = p.clearcoatRoughness;
      if ('ior' in phys && !lightweight) phys.ior = 1.54;
      if ('reflectivity' in phys) phys.reflectivity = isHeroMetal ? 0.88 : 0.74;
      if ('specularIntensity' in phys && !lightweight) phys.specularIntensity = isHeroMetal ? 0.96 : 0.84;
      phys.envMapIntensity = p.envMapIntensity;
      if (!lightweight && isHeroMetal) {
        applyMetallicPaintFlopShader(phys, {
          flopStrength: isLotusSpec ? 0.18 : 0.16,
          flakeStrength: p.flakeStrength,
          cacheTag: isLotusSpec ? 'lotus' : 'aston',
        });
      } else if (!lightweight && (isMeganeSpec || isAmbulanceSpec)) {
        phys.customProgramCacheKey = () => (isMeganeSpec ? 'aaa-megane-atlas-v2' : 'aaa-amb-atlas-v2');
        phys.onBeforeCompile = (shader) => {
          shader.uniforms.uEnvSkyTop = sharedCarEnvUniforms.uEnvSkyTop;
          shader.uniforms.uEnvSkyHoriz = sharedCarEnvUniforms.uEnvSkyHoriz;
          shader.uniforms.uEnvStrength = sharedCarEnvUniforms.uEnvStrength;
          shader.vertexShader =
            `varying vec3 vAtWNorm;\nvarying vec3 vAtWPos;\n` +
            shader.vertexShader.replace(
              '#include <worldpos_vertex>',
              `#include <worldpos_vertex>
               vec4 _atWp = vec4(transformed, 1.0);
               #ifdef USE_INSTANCING
                 _atWp = instanceMatrix * _atWp;
               #endif
               vAtWPos = (modelMatrix * _atWp).xyz;
               vAtWNorm = normalize(mat3(modelMatrix) * objectNormal);`
            );
          shader.fragmentShader =
            `varying vec3 vAtWNorm;\nvarying vec3 vAtWPos;\nuniform vec3 uEnvSkyTop;\nuniform vec3 uEnvSkyHoriz;\nuniform float uEnvStrength;\n` +
            shader.fragmentShader
              .replace(
                '#include <roughnessmap_fragment>',
                `#include <roughnessmap_fragment>
                 float _atLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                 float _atSat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
                 // Dark neutral areas are window glass or matte trim; keep reflections sharp on glass panels
                 float _atDark = 1.0 - smoothstep(0.06, 0.20, _atLum);
                 float _atWin = _atDark * (1.0 - smoothstep(0.02, 0.10, _atSat));
                 roughnessFactor = mix(roughnessFactor, 0.028, _atWin * 0.88);`
              )
              .replace(
                '#include <opaque_fragment>',
                `{
                   vec3 _aN = normalize(vAtWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
                   vec3 _aV = normalize(cameraPosition - vAtWPos);
                   float _aNV = clamp(dot(_aN, _aV), 0.0, 1.0);
                   float _aSchlick = 0.045 + 0.955 * pow(1.0 - _aNV, 4.0);
                   vec3 _aR = reflect(-_aV, _aN);
                   vec3 _aSky = mix(uEnvSkyHoriz, uEnvSkyTop, smoothstep(0.03, 0.65, max(_aR.y, 0.0)));
                   outgoingLight += _aSky * (_aSchlick * 0.20 * _atWin * uEnvStrength);
                 }
                 #include <opaque_fragment>`
              );
        };
      }
    } else {
      mat.envMapIntensity = p.envMapIntensity;
    }
    recordBasePaint(p.roughness, p.clearcoat, p.clearcoatRoughness, p.envMapIntensity);
    paintMaterials.push(mat);
  } else if (isWheelMesh) {
    mat.normalScale = new THREE.Vector2(1.55, 1.55);
    mat.envMapIntensity = lightweight ? 0.55 : 0.85;
  }

  let isPaint = false;
  if (
    !preserveOriginalMaterials &&
    !isTireMat &&
    !isMixedWheelMat &&
    !isRimMat &&
    !isRotorMat &&
    /paint|carosserie|body_color|body|exterior|color|coat|main/i.test(name) &&
    !/interior|seat|carpet|dash|leather|coloured/i.test(name)
  ) {
    isPaint = true;
    if (isTukTukTrim && mat.map) {
      // Preserve dark plastic/chrome details in the tuk-tuk diffuse texture while recoloring painted body panels cleanly
      mat.color.setHex(0xffffff);
      mat.customProgramCacheKey = () => 'tuktuk-taxi-paint-v1';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uPaint = paint;
        shader.fragmentShader =
          'uniform vec3 uPaint;\n' +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
             float ttMaxC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
             float ttMinC = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
             float ttSat = ttMaxC - ttMinC;
             float ttLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
             float ttPaintMask = smoothstep(0.06, 0.22, ttSat);
             diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * clamp(ttLum * 1.65 + 0.18, 0.48, 1.24), ttPaintMask);`
          );
      };
    } else {
      mat.color.copy(paint.value);
    }
    // Realistic calibrated automotive metallic paint: mirror clearcoat reflection + object-space flop & micro-flake
    const paintKind: PaintCalibrationKind = isTukTukTrim ? 'utility' : 'hero';
    const p = computeCalibratedPaintParams(paint.value, paintKind, lightweight);
    mat.roughness = p.roughness;
    mat.metalness = p.metalness;
    mat.userData.__paintKind = paintKind;
    if ('clearcoat' in phys) {
      phys.clearcoat = p.clearcoat;
      phys.clearcoatRoughness = p.clearcoatRoughness;
      if ('ior' in phys && !lightweight) phys.ior = 1.54;
      if ('reflectivity' in phys) phys.reflectivity = 0.86;
      if ('specularIntensity' in phys && !lightweight) phys.specularIntensity = isTukTukTrim ? 0.84 : 0.96;
      phys.envMapIntensity = p.envMapIntensity;
      if (!lightweight && !isTukTukTrim) {
        applyMetallicPaintFlopShader(phys, { flopStrength: 0.17, flakeStrength: p.flakeStrength, cacheTag: 'paint' });
      }
    } else {
      mat.envMapIntensity = p.envMapIntensity;
    }
    recordBasePaint(p.roughness, p.clearcoat, p.clearcoatRoughness, p.envMapIntensity);
    if (!(isTukTukTrim && mat.map)) {
      paintMaterials.push(mat);
    }
  }

  mat.needsUpdate = true;
  saveSharedIfAllowed(
    isTailLight ||
      isPaint ||
      (isRotorMat && !lightweight) ||
      (isCaliperMat && Boolean(caliperColorOverride) && !lightweight) ||
      ((isTireMat || isMixedWheelMat) && !lightweight)
  );
  return { mat, isTransparentOverlay: false };
}

function getMetroDestinationTexture(): THREE.CanvasTexture | null {
  if (cachedMetroSignTex) return cachedMetroSignTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#050b14';
    ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(10, 10, 86, 76);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('M2', 53, 50);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('METRO · المعادي', 114, 50);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedMetroSignTex = tex;
  return tex;
}

function getCairoTaxiSignTexture(): THREE.CanvasTexture | null {
  if (cachedTaxiSignTex) return cachedTaxiSignTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 88);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAXI تاكسي', 128, 50);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedTaxiSignTex = tex;
  return tex;
}

function getTaxiCheckerTexture(): THREE.CanvasTexture | null {
  if (cachedTaxiCheckerTex) return cachedTaxiCheckerTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cols = 16;
    const cellW = canvas.width / cols;
    const cellH = canvas.height / 2;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111827' : '#ffffff';
        ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedTaxiCheckerTex = tex;
  return tex;
}

function attachCairoTaxiAccessories(
  bodyTiltGroup: THREE.Group,
  disposableGeos: THREE.BufferGeometry[],
  disposableMats: THREE.Material[]
) {
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  const signTex = getCairoTaxiSignTexture();
  const signMat = trackM(
    new THREE.MeshStandardMaterial({
      map: signTex,
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveMap: signTex,
      emissiveIntensity: 0.9,
      roughness: 0.25,
      side: THREE.DoubleSide,
    })
  );
  const frameMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x181c24,
      roughness: 0.45,
      metalness: 0.5,
      side: THREE.DoubleSide,
    })
  );

  const taxiBox = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.46, 0.14, 0.16)), signMat);
  taxiBox.position.set(0, 1.97, -0.18);
  const taxiCap = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.49, 0.03, 0.18)), frameMat);
  taxiCap.position.set(0, 1.89, -0.18);
  bodyTiltGroup.add(taxiBox, taxiCap);

  const checkerTex = getTaxiCheckerTexture();
  const checkerMat = trackM(
    new THREE.MeshStandardMaterial({
      map: checkerTex,
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    })
  );
  const stripeGeo = trackG(new THREE.PlaneGeometry(1.18, 0.11));
  for (const side of [-1, 1] as const) {
    const stripe = new THREE.Mesh(stripeGeo, checkerMat);
    stripe.rotation.y = side * (Math.PI / 2);
    stripe.position.set(side * 0.675, 0.68, 0.22);
    bodyTiltGroup.add(stripe);
  }
}

function attachHiaceLightsAndDetails(
  bodyTiltGroup: THREE.Group,
  disposableGeos: THREE.BufferGeometry[],
  disposableMats: THREE.Material[],
  tailMaterials: THREE.MeshStandardMaterial[],
  assets?: SharedCarAssets
) {
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  const housingMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x11151c,
      roughness: 0.42,
      metalness: 0.25,
    })
  );
  const chromeMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0xd8e0ea,
      metalness: 0.92,
      roughness: 0.10,
      clearcoat: 0.45,
      envMapIntensity: 0.84,
    })
  );
  const headCoreMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xf4f9ff,
      emissiveIntensity: 1.55,
      roughness: 0.08,
      metalness: 0.15,
    })
  );
  const drlMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xdff2ff,
      emissiveIntensity: 1.25,
      roughness: 0.1,
    })
  );
  const amberMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: 0xff8c1a,
      emissiveIntensity: 0.45,
      roughness: 0.18,
      metalness: 0.12,
    })
  );
  const reverseMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      emissive: 0xeef5ff,
      emissiveIntensity: 0.12,
      roughness: 0.14,
      metalness: 0.22,
    })
  );
  const tailMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0x700c12,
      emissive: 0xff161c,
      emissiveIntensity: 0.42,
      roughness: 0.10,
      metalness: 0.12,
      clearcoat: 0.72,
      clearcoatRoughness: 0.04,
      envMapIntensity: 0.62,
    })
  );
  tailMaterials.push(tailMat);

  const lensMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0xe2eef8,
      metalness: 0.02,
      roughness: 0.035,
      clearcoat: 0.85,
      clearcoatRoughness: 0.03,
      ior: 1.52,
      reflectivity: 0.78,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      envMapIntensity: 0.74,
    })
  );
  applyAutomotiveGlassShader(lensMat, {
    baseAlpha: 0.22,
    edgeAlpha: 0.76,
    fresnelTint: 0xd4e6f8,
    sheenBoost: 0.20,
    cacheTag: 'hiace-lens',
  });

  const mirrorGlassMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0xcddae8,
      metalness: 0.90,
      roughness: 0.06,
      clearcoat: 0.45,
      envMapIntensity: 0.84,
    })
  );

  // Shared sub-part geometries
  const headHousingGeo = trackG(new THREE.BoxGeometry(0.36, 0.18, 0.045));
  const headBezelGeo = trackG(new THREE.BoxGeometry(0.33, 0.145, 0.025));
  const projRingGeo = trackG(new THREE.CylinderGeometry(0.046, 0.048, 0.026, 18));
  projRingGeo.rotateX(Math.PI / 2);
  const projCoreGeo = trackG(new THREE.SphereGeometry(0.032, 16, 12));
  const drlBarGeo = trackG(new THREE.BoxGeometry(0.28, 0.018, 0.016));
  const blinkerGeo = trackG(new THREE.BoxGeometry(0.065, 0.095, 0.022));
  const headLensGeo = trackG(new THREE.BoxGeometry(0.355, 0.175, 0.014));

  const tailHousingGeo = trackG(new THREE.BoxGeometry(0.16, 0.48, 0.042));
  const tailLedGeo = trackG(new THREE.BoxGeometry(0.115, 0.28, 0.024));
  const tailReverseGeo = trackG(new THREE.BoxGeometry(0.115, 0.075, 0.024));
  const tailAmberGeo = trackG(new THREE.BoxGeometry(0.115, 0.065, 0.024));
  const tailLensGeo = trackG(new THREE.BoxGeometry(0.155, 0.47, 0.014));

  const mirrorArmGeo = trackG(new THREE.BoxGeometry(0.12, 0.032, 0.045));
  const mirrorCapGeo = trackG(new THREE.BoxGeometry(0.16, 0.22, 0.095));
  const mirrorPaneGeo = trackG(new THREE.PlaneGeometry(0.125, 0.185));

  for (const s of [-1, 1] as const) {
    // Multi-part recessed projector headlamp assembly
    const hlGroup = new THREE.Group();
    hlGroup.position.set(s * 0.72, 0.74, -2.532);
    hlGroup.rotation.y = s * -0.07;

    const hlBase = new THREE.Mesh(headHousingGeo, housingMat);
    const hlBezel = new THREE.Mesh(headBezelGeo, chromeMat);
    hlBezel.position.z = -0.014;
    const hlRing = new THREE.Mesh(projRingGeo, chromeMat);
    hlRing.position.set(s * -0.035, 0.012, -0.022);
    const hlCore = new THREE.Mesh(projCoreGeo, headCoreMat);
    hlCore.position.set(s * -0.035, 0.012, -0.025);
    const hlDrl = new THREE.Mesh(drlBarGeo, drlMat);
    hlDrl.position.set(s * 0.01, -0.052, -0.024);
    const hlBlink = new THREE.Mesh(blinkerGeo, amberMat);
    hlBlink.position.set(s * 0.115, 0.016, -0.022);
    const hlLens = new THREE.Mesh(headLensGeo, lensMat);
    hlLens.position.z = -0.034;
    hlGroup.add(hlBase, hlBezel, hlRing, hlCore, hlDrl, hlBlink, hlLens);
    bodyTiltGroup.add(hlGroup);

    // Multi-part vertical ruby LED taillight cluster
    const tlGroup = new THREE.Group();
    tlGroup.position.set(s * 0.915, 0.93, 2.542);
    const tlBase = new THREE.Mesh(tailHousingGeo, housingMat);
    const tlLed = new THREE.Mesh(tailLedGeo, tailMat);
    tlLed.position.set(0, 0.075, 0.016);
    const tlRev = new THREE.Mesh(tailReverseGeo, reverseMat);
    tlRev.position.set(0, -0.11, 0.016);
    const tlAmb = new THREE.Mesh(tailAmberGeo, amberMat);
    tlAmb.position.set(0, -0.185, 0.016);
    const tlLens = new THREE.Mesh(tailLensGeo, lensMat);
    tlLens.position.z = 0.028;
    tlGroup.add(tlBase, tlLed, tlRev, tlAmb, tlLens);
    bodyTiltGroup.add(tlGroup);

    // Sculpted side wing mirror with reflective pane
    const mirrorGroup = new THREE.Group();
    mirrorGroup.position.set(s * 1.03, 1.32, -1.68);
    const arm = new THREE.Mesh(mirrorArmGeo, housingMat);
    arm.position.set(s * -0.05, -0.04, 0.01);
    const cap = new THREE.Mesh(mirrorCapGeo, housingMat);
    cap.position.set(s * 0.06, 0.02, 0);
    const pane = new THREE.Mesh(mirrorPaneGeo, mirrorGlassMat);
    pane.position.set(s * 0.06, 0.02, 0.050);
    mirrorGroup.add(arm, cap, pane);
    bodyTiltGroup.add(mirrorGroup);
  }

  // Front windshield dual wiper blades
  const wiperGeo = trackG(new THREE.BoxGeometry(0.56, 0.018, 0.022));
  for (const wx of [-0.36, 0.28]) {
    const wiper = new THREE.Mesh(wiperGeo, housingMat);
    wiper.position.set(wx, 1.24, -2.14);
    wiper.rotation.set(-0.35, 0, -0.14);
    bodyTiltGroup.add(wiper);
  }

  if (assets?.plateTex) {
    const plateFrameGeo = trackG(new THREE.BoxGeometry(0.45, 0.165, 0.018));
    const plateMat = trackM(
      new THREE.MeshStandardMaterial({
        map: assets.plateTex,
        color: 0xffffff,
        roughness: 0.30,
        metalness: 0.20,
      })
    );
    const plateGeo = trackG(new THREE.PlaneGeometry(0.42, 0.14));
    const fFrame = new THREE.Mesh(plateFrameGeo, housingMat);
    fFrame.position.set(0, 0.44, -2.548);
    const frontPlate = new THREE.Mesh(plateGeo, plateMat);
    frontPlate.rotation.y = Math.PI;
    frontPlate.position.set(0, 0.44, -2.56);
    const rFrame = new THREE.Mesh(plateFrameGeo, housingMat);
    rFrame.position.set(0, 0.56, 2.546);
    const rearPlate = new THREE.Mesh(plateGeo, plateMat);
    rearPlate.position.set(0, 0.56, 2.558);
    bodyTiltGroup.add(fFrame, frontPlate, rFrame, rearPlate);
  }
}

let cachedJeepHoodTex: THREE.CanvasTexture | null = null;
let cachedJeepBedTex: THREE.CanvasTexture | null = null;
let cachedJeepBedBumpTex: THREE.CanvasTexture | null = null;
let cachedJeepGrilleTex: THREE.CanvasTexture | null = null;
let cachedJeepHardtopBumpTex: THREE.CanvasTexture | null = null;
let cachedJeepTailgateTex: THREE.CanvasTexture | null = null;
let cachedJeepTrailBadgeTex: THREE.CanvasTexture | null = null;
let cachedJeepSideEmblemTex: THREE.CanvasTexture | null = null;
let cachedJeepTireTex: THREE.CanvasTexture | null = null;
let cachedJeepTireBumpTex: THREE.CanvasTexture | null = null;
let cachedJeepWheelGeos: {
  tireGeo: THREE.BufferGeometry;
  barrelGeo: THREE.BufferGeometry;
  spokesGeo: THREE.BufferGeometry;
  beadlockGeo: THREE.BufferGeometry;
  hubGeo: THREE.BufferGeometry;
  rotorGeo: THREE.BufferGeometry;
} | null = null;
let cachedMetroLiveryTex: THREE.CanvasTexture | null = null;

function getJeepRubiconHoodTexture(): THREE.CanvasTexture | null {
  if (cachedJeepHoodTex) return cachedJeepHoodTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 1024, 256);
    // Crisp Rubicon JT hood decal: bold matte-black letters with metallic red outline & subtle sheen
    ctx.save();
    ctx.translate(512, 134);
    ctx.transform(1, 0, -0.14, 1, 0, 0);
    ctx.font = '900 156px "Impact", "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    // Outer shadow stroke for separation on bright/dark paint
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 28;
    ctx.strokeText('RUBICON', 0, 6);
    // Classic Rubicon red outline
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 18;
    ctx.strokeText('RUBICON', 0, 0);
    // Deep matte-black letter core with subtle top metallic highlight
    const grad = ctx.createLinearGradient(0, -68, 0, 68);
    grad.addColorStop(0, '#333942');
    grad.addColorStop(0.45, '#111419');
    grad.addColorStop(1, '#090b0f');
    ctx.fillStyle = grad;
    ctx.fillText('RUBICON', 0, 0);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  cachedJeepHoodTex = tex;
  return tex;
}

function getJeepBedlinerTexture(): THREE.CanvasTexture | null {
  if (cachedJeepBedTex) return cachedJeepBedTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, 512, 512);
    // Stamped steel pickup bed floor ribs
    for (let x = 0; x < 512; x += 32) {
      ctx.fillStyle = '#1e222a';
      ctx.fillRect(x, 0, 14, 512);
      ctx.fillStyle = '#282d37';
      ctx.fillRect(x + 1, 0, 3, 512);
      ctx.fillStyle = '#0c0e12';
      ctx.fillRect(x + 14, 0, 6, 512);
    }
    // Fine Line-X gritty spray-in liner speckle
    for (let i = 0; i < 6500; i++) {
      const px = (i * 73) % 512;
      const py = ((i * 197) + Math.floor(i / 512) * 31) % 512;
      const shade = i % 3 === 0 ? 44 : i % 2 === 0 ? 28 : 10;
      ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
      ctx.fillRect(px, py, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  cachedJeepBedTex = tex;
  return tex;
}

function getJeepBedlinerBumpTexture(): THREE.CanvasTexture | null {
  if (cachedJeepBedBumpTex) return cachedJeepBedBumpTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#404040';
    ctx.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 32) {
      ctx.fillStyle = '#c8c8c8';
      ctx.fillRect(x, 0, 14, 512);
      ctx.fillStyle = '#202020';
      ctx.fillRect(x + 14, 0, 6, 512);
    }
    for (let i = 0; i < 5500; i++) {
      const px = (i * 89) % 512;
      const py = ((i * 223) + Math.floor(i / 512) * 19) % 512;
      const v = i % 2 === 0 ? 215 : 35;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(px, py, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  tex.needsUpdate = true;
  cachedJeepBedBumpTex = tex;
  return tex;
}

function getJeepGrilleMeshTexture(): THREE.CanvasTexture | null {
  if (cachedJeepGrilleTex) return cachedJeepGrilleTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#07090d';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#2d333d';
    ctx.lineWidth = 3.5;
    const dx = 22;
    const dy = 18;
    for (let row = -1; row < 16; row++) {
      for (let col = -1; col < 14; col++) {
        const cx = col * dx + (row % 2 ? dx * 0.5 : 0);
        const cy = row * dy;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
          const hx = cx + Math.cos(a) * 10.5;
          const hy = cy + Math.sin(a) * 9.5;
          if (k === 0) ctx.moveTo(hx, hy);
          else ctx.lineTo(hx, hy);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  cachedJeepGrilleTex = tex;
  return tex;
}

function getJeepHardtopBumpTexture(): THREE.CanvasTexture | null {
  if (cachedJeepHardtopBumpTex) return cachedJeepHardtopBumpTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 6000; i++) {
      const px = (i * 53) % 256;
      const py = ((i * 131) + Math.floor(i / 256) * 17) % 256;
      const v = 96 + ((i * 37) % 68);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(px, py, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.needsUpdate = true;
  cachedJeepHardtopBumpTex = tex;
  return tex;
}

function getJeepTailgateTextTexture(): THREE.CanvasTexture | null {
  if (cachedJeepTailgateTex) return cachedJeepTailgateTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 1024, 256);
    ctx.font = '900 170px "Arial Black", "Helvetica Neue", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#0f1217';
    ctx.lineWidth = 14;
    ctx.strokeText('JEEP', 512, 132);
    const grad = ctx.createLinearGradient(0, 48, 0, 212);
    grad.addColorStop(0, '#f8fafc');
    grad.addColorStop(0.5, '#cbd5e1');
    grad.addColorStop(1, '#64748b');
    ctx.fillStyle = grad;
    ctx.fillText('JEEP', 512, 132);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  cachedJeepTailgateTex = tex;
  return tex;
}

function getJeepTrailBadgeTexture(): THREE.CanvasTexture | null {
  if (cachedJeepTrailBadgeTex) return cachedJeepTrailBadgeTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    ctx.beginPath();
    ctx.arc(128, 128, 114, 0, Math.PI * 2);
    ctx.fillStyle = '#b91c1c';
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#e2e8f0';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(128, 128, 84, 0, Math.PI * 2);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 38px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TRAIL', 128, 108);
    ctx.fillText('RATED', 128, 148);
    ctx.font = '700 22px sans-serif';
    ctx.fillText('4x4', 128, 184);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  cachedJeepTrailBadgeTex = tex;
  return tex;
}

function getJeepSideEmblemTexture(): THREE.CanvasTexture | null {
  if (cachedJeepSideEmblemTex) return cachedJeepSideEmblemTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 160);
    ctx.font = '900 116px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 12;
    ctx.strokeText('Jeep', 256, 72);
    ctx.fillStyle = '#0f1319';
    ctx.fillText('Jeep', 256, 72);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '800 32px sans-serif';
    ctx.fillText('GLADIATOR', 256, 134);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  cachedJeepSideEmblemTex = tex;
  return tex;
}

function getJeepTireTreadTextures(): {
  map: THREE.CanvasTexture | null;
  bumpMap: THREE.CanvasTexture | null;
} {
  if (cachedJeepTireTex && cachedJeepTireBumpTex) {
    return { map: cachedJeepTireTex, bumpMap: cachedJeepTireBumpTex };
  }
  if (typeof document === 'undefined') return { map: null, bumpMap: null };

  const cCol = document.createElement('canvas');
  cCol.width = 512;
  cCol.height = 512;
  const ctx = cCol.getContext('2d');

  const cBump = document.createElement('canvas');
  cBump.width = 512;
  cBump.height = 512;
  const btx = cBump.getContext('2d');

  if (ctx && btx) {
    // Deep matte vulcanized rubber trough base
    ctx.fillStyle = '#0d0f13';
    ctx.fillRect(0, 0, 512, 512);
    btx.fillStyle = '#101010';
    btx.fillRect(0, 0, 512, 512);

    // Chunky staggered Mud-Terrain tread lugs (U = around circumference, V = across tread width)
    const rows = 14;
    const step = 512 / rows;
    for (let i = 0; i < rows; i++) {
      const u = i * step;
      const odd = i % 2 === 1;
      const lugs = [
        // Outer shoulder side-biters (left & right)
        { x: u + (odd ? 4 : 0), y: 12, w: step * 0.64, h: 102 },
        { x: u + (odd ? 0 : 8), y: 398, w: step * 0.64, h: 102 },
        // Inner staggered chevron tread blocks
        { x: u + 6 + (odd ? 10 : 0), y: 126, w: step * 0.60, h: 116 },
        { x: u + 12 + (odd ? 0 : 12), y: 268, w: step * 0.60, h: 116 },
      ];
      for (const l of lugs) {
        const lx = l.x % 512;
        ctx.fillStyle = '#1e2228';
        ctx.fillRect(lx, l.y, l.w, l.h);
        ctx.fillStyle = '#2d333d';
        ctx.fillRect(lx + 2, l.y + 4, Math.max(4, l.w - 4), Math.max(6, l.h - 8));
        ctx.fillStyle = 'rgba(210,220,235,0.08)';
        ctx.fillRect(lx + 3, l.y + 5, Math.max(3, l.w - 6), 5);
        btx.fillStyle = '#f2f2f2';
        btx.fillRect(lx, l.y, l.w, l.h);
        // Deep diagonal sipe cut inside each lug
        btx.fillStyle = '#383838';
        btx.fillRect(lx + l.w * 0.44, l.y + 8, 3.5, l.h - 16);
        ctx.fillStyle = '#07080a';
        ctx.fillRect(lx + l.w * 0.44, l.y + 8, 3, l.h - 16);
      }
    }
    // Subtle dusty tire edge wear on shoulder lugs
    ctx.fillStyle = 'rgba(138, 122, 98, 0.11)';
    ctx.fillRect(0, 0, 512, 82);
    ctx.fillRect(0, 430, 512, 82);
  }

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1);
  map.anisotropy = 16;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 1);
  bumpMap.needsUpdate = true;

  cachedJeepTireTex = map;
  cachedJeepTireBumpTex = bumpMap;
  return { map, bumpMap };
}

/** Builds dedicated aggressive 35" Mud-Terrain tire + 17" Rubicon beadlock 5-twin-spoke alloy rim geometries. */
function buildJeepOffroadWheelGeos() {
  if (cachedJeepWheelGeos) return cachedJeepWheelGeos;

  // Squared-shoulder heavy M/T tire cross-section (unit radius = 1.0, unit width = 1.0, axle on X)
  const tirePts = [
    new THREE.Vector2(0.56, -0.45),
    new THREE.Vector2(0.62, -0.485),
    new THREE.Vector2(0.72, -0.518),
    new THREE.Vector2(0.84, -0.528),
    new THREE.Vector2(0.94, -0.495),
    new THREE.Vector2(0.99, -0.445),
    new THREE.Vector2(1.0, -0.405),
    new THREE.Vector2(1.0, 0.405),
    new THREE.Vector2(0.99, 0.445),
    new THREE.Vector2(0.94, 0.495),
    new THREE.Vector2(0.84, 0.528),
    new THREE.Vector2(0.72, 0.518),
    new THREE.Vector2(0.62, 0.485),
    new THREE.Vector2(0.56, 0.45),
  ];
  const jeepTireV = [0.0, 0.04, 0.1, 0.16, 0.21, 0.24, 0.28, 0.72, 0.76, 0.79, 0.84, 0.9, 0.96, 1.0];
  const jeepSegs = 72;
  const tireGeo = new THREE.LatheGeometry(tirePts, jeepSegs);
  {
    const uvAttr = tireGeo.attributes.uv as THREE.BufferAttribute;
    for (let s = 0; s <= jeepSegs; s++) {
      for (let i = 0; i < tirePts.length; i++) {
        const idx = s * tirePts.length + i;
        if (idx < uvAttr.count) uvAttr.setY(idx, jeepTireV[i]);
      }
    }
    uvAttr.needsUpdate = true;
  }
  tireGeo.rotateZ(Math.PI / 2);
  tireGeo.computeVertexNormals();
  tireGeo.computeBoundingSphere();

  // Satin-black deep-dish 17" barrel
  const barrelPts = [
    new THREE.Vector2(0.14, 0.14),
    new THREE.Vector2(0.47, 0.10),
    new THREE.Vector2(0.55, 0.34),
    new THREE.Vector2(0.59, 0.45),
    new THREE.Vector2(0.61, 0.46),
    new THREE.Vector2(0.61, 0.36),
    new THREE.Vector2(0.53, -0.34),
    new THREE.Vector2(0.60, -0.44),
    new THREE.Vector2(0.52, -0.44),
    new THREE.Vector2(0.14, -0.14),
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelPts, 48);
  barrelGeo.rotateZ(Math.PI / 2);
  barrelGeo.computeVertexNormals();
  barrelGeo.computeBoundingSphere();

  // Iconic 5-twin-spoke Rubicon tapered Y-alloy arms on both outer and inner faces
  const spokeGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const baseAng = (i / 5) * Math.PI * 2;
    for (const splay of [-0.14, 0.14] as const) {
      for (const side of [-1, 1] as const) {
        const sp = new THREE.BoxGeometry(0.088, 0.42, 0.088, 1, 3, 2);
        const pos = sp.attributes.position as THREE.BufferAttribute;
        for (let vi = 0; vi < pos.count; vi++) {
          const ly = pos.getY(vi);
          const tOut = THREE.MathUtils.clamp(ly / 0.42 + 0.5, 0, 1);
          pos.setZ(vi, pos.getZ(vi) * (1.22 - tOut * 0.40));
          pos.setX(vi, pos.getX(vi) * (1.14 - tOut * 0.24));
        }
        sp.computeVertexNormals();
        sp.rotateX(splay * 0.65);
        sp.translate(side * 0.25, 0.36, splay * 0.30);
        sp.rotateX(baseAng);
        spokeGeos.push(sp);
      }
    }
  }
  const spokesGeo = mergeGeometries(spokeGeos, false);
  for (const g of spokeGeos) g.dispose();
  spokesGeo.computeBoundingSphere();

  // Machined beadlock outer ring + 16 recessed hex bolts + valve stem on both faces
  const beadGeos: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const ring = new THREE.TorusGeometry(0.57, 0.036, 12, 48);
    ring.rotateY(Math.PI / 2);
    ring.translate(side * 0.435, 0, 0);
    beadGeos.push(ring);
    for (let b = 0; b < 16; b++) {
      const a = (b / 16) * Math.PI * 2;
      const bolt = new THREE.CylinderGeometry(0.021, 0.022, 0.034, 6);
      bolt.rotateZ(Math.PI / 2);
      bolt.translate(side * 0.462, Math.cos(a) * 0.57, Math.sin(a) * 0.57);
      beadGeos.push(bolt);
    }
    const valve = new THREE.CylinderGeometry(0.016, 0.020, 0.075, 8);
    valve.translate(side * 0.40, 0.49, 0);
    beadGeos.push(valve);
  }
  const beadlockGeo = mergeGeometries(beadGeos, false);
  for (const g of beadGeos) g.dispose();
  beadlockGeo.computeBoundingSphere();

  // Center hub + 5 exposed chrome Jeep lug nuts
  const hubParts: THREE.BufferGeometry[] = [];
  const cap = new THREE.CylinderGeometry(0.145, 0.165, 0.66, 24);
  cap.rotateZ(Math.PI / 2);
  hubParts.push(cap);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    for (const side of [-1, 1] as const) {
      const lug = new THREE.CylinderGeometry(0.026, 0.028, 0.092, 6);
      lug.rotateZ(Math.PI / 2);
      lug.translate(side * 0.30, Math.cos(ang) * 0.135, Math.sin(ang) * 0.135);
      hubParts.push(lug);
    }
  }
  const hubGeo = mergeGeometries(hubParts, false);
  for (const g of hubParts) g.dispose();
  hubGeo.computeBoundingSphere();

  const rotorGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.11, 40);
  rotorGeo.rotateZ(Math.PI / 2);
  if (rotorGeo.index && rotorGeo.attributes.uv && rotorGeo.attributes.normal) {
    try {
      rotorGeo.computeTangents();
    } catch {
      // ignore if tangent computation is unsupported
    }
  }
  rotorGeo.computeBoundingSphere();

  cachedJeepWheelGeos = { tireGeo, barrelGeo, spokesGeo, beadlockGeo, hubGeo, rotorGeo };
  return cachedJeepWheelGeos;
}

function getMetroLiveryTexture(): THREE.CanvasTexture | null {
  if (cachedMetroLiveryTex) return cachedMetroLiveryTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#f4f7fb');
    grad.addColorStop(0.65, '#e6ecf3');
    grad.addColorStop(1, '#cfd8e3');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 256);

    // Subtle metallic aluminum panel seam grid
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.lineWidth = 2;
    for (let x = 96; x < 1024; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, 8);
      ctx.lineTo(x, 248);
      ctx.stroke();
    }

    // Crisp Brisbane Metro deep-cobalt & ocean-teal architectural livery wave (not neon plastic)
    const stripeGrad = ctx.createLinearGradient(0, 0, 1024, 0);
    stripeGrad.addColorStop(0, '#0369a1');
    stripeGrad.addColorStop(0.45, '#0284c7');
    stripeGrad.addColorStop(0.75, '#0ea5e9');
    stripeGrad.addColorStop(1, '#0369a1');
    ctx.fillStyle = stripeGrad;
    ctx.beginPath();
    ctx.moveTo(0, 162);
    ctx.bezierCurveTo(280, 148, 620, 186, 1024, 152);
    ctx.lineTo(1024, 198);
    ctx.bezierCurveTo(640, 224, 280, 184, 0, 202);
    ctx.closePath();
    ctx.fill();

    // Brushed satin silver lower pin-stripe
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 206, 1024, 8);

    // Subtle M2 Metro transit emblem
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('METRO M2', 42, 134);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedMetroLiveryTex = tex;
  return tex;
}

/**
 * Extrudes a 2D (worldZ, worldY) side silhouette centered around X = 0 with clean chamfered bevels.
 * Note: Three.js ExtrudeGeometry computes split bevel & face normals automatically; we keep them intact.
 */
function extrudeSideProfile(
  shape: THREE.Shape,
  totalWidth: number,
  bevelThickness = 0.035,
  bevelSize = 0.03,
  bevelSegments = 3,
  curveSegments = 18
): THREE.ExtrudeGeometry {
  const innerDepth = Math.max(0.04, totalWidth - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevelThickness > 0 && bevelSize > 0,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeBoundingSphere();
  return geo;
}

/** Builds a realistic contoured rubber tire + stepped deep-dish alloy rim bundle for procedural hulls. */
function buildSculptedFallbackWheelGeos(): {
  tireGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  spokesGeo: THREE.BufferGeometry;
  hubGeo: THREE.BufferGeometry;
  rotorGeo: THREE.BufferGeometry;
} {
  // Lathe profile in XY (X = radius from 0..1, Y = half-width from -0.5..+0.5), rotated to X-axis axle
  const tirePts = [
    new THREE.Vector2(0.61, -0.44),
    new THREE.Vector2(0.68, -0.478),
    new THREE.Vector2(0.79, -0.502),
    new THREE.Vector2(0.90, -0.492),
    new THREE.Vector2(0.975, -0.425),
    new THREE.Vector2(0.996, -0.35),
    new THREE.Vector2(1.0, -0.22),
    new THREE.Vector2(1.0, 0.22),
    new THREE.Vector2(0.996, 0.35),
    new THREE.Vector2(0.975, 0.425),
    new THREE.Vector2(0.90, 0.492),
    new THREE.Vector2(0.79, 0.502),
    new THREE.Vector2(0.68, 0.478),
    new THREE.Vector2(0.61, 0.44),
  ];
  const fbTireV = [0.0, 0.05, 0.12, 0.18, 0.22, 0.26, 0.34, 0.66, 0.74, 0.78, 0.82, 0.88, 0.95, 1.0];
  const fbSegs = 64;
  const tireGeo = new THREE.LatheGeometry(tirePts, fbSegs);
  {
    const uvAttr = tireGeo.attributes.uv as THREE.BufferAttribute;
    for (let s = 0; s <= fbSegs; s++) {
      for (let i = 0; i < tirePts.length; i++) {
        const idx = s * tirePts.length + i;
        if (idx < uvAttr.count) uvAttr.setY(idx, fbTireV[i]);
      }
    }
    uvAttr.needsUpdate = true;
  }
  tireGeo.rotateZ(Math.PI / 2);
  tireGeo.computeVertexNormals();
  tireGeo.computeBoundingSphere();

  const rimPts = [
    new THREE.Vector2(0.14, 0.24),
    new THREE.Vector2(0.50, 0.16),
    new THREE.Vector2(0.59, 0.34),
    new THREE.Vector2(0.64, 0.44),
    new THREE.Vector2(0.66, 0.46),
    new THREE.Vector2(0.66, 0.36),
    new THREE.Vector2(0.58, -0.36),
    new THREE.Vector2(0.65, -0.44),
    new THREE.Vector2(0.56, -0.44),
    new THREE.Vector2(0.14, -0.22),
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, 48);
  rimGeo.rotateZ(Math.PI / 2);
  rimGeo.computeVertexNormals();
  rimGeo.computeBoundingSphere();

  // 6 sculpted tapered twin-bevel alloy spokes spanning outer & inner faces symmetrically
  const spokeGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    for (const side of [-1, 1] as const) {
      const sp = new THREE.BoxGeometry(0.092, 0.48, 0.115, 1, 3, 2);
      const pos = sp.attributes.position as THREE.BufferAttribute;
      for (let vi = 0; vi < pos.count; vi++) {
        const tOut = THREE.MathUtils.clamp(pos.getY(vi) / 0.48 + 0.5, 0, 1);
        pos.setZ(vi, pos.getZ(vi) * (1.24 - tOut * 0.44));
        pos.setX(vi, pos.getX(vi) * (1.12 - tOut * 0.22));
      }
      sp.computeVertexNormals();
      sp.translate(side * 0.28, 0.36, 0);
      sp.rotateX(ang);
      spokeGeos.push(sp);
    }
  }
  const spokesGeo = mergeGeometries(spokeGeos, false);
  for (const g of spokeGeos) g.dispose();
  spokesGeo.computeBoundingSphere();

  // Center hub + lug studs + valve stems
  const hubParts: THREE.BufferGeometry[] = [];
  const capL = new THREE.CylinderGeometry(0.16, 0.18, 0.72, 24);
  capL.rotateZ(Math.PI / 2);
  hubParts.push(capL);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    for (const side of [-1, 1] as const) {
      const lug = new THREE.CylinderGeometry(0.025, 0.027, 0.085, 6);
      lug.rotateZ(Math.PI / 2);
      lug.translate(side * 0.34, Math.cos(ang) * 0.125, Math.sin(ang) * 0.125);
      hubParts.push(lug);
    }
  }
  for (const side of [-1, 1] as const) {
    const valve = new THREE.CylinderGeometry(0.015, 0.019, 0.068, 8);
    valve.translate(side * 0.42, 0.56, 0);
    hubParts.push(valve);
  }
  const hubGeo = mergeGeometries(hubParts, false);
  for (const g of hubParts) g.dispose();
  hubGeo.computeBoundingSphere();

  const rotorGeo = new THREE.CylinderGeometry(0.49, 0.49, 0.14, 40);
  rotorGeo.rotateZ(Math.PI / 2);
  if (rotorGeo.index && rotorGeo.attributes.uv && rotorGeo.attributes.normal) {
    try {
      rotorGeo.computeTangents();
    } catch {
      // ignore if tangent computation is unsupported
    }
  }
  rotorGeo.computeBoundingSphere();

  return { tireGeo, rimGeo, spokesGeo, hubGeo, rotorGeo };
}

function getFallbackSharedResources(rimFinish: 'silver' | 'black' | 'gold', assets?: SharedCarAssets) {
  if (!fallbackWheelGeoCache) {
    fallbackWheelGeoCache = buildSculptedFallbackWheelGeos();
  }

  let mats = assets ? fallbackSharedMatsByAssets.get(assets) : defaultFallbackSharedMats;
  if (!mats) {
    const fbGlass = new THREE.MeshPhysicalMaterial({
      color: 0x162638,
      metalness: 0.05,
      roughness: 0.014,
      clearcoat: 0.82,
      clearcoatRoughness: 0.03,
      ior: 1.52,
      reflectivity: 0.76,
      specularIntensity: 0.78,
      transparent: true,
      opacity: 0.42,
      envMapIntensity: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    applyAutomotiveGlassShader(fbGlass, {
      baseAlpha: 0.36,
      edgeAlpha: 0.90,
      fresnelTint: 0x99bddf,
      sheenBoost: 0.22,
      cacheTag: 'fb-win',
    });
    mats = {
      tireMat: new THREE.MeshPhysicalMaterial({
        map: assets?.tireTex ?? null,
        normalMap: assets?.tireNormal ?? assets?.tireGrainNormal ?? null,
        normalScale: new THREE.Vector2(2.15, 2.15),
        roughnessMap: assets?.tireRoughness ?? null,
        color: 0xffffff,
        roughness: assets?.tireRoughness ? 1.0 : 0.90,
        metalness: 0.0,
        sheen: 0.14,
        sheenRoughness: 0.78,
        sheenColor: new THREE.Color(0x2f3642),
        envMapIntensity: 0.18,
        side: THREE.DoubleSide,
      }),
      rimSilver: new THREE.MeshPhysicalMaterial({
        color: 0xd4dce6,
        metalness: 0.88,
        roughness: 0.16,
        clearcoat: 0.45,
        clearcoatRoughness: 0.045,
        anisotropy: 0.55,
        envMapIntensity: 0.74,
        side: THREE.DoubleSide,
      }),
      rimBlack: new THREE.MeshPhysicalMaterial({
        color: 0x161a21,
        metalness: 0.84,
        roughness: 0.24,
        clearcoat: 0.45,
        clearcoatRoughness: 0.05,
        anisotropy: 0.45,
        envMapIntensity: 0.60,
        side: THREE.DoubleSide,
      }),
      rimGold: new THREE.MeshPhysicalMaterial({
        color: 0xc89d47,
        metalness: 0.88,
        roughness: 0.18,
        clearcoat: 0.45,
        clearcoatRoughness: 0.045,
        anisotropy: 0.55,
        envMapIntensity: 0.72,
        side: THREE.DoubleSide,
      }),
      glassMat: fbGlass,
      darkTrimMat: new THREE.MeshStandardMaterial({
        color: 0x14171d,
        roughness: 0.70,
        metalness: 0.10,
        envMapIntensity: 0.24,
        side: THREE.DoubleSide,
      }),
      matteBlackMat: new THREE.MeshStandardMaterial({
        color: 0x101318,
        roughness: 0.86,
        metalness: 0.04,
        envMapIntensity: 0.18,
        side: THREE.DoubleSide,
      }),
      chromeMat: new THREE.MeshPhysicalMaterial({
        color: 0xdce3ec,
        metalness: 0.92,
        roughness: 0.08,
        clearcoat: 0.40,
        clearcoatRoughness: 0.04,
        envMapIntensity: 0.88,
        side: THREE.DoubleSide,
      }),
      headMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xf4f9ff,
        emissiveIntensity: 0.75,
        roughness: 0.12,
        side: THREE.DoubleSide,
      }),
      amberMat: new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xff8c00,
        emissiveIntensity: 0.75,
        roughness: 0.20,
        side: THREE.DoubleSide,
      }),
      cyanLedMat: new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        emissive: 0x0369a1,
        emissiveIntensity: 0.22,
        roughness: 0.28,
        metalness: 0.35,
        envMapIntensity: 0.58,
        side: THREE.DoubleSide,
      }),
      tailBaseMat: new THREE.MeshStandardMaterial({
        color: 0x450606,
        emissive: 0xc81212,
        emissiveIntensity: 0.42,
        roughness: 0.18,
        side: THREE.DoubleSide,
      }),
    };
    if (assets) {
      fallbackSharedMatsByAssets.set(assets, mats);
    } else {
      defaultFallbackSharedMats = mats;
    }
  }
  const rimMat =
    rimFinish === 'black' ? mats.rimBlack : rimFinish === 'gold' ? mats.rimGold : mats.rimSilver;
  return { geos: fallbackWheelGeoCache, mats, rimMat };
}

function buildJeepGladiatorHull(
  hullGroup: THREE.Group,
  spec: CarSpec,
  paintMat: THREE.MeshPhysicalMaterial,
  tailMat: THREE.MeshStandardMaterial,
  mats: FallbackSharedMatsBundle,
  _geos: {
    tireGeo: THREE.BufferGeometry;
    rimGeo: THREE.BufferGeometry;
    spokesGeo: THREE.BufferGeometry;
    hubGeo: THREE.BufferGeometry;
    rotorGeo: THREE.BufferGeometry;
  },
  _rimMat: THREE.Material,
  lightweight: boolean,
  assets: SharedCarAssets | undefined,
  trackG: <T extends THREE.BufferGeometry>(g: T) => T,
  trackM: <T extends THREE.Material>(m: T) => T
) {
  // Authentic 2020 Jeep Gladiator JT Rubicon dimensions (-Z = Front, +Z = Rear, +Y = Up, ground = 0)
  const cabW = 1.64; // Crew cab body width
  const hoodW = 1.44; // Narrow iconic JT engine bay/hood so outboard flares pop
  const bedW = 1.66; // Matching pickup bed width
  const bs = 0.028;
  const bt = 0.032;
  const archCY = 0.43;

  // Upgraded textured materials for realistic close-up PBR separation
  const hardtopBump = getJeepHardtopBumpTexture();
  const compositeMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x16191f,
      bumpMap: hardtopBump,
      bumpScale: 0.012,
      roughness: 0.78,
      metalness: 0.08,
      side: THREE.DoubleSide,
    })
  );
  const flareMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x14171d,
      bumpMap: hardtopBump,
      bumpScale: 0.01,
      roughness: 0.82,
      metalness: 0.06,
      side: THREE.DoubleSide,
    })
  );
  const steelBumperMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x1b1f27,
      roughness: 0.48,
      metalness: 0.62,
      envMapIntensity: 0.56,
      side: THREE.DoubleSide,
    })
  );
  const rubiconRedMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      metalness: 0.45,
      roughness: 0.24,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    })
  );
  const grilleMeshMat = trackM(
    new THREE.MeshStandardMaterial({
      map: getJeepGrilleMeshTexture() ?? assets?.grilleTex ?? null,
      color: 0x262c36,
      roughness: 0.62,
      metalness: 0.52,
      side: THREE.DoubleSide,
    })
  );
  const seamMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0x07090c,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const drlWhiteMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xeef6ff,
      emissiveIntensity: 2.0,
      roughness: 0.1,
    })
  );
  const jeepGlassMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0x142436,
      metalness: 0.05,
      roughness: 0.014,
      clearcoat: 0.82,
      clearcoatRoughness: 0.03,
      ior: 1.52,
      reflectivity: 0.76,
      specularIntensity: 0.78,
      transparent: true,
      opacity: 0.44,
      envMapIntensity: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  applyAutomotiveGlassShader(jeepGlassMat, {
    baseAlpha: 0.36,
    edgeAlpha: 0.90,
    fresnelTint: 0x99bddf,
    sheenBoost: 0.22,
    cacheTag: 'jeep-win',
  });

  // Rich balanced metallic clearcoat for JT Rubicon
  paintMat.metalness = 0.24;
  paintMat.roughness = lightweight ? 0.28 : 0.22;
  if ('clearcoat' in paintMat) {
    paintMat.clearcoat = lightweight ? 0.22 : 0.82;
    paintMat.clearcoatRoughness = 0.055;
    paintMat.ior = 1.50;
    paintMat.reflectivity = 0.65;
  }
  paintMat.envMapIntensity = lightweight ? 0.40 : 0.54;
  paintMat.userData.__basePaintRough = paintMat.roughness;
  paintMat.userData.__basePaintCoat = paintMat.clearcoat;
  paintMat.userData.__basePaintCoatRough = paintMat.clearcoatRoughness;
  paintMat.userData.__basePaintEnv = paintMat.envMapIntensity;

  // =========================================================================
  // 1. UNDERBODY CHASSIS: Boxed Ladder Frame, Dana 44 Axles, Red Diff Covers,
  //    Coil Springs, Red Fox Shocks, Steering Tie-Rod & Under-Bed Spare Tire
  // =========================================================================
  for (const s of [-1, 1] as const) {
    const rail = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.11, 0.14, 4.76)), mats.matteBlackMat);
    rail.position.set(s * 0.42, 0.42, 0.02);
    hullGroup.add(rail);
  }
  const crossRear = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.96, 0.11, 0.12)), mats.matteBlackMat);
  crossRear.position.set(0, 0.43, 2.36);
  const skidFrontUnder = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.92, 0.06, 0.62)), mats.darkTrimMat);
  skidFrontUnder.position.set(0, 0.37, -1.78);
  hullGroup.add(crossRear, skidFrontUnder);

  for (const axleZ of [spec.wheelBaseFront, spec.wheelBaseRear]) {
    const axleTube = new THREE.Mesh(
      trackG(new THREE.CylinderGeometry(0.056, 0.056, 1.68, 12)),
      mats.matteBlackMat
    );
    axleTube.rotation.z = Math.PI / 2;
    axleTube.position.set(0, spec.wheelRadius, axleZ);
    const diffX = axleZ < 0 ? -0.22 : 0.02;
    const diffHousing = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.135, 14, 12)), mats.darkTrimMat);
    diffHousing.position.set(diffX, spec.wheelRadius, axleZ);
    const diffCover = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.118, 12, 10)), rubiconRedMat);
    diffCover.scale.set(0.95, 0.95, 0.45);
    diffCover.position.set(diffX, spec.wheelRadius, axleZ + (axleZ < 0 ? -0.095 : 0.095));
    hullGroup.add(axleTube, diffHousing, diffCover);

    if (axleZ < 0) {
      // Steering tie-rod bar visible behind front bumper
      const tieRod = new THREE.Mesh(
        trackG(new THREE.CylinderGeometry(0.022, 0.022, 1.44, 8)),
        steelBumperMat
      );
      tieRod.rotation.z = Math.PI / 2;
      tieRod.position.set(0, spec.wheelRadius + 0.06, axleZ - 0.16);
      hullGroup.add(tieRod);
    }

    // Visible coil springs + red-body shock absorbers inside each wheel well
    if (!lightweight) {
      for (const s of [-1, 1] as const) {
        const spring = new THREE.Mesh(
          trackG(new THREE.CylinderGeometry(0.068, 0.068, 0.34, 10)),
          mats.matteBlackMat
        );
        spring.position.set(s * 0.56, 0.62, axleZ);
        const shockBody = new THREE.Mesh(
          trackG(new THREE.CylinderGeometry(0.032, 0.032, 0.28, 10)),
          mats.rimSilver
        );
        shockBody.position.set(s * 0.65, 0.63, axleZ + 0.12);
        const shockBand = new THREE.Mesh(
          trackG(new THREE.CylinderGeometry(0.036, 0.036, 0.09, 10)),
          rubiconRedMat
        );
        shockBand.position.set(s * 0.65, 0.56, axleZ + 0.12);
        hullGroup.add(spring, shockBody, shockBand);
      }
    }
  }

  // Full-size spare tire tucked horizontally underneath the rear bed frame (authentic JT layout)
  const underSpare = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.37, 0.37, 0.24, 18)), mats.tireMat);
  underSpare.position.set(0, 0.36, 2.08);
  hullGroup.add(underSpare);

  // Dark inner wheel-well liners behind all 4 wheels so you never see daylight through the body
  const linerGeo = trackG(new THREE.CylinderGeometry(0.52, 0.52, 0.32, 18, 1, true, 0, Math.PI));
  linerGeo.rotateZ(Math.PI / 2);
  for (const axleZ of [spec.wheelBaseFront, spec.wheelBaseRear]) {
    for (const s of [-1, 1] as const) {
      const liner = new THREE.Mesh(linerGeo, mats.matteBlackMat);
      liner.position.set(s * 0.74, archCY + 0.03, axleZ);
      hullGroup.add(liner);
    }
  }

  // =========================================================================
  // 2. LOWER ENGINE BAY & 4-DOOR CREW CAB TUB (Narrow front cowl + crisp beltline)
  // =========================================================================
  // Narrowed Jeep engine bay core recessed behind grilleBack (z = -2.36) so all 7 slots reveal dark honeycomb mesh
  const engineBay = new THREE.Mesh(trackG(new THREE.BoxGeometry(hoodW - 0.06, 0.62, 1.36)), paintMat);
  engineBay.position.set(0, 0.80, -1.65);
  engineBay.castShadow = !lightweight;
  engineBay.receiveShadow = true;
  hullGroup.add(engineBay);

  // Inner fender aprons filling neatly behind front grille & flare edges (recessed behind honeycomb mesh)
  const apronShape = new THREE.Shape();
  apronShape.moveTo(-2.33, 0.52);
  apronShape.lineTo(-0.94, 0.45);
  apronShape.lineTo(-0.94, 1.09);
  apronShape.lineTo(-2.33, 1.06);
  apronShape.closePath();
  const apron = new THREE.Mesh(
    trackG(extrudeSideProfile(apronShape, hoodW - 0.02, bt, bs * 0.7, 2, 8)),
    paintMat
  );
  apron.castShadow = !lightweight;
  apron.receiveShadow = true;
  hullGroup.add(apron);

  // Crisp boxy 4-door crew cab lower tub (z = -0.98 to +0.72, clearly separated from cargo bed!)
  const cabTubShape = new THREE.Shape();
  cabTubShape.moveTo(-0.98, 0.45);
  cabTubShape.lineTo(0.72, 0.45);
  cabTubShape.lineTo(0.72, 1.16);
  cabTubShape.lineTo(-0.98, 1.16);
  cabTubShape.closePath();
  const cabTub = new THREE.Mesh(
    trackG(extrudeSideProfile(cabTubShape, cabW, bt, bs, 3, 8)),
    paintMat
  );
  cabTub.castShadow = !lightweight;
  cabTub.receiveShadow = true;
  hullGroup.add(cabTub);

  // Subtle horizontal beltline shoulder crease along doors
  for (const s of [-1, 1] as const) {
    const crease = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.025, 0.055, 1.66)), paintMat);
    crease.position.set(s * (cabW * 0.502), 1.09, -0.13);
    hullGroup.add(crease);
  }

  // Dark cab-to-bed structural floor bridge tucked deep inside the 6cm gap
  const gapShadowCore = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.65, 0.34, 0.14)), mats.matteBlackMat);
  gapShadowCore.position.set(0, 0.62, 0.75);
  hullGroup.add(gapShadowCore);

  // Heavy-duty steel rock-slider side rails under crew cab doors
  for (const s of [-1, 1] as const) {
    const sliderMain = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.11, 0.075, 1.98)), compositeMat);
    sliderMain.position.set(s * 0.87, 0.42, -0.06);
    const sliderTube = new THREE.Mesh(
      trackG(new THREE.CylinderGeometry(0.028, 0.028, 1.92, 10)),
      steelBumperMat
    );
    sliderTube.rotation.x = Math.PI / 2;
    sliderTube.position.set(s * 0.94, 0.42, -0.06);
    hullGroup.add(sliderMain, sliderTube);
  }

  // =========================================================================
  // 3. OPEN PICKUP CARGO BED (Clean JT gap at z = 0.72..0.78, bedsides, raised wheel humps,
  //    ribbed Line-X bedliner, rail caps, tie-down cleats & stamped JEEP tailgate)
  // =========================================================================
  const archR = 0.505;
  const bedSideShape = new THREE.Shape();
  bedSideShape.moveTo(0.78, 0.47);
  bedSideShape.lineTo(spec.wheelBaseRear - archR, archCY + 0.02);
  bedSideShape.lineTo(spec.wheelBaseRear - 0.34, 0.93);
  bedSideShape.lineTo(spec.wheelBaseRear + 0.34, 0.93);
  bedSideShape.lineTo(spec.wheelBaseRear + archR, archCY + 0.02);
  bedSideShape.lineTo(2.46, 0.53);
  bedSideShape.lineTo(2.49, 0.68);
  bedSideShape.lineTo(2.48, 1.15);
  bedSideShape.lineTo(0.78, 1.16);
  bedSideShape.closePath();

  const bedSideGeo = trackG(extrudeSideProfile(bedSideShape, 0.21, 0.022, 0.022, 2, 12));
  for (const s of [-1, 1] as const) {
    const bedSide = new THREE.Mesh(bedSideGeo, paintMat);
    bedSide.position.x = s * (bedW * 0.5 - 0.105);
    bedSide.castShadow = !lightweight;
    bedSide.receiveShadow = true;
    // Matte-black composite bedrail cap along top edge of each bedside
    const railCap = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.22, 0.036, 1.72)), compositeMat);
    railCap.position.set(s * (bedW * 0.5 - 0.105), 1.175, 1.63);
    // Side crease matching cab doors
    const bCrease = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.024, 0.055, 1.66)), paintMat);
    bCrease.position.set(s * (bedW * 0.502), 1.09, 1.63);
    hullGroup.add(bedSide, railCap, bCrease);
  }

  // Left-rear circular fuel filler door on driver bedside
  const fuelDoor = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 18)), seamMat);
  fuelDoor.rotation.z = Math.PI / 2;
  fuelDoor.position.set(-bedW * 0.502, 0.96, 1.24);
  const fuelCap = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.068, 0.068, 0.024, 18)), paintMat);
  fuelCap.rotation.z = Math.PI / 2;
  fuelCap.position.set(-bedW * 0.504, 0.96, 1.24);
  hullGroup.add(fuelDoor, fuelCap);

  // Gritty textured Line-X spray-in bedliner floor, front bulkhead & inner rear wheel-well humps
  const bedMat = trackM(
    new THREE.MeshStandardMaterial({
      map: getJeepBedlinerTexture(),
      bumpMap: getJeepBedlinerBumpTexture(),
      bumpScale: 0.018,
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.06,
    })
  );
  const bedFloor = new THREE.Mesh(trackG(new THREE.BoxGeometry(bedW - 0.36, 0.06, 1.68)), bedMat);
  bedFloor.position.set(0, 0.72, 1.63);
  bedFloor.receiveShadow = true;
  const bedBulkhead = new THREE.Mesh(trackG(new THREE.BoxGeometry(bedW - 0.34, 0.45, 0.07)), bedMat);
  bedBulkhead.position.set(0, 0.94, 0.81);
  hullGroup.add(bedFloor, bedBulkhead);

  for (const s of [-1, 1] as const) {
    // Inner rear wheel-well humps inside the open cargo bed
    const hump = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.20, 0.24, 0.72)), bedMat);
    hump.position.set(s * (bedW * 0.5 - 0.35), 0.84, spec.wheelBaseRear);
    hullGroup.add(hump);
    // Steel tie-down cleats
    if (!lightweight) {
      for (const cz of [1.02, 2.26]) {
        const cleat = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.035, 0.035, 0.07)), steelBumperMat);
        cleat.position.set(s * (bedW * 0.5 - 0.22), 0.82, cz);
        hullGroup.add(cleat);
      }
    }
  }

  // Sculpted tailgate (body-colored outer, black inner bedliner, black top cap, latch, camera & JEEP badge)
  const tailgate = new THREE.Mesh(trackG(new THREE.BoxGeometry(bedW - 0.34, 0.60, 0.09)), paintMat);
  tailgate.position.set(0, 0.86, 2.46);
  tailgate.castShadow = !lightweight;
  tailgate.receiveShadow = true;
  const tailgateInner = new THREE.Mesh(trackG(new THREE.BoxGeometry(bedW - 0.36, 0.46, 0.03)), bedMat);
  tailgateInner.position.set(0, 0.92, 2.41);
  const tailgateCap = new THREE.Mesh(trackG(new THREE.BoxGeometry(bedW - 0.32, 0.038, 0.11)), compositeMat);
  tailgateCap.position.set(0, 1.175, 2.46);
  const tailgateHandle = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.18, 0.06, 0.04)), compositeMat);
  tailgateHandle.position.set(0, 1.07, 2.51);
  const backupCam = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 10)), mats.chromeMat);
  backupCam.rotation.x = Math.PI / 2;
  backupCam.position.set(0, 1.06, 2.53);
  hullGroup.add(tailgate, tailgateInner, tailgateCap, tailgateHandle, backupCam);

  // Crisp JEEP tailgate decal & subtle 4x4 badge
  const tailgateTex = getJeepTailgateTextTexture();
  if (tailgateTex) {
    const tgMat = trackM(
      new THREE.MeshStandardMaterial({
        map: tailgateTex,
        transparent: true,
        roughness: 0.25,
        metalness: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    const tgDecal = new THREE.Mesh(trackG(new THREE.PlaneGeometry(0.76, 0.19)), tgMat);
    tgDecal.position.set(0, 0.82, 2.512);
    hullGroup.add(tgDecal);
  }
  const badge4x4 = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.12, 0.038, 0.018)), rubiconRedMat);
  badge4x4.position.set(0.46, 0.66, 2.51);
  hullGroup.add(badge4x4);

  // =========================================================================
  // 4. SIGNATURE HIGH-CLEARANCE TRAPEZOIDAL MATTE-BLACK FENDER FLARES
  //    + INTEGRATED FRONT LED DRL / AMBER TURN SIGNALS
  // =========================================================================
  const buildTrapFlare = (topSpan: number, dropH: number, width: number) => {
    const s = new THREE.Shape();
    s.moveTo(-topSpan - 0.14, -dropH);
    s.lineTo(-topSpan * 0.66, 0);
    s.lineTo(topSpan * 0.66, 0);
    s.lineTo(topSpan + 0.14, -dropH);
    s.lineTo(topSpan + 0.04, -dropH);
    s.lineTo(topSpan * 0.56, -0.095);
    s.lineTo(-topSpan * 0.56, -0.095);
    s.lineTo(-topSpan - 0.04, -dropH);
    s.closePath();
    return trackG(extrudeSideProfile(s, width, 0.022, 0.018, 2, 6));
  };

  const frontFlareGeo = buildTrapFlare(0.49, 0.42, 0.38);
  const rearFlareGeo = buildTrapFlare(0.47, 0.38, 0.32);
  for (const s of [-1, 1] as const) {
    const fFlare = new THREE.Mesh(frontFlareGeo, flareMat);
    fFlare.position.set(s * 0.92, 0.96, spec.wheelBaseFront);
    fFlare.castShadow = !lightweight;
    fFlare.receiveShadow = true;

    const rFlare = new THREE.Mesh(rearFlareGeo, flareMat);
    rFlare.position.set(s * 0.955, 0.95, spec.wheelBaseRear);
    rFlare.castShadow = !lightweight;
    rFlare.receiveShadow = true;

    // Iconic JT front fender flare flush LED DRL (white) + amber outer turn signal bar
    const fDrlHousing = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.28, 0.068, 0.055)), mats.matteBlackMat);
    fDrlHousing.position.set(s * 0.88, 0.915, spec.wheelBaseFront - 0.36);
    const fDrlWhite = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.17, 0.038, 0.028)), drlWhiteMat);
    fDrlWhite.position.set(s * 0.83, 0.915, spec.wheelBaseFront - 0.388);
    const fDrlAmber = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.085, 0.038, 0.028)), mats.amberMat);
    fDrlAmber.position.set(s * 0.965, 0.915, spec.wheelBaseFront - 0.388);
    hullGroup.add(fFlare, rFlare, fDrlHousing, fDrlWhite, fDrlAmber);
  }

  // =========================================================================
  // 5. CLAMSHELL RUBICON POWER-DOME HOOD, DUAL VENTS, LATCHES, RUBICON DECALS,
  //    TRAIL RATED & JEEP FENDER BADGES, TRAIL ANTENNA
  // =========================================================================
  const hoodShape = new THREE.Shape();
  hoodShape.moveTo(-2.41, 1.07);
  hoodShape.lineTo(-0.98, 1.15);
  hoodShape.lineTo(-0.98, 1.24);
  hoodShape.lineTo(-2.30, 1.18);
  hoodShape.quadraticCurveTo(-2.42, 1.16, -2.43, 1.07);
  hoodShape.closePath();
  const hood = new THREE.Mesh(
    trackG(extrudeSideProfile(hoodShape, hoodW + 0.06, 0.032, 0.024, 3, 12)),
    paintMat
  );
  hood.castShadow = !lightweight;
  hood.receiveShadow = true;
  hullGroup.add(hood);

  // Raised center Rubicon power dome
  const domeShape = new THREE.Shape();
  domeShape.moveTo(-2.22, 1.19);
  domeShape.lineTo(-1.14, 1.24);
  domeShape.lineTo(-1.26, 1.31);
  domeShape.lineTo(-2.12, 1.26);
  domeShape.closePath();
  const powerDome = new THREE.Mesh(
    trackG(extrudeSideProfile(domeShape, 0.78, 0.028, 0.018, 2, 8)),
    paintMat
  );
  powerDome.castShadow = !lightweight;
  hullGroup.add(powerDome);

  // Dual recessed matte-black hood heat-extractor vents, hood latches, cowl vent & bump stops
  for (const s of [-1, 1] as const) {
    const ventBezel = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.19, 0.03, 0.34)), compositeMat);
    ventBezel.position.set(s * 0.25, 1.29, -1.64);
    ventBezel.rotation.x = -0.045;
    const ventMesh = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.15, 0.034, 0.28)), grilleMeshMat);
    ventMesh.position.set(s * 0.25, 1.294, -1.64);
    ventMesh.rotation.x = -0.045;

    // Iconic external hood hold-down latches clamping hood edge to fender
    const hoodLatch = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.055, 0.11, 0.09)), compositeMat);
    hoodLatch.position.set(s * (hoodW * 0.52), 1.07, -2.14);

    // Rubber windshield fold-down bump stops
    const bumpStop = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.045, 0.026, 0.11)), compositeMat);
    bumpStop.position.set(s * 0.36, 1.245, -1.94);

    hullGroup.add(ventBezel, ventMesh, hoodLatch, bumpStop);
  }

  // Dark cowl vent grille between hood rear edge and windshield bottom
  const cowlVent = new THREE.Mesh(trackG(new THREE.BoxGeometry(1.16, 0.025, 0.13)), grilleMeshMat);
  cowlVent.position.set(0, 1.205, -1.04);
  hullGroup.add(cowlVent);

  // Passenger front fender whip trail antenna
  const antBase = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.02, 0.025, 0.05, 8)), compositeMat);
  antBase.position.set(0.75, 1.15, -1.09);
  const antRod = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.005, 0.008, 0.72, 6)), steelBumperMat);
  antRod.position.set(0.75, 1.50, -1.09);
  hullGroup.add(antBase, antRod);

  // Ultra-sharp italic RUBICON decals on both sides of the power dome hood
  const rubiconTex = getJeepRubiconHoodTexture();
  if (rubiconTex) {
    const decalMat = trackM(
      new THREE.MeshStandardMaterial({
        map: rubiconTex,
        transparent: true,
        roughness: 0.36,
        metalness: 0.18,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    const decalGeo = trackG(new THREE.PlaneGeometry(0.78, 0.15));
    for (const s of [-1, 1] as const) {
      const decal = new THREE.Mesh(decalGeo, decalMat);
      decal.rotation.y = s * (Math.PI / 2);
      decal.position.set(s * 0.402, 1.26, -1.68);
      // Slight tilt outward so it hugs the power-dome flank smoothly
      decal.rotation.z = s * -0.04;
      hullGroup.add(decal);
    }
  }

  // Trail Rated 4x4 circular red badge + Jeep Gladiator side emblem behind front flares
  const trailTex = getJeepTrailBadgeTexture();
  const sideEmblemTex = getJeepSideEmblemTexture();
  for (const s of [-1, 1] as const) {
    if (trailTex) {
      const tbMat = trackM(
        new THREE.MeshStandardMaterial({ map: trailTex, transparent: true, roughness: 0.28, metalness: 0.55 })
      );
      const tb = new THREE.Mesh(trackG(new THREE.PlaneGeometry(0.115, 0.115)), tbMat);
      tb.rotation.y = s * (Math.PI / 2);
      tb.position.set(s * (cabW * 0.506), 0.99, -0.84);
      hullGroup.add(tb);
    }
    if (sideEmblemTex) {
      const seMat = trackM(
        new THREE.MeshStandardMaterial({ map: sideEmblemTex, transparent: true, roughness: 0.32, metalness: 0.52 })
      );
      const se = new THREE.Mesh(trackG(new THREE.PlaneGeometry(0.28, 0.088)), seMat);
      se.rotation.y = s * (Math.PI / 2);
      se.position.set(s * (cabW * 0.506), 0.87, -0.84);
      hullGroup.add(se);
    }
  }

  // =========================================================================
  // 6. REAL 7-SLOT RECESSED GRILLE (EXTRUDED WITH 7 ACTUAL STADIUM OPENINGS!)
  //    + HONEYCOMB RADIATOR CORE + BIG ROUND LED HALO PROJECTOR HEADLIGHTS
  // =========================================================================
  const grilleFaceW = 1.44;
  const grilleFaceH = 0.46;
  const grilleShape = new THREE.Shape();
  const gw = grilleFaceW * 0.5;
  const gh = grilleFaceH * 0.5;
  const cr = 0.055;
  grilleShape.moveTo(-gw + cr, -gh);
  grilleShape.lineTo(gw - cr, -gh);
  grilleShape.quadraticCurveTo(gw, -gh, gw, -gh + cr);
  grilleShape.lineTo(gw, gh - cr);
  grilleShape.quadraticCurveTo(gw, gh, gw - cr, gh);
  grilleShape.lineTo(-gw + cr, gh);
  grilleShape.quadraticCurveTo(-gw, gh, -gw, gh - cr);
  grilleShape.lineTo(-gw, -gh + cr);
  grilleShape.quadraticCurveTo(-gw, -gh, -gw + cr, -gh);

  // Carve 7 REAL vertical stadium holes straight through the Jeep faceplate!
  for (let i = -3; i <= 3; i++) {
    const sx = i * 0.118;
    const sw = 0.036; // half-width
    const sh = 0.145; // half-height
    const hole = new THREE.Path();
    hole.moveTo(sx - sw, -sh + sw);
    hole.lineTo(sx - sw, sh - sw);
    hole.absarc(sx, sh - sw, sw, Math.PI, 0, true);
    hole.lineTo(sx + sw, -sh + sw);
    hole.absarc(sx, -sh + sw, sw, 0, Math.PI, true);
    grilleShape.holes.push(hole);
  }

  // Carve 2 circular headlight recesses on outer edges of the grille
  for (const s of [-1, 1] as const) {
    const hHole = new THREE.Path();
    hHole.absarc(s * 0.535, 0.025, 0.128, 0, Math.PI * 2, true);
    grilleShape.holes.push(hHole);
  }

  const grilleFaceGeo = trackG(
    new THREE.ExtrudeGeometry(grilleShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.014,
      bevelSegments: 2,
      curveSegments: 16,
    })
  );
  grilleFaceGeo.translate(0, 0, -0.03);
  const grilleFace = new THREE.Mesh(grilleFaceGeo, paintMat);
  grilleFace.position.set(0, 0.87, -2.42);
  grilleFace.rotation.x = 0.07; // Authentic subtle JT backward lean at top edge!
  hullGroup.add(grilleFace);

  // Deep dark recessed honeycomb radiator backing behind the 7 physical cutouts
  const grilleBack = new THREE.Mesh(
    trackG(new THREE.BoxGeometry(grilleFaceW - 0.06, grilleFaceH - 0.05, 0.04)),
    grilleMeshMat
  );
  grilleBack.position.set(0, 0.87, -2.365);
  grilleBack.rotation.x = 0.07;
  hullGroup.add(grilleBack);

  // Dual slim recessed shadow surround backing behind headlights (keeps all 7 center slots open to mesh!)
  const slotShadeGeo = trackG(new THREE.BoxGeometry(0.012, 0.27, 0.026));
  for (let i = -3; i <= 3; i++) {
    for (const edge of [-1, 1] as const) {
      const slotWall = new THREE.Mesh(slotShadeGeo, mats.matteBlackMat);
      slotWall.position.set(i * 0.118 + edge * 0.036, 0.87, -2.392);
      slotWall.rotation.x = 0.07;
      hullGroup.add(slotWall);
    }
  }

  // Dual iconic round LED Halo Projector Headlights nestled inside the outer grille pockets
  const clearLens = assets?.sharedMats.clearLensMat ?? jeepGlassMat;
  for (const s of [-1, 1] as const) {
    const hx = s * 0.535;
    const hy = 0.895;
    const hz = -2.405;
    const hGroup = new THREE.Group();
    hGroup.position.set(hx, hy, hz);
    hGroup.rotation.x = 0.07;

    const bezelRing = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.128, 0.016, 10, 26)), mats.matteBlackMat);
    bezelRing.position.z = -0.025;
    const bucket = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.125, 0.105, 0.09, 22)), mats.darkTrimMat);
    bucket.rotation.x = Math.PI / 2;
    bucket.position.z = 0.01;
    const reflector = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.105, 0.068, 0.05, 20)), mats.chromeMat);
    reflector.rotation.x = Math.PI / 2;
    reflector.position.z = -0.006;
    // Glowing white halo DRL ring
    const haloRing = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.106, 0.013, 10, 26)), drlWhiteMat);
    haloRing.position.z = -0.032;
    // Horizontal DRL center bar + dual projector pods
    const midBar = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.18, 0.016, 0.02)), mats.darkTrimMat);
    midBar.position.z = -0.02;
    const projTop = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.044, 14, 10)), drlWhiteMat);
    projTop.position.set(0, 0.028, -0.026);
    const projBot = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.032, 12, 8)), mats.headMat);
    projBot.position.set(0, -0.038, -0.026);
    const outerDome = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.122, 0.122, 0.018, 22)), clearLens);
    outerDome.rotation.x = Math.PI / 2;
    outerDome.position.z = -0.044;

    hGroup.add(bezelRing, bucket, reflector, haloRing, midBar, projTop, projBot, outerDome);
    hullGroup.add(hGroup);
  }

  // =========================================================================
  // 7. HEAVY BEVELED STEEL RUBICON FRONT BUMPER, WINCH, RED TOW HOOKS,
  //    TUBULAR BULL BAR, ANGLED SKID PLATE & STEEL REAR BUMPER
  // =========================================================================
  const frontBumper = new THREE.Mesh(trackG(new THREE.BoxGeometry(1.76, 0.20, 0.26)), steelBumperMat);
  frontBumper.position.set(0, 0.50, -2.56);
  frontBumper.castShadow = !lightweight;
  frontBumper.receiveShadow = true;
  hullGroup.add(frontBumper);

  // Angled beveled bumper end-caps for aggressive approach angle
  for (const s of [-1, 1] as const) {
    const endCap = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.24, 0.17, 0.20)), steelBumperMat);
    endCap.position.set(s * 0.90, 0.515, -2.50);
    endCap.rotation.y = s * -0.28;
    hullGroup.add(endCap);
  }

  // Brushed aluminum/steel angled skid plate (POSITIVE rotation.x slopes front edge UP cleanly!)
  const skidPlate = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.96, 0.045, 0.44)), mats.rimSilver);
  skidPlate.position.set(0, 0.35, -2.40);
  skidPlate.rotation.x = 0.44;
  hullGroup.add(skidPlate);

  // Recessed Warn-style winch, cable drum, silver hawse fairlead & red pull strap
  const winchBox = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.46, 0.14, 0.16)), compositeMat);
  winchBox.position.set(0, 0.65, -2.54);
  const winchDrum = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.052, 0.052, 0.28, 12)), mats.rimSilver);
  winchDrum.rotation.z = Math.PI / 2;
  winchDrum.position.set(0, 0.65, -2.58);
  const fairlead = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.26, 0.068, 0.03)), mats.chromeMat);
  fairlead.position.set(0, 0.52, -2.69);
  hullGroup.add(winchBox, winchDrum, fairlead);

  // Iconic low-profile tubular Rubicon bull bar hoop
  const bullCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.46, 0.59, -2.61),
    new THREE.Vector3(-0.34, 0.87, -2.67),
    new THREE.Vector3(0.34, 0.87, -2.67),
    new THREE.Vector3(0.46, 0.59, -2.61),
  ]);
  const bullBar = new THREE.Mesh(
    trackG(new THREE.TubeGeometry(bullCurve, 22, 0.028, 10, false)),
    steelBumperMat
  );
  hullGroup.add(bullBar);

  // Signature anodized RED Rubicon recovery tow hooks (top-mounted + D-ring shackles) + fog lights
  for (const s of [-1, 1] as const) {
    const towHook = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.044, 0.017, 10, 14, Math.PI * 1.4)), rubiconRedMat);
    towHook.rotation.y = Math.PI / 2;
    towHook.rotation.x = 0.6;
    towHook.position.set(s * 0.36, 0.615, -2.60);

    const shackle = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.042, 0.016, 8, 12)), rubiconRedMat);
    shackle.rotation.y = Math.PI / 2;
    shackle.position.set(s * 0.36, 0.45, -2.71);

    const fogBezel = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.056, 0.056, 0.045, 16)), mats.matteBlackMat);
    fogBezel.rotation.x = Math.PI / 2;
    fogBezel.position.set(s * 0.60, 0.50, -2.685);
    const fogLens = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.042, 0.042, 0.052, 16)), drlWhiteMat);
    fogLens.rotation.x = Math.PI / 2;
    fogLens.position.set(s * 0.60, 0.50, -2.695);
    hullGroup.add(towHook, shackle, fogBezel, fogLens);
  }

  // Heavy steel rear bumper, hitch receiver, red rear tow hooks & passenger-side chrome exhaust
  const rearBumper = new THREE.Mesh(trackG(new THREE.BoxGeometry(1.78, 0.21, 0.22)), steelBumperMat);
  rearBumper.position.set(0, 0.47, 2.55);
  rearBumper.castShadow = !lightweight;
  rearBumper.receiveShadow = true;
  const hitchBox = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.11, 0.11, 0.14)), mats.matteBlackMat);
  hitchBox.position.set(0, 0.36, 2.60);
  const exhaustTip = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.044, 0.048, 0.22, 14)), mats.chromeMat);
  exhaustTip.rotation.x = Math.PI / 2;
  exhaustTip.rotation.y = 0.25;
  exhaustTip.position.set(0.62, 0.36, 2.54);
  hullGroup.add(rearBumper, hitchBox, exhaustTip);

  for (const s of [-1, 1] as const) {
    const rHook = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.04, 0.015, 8, 12)), rubiconRedMat);
    rHook.rotation.y = Math.PI / 2;
    rHook.position.set(s * 0.42, 0.43, 2.67);
    hullGroup.add(rHook);
  }

  // Egyptian front & rear license plates
  if (assets?.plateTex) {
    const plateMat = trackM(
      new THREE.MeshStandardMaterial({ map: assets.plateTex, color: 0xffffff, roughness: 0.32, metalness: 0.14 })
    );
    const plateGeo = trackG(new THREE.PlaneGeometry(0.42, 0.125));
    const frontPlate = new THREE.Mesh(plateGeo, plateMat);
    frontPlate.rotation.y = Math.PI;
    frontPlate.position.set(0, 0.445, -2.696);
    const rearPlate = new THREE.Mesh(plateGeo, plateMat);
    rearPlate.position.set(0, 0.475, 2.665);
    hullGroup.add(frontPlate, rearPlate);
  }

  // =========================================================================
  // 8. DETAILED CREW CAB INTERIOR (Dashboard, Uconnect, Grab Handle, Steering Wheel,
  //    Center Console, 4 Bolstered Leather Seats & Interior Rearview Mirror)
  // =========================================================================
  const seatMat = trackM(
    new THREE.MeshStandardMaterial({
      map: assets?.leatherDarkTex ?? null,
      normalMap: assets?.leatherNormal ?? null,
      color: 0x262930,
      roughness: 0.64,
      metalness: 0.08,
    })
  );
  const dash = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.86, 0.25, 0.34)), compositeMat);
  dash.position.set(0, 1.18, -0.78);
  const dashTrimRed = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.84, 0.032, 0.02)), rubiconRedMat);
  dashTrimRed.position.set(0, 1.24, -0.605);
  const dashScreen = new THREE.Mesh(
    trackG(new THREE.BoxGeometry(0.24, 0.15, 0.04)),
    trackM(new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.85 }))
  );
  dashScreen.position.set(0, 1.26, -0.62);
  const steerWheel = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.16, 0.022, 8, 18)), compositeMat);
  steerWheel.position.set(-0.37, 1.27, -0.58);
  steerWheel.rotation.x = 0.35; // Tilted naturally toward driver!
  const consoleBox = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.26, 0.28, 0.88)), compositeMat);
  consoleBox.position.set(0, 0.96, -0.18);
  const rearview = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.16, 0.045, 0.04)), mats.matteBlackMat);
  rearview.position.set(0, 1.66, -0.64);
  hullGroup.add(dash, dashTrimRed, dashScreen, steerWheel, consoleBox, rearview);

  for (const rowZ of [-0.26, 0.38]) {
    for (const sx of [-0.39, 0.39]) {
      const cushion = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.42, 0.12, 0.42)), seatMat);
      cushion.position.set(sx, 0.97, rowZ);
      const backrest = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.40, 0.48, 0.11)), seatMat);
      backrest.position.set(sx, 1.24, rowZ + 0.18);
      backrest.rotation.x = 0.18; // Recline BACKWARD toward +Z!
      const headrest = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.21, 0.16, 0.085)), seatMat);
      headrest.position.set(sx, 1.52, rowZ + 0.22);
      hullGroup.add(cushion, backrest, headrest);
    }
  }

  // =========================================================================
  // 9. HOLLOW 4-DOOR GREENHOUSE (CORRECTLY RAKED WINDSHIELD, FREEDOM TOP
  //    HARDTOP WITH RIBS & DRIP RAILS, 8 EXPOSED HINGES, 4 HANDLES & MIRRORS)
  // =========================================================================
  // Rear painted cab wall
  const rearCabWall = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.94, 0.62, 0.08)), paintMat);
  rearCabWall.position.set(0, 1.46, 0.68);
  hullGroup.add(rearCabWall);

  // Upright classic Jeep windshield rake (+0.36 rad leans top BACKWARD toward +Z!)
  const wsRake = 0.36;
  const wsBottomZ = -0.96;
  const wsCenterY = 1.47;
  const wsCenterZ = wsBottomZ + Math.sin(wsRake) * 0.33; // ≈ -0.84

  // Painted windshield header bar & lower cowl surround
  const wsHeader = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.95, 0.075, 0.095)), paintMat);
  wsHeader.position.set(0, 1.76, -0.73);
  hullGroup.add(wsHeader);

  for (const s of [-1, 1] as const) {
    const xP = s * (cabW * 0.468);
    // Properly backward-raked painted A-pillar
    const aPillar = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.088, 0.68, 0.095)), paintMat);
    aPillar.position.set(xP, wsCenterY, wsCenterZ);
    aPillar.rotation.x = wsRake;
    aPillar.castShadow = !lightweight;

    // Upright matte-black B-pillar separating front & rear doors
    const bPillar = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.085, 0.63, 0.115)), compositeMat);
    bPillar.position.set(xP, 1.47, -0.06);

    // Wide black hardtop C-pillar framing rear cab corner
    const cPillar = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.10, 0.63, 0.18)), compositeMat);
    cPillar.position.set(xP, 1.47, 0.64);

    // Upper window frame top rail
    const topDoorBar = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.07, 0.055, 1.42)), compositeMat);
    topDoorBar.position.set(xP, 1.75, -0.04);

    // Crisp vertical door panel seams (front, B-line, rear)
    for (const sz of [-0.90, -0.07, 0.64]) {
      const seam = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.012, 0.66, 0.014)), seamMat);
      seam.position.set(s * (cabW * 0.502), 0.82, sz);
      hullGroup.add(seam);
    }

    // 8 exposed Jeep exterior barrel door hinges (2 per door × 4 doors) + 4 molded pull handles
    for (const dz of [-0.50, 0.28]) {
      const handle = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.048, 0.048, 0.15)), compositeMat);
      handle.position.set(s * (cabW * 0.515), 1.07, dz + 0.18);
      const hingeTop = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.018, 0.018, 0.075, 8)), compositeMat);
      hingeTop.rotation.x = Math.PI / 2;
      hingeTop.position.set(s * (cabW * 0.512), 1.05, dz - 0.34);
      const hingeBot = hingeTop.clone();
      hingeBot.position.y = 0.72;
      hullGroup.add(handle, hingeTop, hingeBot);
    }

    // Rugged Jeep side mirror on solid horizontal stalk + reflective mirror glass
    const mirrorArm = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.18, 0.042, 0.058)), compositeMat);
    mirrorArm.position.set(s * (cabW * 0.555), 1.24, -0.78);
    const mirrorHousing = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.115, 0.155, 0.12)), compositeMat);
    mirrorHousing.position.set(s * (cabW * 0.645), 1.25, -0.76);
    const mirrorGlass = new THREE.Mesh(trackG(new THREE.PlaneGeometry(0.092, 0.13)), mats.chromeMat);
    mirrorGlass.position.set(s * (cabW * 0.645), 1.25, -0.698);
    hullGroup.add(aPillar, bPillar, cPillar, topDoorBar, mirrorArm, mirrorHousing, mirrorGlass);
  }

  // Sculpted modular 3-piece matte-black textured Freedom Top hardtop roof + ribs + drip rails
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-0.76, 1.74);
  roofShape.lineTo(0.72, 1.74);
  roofShape.lineTo(0.71, 1.84);
  roofShape.lineTo(-0.70, 1.84);
  roofShape.closePath();
  const hardtopRoof = new THREE.Mesh(
    trackG(extrudeSideProfile(roofShape, cabW * 0.99, 0.032, 0.022, 3, 8)),
    compositeMat
  );
  hardtopRoof.castShadow = !lightweight;
  hardtopRoof.receiveShadow = true;
  hullGroup.add(hardtopRoof);

  // Molded Freedom Top longitudinal ribs & modular panel seam groove
  for (const rx of [-0.52, -0.26, 0, 0.26, 0.52]) {
    const rib = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.06, 0.022, 1.24)), flareMat);
    rib.position.set(rx, 1.862, 0.02);
    hullGroup.add(rib);
  }
  const panelSeam = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.96, 0.026, 0.018)), seamMat);
  panelSeam.position.set(0, 1.855, -0.18);
  hullGroup.add(panelSeam);

  // Flush smoked automotive glass panes (backward-raked windshield, front/rear side windows, rear slider)
  const windshield = new THREE.Mesh(trackG(new THREE.PlaneGeometry(cabW * 0.85, 0.63)), jeepGlassMat);
  windshield.position.set(0, wsCenterY, wsCenterZ - 0.015);
  windshield.rotation.x = wsRake;
  const rearGlass = new THREE.Mesh(trackG(new THREE.PlaneGeometry(cabW * 0.78, 0.44)), jeepGlassMat);
  rearGlass.position.set(0, 1.49, 0.726);
  // Rear sliding center pane frame lines
  for (const sx of [-0.18, 0.18]) {
    const sliderBar = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.02, 0.44, 0.02)), compositeMat);
    sliderBar.position.set(sx, 1.49, 0.728);
    hullGroup.add(sliderBar);
  }
  hullGroup.add(windshield, rearGlass);

  for (const s of [-1, 1] as const) {
    const frontWin = new THREE.Mesh(trackG(new THREE.PlaneGeometry(0.68, 0.50)), jeepGlassMat);
    frontWin.rotation.y = s * (Math.PI / 2);
    frontWin.position.set(s * (cabW * 0.482), 1.47, -0.44);
    const rearWin = new THREE.Mesh(trackG(new THREE.PlaneGeometry(0.58, 0.50)), jeepGlassMat);
    rearWin.rotation.y = s * (Math.PI / 2);
    rearWin.position.set(s * (cabW * 0.482), 1.47, 0.28);
    // Twin resting windshield wipers cleanly hugging lower windshield edge
    const wiper = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.36, 0.022, 0.022)), compositeMat);
    wiper.position.set(s * 0.28, 1.24, -0.955);
    wiper.rotation.z = -0.05;
    hullGroup.add(frontWin, rearWin, wiper);
  }

  // =========================================================================
  // 10. SLEEK LOW-PROFILE BED SPORT BAR + 4 ROUND OFF-ROAD LED LIGHT PODS
  //     + SIGNATURE PROTRUDING SQUARE HOURGLASS LED TAILLIGHTS
  // =========================================================================
  for (const s of [-1, 1] as const) {
    const rx = s * (bedW * 0.415);
    const mainHoop = new THREE.CatmullRomCurve3([
      new THREE.Vector3(rx, 1.18, 0.90),
      new THREE.Vector3(rx, 1.76, 0.90),
      new THREE.Vector3(0, 1.79, 0.90),
    ]);
    const brace = new THREE.CatmullRomCurve3([
      new THREE.Vector3(rx, 1.70, 0.92),
      new THREE.Vector3(rx, 1.44, 1.32),
      new THREE.Vector3(rx, 1.18, 1.72),
    ]);
    hullGroup.add(
      new THREE.Mesh(trackG(new THREE.TubeGeometry(mainHoop, 16, 0.036, 10, false)), steelBumperMat),
      new THREE.Mesh(trackG(new THREE.TubeGeometry(brace, 14, 0.03, 10, false)), steelBumperMat)
    );
  }

  for (let i = -1.5; i <= 1.5; i += 1) {
    const podBody = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.068, 0.058, 0.085, 16)), compositeMat);
    podBody.rotation.x = Math.PI / 2;
    podBody.position.set(i * 0.25, 1.87, 0.89);
    const podRim = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.066, 0.066, 0.022, 16)), mats.chromeMat);
    podRim.rotation.x = Math.PI / 2;
    podRim.position.set(i * 0.25, 1.87, 0.845);
    const podLed = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.054, 0.054, 0.018, 16)), drlWhiteMat);
    podLed.rotation.x = Math.PI / 2;
    podLed.position.set(i * 0.25, 1.87, 0.836);
    hullGroup.add(podBody, podRim, podLed);
  }

  // Signature 2020 Gladiator JT protruding square hourglass LED taillights (wired to brake tailMat!)
  for (const s of [-1, 1] as const) {
    const tx = s * (bedW * 0.455);
    const tlHousing = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.19, 0.24, 0.14)), compositeMat);
    tlHousing.position.set(tx, 0.88, 2.49);
    const tlOuterGlow = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.145, 0.195, 0.045)), tailMat);
    tlOuterGlow.position.set(tx, 0.88, 2.545);
    // Dark horizontal hourglass waist inside each square JT taillight
    const tlWaist = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.11, 0.052, 0.052)), compositeMat);
    tlWaist.position.set(tx, 0.88, 2.548);
    // Crisp white reverse LED bar centered inside
    const tlRev = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.082, 0.032, 0.056)), drlWhiteMat);
    tlRev.position.set(tx, 0.88, 2.55);
    // Side wraparound red reflector marker
    const tlSide = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.03, 0.17, 0.09)), tailMat);
    tlSide.position.set(tx + s * 0.088, 0.88, 2.48);
    hullGroup.add(tlHousing, tlOuterGlow, tlWaist, tlRev, tlSide);
  }
}

function buildBrisbaneMetroBusHull(
  hullGroup: THREE.Group,
  spec: CarSpec,
  paintMat: THREE.MeshPhysicalMaterial,
  tailMat: THREE.MeshStandardMaterial,
  mats: FallbackSharedMatsBundle,
  lightweight: boolean,
  assets: SharedCarAssets | undefined,
  trackG: <T extends THREE.BufferGeometry>(g: T) => T,
  trackM: <T extends THREE.Material>(m: T) => T
) {
  const w = spec.width; // ~2.02m
  const bs = 0.032;
  const bt = 0.04;
  const archCY = 0.36;
  const archR = 0.42;

  // Apply architectural Brisbane Metro silver-blue wave livery to painted lower body panels
  const roofPaintMat = trackM(paintMat.clone());
  roofPaintMat.color.setHex(0xf2f6fa);
  roofPaintMat.needsUpdate = true;

  const liveryTex = getMetroLiveryTexture();
  if (liveryTex) {
    paintMat.color.setHex(0xffffff);
    paintMat.map = liveryTex;
  }
  paintMat.needsUpdate = true;

  const normalizeWaistUvs = (geo: THREE.BufferGeometry) => {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    if (!pos || !uv) return;
    for (let i = 0; i < pos.count; i++) {
      const wz = pos.getZ(i);
      const wy = pos.getY(i);
      const u = THREE.MathUtils.clamp((wz + 7.25) / 14.3, 0, 1);
      const v = THREE.MathUtils.clamp((wy - 0.32) / 0.84, 0, 1);
      uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
  };

  // Matte lower sill & obsidian gloss glass-mask material (eliminating flat toy cyan boxes)
  const obsidianMaskMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: 0x0a0f18,
      metalness: 0.18,
      roughness: 0.20,
      clearcoat: 0.72,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.64,
      side: THREE.DoubleSide,
    })
  );

  // 1. Front Module Lower Body Waist (z = -7.24 to +1.42) covering BOTH Front (-4.4) & Center (+0.9) Axles
  const frontWaistShape = new THREE.Shape();
  frontWaistShape.moveTo(-7.05, 0.34);
  frontWaistShape.lineTo(spec.wheelBaseFront - archR, archCY);
  frontWaistShape.absarc(spec.wheelBaseFront, archCY, archR + bs, Math.PI, 0, true);
  frontWaistShape.lineTo(0.9 - archR, archCY);
  frontWaistShape.absarc(0.9, archCY, archR + bs, Math.PI, 0, true);
  frontWaistShape.lineTo(1.40, 0.34);
  frontWaistShape.lineTo(1.40, 1.14);
  frontWaistShape.lineTo(-7.14, 1.10);
  frontWaistShape.quadraticCurveTo(-7.26, 0.72, -7.05, 0.34);
  frontWaistShape.closePath();

  const frontWaistGeo = trackG(extrudeSideProfile(frontWaistShape, w * 0.98, bt, bs, 3, 20));
  normalizeWaistUvs(frontWaistGeo);
  const frontWaist = new THREE.Mesh(frontWaistGeo, paintMat);
  frontWaist.castShadow = !lightweight;
  frontWaist.receiveShadow = true;
  hullGroup.add(frontWaist);

  // 2. Rear Trailer Lower Body Waist (z = +2.38 to +7.04) covering Rear Axle (+5.8)
  const rearWaistShape = new THREE.Shape();
  rearWaistShape.moveTo(2.40, 0.34);
  rearWaistShape.lineTo(spec.wheelBaseRear - archR, archCY);
  rearWaistShape.absarc(spec.wheelBaseRear, archCY, archR + bs, Math.PI, 0, true);
  rearWaistShape.lineTo(6.92, 0.38);
  rearWaistShape.quadraticCurveTo(7.06, 0.44, 7.04, 1.14);
  rearWaistShape.lineTo(2.40, 1.14);
  rearWaistShape.closePath();

  const rearWaistGeo = trackG(extrudeSideProfile(rearWaistShape, w * 0.98, bt, bs, 3, 20));
  normalizeWaistUvs(rearWaistGeo);
  const rearWaist = new THREE.Mesh(rearWaistGeo, paintMat);
  rearWaist.castShadow = !lightweight;
  rearWaist.receiveShadow = true;
  hullGroup.add(rearWaist);

  // Inner dark wheel-house drums for all 6 wheels
  const linerGeo = trackG(new THREE.CylinderGeometry(0.41, 0.41, 0.40, 18, 1, true, 0, Math.PI));
  linerGeo.rotateZ(Math.PI / 2);
  for (const axleZ of [spec.wheelBaseFront, 0.9, spec.wheelBaseRear]) {
    for (const s of [-1, 1] as const) {
      const liner = new THREE.Mesh(linerGeo, mats.matteBlackMat);
      liner.position.set(s * (w * 0.38), archCY, axleZ);
      hullGroup.add(liner);
    }
  }

  // Dark composite lower skirt molding & sculpted front/rear bumpers
  const skirtFront = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.99, 0.14, 2.05)), mats.darkTrimMat);
  skirtFront.position.set(0, 0.38, -5.90);
  const skirtMid = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.99, 0.14, 4.35)), mats.darkTrimMat);
  skirtMid.position.set(0, 0.38, -1.75);
  const skirtRear = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.99, 0.14, 2.48)), mats.darkTrimMat);
  skirtRear.position.set(0, 0.38, 4.10);
  hullGroup.add(skirtFront, skirtMid, skirtRear);

  // 3. Sculpted Curved Roof Caps + Aerodynamic Front/Rear Crown + Structural Window Pillars
  const frontRoofShape = new THREE.Shape();
  frontRoofShape.moveTo(-6.70, 2.08);
  frontRoofShape.lineTo(1.40, 2.08);
  frontRoofShape.lineTo(1.40, 2.24);
  frontRoofShape.lineTo(-6.45, 2.24);
  frontRoofShape.quadraticCurveTo(-6.72, 2.21, -6.78, 2.08);
  frontRoofShape.closePath();
  const frontRoof = new THREE.Mesh(
    trackG(extrudeSideProfile(frontRoofShape, w * 0.98, 0.04, 0.025, 3, 12)),
    roofPaintMat
  );
  frontRoof.castShadow = !lightweight;

  const rearRoofShape = new THREE.Shape();
  rearRoofShape.moveTo(2.40, 2.08);
  rearRoofShape.lineTo(7.00, 2.08);
  rearRoofShape.quadraticCurveTo(7.02, 2.22, 6.84, 2.24);
  rearRoofShape.lineTo(2.40, 2.24);
  rearRoofShape.closePath();
  const rearRoof = new THREE.Mesh(
    trackG(extrudeSideProfile(rearRoofShape, w * 0.98, 0.04, 0.025, 3, 12)),
    roofPaintMat
  );
  rearRoof.castShadow = !lightweight;
  hullGroup.add(frontRoof, rearRoof);

  // Obsidian gloss structural pillars + swept front A-pillars & rear D-pillars (leaving open bay for glass & interior!)
  for (const s of [-1, 1] as const) {
    const px = s * (w * 0.475);
    const aPillar = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.08, 1.06, 0.14)), obsidianMaskMat);
    aPillar.position.set(px, 1.60, -6.92);
    aPillar.rotation.x = -0.34;
    const dPillar = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.11, 1.0, 0.22)), obsidianMaskMat);
    dPillar.position.set(px, 1.60, 6.94);
    hullGroup.add(aPillar, dPillar);

    for (const mz of [-6.05, -4.45, -2.55, -0.65, 1.32, 2.48, 3.62, 5.28]) {
      const mullion = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.06, 0.96, 0.11)), obsidianMaskMat);
      mullion.position.set(px, 1.61, mz);
      hullGroup.add(mullion);
    }
  }

  // 4. Visible Illuminated Passenger Deck & Driver Cockpit Inside the Smoked Glass
  const transitFloor = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.88, 0.06, 8.2)), mats.matteBlackMat);
  transitFloor.position.set(0, 0.44, -2.85);
  const transitFloorR = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.88, 0.06, 4.3)), mats.matteBlackMat);
  transitFloorR.position.set(0, 0.44, 4.70);
  hullGroup.add(transitFloor, transitFloorR);

  const ceilingStripMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff3d6,
      emissiveIntensity: 0.75,
      roughness: 0.3,
    })
  );
  const stripF = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.24, 0.03, 7.6)), ceilingStripMat);
  stripF.position.set(0, 2.04, -2.6);
  const stripR = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.24, 0.03, 4.0)), ceilingStripMat);
  stripR.position.set(0, 2.04, 4.7);
  hullGroup.add(stripF, stripR);

  // Passenger seat rows (merged into single geometry for crisp interior silhouettes with 1 draw call)
  const seatMat = trackM(
    new THREE.MeshStandardMaterial({ color: 0x0f3b6e, roughness: 0.65, metalness: 0.08 })
  );
  const poleMat = trackM(
    new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.28, metalness: 0.45 })
  );
  const seatParts: THREE.BufferGeometry[] = [];
  const poleParts: THREE.BufferGeometry[] = [];
  for (const sz of [-4.6, -3.7, -2.8, -0.8, 0.1, 2.9, 3.8, 5.4, 6.2]) {
    for (const sx of [-0.62, 0.62]) {
      const base = new THREE.BoxGeometry(0.42, 0.12, 0.42);
      base.translate(sx, 0.84, sz);
      const back = new THREE.BoxGeometry(0.40, 0.48, 0.10);
      back.translate(sx, 1.12, sz + 0.16);
      seatParts.push(base, back);
    }
  }
  for (const pz of [-5.2, -3.3, -1.3, 0.4, 3.2, 5.1]) {
    const pL = new THREE.CylinderGeometry(0.022, 0.022, 1.56, 6);
    pL.translate(-0.42, 1.24, pz);
    const pR = new THREE.CylinderGeometry(0.022, 0.022, 1.56, 6);
    pR.translate(0.42, 1.24, pz);
    poleParts.push(pL, pR);
  }
  if (seatParts.length > 0) {
    hullGroup.add(new THREE.Mesh(trackG(mergeGeometries(seatParts, false)), seatMat));
    for (const g of seatParts) g.dispose();
  }
  if (poleParts.length > 0) {
    hullGroup.add(new THREE.Mesh(trackG(mergeGeometries(poleParts, false)), poleMat));
    for (const g of poleParts) g.dispose();
  }

  // Driver cockpit dash + steering wheel visible through panoramic front windscreen
  const driverDash = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.78, 0.34, 0.56)), mats.matteBlackMat);
  driverDash.position.set(0, 1.02, -6.74);
  const driverSteer = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.20, 0.024, 8, 18)), mats.matteBlackMat);
  driverSteer.position.set(-0.42, 1.22, -6.48);
  driverSteer.rotation.x = -0.75;
  hullGroup.add(driverDash, driverSteer);

  // 5. Flush Panoramic Smoked Clearcoated Glass Windows & Swept Windscreen
  const sideGlassF = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.99, 0.96, 8.15)), mats.glassMat);
  sideGlassF.position.set(0, 1.61, -2.75);
  const sideGlassR = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.99, 0.96, 4.48)), mats.glassMat);
  sideGlassR.position.set(0, 1.61, 4.68);
  const windshield = new THREE.Mesh(trackG(new THREE.PlaneGeometry(w * 0.90, 1.06)), mats.glassMat);
  windshield.position.set(0, 1.61, -6.95);
  windshield.rotation.x = -0.34;
  hullGroup.add(sideGlassF, sideGlassR, windshield);

  // Twin long bus windshield wipers + curved transit mirrors on tubular stalks
  for (const s of [-1, 1] as const) {
    const wiper = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.68, 0.028, 0.028)), mats.matteBlackMat);
    wiper.position.set(s * 0.38, 1.18, -7.13);
    wiper.rotation.z = s * 0.08;

    const mirrorCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * (w * 0.48), 1.82, -6.78),
      new THREE.Vector3(s * (w * 0.60), 1.80, -7.08),
      new THREE.Vector3(s * (w * 0.59), 1.56, -7.16),
    ]);
    const arm = new THREE.Mesh(trackG(new THREE.TubeGeometry(mirrorCurve, 12, 0.022, 8, false)), mats.darkTrimMat);
    const mirrorHead = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.11, 0.34, 0.14)), obsidianMaskMat);
    mirrorHead.position.set(s * (w * 0.59), 1.50, -7.17);
    hullGroup.add(wiper, arm, mirrorHead);
  }

  // 6. 3 Double-Leaf Metro Sliding Doors (Refined obsidian bezels & brushed cyan accent stripe)
  for (const dz of [-5.35, -1.60, 4.45]) {
    const doorMask = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 1.01, 1.66, 1.12)), obsidianMaskMat);
    doorMask.position.set(0, 1.21, dz);
    const doorGlass = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 1.025, 1.48, 0.96)), mats.glassMat);
    doorGlass.position.set(0, 1.22, dz);
    const centerSeal = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 1.03, 1.52, 0.045)), mats.matteBlackMat);
    centerSeal.position.set(0, 1.22, dz);
    const doorHeaderAccent = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 1.02, 0.045, 1.08)), mats.cyanLedMat);
    doorHeaderAccent.position.set(0, 2.02, dz);
    hullGroup.add(doorMask, doorGlass, centerSeal, doorHeaderAccent);
  }

  // 7. Rounded Pleated Rubber Articulated Accordion Bellows (z = +1.44 to +2.36)
  const ribShape = new THREE.Shape();
  const rw = w * 0.45;
  const ry0 = 0.42;
  const ry1 = 2.18;
  ribShape.moveTo(-rw, ry0);
  ribShape.lineTo(-rw, ry1 - 0.18);
  ribShape.quadraticCurveTo(-rw, ry1, -rw + 0.18, ry1);
  ribShape.lineTo(rw - 0.18, ry1);
  ribShape.quadraticCurveTo(rw, ry1, rw, ry1 - 0.18);
  ribShape.lineTo(rw, ry0);
  ribShape.closePath();

  const ribHole = new THREE.Path();
  const irw = rw - 0.12;
  ribHole.moveTo(-irw, ry0 + 0.08);
  ribHole.lineTo(-irw, ry1 - 0.22);
  ribHole.quadraticCurveTo(-irw, ry1 - 0.1, -irw + 0.14, ry1 - 0.1);
  ribHole.lineTo(irw - 0.14, ry1 - 0.1);
  ribHole.quadraticCurveTo(irw, ry1 - 0.1, irw, ry1 - 0.22);
  ribHole.lineTo(irw, ry0 + 0.08);
  ribHole.closePath();
  ribShape.holes.push(ribHole);

  const ribGeo = trackG(
    new THREE.ExtrudeGeometry(ribShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 2,
      curveSegments: 10,
    })
  );
  ribGeo.translate(0, 0, -0.045);

  const innerBellowsTube = new THREE.Mesh(
    trackG(new THREE.BoxGeometry(w * 0.84, 1.72, 0.94)),
    mats.matteBlackMat
  );
  innerBellowsTube.position.set(0, 1.28, 1.90);
  hullGroup.add(innerBellowsTube);

  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(ribGeo, mats.matteBlackMat);
    rib.position.set(0, 0, 1.48 + i * 0.165);
    hullGroup.add(rib);
  }

  // 8. LED Destination Header, Sculpted Projector Headlights, Plates, Roof Fairings & Rear Grille/Tails
  const signTex = getMetroDestinationTexture();
  const signMat = trackM(mats.headMat.clone());
  signMat.map = signTex;
  signMat.emissiveMap = signTex;
  signMat.emissiveIntensity = 1.25;
  const destSign = new THREE.Mesh(trackG(new THREE.PlaneGeometry(w * 0.76, 0.22)), signMat);
  destSign.rotation.y = Math.PI;
  destSign.position.set(0, 2.05, -6.78);
  hullGroup.add(destSign);

  const clearLens = assets?.sharedMats.clearLensMat ?? mats.glassMat;
  for (const s of [-1, 1] as const) {
    const pod = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.42, 0.14, 0.08)), obsidianMaskMat);
    pod.position.set(s * (w * 0.33), 0.68, -7.20);
    const drl = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.36, 0.025, 0.09)), mats.headMat);
    drl.position.set(s * (w * 0.33), 0.725, -7.21);
    const lensL = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 12)), mats.headMat);
    lensL.rotation.x = Math.PI / 2;
    lensL.position.set(s * (w * 0.33) - 0.06, 0.66, -7.22);
    const lensR = lensL.clone();
    lensR.position.x = s * (w * 0.33) + 0.06;
    const cover = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.41, 0.13, 0.025)), clearLens);
    cover.position.set(s * (w * 0.33), 0.68, -7.24);
    hullGroup.add(pod, drl, lensL, lensR, cover);
  }

  // Aerodynamic sloped rooftop HVAC / high-capacity battery fairings + charging collector rails
  const podFShape = new THREE.Shape();
  podFShape.moveTo(-6.20, 2.24);
  podFShape.lineTo(-0.35, 2.24);
  podFShape.lineTo(-0.55, 2.48);
  podFShape.lineTo(-5.80, 2.48);
  podFShape.closePath();
  const podRShape = new THREE.Shape();
  podRShape.moveTo(2.75, 2.24);
  podRShape.lineTo(6.55, 2.24);
  podRShape.lineTo(6.30, 2.48);
  podRShape.lineTo(3.05, 2.48);
  podRShape.closePath();

  const roofPodF = new THREE.Mesh(
    trackG(extrudeSideProfile(podFShape, w * 0.78, 0.05, 0.03, 2, 8)),
    roofPaintMat
  );
  const roofPodR = new THREE.Mesh(
    trackG(extrudeSideProfile(podRShape, w * 0.78, 0.05, 0.03, 2, 8)),
    roofPaintMat
  );
  const roofGrillMat = trackM(
    new THREE.MeshStandardMaterial({
      map: assets?.grilleTex ?? null,
      color: 0x1d232e,
      roughness: 0.55,
      metalness: 0.45,
    })
  );
  const roofIntakeF = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.54, 0.04, 2.4)), roofGrillMat);
  roofIntakeF.position.set(0, 2.51, -2.5);
  const roofIntakeR = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.54, 0.04, 1.9)), roofGrillMat);
  roofIntakeR.position.set(0, 2.51, 4.65);
  hullGroup.add(roofPodF, roofPodR, roofIntakeF, roofIntakeR);

  for (const s of [-1, 1] as const) {
    const rail = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.05, 0.06, 1.4)), mats.chromeMat);
    rail.position.set(s * 0.28, 2.53, -5.0);
    hullGroup.add(rail);
  }

  // Rear engine cowl louvers + smoked LED Metro taillight clusters + plates
  const rearGrille = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.62, 0.42, 0.04)), roofGrillMat);
  rearGrille.position.set(0, 0.76, 7.06);
  const rearBrakeTop = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.56, 0.05, 0.05)), tailMat);
  rearBrakeTop.position.set(0, 2.16, 7.02);
  hullGroup.add(rearGrille, rearBrakeTop);

  for (const s of [-1, 1] as const) {
    const tlMask = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.16, 0.62, 0.06)), obsidianMaskMat);
    tlMask.position.set(s * (w * 0.43), 0.88, 7.04);
    const tlLed = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.09, 0.52, 0.04)), tailMat);
    tlLed.position.set(s * (w * 0.43), 0.88, 7.07);
    const tlTurn = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.09, 0.11, 0.045)), mats.amberMat);
    tlTurn.position.set(s * (w * 0.43), 0.68, 7.075);
    hullGroup.add(tlMask, tlLed, tlTurn);
  }

  if (assets?.plateTex) {
    const plateMat = trackM(
      new THREE.MeshStandardMaterial({ map: assets.plateTex, color: 0xffffff, roughness: 0.34, metalness: 0.14 })
    );
    const plateGeo = trackG(new THREE.PlaneGeometry(0.46, 0.14));
    const frontPlate = new THREE.Mesh(plateGeo, plateMat);
    frontPlate.rotation.y = Math.PI;
    frontPlate.position.set(0, 0.48, -7.23);
    const rearPlate = new THREE.Mesh(plateGeo, plateMat);
    rearPlate.position.set(0, 0.46, 7.08);
    hullGroup.add(frontPlate, rearPlate);
  }
}

/**
 * Crisp procedural 3D vehicle builder used immediately for catalog entries without external GLBs
 * (Jeep Gladiator 4x4 pickup, Brisbane articulated Metro bus), as an instant visual proxy while GLBs stream,
 * or as a safety fallback if a GLB fails.
 */
function buildProceduralFallbackCar(
  spec: CarSpec,
  bodyTiltGroup: THREE.Group,
  root: THREE.Group,
  wheels: WheelAssembly[],
  paintColor: THREE.Color,
  lightweight: boolean,
  assets: SharedCarAssets | undefined,
  rimFinish: 'silver' | 'black' | 'gold',
  paintMaterials: THREE.MeshStandardMaterial[],
  tailMaterials: THREE.MeshStandardMaterial[],
  disposableGeos: THREE.BufferGeometry[],
  disposableMats: THREE.Material[],
  proxyTargetGroup?: THREE.Group
) {
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };
  const { geos, mats, rimMat } = getFallbackSharedResources(rimFinish, assets);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: paintColor.clone(),
    metalness: 0.22,
    roughness: 0.22,
    clearcoat: 0.80,
    clearcoatRoughness: 0.06,
    ior: 1.50,
    reflectivity: 0.65,
    specularIntensity: 0.72,
    envMapIntensity: 0.54,
    side: THREE.DoubleSide,
  });
  if (!lightweight) {
    applyMetallicPaintFlopShader(paintMat, { flopStrength: 0.12, flakeStrength: 0.02, cacheTag: 'fb-paint' });
  }
  paintMat.userData.__basePaintRough = 0.22;
  paintMat.userData.__basePaintCoat = 0.80;
  paintMat.userData.__basePaintCoatRough = 0.06;
  paintMat.userData.__basePaintEnv = 0.54;
  disposableMats.push(paintMat);
  paintMaterials.push(paintMat);

  const tailMat = mats.tailBaseMat.clone();
  disposableMats.push(tailMat);
  tailMaterials.push(tailMat);

  const xs = spec.bodyProfile.map((p) => p[0]);
  const ys = spec.bodyProfile.map((p) => p[1]);
  const minZ = Math.min(...xs);
  const maxZ = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const bodyLen = Math.max(2.4, maxZ - minZ);
  const bodyH = Math.max(0.45, maxY - minY);
  const bodyW = spec.width * 0.96;

  const isPickup = spec.bedouinStyle === 'pickup' || spec.id.includes('jeep');
  const isBus = spec.id === 'brisbane_metro_bus_25' || (spec.wheelCount ?? 4) >= 6;
  const isThreeWheeler = spec.wheelCount === 3 || spec.id.includes('tuktuk');

  const hullGroup = new THREE.Group();

  if (isBus) {
    buildBrisbaneMetroBusHull(
      hullGroup,
      spec,
      paintMat,
      tailMat,
      mats,
      lightweight,
      assets,
      trackG,
      trackM
    );
    if (!proxyTargetGroup) {
      while (wheels.length < 6) {
        const side: -1 | 1 = wheels.length % 2 === 0 ? -1 : 1;
        const extra = createExtraWheelAssembly(
          root,
          false,
          side,
          spec.wheelRadius,
          assets,
          disposableGeos,
          disposableMats
        );
        extra.zLocal = 0.9;
        extra.xLocal = side * (bodyW * 0.45);
        extra.steerPivot.position.set(extra.xLocal, spec.wheelRadius, extra.zLocal);
        wheels.push(extra);
      }
    }
  } else if (isPickup) {
    buildJeepGladiatorHull(
      hullGroup,
      spec,
      paintMat,
      tailMat,
      mats,
      geos,
      rimMat,
      lightweight,
      assets,
      trackG,
      trackM
    );
  } else {
    // Sculpted lower body hull & greenhouse (including 3-wheeler tuk-tuk silhouette)
    const lowerGeo = trackG(new THREE.BoxGeometry(bodyW, bodyH * 0.78, bodyLen));
    const lowerMesh = new THREE.Mesh(lowerGeo, paintMat);
    lowerMesh.position.set(0, minY + bodyH * 0.39, (minZ + maxZ) * 0.5);
    lowerMesh.castShadow = !lightweight;
    lowerMesh.receiveShadow = true;
    hullGroup.add(lowerMesh);

    const bumperF = new THREE.Mesh(
      trackG(new THREE.BoxGeometry(bodyW * 1.02, bodyH * 0.28, 0.22)),
      mats.darkTrimMat
    );
    bumperF.position.set(0, minY + bodyH * 0.2, minZ + 0.05);
    const bumperR = new THREE.Mesh(
      trackG(new THREE.BoxGeometry(bodyW * 1.02, bodyH * 0.28, 0.22)),
      mats.darkTrimMat
    );
    bumperR.position.set(0, minY + bodyH * 0.2, maxZ - 0.05);
    hullGroup.add(bumperF, bumperR);

    const cZs = spec.cabinProfile.map((p) => p[0]);
    const cYs = spec.cabinProfile.map((p) => p[1]);
    const cMinZ = Math.min(...cZs);
    const cMaxZ = Math.max(...cZs);
    const cMinY = Math.min(...cYs);
    const cMaxY = Math.max(...cYs);
    const cLen = Math.max(1.2, cMaxZ - cMinZ);
    const cH = Math.max(0.38, cMaxY - cMinY);
    const cW = spec.cabinWidth * 0.96;

    const cabFrame = new THREE.Mesh(trackG(new THREE.BoxGeometry(cW, cH, cLen)), paintMat);
    cabFrame.position.set(0, cMinY + cH * 0.5, (cMinZ + cMaxZ) * 0.5);
    cabFrame.castShadow = !lightweight;
    hullGroup.add(cabFrame);

    const glassInset = new THREE.Mesh(
      trackG(new THREE.BoxGeometry(cW + 0.03, cH * 0.72, cLen * 0.88)),
      mats.glassMat
    );
    glassInset.position.set(0, cMinY + cH * 0.48, (cMinZ + cMaxZ) * 0.5);
    hullGroup.add(glassInset);

    for (const s of [-1, 1] as const) {
      const hl = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.28, 0.14, 0.08)), mats.headMat);
      hl.position.set(s * (bodyW * 0.34), minY + bodyH * 0.55, minZ - 0.01);
      const tl = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.32, 0.14, 0.08)), tailMat);
      tl.position.set(s * (bodyW * 0.34), minY + bodyH * 0.58, maxZ + 0.01);
      hullGroup.add(hl, tl);
    }
  }

  const wheelTargetParent = proxyTargetGroup ?? bodyTiltGroup;
  wheelTargetParent.add(hullGroup);

  const wRadius = spec.wheelRadius;
  const wWidth = isPickup
    ? 0.34
    : THREE.MathUtils.clamp(bodyW * 0.16, isThreeWheeler ? 0.16 : 0.24, 0.36);
  const wheelTrackX = isPickup ? 0.935 : isBus ? bodyW * 0.405 : bodyW * 0.42;
  const jeepWheelGeos = isPickup ? buildJeepOffroadWheelGeos() : null;
  const jeepTireTexSet = isPickup ? getJeepTireTreadTextures() : null;
  const jeepTireMat =
    isPickup && jeepTireTexSet
      ? trackM(
          new THREE.MeshPhysicalMaterial({
            map: jeepTireTexSet.map ?? assets?.tireTex ?? null,
            bumpMap: jeepTireTexSet.bumpMap ?? null,
            bumpScale: 0.044,
            color: 0xffffff,
            roughness: 0.88,
            metalness: 0.02,
            sheen: 0.16,
            sheenRoughness: 0.72,
            sheenColor: new THREE.Color(0x343c48),
            envMapIntensity: 0.20,
            side: THREE.DoubleSide,
          })
        )
      : null;
  const jeepBarrelMat = isPickup
    ? trackM(
        new THREE.MeshStandardMaterial({
          color: 0x161920,
          metalness: 0.72,
          roughness: 0.30,
          envMapIntensity: 0.58,
          side: THREE.DoubleSide,
        })
      )
    : null;
  const jeepBeadlockMat = isPickup
    ? trackM(
        new THREE.MeshPhysicalMaterial({
          color: 0xd0d8e2,
          metalness: 0.88,
          roughness: 0.18,
          clearcoat: 0.45,
          clearcoatRoughness: 0.045,
          envMapIntensity: 0.76,
          side: THREE.DoubleSide,
        })
      )
    : null;

  if (proxyTargetGroup) {
    // Non-destructive static proxy wheels while GLB downloads
    const proxyWheelCoords: { x: number; y: number; z: number }[] = isThreeWheeler
      ? [
          { x: 0, y: wRadius, z: spec.wheelBaseFront },
          { x: -wheelTrackX, y: wRadius, z: spec.wheelBaseRear },
          { x: wheelTrackX, y: wRadius, z: spec.wheelBaseRear },
        ]
      : isBus
        ? [
            { x: -wheelTrackX, y: wRadius, z: spec.wheelBaseFront },
            { x: wheelTrackX, y: wRadius, z: spec.wheelBaseFront },
            { x: -wheelTrackX, y: wRadius, z: 0.9 },
            { x: wheelTrackX, y: wRadius, z: 0.9 },
            { x: -wheelTrackX, y: wRadius, z: spec.wheelBaseRear },
            { x: wheelTrackX, y: wRadius, z: spec.wheelBaseRear },
          ]
        : [
            { x: -wheelTrackX, y: wRadius, z: spec.wheelBaseFront },
            { x: wheelTrackX, y: wRadius, z: spec.wheelBaseFront },
            { x: -wheelTrackX, y: wRadius, z: spec.wheelBaseRear },
            { x: wheelTrackX, y: wRadius, z: spec.wheelBaseRear },
          ];
    for (const wc of proxyWheelCoords) {
      const wg = new THREE.Group();
      wg.position.set(wc.x, wc.y, wc.z);
      const tire = new THREE.Mesh(jeepWheelGeos?.tireGeo ?? geos.tireGeo, jeepTireMat ?? mats.tireMat);
      tire.scale.set(wWidth, wRadius, wRadius);
      const rim = new THREE.Mesh(jeepWheelGeos?.barrelGeo ?? geos.rimGeo, jeepBarrelMat ?? rimMat);
      rim.scale.set(wWidth, wRadius, wRadius);
      const spokes = new THREE.Mesh(jeepWheelGeos?.spokesGeo ?? geos.spokesGeo, rimMat);
      spokes.scale.set(wWidth, wRadius, wRadius);
      wg.add(tire, rim, spokes);
      if (jeepWheelGeos && jeepBeadlockMat) {
        const bead = new THREE.Mesh(jeepWheelGeos.beadlockGeo, jeepBeadlockMat);
        bead.scale.set(wWidth, wRadius, wRadius);
        wg.add(bead);
      }
      proxyTargetGroup.add(wg);
    }
  } else {
    const rotorMat = assets?.sharedMats.rotorMat ?? mats.darkTrimMat;
    const caliperMat = trackM(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(spec.caliperColor || '#ef4444'),
        metalness: 0.35,
        roughness: 0.2,
        clearcoat: 1.0,
      })
    );
    const caliperGeo = trackG(new THREE.BoxGeometry(wWidth * 0.22, wRadius * 0.34, wRadius * 0.20));

    for (const w of wheels) {
      w.actualRadius = wRadius;
      w.baseY = wRadius;
      w.xLocal = isThreeWheeler && w.isFront ? 0 : w.side * wheelTrackX;
      w.steerPivot.position.set(w.xLocal, wRadius, w.zLocal);
      w.blurDisc.position.set(w.side * (wWidth * 0.52), 0, 0);
      w.blurDisc.scale.setScalar(wRadius * 0.72);

      const tire = new THREE.Mesh(jeepWheelGeos?.tireGeo ?? geos.tireGeo, jeepTireMat ?? mats.tireMat);
      tire.scale.set(wWidth, wRadius, wRadius);
      tire.castShadow = !lightweight;
      const rim = new THREE.Mesh(jeepWheelGeos?.barrelGeo ?? geos.rimGeo, jeepBarrelMat ?? rimMat);
      rim.scale.set(wWidth, wRadius, wRadius);
      const spokes = new THREE.Mesh(jeepWheelGeos?.spokesGeo ?? geos.spokesGeo, rimMat);
      spokes.scale.set(wWidth, wRadius, wRadius);
      const hub = new THREE.Mesh(jeepWheelGeos?.hubGeo ?? geos.hubGeo, mats.chromeMat);
      hub.scale.set(wWidth, wRadius, wRadius);
      const rotor = new THREE.Mesh(jeepWheelGeos?.rotorGeo ?? geos.rotorGeo, rotorMat);
      rotor.scale.set(wWidth, wRadius, wRadius);
      w.spinGroup.add(tire, rim, spokes, hub, rotor);

      if (jeepWheelGeos && jeepBeadlockMat) {
        const bead = new THREE.Mesh(jeepWheelGeos.beadlockGeo, jeepBeadlockMat);
        bead.scale.set(wWidth, wRadius, wRadius);
        w.spinGroup.add(bead);
      }

      if (!lightweight) {
        const caliper = new THREE.Mesh(caliperGeo, caliperMat);
        const calX = isThreeWheeler && w.isFront ? 0 : w.side * (wWidth * 0.06);
        caliper.position.set(calX, wRadius * 0.18, w.isFront ? wRadius * 0.34 : -wRadius * 0.34);
        w.suspPivot.add(caliper);
      }
    }
  }

  root.updateMatrixWorld(true);
}

/**
 * Loads and rigs a production GLB 3D ground vehicle model from public/cars/ directly onto the chassis root.
 * Uses a once-per-URL preprocessed template cache and merged wheel upgrade geometries for fast stutter-free spawns.
 */
export function attachCarModel(
  spec: CarSpec,
  bodyTiltGroup: THREE.Group,
  root: THREE.Group,
  wheels: WheelAssembly[],
  colorHex: string,
  anisotropy = 8,
  lightweight = false,
  assets?: SharedCarAssets,
  rimFinish: 'silver' | 'black' | 'gold' = 'silver',
  onReady?: (group: THREE.Group) => void,
  heroRotorMat?: THREE.MeshStandardMaterial,
  windowTint?: 'clear' | 'smoke' | 'limo',
  caliperColorOverride?: string
) {
  const paint = { value: new THREE.Color(colorHex) };
  const enrichPaintSaturation = (color: THREE.Color) => {
    // Preserve exact original authored car colors (avoid oversaturated cartoon/plastic tint).
    return color;
  };
  enrichPaintSaturation(paint.value);
  const tailGlow = { value: 0.18 };
  // Interior-camera cut-out: in cockpit view the single-mesh Camaro body has no real glass, so everything
  // closer than this radius (world units) to the camera (roof, windshield, pillars) is discarded.
  const eyeCut = { value: 0 };
  let hasOwnInterior = false;
  const interiorGlassMeshes: THREE.Mesh[] = [];
  const paintMaterials: THREE.MeshStandardMaterial[] = [];
  const tailMaterials: THREE.MeshStandardMaterial[] = [];
  const tireMaterials: THREE.MeshStandardMaterial[] = [];
  const rotorMaterials: THREE.MeshStandardMaterial[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [];
  let wetness = 0;
  let dust = 0;
  let envEnabled = true;
  let disposed = false;

  const applySurfaceSheen = () => {
    const w = THREE.MathUtils.clamp(wetness, 0, 1);
    const d = THREE.MathUtils.clamp(dust, 0, 1) * (1 - w * 0.85);
    for (const m of paintMaterials) {
      const baseR = typeof m.userData.__basePaintRough === 'number' ? m.userData.__basePaintRough : (lightweight ? 0.28 : 0.22);
      const baseCC = typeof m.userData.__basePaintCoat === 'number' ? m.userData.__basePaintCoat : (lightweight ? 0 : 0.76);
      const baseCCR = typeof m.userData.__basePaintCoatRough === 'number' ? m.userData.__basePaintCoatRough : 0.06;
      const baseEnv = typeof m.userData.__basePaintEnv === 'number' ? m.userData.__basePaintEnv : (lightweight ? 0.42 : 0.54);
      m.roughness = THREE.MathUtils.clamp(baseR - w * 0.065 + d * 0.26, 0.10, 0.62);
      if ('clearcoat' in m) {
        const phys = m as THREE.MeshPhysicalMaterial;
        phys.clearcoat = lightweight ? Math.min(baseCC, 0.30) : Math.max(0.28, baseCC - d * 0.40 + w * 0.10);
        phys.clearcoatRoughness = THREE.MathUtils.clamp(baseCCR - w * 0.02 + d * 0.20, 0.025, 0.36);
        // Preserve each car's natural paint reflection level without over-boosting dry clearcoat.
        phys.envMapIntensity = envEnabled
          ? Math.max(0.24, baseEnv + w * 0.22 - d * (lightweight ? 0.16 : 0.24))
          : 0;
      } else {
        m.envMapIntensity = envEnabled ? Math.max(0.24, baseEnv + w * 0.18 - d * 0.20) : 0;
      }
    }
    for (const tMat of tireMaterials) {
      const baseR = tMat.roughnessMap ? 1.0 : 0.90;
      tMat.roughness = THREE.MathUtils.clamp(baseR - w * 0.42 + d * 0.10, 0.46, 1.0);
      tMat.envMapIntensity = envEnabled ? Math.max(0.12, 0.18 + w * 0.26 - d * 0.08) : 0;
      const baseCol = tMat.userData.baseColor as THREE.Color | undefined;
      if (baseCol) {
        // Wet vulcanized rubber darkens deeply; road dust adds subtle warm-gray tint.
        const wetDarken = 1 - w * 0.30;
        const r = Math.min(1, baseCol.r * wetDarken + d * 0.11);
        const g = Math.min(1, baseCol.g * wetDarken + d * 0.095);
        const b = Math.min(1, baseCol.b * wetDarken + d * 0.072);
        tMat.color.setRGB(r, g, b);
      }
    }
  };

  const proxyGeos: THREE.BufferGeometry[] = [];
  const proxyMats: THREE.Material[] = [];
  const proxyPaintMats: THREE.MeshStandardMaterial[] = [];
  const proxyTailMats: THREE.MeshStandardMaterial[] = [];
  let proxyGroup: THREE.Group | null = null;
  let loadingHidden = false;
  const wheelVisibility = new Map<THREE.Object3D, boolean>();
  const revealCar = () => {
    if (!loadingHidden) return;
    loadingHidden = false;
    bodyTiltGroup.visible = true;
    wheelVisibility.forEach((wasVisible, pivot) => {
      pivot.visible = pivot.parent ? wasVisible : false;
    });
    wheelVisibility.clear();
  };

  const cleanupProxy = () => {
    if (proxyGroup) {
      proxyGroup.parent?.remove(proxyGroup);
      proxyGroup = null;
    }
    for (const g of proxyGeos) g.dispose();
    proxyGeos.length = 0;
    for (const m of proxyMats) m.dispose();
    proxyMats.length = 0;
    proxyPaintMats.length = 0;
    proxyTailMats.length = 0;
  };

  const attachFallback = () => {
    if (disposed) return;
    cleanupProxy();
    buildProceduralFallbackCar(
      spec,
      bodyTiltGroup,
      root,
      wheels,
      paint.value,
      lightweight,
      assets,
      rimFinish,
      paintMaterials,
      tailMaterials,
      disposableGeos,
      disposableMats
    );
    applySurfaceSheen();
    revealCar();
    onReady?.(root);
  };

  if (!spec.modelUrl) {
    attachFallback();
  } else {
    const targetUrl = spec.modelUrl;
    if (!isCarModelReady(targetUrl)) {
      // Never show a rough placeholder (boxes) while the real model streams in: keep the car hidden until it is ready.
      loadingHidden = true;
      bodyTiltGroup.visible = false;
      for (const w of wheels) {
        wheelVisibility.set(w.steerPivot, w.steerPivot.visible);
        w.steerPivot.visible = false;
      }
    }

    loadGlbModel(targetUrl)
      .then((gltf) => {
        if (disposed) return;
        cleanupProxy();
        const targetAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));
        const template = getPreprocessedCarTemplate(targetUrl, gltf, spec);
        const carScene = template.scene.clone(true);
        const clonedMatMap = new Map<string, THREE.Material>();
        const partById = new Map<string, THREE.Object3D>();

        // Index parts by deterministic __carPartId and apply materials in a single traversal
        carScene.traverse((o) => {
          const id = o.userData.__carPartId;
          if (typeof id === 'string') {
            partById.set(id, o);
          }
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh || !mesh.visible) return;

          if (template.isCamaro && mesh.name === 'body') {
            const source = (Array.isArray(mesh.material)
              ? mesh.material[0]
              : mesh.material) as THREE.MeshStandardMaterial | undefined;
            if (source) {
              for (const tex of [source.map, source.normalMap, source.roughnessMap, source.metalnessMap]) {
                if (tex) {
                  let dirty = false;
                  if (tex.anisotropy !== targetAniso) {
                    tex.anisotropy = targetAniso;
                    dirty = true;
                  }
                  if (!tex.generateMipmaps || tex.minFilter !== THREE.LinearMipmapLinearFilter) {
                    tex.generateMipmaps = true;
                    tex.minFilter = THREE.LinearMipmapLinearFilter;
                    tex.magFilter = THREE.LinearFilter;
                    dirty = true;
                  }
                  if (dirty) tex.needsUpdate = true;
                }
              }

              const camPaint = computeCalibratedPaintParams(paint.value, 'muscle', lightweight);
              const uCamPaintMetal = { value: camPaint.metalness };
              const uCamPaintRough = { value: camPaint.roughness };
              const uCamFlake = { value: camPaint.flakeStrength };
              const bodyMat = new THREE.MeshPhysicalMaterial({
                map: source.map,
                normalMap: source.normalMap ?? null,
                normalScale: source.normalScale
                  ? source.normalScale.clone()
                  : new THREE.Vector2(1, 1),
                roughnessMap: source.roughnessMap,
                metalnessMap: source.metalnessMap,
                roughness: camPaint.roughness,
                metalness: camPaint.metalness,
                clearcoat: lightweight ? 0.25 : 1.0,
                clearcoatRoughness: camPaint.clearcoatRoughness,
                ior: 1.54,
                reflectivity: 0.90,
                specularIntensity: 0.98,
                envMapIntensity: envEnabled ? camPaint.envMapIntensity : 0,
                side: THREE.DoubleSide,
                transparent: false,
                opacity: 1.0,
                depthWrite: true,
              });
              bodyMat.userData.__paintKind = 'muscle';
              bodyMat.userData.__uCamPaintMetal = uCamPaintMetal;
              bodyMat.userData.__uCamPaintRough = uCamPaintRough;
              bodyMat.userData.__uFlakeStr = uCamFlake;
              bodyMat.userData.__basePaintRough = camPaint.roughness;
              bodyMat.userData.__basePaintCoat = bodyMat.clearcoat;
              bodyMat.userData.__basePaintCoatRough = camPaint.clearcoatRoughness;
              bodyMat.userData.__basePaintEnv = camPaint.envMapIntensity;
              bodyMat.customProgramCacheKey = () => 'camaro-body-v5';
              disposableMats.push(bodyMat);

              bodyMat.onBeforeCompile = (shader) => {
                shader.uniforms.uPaint = paint;
                shader.uniforms.uTailGlow = tailGlow;
                shader.uniforms.uEyeCut = eyeCut;
                shader.uniforms.uPaintMetal = uCamPaintMetal;
                shader.uniforms.uPaintRough = uCamPaintRough;
                shader.uniforms.uFlakeStr = uCamFlake;
                shader.uniforms.uEnvSkyTop = sharedCarEnvUniforms.uEnvSkyTop;
                shader.uniforms.uEnvSkyHoriz = sharedCarEnvUniforms.uEnvSkyHoriz;
                shader.uniforms.uEnvGround = sharedCarEnvUniforms.uEnvGround;
                shader.uniforms.uEnvHorizGlow = sharedCarEnvUniforms.uEnvHorizGlow;
                shader.uniforms.uEnvStrength = sharedCarEnvUniforms.uEnvStrength;
                shader.vertexShader =
                  `varying vec3 vCamObjPos;\nvarying vec3 vCamWPos;\nvarying vec3 vCamWNorm;\n` +
                  shader.vertexShader.replace(
                    '#include <worldpos_vertex>',
                    `#include <worldpos_vertex>
                     vCamObjPos = position;
                     vec4 _cmWp = vec4(transformed, 1.0);
                     #ifdef USE_INSTANCING
                       _cmWp = instanceMatrix * _cmWp;
                     #endif
                     vCamWPos = (modelMatrix * _cmWp).xyz;
                     vCamWNorm = normalize(mat3(modelMatrix) * objectNormal);`
                  );
                shader.fragmentShader =
                  `varying vec3 vCamObjPos;\nvarying vec3 vCamWPos;\nvarying vec3 vCamWNorm;\nuniform vec3 uPaint;\nuniform float uTailGlow;\nuniform float uEyeCut;\nuniform float uPaintMetal;\nuniform float uPaintRough;\nuniform float uFlakeStr;\nuniform vec3 uEnvSkyTop;\nuniform vec3 uEnvSkyHoriz;\nuniform vec3 uEnvGround;\nuniform vec3 uEnvHorizGlow;\nuniform float uEnvStrength;\n` +
                  shader.fragmentShader
                    .replace(
                      '#include <map_fragment>',
                      `if (uEyeCut > 0.0 && length(vViewPosition) < uEyeCut) discard;
                       #include <map_fragment>
                       vec3 cN0 = normalize(vCamWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
                       vec3 cV0 = normalize(cameraPosition - vCamWPos);
                       float cNV0 = clamp(dot(cN0, cV0), 0.0, 1.0);
                       float camSat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
                       float camLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                       float paintArea = smoothstep(0.12, 0.30, diffuseColor.b - max(diffuseColor.r, diffuseColor.g * 0.82));
                       float camGlassMask = (1.0 - smoothstep(0.05, 0.17, camLum)) * (1.0 - smoothstep(0.02, 0.09, camSat)) * (1.0 - paintArea);
                       // Grounded basecoat tone (fixes blown-out Camaro colors!)
                       float camFlopBase = mix(0.80, 1.0, pow(cNV0, 0.78));
                       float camBaseTone = clamp(diffuseColor.b * 1.04, 0.0, 0.96);
                       diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * camBaseTone * camFlopBase, paintArea);`
                    )
                    .replace(
                      '#include <roughnessmap_fragment>',
                      `#include <roughnessmap_fragment>
                       // Color-calibrated glossy paint & laminated glass; rich matte-satin rubber/grille/splitter
                       float camRoughBase = mix(0.84, uPaintRough, paintArea);
                       roughnessFactor = mix(mix(roughnessFactor, camRoughBase, 0.78), 0.035, camGlassMask * 0.90);`
                    )
                    .replace(
                      '#include <metalnessmap_fragment>',
                      `#include <metalnessmap_fragment>
                       metalnessFactor = mix(mix(metalnessFactor, 0.06, 1.0 - paintArea), uPaintMetal, paintArea);
                       metalnessFactor = mix(metalnessFactor, 0.04, camGlassMask);`
                    )
                    .replace(
                      '#include <emissivemap_fragment>',
                      `#include <emissivemap_fragment>
                       float maxGB = max(diffuseColor.g, diffuseColor.b);
                       float tailArea = smoothstep(0.28, 0.52, diffuseColor.r - maxGB * 1.45) * smoothstep(0.26, 0.52, diffuseColor.r);
                       totalEmissiveRadiance += vec3(0.90, 0.03, 0.02) * tailArea * (uTailGlow * 0.65);`
                    )
                    .replace(
                      '#include <opaque_fragment>',
                      `{
                         vec3 cN = normalize(vCamWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
                         vec3 cV = normalize(cameraPosition - vCamWPos);
                         float cNdotV = clamp(dot(cN, cV), 0.0, 1.0);
                         float cSchlick = 0.045 + 0.955 * pow(1.0 - cNdotV, 4.2);
                         vec3 cR = reflect(-cV, cN);
                         vec3 cSky = mix(uEnvSkyHoriz, uEnvSkyTop, smoothstep(0.03, 0.68, max(cR.y, 0.0)));
                         vec3 cGnd = mix(uEnvGround, uEnvGround * 0.25, smoothstep(0.0, 0.36, max(-cR.y, 0.0)));
                         float cHoriz = exp(-pow((cR.y - 0.02) * 14.0, 2.0));
                         vec3 cEnv = (cR.y >= 0.0 ? cSky : cGnd) + uEnvHorizGlow * cHoriz * 0.24;
                         // Restrained live Fresnel reflection on Camaro window panes
                         outgoingLight += cEnv * (cSchlick * 0.26 * camGlassMask * uEnvStrength);
                         // Gentle grazing-angle edge lift along fenders, hood creases & roof
                         outgoingLight += cSky * (cSchlick * 0.032 * paintArea * uEnvStrength);
                         // Subtle dual-scale pearlescent micro-flake shimmer
                         float cDist = smoothstep(26.0, 3.8, length(vViewPosition));
                         if (cDist > 0.01 && paintArea > 0.1 && uFlakeStr > 0.001) {
                           float cf1 = sin(vCamObjPos.x * 510.0 + sin(vCamObjPos.y * 440.0) * 1.4) * sin(vCamObjPos.z * 530.0 + cos(vCamObjPos.x * 390.0) * 1.3);
                           float cf2 = sin(vCamObjPos.y * 620.0 - vCamObjPos.z * 480.0) * cos(vCamObjPos.x * 580.0 + vCamObjPos.y * 410.0);
                           float cSp = smoothstep(0.68, 0.99, cf1 * 0.58 + cf2 * 0.48) * pow(cNdotV, 1.8);
                           outgoingLight += mix(diffuseColor.rgb, vec3(0.96, 0.96, 0.94), 0.35) * (cSp * uFlakeStr * paintArea * cDist * (0.45 + 0.55 * uEnvStrength));
                         }
                       }
                       #include <opaque_fragment>`
                    );
              };

              mesh.material = bodyMat;
              mesh.castShadow = !lightweight;
              mesh.receiveShadow = true;
              paintMaterials.push(bodyMat as unknown as THREE.MeshStandardMaterial);
            }
            return;
          }

          // Dedicated PBR tire-vs-forged-alloy shader for Camaro's 4 high-poly GLB wheel meshes
          // (fixes raw glTF metalness=1/roughness=1 flat wheels & unlocks Garage rimFinish silver/black/gold!)
          if (template.isCamaro && Boolean(mesh.userData.__isWheelPart)) {
            const source = (Array.isArray(mesh.material)
              ? mesh.material[0]
              : mesh.material) as THREE.MeshStandardMaterial | undefined;
            if (source) {
              const rimKey = `camaro_wheel_${rimFinish}`;
              let wMat = clonedMatMap.get(rimKey);
              if (!wMat) {
                if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
                const wb = mesh.geometry.boundingBox;
                const wSize = wb ? wb.getSize(new THREE.Vector3()) : new THREE.Vector3(0.3, 0.66, 0.66);
                const wOuterR = Math.max(0.24, Math.max(wSize.y, wSize.z) * 0.5);
                const rimHex = rimFinish === 'black' ? 0x1a1e25 : rimFinish === 'gold' ? 0xc99f44 : 0xcbd3dc;
                const wheelPhys = new THREE.MeshPhysicalMaterial({
                  map: source.map,
                  normalMap: source.normalMap ?? null,
                  normalScale: new THREE.Vector2(1.9, 1.9),
                  roughnessMap: source.roughnessMap,
                  metalnessMap: source.metalnessMap,
                  roughness: 0.48,
                  metalness: 0.42,
                  clearcoat: lightweight ? 0 : 0.42,
                  clearcoatRoughness: 0.065,
                  envMapIntensity: envEnabled ? (lightweight ? 0.56 : 0.88) : 0,
                  side: THREE.DoubleSide,
                });
                wheelPhys.customProgramCacheKey = () => `camaro-wheel-v2-${rimFinish}`;
                const rimCol = new THREE.Color(rimHex);
                const rimRough = rimFinish === 'black' ? 0.24 : 0.16;
                wheelPhys.onBeforeCompile = (shader) => {
                  shader.uniforms.uWheelR = { value: wOuterR };
                  shader.uniforms.uRimCol = { value: rimCol };
                  shader.uniforms.uRimRough = { value: rimRough };
                  shader.vertexShader =
                    'varying float vCwRadRatio;\n' +
                    shader.vertexShader.replace(
                      '#include <begin_vertex>',
                      `#include <begin_vertex>
                       vCwRadRatio = length(position.yz) / ${wOuterR.toFixed(4)};`
                    );
                  shader.fragmentShader =
                    'varying float vCwRadRatio;\nuniform vec3 uRimCol;\nuniform float uRimRough;\n' +
                    shader.fragmentShader
                      .replace(
                        '#include <map_fragment>',
                        `#include <map_fragment>
                         float cwSat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
                         float cwIsTire = smoothstep(0.68, 0.75, vCwRadRatio);
                         float cwIsCaliper = (1.0 - cwIsTire) * smoothstep(0.16, 0.34, cwSat);
                         float cwIsAlloy = (1.0 - cwIsTire) * (1.0 - cwIsCaliper);
                         float cwLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                         // Deep matte carbon-black vulcanized tire rubber
                         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.62 + vec3(0.012, 0.014, 0.017), cwIsTire);
                         // Crisp forged alloy spokes/lip tinted cleanly by rimFinish
                         diffuseColor.rgb = mix(diffuseColor.rgb, uRimCol * clamp(cwLum * 1.42 + 0.22, 0.24, 1.15), cwIsAlloy * 0.78);`
                      )
                      .replace(
                        '#include <roughnessmap_fragment>',
                        `#include <roughnessmap_fragment>
                         roughnessFactor = mix(mix(uRimRough, 0.075, cwIsCaliper), 0.88, cwIsTire);`
                      )
                      .replace(
                        '#include <metalnessmap_fragment>',
                        `#include <metalnessmap_fragment>
                         metalnessFactor = mix(mix(0.98, 0.48, cwIsCaliper), 0.0, cwIsTire);`
                      );
                };
                wMat = wheelPhys;
                clonedMatMap.set(rimKey, wMat);
                disposableMats.push(wMat);
              }
              mesh.material = wMat;
              mesh.castShadow = !lightweight;
              mesh.receiveShadow = true;
            }
            return;
          }

          if (spec.id === 'toyota_hiace_microbus' || targetUrl.includes('hiace')) {
            const source = (Array.isArray(mesh.material)
              ? mesh.material[0]
              : mesh.material) as THREE.MeshStandardMaterial | undefined;
            if (source) {
              for (const tex of [source.map, source.normalMap, source.roughnessMap, source.metalnessMap]) {
                if (tex) {
                  let dirty = false;
                  if (tex.anisotropy !== targetAniso) {
                    tex.anisotropy = targetAniso;
                    dirty = true;
                  }
                  if (!tex.generateMipmaps || tex.minFilter !== THREE.LinearMipmapLinearFilter) {
                    tex.generateMipmaps = true;
                    tex.minFilter = THREE.LinearMipmapLinearFilter;
                    tex.magFilter = THREE.LinearFilter;
                    dirty = true;
                  }
                  if (dirty) tex.needsUpdate = true;
                }
              }
              const hiPaint = computeCalibratedPaintParams(paint.value, 'fleet', lightweight);
              const hiaceMat = new THREE.MeshPhysicalMaterial({
                map: source.map,
                normalMap: source.normalMap ?? null,
                normalScale: new THREE.Vector2(1, 1),
                roughnessMap: source.roughnessMap,
                metalnessMap: source.metalnessMap,
                color: paint.value.clone(),
                roughness: hiPaint.roughness,
                metalness: hiPaint.metalness,
                clearcoat: hiPaint.clearcoat,
                clearcoatRoughness: hiPaint.clearcoatRoughness,
                ior: 1.52,
                reflectivity: 0.84,
                specularIntensity: 0.92,
                envMapIntensity: envEnabled ? hiPaint.envMapIntensity : 0,
                side: THREE.DoubleSide,
              });
              hiaceMat.userData.__paintKind = 'fleet';
              if (!lightweight) {
                hiaceMat.customProgramCacheKey = () => 'aaa-hiace-atlas-v3';
                hiaceMat.onBeforeCompile = (shader) => {
                  shader.uniforms.uEnvSkyTop = sharedCarEnvUniforms.uEnvSkyTop;
                  shader.uniforms.uEnvSkyHoriz = sharedCarEnvUniforms.uEnvSkyHoriz;
                  shader.uniforms.uEnvGround = sharedCarEnvUniforms.uEnvGround;
                  shader.uniforms.uEnvStrength = sharedCarEnvUniforms.uEnvStrength;
                  shader.vertexShader =
                    `varying vec3 vHiWPos;\nvarying vec3 vHiWNorm;\n` +
                    shader.vertexShader.replace(
                      '#include <worldpos_vertex>',
                      `#include <worldpos_vertex>
                       vec4 _hiWp = vec4(transformed, 1.0);
                       #ifdef USE_INSTANCING
                         _hiWp = instanceMatrix * _hiWp;
                       #endif
                       vHiWPos = (modelMatrix * _hiWp).xyz;
                       vHiWNorm = normalize(mat3(modelMatrix) * objectNormal);`
                    );
                  shader.fragmentShader =
                    `varying vec3 vHiWPos;\nvarying vec3 vHiWNorm;\nuniform vec3 uEnvSkyTop;\nuniform vec3 uEnvSkyHoriz;\nuniform vec3 uEnvGround;\nuniform float uEnvStrength;\n` +
                    shader.fragmentShader
                      .replace(
                        '#include <map_fragment>',
                        `#include <map_fragment>
                         float hiLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                         float hiSat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
                         float hiDark = 1.0 - smoothstep(0.06, 0.22, hiLum);
                         float hiWin = hiDark * (1.0 - smoothstep(0.03, 0.12, hiSat));`
                      )
                      .replace(
                        '#include <roughnessmap_fragment>',
                        `#include <roughnessmap_fragment>
                         roughnessFactor = mix(roughnessFactor, 0.018, hiWin * 0.94);`
                      )
                      .replace(
                        '#include <opaque_fragment>',
                        `{
                           vec3 hN = normalize(vHiWNorm) * (gl_FrontFacing ? 1.0 : -1.0);
                           vec3 hV = normalize(cameraPosition - vHiWPos);
                           float hNV = clamp(dot(hN, hV), 0.0, 1.0);
                           float hSchlick = 0.045 + 0.955 * pow(1.0 - hNV, 4.0);
                           vec3 hR = reflect(-hV, hN);
                           vec3 hSky = mix(uEnvSkyHoriz, uEnvSkyTop, smoothstep(0.03, 0.65, max(hR.y, 0.0)));
                           vec3 hEnv = hR.y >= 0.0 ? hSky : uEnvGround;
                           outgoingLight += hEnv * (hSchlick * 0.24 * hiWin * uEnvStrength);
                         }
                         #include <opaque_fragment>`
                      );
                };
              }
              hiaceMat.userData.__basePaintRough = hiPaint.roughness;
              hiaceMat.userData.__basePaintCoat = hiPaint.clearcoat;
              hiaceMat.userData.__basePaintCoatRough = hiPaint.clearcoatRoughness;
              hiaceMat.userData.__basePaintEnv = hiPaint.envMapIntensity;
              disposableMats.push(hiaceMat);
              paintMaterials.push(hiaceMat as unknown as THREE.MeshStandardMaterial);
              mesh.material = hiaceMat;
              mesh.castShadow = !lightweight;
              mesh.receiveShadow = true;
            }
            return;
          }

          // Dedicated clearcoat Brembo caliper material for Aston Martin LOD_A_BRAKE_CALIPER_* meshes
          // (in the GLB they share the generic "Misc" material and would otherwise miss caliper styling)
          if (/lod_a_brake_caliper/i.test(mesh.name) && !lightweight) {
            const calColor = caliperColorOverride || spec.caliperColor || '#ef4444';
            const calKey = `aston_cal_${calColor}`;
            let calMat = clonedMatMap.get(calKey);
            if (!calMat) {
              calMat = new THREE.MeshPhysicalMaterial({
                color: calColor,
                metalness: 0.22,
                roughness: 0.20,
                clearcoat: 0.65,
                clearcoatRoughness: 0.045,
                envMapIntensity: envEnabled ? 0.64 : 0,
                side: THREE.DoubleSide,
              });
              clonedMatMap.set(calKey, calMat);
              disposableMats.push(calMat);
            }
            mesh.material = calMat;
            mesh.castShadow = false;
            mesh.receiveShadow = true;
            return;
          }

          const inWheel = Boolean(mesh.userData.__isWheelPart);
          const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          let hasOverlay = false;
          const nextMats = rawMats.map((m) => {
            if (!m) return m;
            const res = hardenAndCloneGlbMaterial(
              m,
              clonedMatMap,
              disposableMats,
              template.isCamaro && inWheel ? true : Boolean(spec.preserveOriginalMaterials),
              targetAniso,
              paint,
              paintMaterials,
              tailMaterials,
              tireMaterials,
              assets,
              rimFinish,
              inWheel,
              template.isLowPolyTukTuk && !inWheel,
              lightweight,
              rotorMaterials,
              windowTint,
              caliperColorOverride,
              spec.id
            );
            if (res.isTransparentOverlay) hasOverlay = true;
            return res.mat;
          });
          mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
          const isTinyCaliper = /calliperscallipera_zone/i.test(mesh.name);
          mesh.castShadow = !lightweight && !hasOverlay && !isTinyCaliper;
          mesh.receiveShadow = true;
        });

        let hasVisibleBody = false;
        carScene.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (
            mesh.isMesh &&
            mesh.visible &&
            !mesh.userData.__isWheelPart &&
            mesh.geometry?.getAttribute('position')?.count
          ) {
            hasVisibleBody = true;
          }
        });
        if (!hasVisibleBody) {
          console.warn(`Car model has no visible body geometry (${targetUrl}), using procedural fallback.`);
          attachFallback();
          return;
        }

        // 3-wheel configuration: keep front wheel[0] + rearL + rearR, remove unused extra front wheel
        if (template.isThreeWheeler && wheels.length >= 4) {
          const extraFrontIdx = wheels.findIndex((w, idx) => idx > 0 && w.isFront);
          const rmIdx = extraFrontIdx >= 0 ? extraFrontIdx : 1;
          const removed = wheels.splice(rmIdx, 1)[0];
          removed.steerPivot.visible = false;
          removed.steerPivot.parent?.remove(removed.steerPivot);
        }

        // Resolve wheel plans for this cloned car instance
        const wheelPlans: WheelRigPlan[] = [];
        for (const pTpl of template.wheelPlans) {
          let targetWheel: WheelAssembly | undefined;
          if (pTpl.isExtraAxle) {
            targetWheel = createExtraWheelAssembly(
              root,
              false,
              pTpl.side,
              spec.wheelRadius,
              assets,
              disposableGeos,
              disposableMats
            );
            wheels.push(targetWheel);
          } else if (pTpl.isFrontCenter) {
            targetWheel = wheels[0];
          } else {
            targetWheel = wheels.find((w) => w.side === pTpl.side && w.isFront === pTpl.isFront);
          }
          if (!targetWheel) continue;

          wheelPlans.push({
            wheel: targetWheel,
            hub: pTpl.hub,
            actualRadius: pTpl.actualRadius,
            wheelWidth: pTpl.wheelWidth,
            parts: pTpl.partIds.map((id) => partById.get(id)).filter((n): n is THREE.Object3D => Boolean(n)),
            caliperParts: pTpl.caliperPartIds
              .map((id) => partById.get(id))
              .filter((n): n is THREE.Object3D => Boolean(n)),
            steerOnlyParts: pTpl.steerOnlyPartIds
              .map((id) => partById.get(id))
              .filter((n): n is THREE.Object3D => Boolean(n)),
          });
        }

        // Attach oriented carScene to bodyTiltGroup with tilt momentarily zeroed so wheel re-parenting stays exact
        const savedRx = bodyTiltGroup.rotation.x;
        const savedRy = bodyTiltGroup.rotation.y;
        const savedRz = bodyTiltGroup.rotation.z;
        // Wheel parts are re-parented below, so the body must also be at rest height while we do it
        const savedY = bodyTiltGroup.position.y;
        bodyTiltGroup.position.y = 0;
        bodyTiltGroup.rotation.set(0, 0, 0);
        bodyTiltGroup.add(carScene);

        if (spec.id === 'tuktuk_taxi') {
          attachCairoTaxiAccessories(bodyTiltGroup, disposableGeos, disposableMats);
        } else if (spec.id === 'toyota_hiace_microbus') {
          attachHiaceLightsAndDetails(bodyTiltGroup, disposableGeos, disposableMats, tailMaterials, assets);
        }

        if (template.extractedSlots.length >= 3) {
          const isThreeWheeler = spec.wheelCount === 3 || template.extractedSlots.length === 3;
          for (const slot of template.extractedSlots) {
            const wheel =
              isThreeWheeler && slot.isFront
                ? wheels[0]
                : wheels.find((w) => w.side === slot.side && w.isFront === slot.isFront);
            if (!wheel) continue;
            wheel.xLocal = slot.hub.x;
            wheel.zLocal = slot.hub.z;
            wheel.baseY = slot.hub.y;
            wheel.actualRadius = slot.radius;
            wheel.steerPivot.position.set(slot.hub.x, slot.hub.y, slot.hub.z);
            wheel.steerPivot.updateMatrix();
            wheel.blurDisc.position.set(slot.side * (slot.width * 0.44), 0, 0);
            wheel.blurDisc.scale.setScalar(slot.radius * 0.72);
            buildHighDetailWheelUpgrade(
              slot,
              wheel,
              spec,
              assets,
              rimFinish,
              lightweight,
              disposableMats,
              tireMaterials,
              isThreeWheeler && slot.isFront,
              heroRotorMat,
              caliperColorOverride
            );
          }
          root.updateMatrixWorld(true);
        } else {
          for (const plan of wheelPlans) {
            plan.wheel.xLocal = plan.hub.x;
            plan.wheel.zLocal = plan.hub.z;
            plan.wheel.baseY = plan.hub.y;
            plan.wheel.actualRadius = plan.actualRadius;
            plan.wheel.steerPivot.position.set(plan.hub.x, plan.hub.y, plan.hub.z);
            plan.wheel.steerPivot.updateMatrix();
            plan.wheel.blurDisc.position.set(plan.wheel.side * (plan.wheelWidth * 0.42), 0, 0);
            plan.wheel.blurDisc.scale.setScalar(plan.actualRadius * 0.72);
          }
          root.updateMatrixWorld(true);

          for (const plan of wheelPlans) {
            for (const part of plan.parts) {
              plan.wheel.spinGroup.attach(part);
            }
            for (const cPart of plan.caliperParts) {
              plan.wheel.suspPivot.attach(cPart);
            }
            if (plan.steerOnlyParts) {
              for (const sPart of plan.steerOnlyParts) {
                plan.wheel.steerPivot.attach(sPart);
              }
            }
          }
        }

        // Compute exact root-local bottom Y of every wheel's rendered rubber tread from real vertices
        // (avoids sqrt(2) AABB-corner inflation on pre-rotated GLB wheel meshes)
        const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
        const relMat = new THREE.Matrix4();
        const vertV = new THREE.Vector3();
        let liftSum = 0;
        let liftCount = 0;
        for (const w of wheels) {
          const savedSuspX = w.suspPivot.position.x;
          const savedSuspY = w.suspPivot.position.y;
          const savedSuspRz = w.suspPivot.rotation.z;
          const savedSpinRx = w.spinGroup.rotation.x;
          const savedSteerRy = w.steerPivot.rotation.y;
          w.suspPivot.position.x = 0;
          w.suspPivot.position.y = 0;
          w.suspPivot.rotation.z = 0;
          w.spinGroup.rotation.x = 0;
          w.steerPivot.rotation.y = 0;
          w.steerPivot.updateMatrixWorld(true);
          let minY = Infinity;
          w.spinGroup.traverse((child) => {
            const m = child as THREE.Mesh;
            if (!m.isMesh || !m.visible || m === w.blurDisc || m === w.contactPatch || !m.geometry) return;
            const posAttr = m.geometry.getAttribute('position');
            if (!posAttr || posAttr.count === 0) return;
            relMat.multiplyMatrices(rootInv, m.matrixWorld);
            const stride = Math.max(1, Math.floor(posAttr.count / 2400));
            for (let vi = 0; vi < posAttr.count; vi += stride) {
              vertV.fromBufferAttribute(posAttr, vi).applyMatrix4(relMat);
              if (vertV.y < minY) minY = vertV.y;
            }
          });
          w.suspPivot.position.x = savedSuspX;
          w.suspPivot.position.y = savedSuspY;
          w.suspPivot.rotation.z = savedSuspRz;
          w.spinGroup.rotation.x = savedSpinRx;
          w.steerPivot.rotation.y = savedSteerRy;
          if (Number.isFinite(minY)) {
            const lift = THREE.MathUtils.clamp(-minY, -0.08, 0.28);
            w.tireContactLift = lift;
            liftSum += lift;
            liftCount++;
            if (w.contactPatch) {
              const rEst = w.actualRadius || w.baseY || 0.34;
              w.contactPatch.scale.set(
                THREE.MathUtils.clamp(rEst * 1.4, 0.45, 0.95),
                1,
                THREE.MathUtils.clamp(rEst * 2.15, 0.72, 1.45)
              );
              w.contactPatch.position.set(0, -w.baseY + lift + 0.008, 0);
            }
          }
        }
        root.userData._bodyGroundLift = liftCount > 0 ? liftSum / liftCount : 0;
        try {
          // Several GLBs ship a complete modelled interior (dash, wheel, seats). The procedural cockpit would
          // then overlap it with big flat boxes, so the camera view uses the model's own interior instead.
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !m.geometry || !/interior|_int_|dashboard|cockpit/i.test(m.name)) return;
            for (let p: THREE.Object3D | null = m; p && p !== root; p = p.parent) {
              if (p.name === 'ProceduralInteriorCockpit') return;
            }
            if ((m.geometry.getAttribute('position')?.count ?? 0) > 300) hasOwnInterior = true;
          });
        } catch {
          hasOwnInterior = false;
        }
        try {
          if (!hasOwnInterior) fitCockpitAnchorToBody(bodyTiltGroup, wheels);
          else {
            // Hide ALL glass/windscreen/tinted glazing layers (both exterior and _int_/interior layers)
            // so dark tinted or double-sided glass never turns black in front of the driver's eye
            // (fixes Jeep Gladiator, Ford E-450 Ambulance, and Aston Martin Vantage GTE cockpits).
            const GLASS_RE = /glass|window|windscreen|windshield|glazing|tint|visor|canopy|lexan/i;
            const SKIP_RE = /mirror|badg|light|lamp|head|tail|led|bulb|gauge|dial|screen_ui|dash_screen|cluster/i;
            root.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh) return;
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              const matNames = mats.map((mt) => mt?.name || '').join(' ');
              const isGlassMesh = GLASS_RE.test(m.name) || GLASS_RE.test(matNames);
              const isSkip = SKIP_RE.test(m.name) && !/windscreen|windshield/i.test(m.name);
              if (isGlassMesh && !isSkip) {
                interiorGlassMeshes.push(m);
                return;
              }
              // On Jeep/Ambulance/Aston, opaque black low-poly cabin blackout planes or visor strips
              // sometimes block the upper windshield from the driver's eye.
              const isProblemCar =
                spec.id === 'jeep_gladiator_2020' ||
                spec.id === 'ford_e450_ambulance_2003' ||
                spec.id === 'aston_martin_vantage_gte_2018' ||
                (spec.modelUrl ?? '').includes('jeep_gladiator') ||
                (spec.modelUrl ?? '').includes('ambulance') ||
                (spec.modelUrl ?? '').includes('aston_martin_vantage');
              if (isProblemCar && /blackout|sunstrip|banner|wind_banner|decal_glass|glass_black|int_black|occlusion|interior_shadow/i.test(`${m.name} ${matNames}`)) {
                interiorGlassMeshes.push(m);
              }
            });
            // Keep the driver eye anchor below any roof/header bar on GLB interiors as well
            fitCockpitAnchorToBody(bodyTiltGroup, wheels);
          }
        } catch (err) {
          console.warn('Cockpit eye-point fit skipped:', err);
        }
        try {
          // The Raptor ships with real wheel wells; carving would only deform its authored body and suspension.
          if (spec.id !== 'ford_f150_raptor_2024') carveWheelArches(root, wheels, disposableGeos);
        } catch (err) {
          console.warn('Wheel arch clearance pass skipped:', err);
        }

        bodyTiltGroup.rotation.set(savedRx, savedRy, savedRz);
        bodyTiltGroup.position.y = savedY;
        applySurfaceSheen();
        root.updateMatrixWorld(true);
        revealCar();
        onReady?.(root);
      })
      .catch((error) => {
        console.warn(`Car model failed to load (${spec.modelUrl}), using fast fallback:`, error);
        attachFallback();
      });
  }

  return {
    setPaintColor: (hex: string) => {
      paint.value.set(hex);
      enrichPaintSaturation(paint.value);
      const canRecolor =
        !spec.preserveOriginalMaterials ||
        spec.id === 'toyota_hiace_microbus' ||
        spec.id === 'jeep_gladiator_2020';
      paintMaterials.forEach((m) => {
        if (canRecolor && m instanceof THREE.MeshStandardMaterial) {
          m.color.copy(paint.value);
        }
        if (canRecolor || m.userData.__uCamPaintMetal) {
          const kind = (m.userData.__paintKind as PaintCalibrationKind | undefined) ?? 'standard';
          const p = computeCalibratedPaintParams(paint.value, kind, lightweight);
          m.metalness = p.metalness;
          m.userData.__basePaintRough = p.roughness;
          m.userData.__basePaintCoat = p.clearcoat;
          m.userData.__basePaintCoatRough = p.clearcoatRoughness;
          m.userData.__basePaintEnv = p.envMapIntensity;
          const uCamM = m.userData.__uCamPaintMetal as { value: number } | undefined;
          const uCamR = m.userData.__uCamPaintRough as { value: number } | undefined;
          const uFlake = m.userData.__uFlakeStr as { value: number } | undefined;
          if (uCamM) uCamM.value = p.metalness;
          if (uCamR) uCamR.value = p.roughness;
          if (uFlake) uFlake.value = p.flakeStrength;
        }
      });
      proxyPaintMats.forEach((m) => {
        if (canRecolor) {
          m.color.copy(paint.value);
        }
      });
      applySurfaceSheen();
    },
    setTailGlow: (glow: number) => {
      tailGlow.value = glow;
      tailMaterials.forEach((m) => {
        m.emissive.setHex(0xc81212);
        m.emissiveIntensity = 0.14 + glow * 1.35;
      });
    },
    setBrakeHeat: (heat: number, color: THREE.Color) => {
      for (const rm of rotorMaterials) {
        rm.emissive.copy(color);
        rm.emissiveIntensity = heat;
      }
    },
    setEnvMap: (enabled: boolean) => {
      envEnabled = enabled;
      applySurfaceSheen();
    },
    setSurfaceState: (w: number, d: number) => {
      wetness = w;
      dust = d;
      applySurfaceSheen();
    },
    setInteriorView: (active: boolean) => {
      // The GLB body is never hidden; the camera sits at the driver's eye point.
      eyeCut.value = active && !hasOwnInterior ? 1.45 : 0;
      for (const g of interiorGlassMeshes) g.visible = !active;
    },
    hasOwnInterior: () => hasOwnInterior,
    dispose: () => {
      disposed = true;
      cleanupProxy();
      for (const g of disposableGeos) g.dispose();
      disposableGeos.length = 0;
      for (const m of disposableMats) m.dispose();
      disposableMats.length = 0;
    },
  };
}
