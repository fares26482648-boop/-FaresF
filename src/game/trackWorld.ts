import * as THREE from 'three';
import {
  createMapWaypoints,
  EXTREME_CITY_HEIGHT_MULT,
  EXTREME_CITY_SCALE,
  EXTREME_CITY_SPAWN_RAW,
  EXTREME_CITY_WIDTH_MULT,
  HONG_KONG_SCALE,
  HONG_KONG_SPAWN_RAW,
  type RaceMapId,
} from './raceMaps';
import { configureSafeGltfTextures } from './safeGltfLoader';
import { addWindSway, createGrassTuftGeometry, createHighwayTerrainGeometry, highwayHeight } from './highwayTerrain';
import { addGroundVariation } from './detail';
import { addWindowLights, createStreetscape, type StreetSpot } from './cityDetail';
import { createTerrainNormalMap } from './textures';
import { palmBillboardGeometry, palmBillboardMaterial, setPalmDaylight } from './palmTree';

interface FuelStationZone { x: number; z: number; radius: number; nameAr: string }
interface CheckpointZone { id: string; x: number; z: number; speedLimit: number; nameAr: string }
interface SpeedBumpZone { x: number; z: number; radius: number; ux: number; uz: number; halfW: number; halfL: number }
interface ChallengeGateZone { id: string; x: number; z: number; kind: 'speed' | 'drift'; targetVal: number; labelAr: string }
export interface SolidBox {
  x: number; z: number; hw: number; hd: number; h: number; minY?: number; maxY?: number;
  obb?: { hw: number; hl: number; heading: number };
}
export interface TrackWorld {
  mapId: RaceMapId; nameAr: string; waypoints: { x: number; y: number; z: number }[];
  getRoadSurfaceAt: (_x: number, _z: number, _maxDistance?: number, _referenceY?: number) => { distance: number; y: number } | null;
  getRenderedRoadY: (_x: number, _z: number, _fromY: number) => number | null;
  getCeilingY?: (_x: number, _z: number, _fromY: number) => number | null;
  resetSampleCache?: () => void;
  startHeading: number; distanceLabelAr: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  fuelStations: FuelStationZone[]; checkpoints: CheckpointZone[]; solids: Record<string, SolidBox[]>;
  speedBumps: SpeedBumpZone[]; challengeGates: ChallengeGateZone[]; ready: Promise<void>;
  hongKongAssetMissing?: boolean;
  /** Vertical-wall collision (buildings, fences, poles) built from the map triangles. */
  wallHit?: (_x: number, _z: number, _r: number, _yBottom: number, _prevX: number, _prevZ: number) => { nx: number; nz: number; pen: number } | null;
  /** Invisible play-area limit (Hong Kong): distance outside the road loop and the outward direction. */
  playAreaEdge?: (_x: number, _z: number) => { d: number; nx: number; nz: number };
  setDrawDistance: (_distance: string | number) => void;
  setDayNightState: (_nightBlend: number, _goldenBlend: number) => void;
  setTextureAnisotropy: (_anisotropy: number) => void;
  update: (_dt: number, _now: number, _reflectionStrength: number, _px: number, _pz: number, _roadWetness?: number) => void;
  prewarm: (_px: number, _pz: number) => void;
  checkLampHit: (_px: number, _pz: number, _speedMs: number, vx: number, vz: number, _onCrash?: (strength: number) => void) => { hit: false; vx: number; vz: number };
  dispose: () => void;
}

// Keep the downloaded city GLBs in memory across map switches; browser cache alone still incurs fetch/stream overhead.
let hongKongGlbBufferCache: ArrayBuffer | null = null;
let extremeCityGlbBufferCache: ArrayBuffer | null = null;

function resolveAssetBase(folder: 'assets' | 'models'): URL {
  const baseHref = typeof document !== 'undefined' && document.baseURI
    ? document.baseURI
    : (typeof window !== 'undefined' ? window.location.href : 'http://localhost/');
  const basePrefix = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return new URL(`${basePrefix.endsWith('/') ? basePrefix : `${basePrefix}/`}${folder}/`, baseHref);
}

interface AsphaltRealismUniforms {
  uWet: { value: number };
  uTime: { value: number };
}

/**
 * Injects world-space asphalt realism directly into PBR road materials:
 * macro tarmac weathering, longitudinal rubberized tire-track polish (highways),
 * and organic standing-water puddles with darkened damp borders and wind ripples.
 */
function attachAsphaltRealismShader(
  mat: THREE.MeshStandardMaterial,
  isHighway: boolean,
  glintStrength = 1
): AsphaltRealismUniforms {
  const uniforms: AsphaltRealismUniforms = {
    uWet: { value: 0 },
    uTime: { value: 0 },
  };
  mat.customProgramCacheKey = () => `asphalt-realism-v5-${isHighway ? 'hw' : 'hk'}-${glintStrength}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWet = uniforms.uWet;
    shader.uniforms.uTime = uniforms.uTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vAsphWorldPos;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vec4 asphWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  asphWp = instanceMatrix * asphWp;
#endif
vAsphWorldPos = ( modelMatrix * asphWp ).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWet;
uniform float uTime;
varying vec3 vAsphWorldPos;

float asphHash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}

vec2 asphHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float asphNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(asphHash(i), asphHash(i + vec2(1.0, 0.0)), u.x),
    mix(asphHash(i + vec2(0.0, 1.0)), asphHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// Cheap expanding concentric raindrop splash ripple inside a tiled cell; returns (slopeX, slopeZ, ringHeight)
vec3 asphRainRing(vec2 worldXZ, float scale, float t) {
  vec2 g = worldXZ * scale;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  vec2 h = asphHash2(id);
  float phase = fract(t * (0.72 + h.x * 0.48) + h.y);
  vec2 center = (h - 0.5) * 0.46;
  vec2 d = f - center;
  float dist = length(d) + 1e-4;
  float radius = phase * 0.46;
  float ring = exp(-abs(dist - radius) * 34.0) * (1.0 - phase) * smoothstep(0.0, 0.06, phase);
  float wave = sin((dist - radius) * 62.0) * ring;
  vec2 slope = (d / dist) * cos((dist - radius) * 62.0) * ring * 0.55;
  return vec3(slope, wave);
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
// World-space multi-scale asphalt: macro wear, repair patches, tar-sealed cracks, quartz aggregate & tire ruts
float asphMacro = asphNoise(vAsphWorldPos.xz * 0.024);
float asphMed = asphNoise(vAsphWorldPos.xz * 0.11 + vec2(13.7, 5.3));
float asphMicro = asphNoise(vAsphWorldPos.xz * 2.6 + vec2(-4.1, 8.9));
float asphFine = asphHash(floor(vAsphWorldPos.xz * 10.5));
float asphDist = length(vViewPosition);
float asphNearFade = 1.0 - smoothstep(45.0, 195.0, asphDist);
float asphWeather = (asphMacro - 0.5) * 0.15 + (asphMed - 0.5) * 0.10 + (asphMicro - 0.5) * 0.08 + (asphFine - 0.5) * 0.048 * asphNearFade;
float asphPatch = smoothstep(0.68, 0.74, asphNoise(vAsphWorldPos.xz * 0.042 + vec2(7.2, -3.5))) * 0.082;
// Branching tar-sealed bitumen crack seams across aged tarmac
float crackFieldA = abs(asphNoise(vAsphWorldPos.xz * 0.16 + vec2(asphMed * 1.4, -asphMacro * 1.6)) - 0.5);
float crackFieldB = abs(asphNoise(vAsphWorldPos.xz * 0.31 + vec2(-9.2, 4.7) + vec2(asphMicro * 0.08)) - 0.5);
float crackMask = smoothstep(0.76, 0.90, asphMacro) * asphNearFade;
float asphCrack = max(
  smoothstep(0.015, 0.0025, crackFieldA),
  smoothstep(0.011, 0.0020, crackFieldB) * 0.75
) * crackMask;
// Subtle crushed-quartz mineral sparkle on sunlit/wet close-range road grain
// City tarmac is very dark, so full-strength quartz glints read as white dots there.
float asphGlint = smoothstep(0.968, 0.999, asphHash(floor(vAsphWorldPos.xz * 22.0))) * asphNearFade * ${glintStrength.toFixed(2)};
float asphTrackWear = 0.0;
float asphJoint = 0.0;
${isHighway ? `
// Real 3-lane-per-direction wheel-track polish centered at ±3.0m, ±8.6m, ±14.2m
float az = abs(vAsphWorldPos.z);
float dL1 = min(abs(az - 2.15), abs(az - 3.85));
float dL2 = min(abs(az - 7.75), abs(az - 9.45));
float dL3 = min(abs(az - 13.35), abs(az - 15.05));
float rutDist = min(dL1, min(dL2, dL3));
float wheelRut = smoothstep(0.98, 0.12, rutDist) * (1.0 - smoothstep(16.2, 17.8, az));
asphTrackWear = clamp(wheelRut * (0.72 + 0.28 * asphMacro), 0.0, 1.0);
// Subtle transverse expansion joints every 28m break up flat straight-road monotony
float jointCoord = fract(vAsphWorldPos.x / 28.0);
asphJoint = smoothstep(0.012, 0.002, min(jointCoord, 1.0 - jointCoord)) * 0.15;
// Gentle road-crown shading (brighter subtly at edges, grounded toward lane centers)
float crownShade = (az / 18.0);
asphWeather += (crownShade * crownShade - 0.25) * 0.045;
` : `
// Hong Kong tarmac patch repairs & fine bitumen joints give GLB roads tactile surface grain
float hkJointX = fract(vAsphWorldPos.x / 22.0);
float hkJointZ = fract(vAsphWorldPos.z / 22.0);
asphJoint = max(
  smoothstep(0.010, 0.002, min(hkJointX, 1.0 - hkJointX)),
  smoothstep(0.010, 0.002, min(hkJointZ, 1.0 - hkJointZ))
) * 0.085;
`}
// Grazing view Fresnel factor for realistic asphalt sky-sheen and mirror-like standing puddles
vec3 asphV = normalize(vViewPosition);
vec3 asphUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
float asphFresnel = pow(1.0 - clamp(abs(dot(asphV, asphUpV)), 0.0, 1.0), 4.0);
float asphPuddleMask = 0.0;
float asphDampBorder = 0.0;
float asphOil = 0.0;
if (uWet > 0.04) {
  float puddleField = asphNoise(vAsphWorldPos.xz * 0.055 + vec2(2.4, -7.1)) * 0.60 + asphMed * 0.40;
  float puddleActive = smoothstep(0.05, 0.36, uWet);
  float puddleThresh = 0.60 - uWet * 0.34;
  asphPuddleMask = smoothstep(puddleThresh, puddleThresh + 0.11, puddleField) * puddleActive;
  asphDampBorder = smoothstep(puddleThresh - 0.11, puddleThresh + 0.04, puddleField) * puddleActive;
  // Subtle rainbow oil-film iridescence near damp tire tracks and puddle rims
  asphOil = smoothstep(0.58, 0.88, asphMed) * (asphDampBorder - asphPuddleMask * 0.55) * (0.28 + 0.72 * asphTrackWear) * uWet;
  float oilAngle = asphFresnel * 7.5 + asphMacro * 5.0 + vAsphWorldPos.x * 0.18;
  vec3 oilTint = 0.5 + 0.5 * cos(6.2831 * (oilAngle * 0.25 + vec3(0.0, 0.33, 0.67)));
  diffuseColor.rgb += oilTint * asphOil * 0.045;
  // Subtle liquid ripple highlight shimmer inside puddles
  float rippleWave = sin(vAsphWorldPos.x * 2.7 + uTime * 3.1 + asphFine * 6.2831) * cos(vAsphWorldPos.z * 2.9 - uTime * 2.5);
  diffuseColor.rgb += vec3(0.014, 0.019, 0.028) * (0.5 + 0.5 * rippleWave) * asphPuddleMask * uWet;
}
diffuseColor.rgb *= clamp(0.95 + asphWeather - asphPatch - asphTrackWear * 0.15 - asphJoint - asphCrack * 0.36, 0.62, 1.15);
diffuseColor.rgb += vec3(0.075, 0.078, 0.082) * asphGlint * (0.35 + asphFresnel * 1.1) * (1.0 - asphPuddleMask * 0.82);
diffuseColor.rgb *= mix(1.0, 0.72, asphDampBorder * (1.0 - asphPuddleMask * 0.32));
diffuseColor.rgb *= mix(1.0, 0.71, asphPuddleMask);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float rWeather = (asphMacro - 0.5) * 0.10 + (asphMed - 0.5) * 0.07 + (asphMicro - 0.5) * 0.08;
// Glossy tar-sealed cracks & rubberized wheel-track polish vs crisp matte aggregate
roughnessFactor = clamp(roughnessFactor + rWeather - asphPatch * 0.40 - asphTrackWear * 0.26 * (1.0 - uWet * 0.55) - asphJoint * 0.46 - asphCrack * 0.48 - asphGlint * 0.30, 0.035, 0.96);
if (uWet > 0.04) {
  roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.42, asphDampBorder * 0.78);
  roughnessFactor = mix(roughnessFactor, 0.016, asphPuddleMask);
  // Crisp Fresnel sky-mirror reflection sheen across wet tarmac & standing rain puddles
  float wetSheen = (0.28 + 0.72 * asphFresnel) * uWet;
  diffuseColor.rgb += vec3(0.034, 0.049, 0.074) * asphPuddleMask * wetSheen;
  diffuseColor.rgb += vec3(0.014, 0.020, 0.030) * asphDampBorder * (1.0 - asphPuddleMask) * asphFresnel * uWet;
}`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec2 asphCoatSlope = vec2(0.0);
if (asphNearFade > 0.01) {
  // Subtle distance-faded aggregate micro-tilt on dry road; calm liquid ripples inside standing puddles
  vec2 dryMicroSlope = vec2(
    (asphNoise(vAsphWorldPos.xz * 6.8 + vec2(1.7, 0.0)) - asphNoise(vAsphWorldPos.xz * 6.8 - vec2(1.7, 0.0))),
    (asphNoise(vAsphWorldPos.xz * 6.8 + vec2(0.0, 1.7)) - asphNoise(vAsphWorldPos.xz * 6.8 - vec2(0.0, 1.7)))
  ) * 0.055 * asphNearFade * (1.0 - asphPuddleMask * 0.92);
  vec2 puddleSlope = vec2(0.0);
  if (uWet > 0.05 && asphPuddleMask > 0.01) {
    float wx = vAsphWorldPos.x;
    float wz = vAsphWorldPos.z;
    vec2 windRip = vec2(
      cos(wx * 3.1 + uTime * 2.7) * 0.016 + cos((wx * 0.8 - wz * 0.6) * 5.2 - uTime * 3.6) * 0.010,
      sin(wz * 3.4 - uTime * 2.3) * 0.016 + sin((wx * 0.6 + wz * 0.8) * 5.6 + uTime * 3.2) * 0.010
    );
    vec3 dropA = asphRainRing(vAsphWorldPos.xz, 0.72, uTime);
    vec3 dropB = asphRainRing(vAsphWorldPos.xz + vec2(11.3, 7.1), 1.05, uTime + 1.37);
    puddleSlope = (windRip + (dropA.xy * 0.055 + dropB.xy * 0.042) * smoothstep(0.18, 0.65, uWet)) * asphPuddleMask * asphNearFade * uWet;
    // Gently flatten rough bump inside puddles so sky & neon reflections read razor-clean
    normal = normalize(mix(normal, asphUpV, asphPuddleMask * 0.72 * uWet));
  }
  vec2 totalAsphSlope = dryMicroSlope + puddleSlope;
  vec3 asphPerturbV = (viewMatrix * vec4(-totalAsphSlope.x, 0.0, -totalAsphSlope.y, 0.0)).xyz;
  normal = normalize(normal + asphPerturbV);
  asphCoatSlope = puddleSlope * 1.25;
}`
      )
      // clearcoatNormal is only declared after the base normal chunks, so perturb it there.
      .replace(
        '#include <clearcoat_normal_fragment_maps>',
        `#include <clearcoat_normal_fragment_maps>
#ifdef USE_CLEARCOAT
  clearcoatNormal = normalize(clearcoatNormal + (viewMatrix * vec4(-asphCoatSlope.x, 0.0, -asphCoatSlope.y, 0.0)).xyz);
#endif`
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Draw-call reduction for the Hong Kong GLB: the city is ~2800 separate static meshes, which is the main
 * CPU/driver bottleneck on phones. Opaque static scenery that shares a material is baked (world space) into
 * one mesh per ~160 m map chunk. Frustum culling still works per chunk, materials are the very same objects
 * (day/night/wet updates keep working), and anything that is raycast for road probing, hidden, transparent,
 * mirrored, skinned or huge is left exactly as it was. Visual output is identical.
 */
async function mergeStaticCityMeshes(
  city: THREE.Object3D,
  root: THREE.Group,
  keep: ReadonlySet<THREE.Object3D>,
  sharedGeometries: THREE.BufferGeometry[]
): Promise<{ before: number; after: number; merged: number }> {
  const { mergeGeometries } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  const CHUNK = 160;
  const MAX_SPAN = 160;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const groups = new Map<string, { material: THREE.Material; meshes: THREE.Mesh[]; cast: boolean; recv: boolean; order: number }>();
  let before = 0;
  city.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    before++;
    if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (!mesh.visible || keep.has(mesh) || mesh.userData.hkBoundaryMarker) return;
    let vis = true;
    for (let p: THREE.Object3D | null = mesh.parent; p; p = p.parent) { if (!p.visible) { vis = false; break; } }
    if (!vis || Array.isArray(mesh.material) || !mesh.material) return;
    const mat = mesh.material as THREE.Material;
    if (mat.transparent || (mat as THREE.ShaderMaterial).isShaderMaterial || mat.blending !== THREE.NormalBlending) return;
    const geo = mesh.geometry;
    if (!geo || geo.groups.length > 0 || geo.morphAttributes.position || mesh.matrixWorld.determinant() <= 0) return;
    const pos = geo.getAttribute('position');
    if (!pos || (pos as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || !(pos.array instanceof Float32Array)) return;
    let attrSig = geo.index ? 'i' : 'n';
    for (const name of Object.keys(geo.attributes).sort()) {
      const a = geo.attributes[name];
      if ((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || !(a.array instanceof Float32Array) || a.normalized) return;
      attrSig += `|${name}:${a.itemSize}`;
    }
    if (!geo.boundingBox) geo.computeBoundingBox();
    box.copy(geo.boundingBox as THREE.Box3).applyMatrix4(mesh.matrixWorld);
    if (box.isEmpty()) return;
    box.getSize(size);
    if (Math.max(size.x, size.z) > MAX_SPAN) return;
    const cx = Math.floor((box.min.x + box.max.x) / 2 / CHUNK);
    const cz = Math.floor((box.min.z + box.max.z) / 2 / CHUNK);
    const key = `${mat.uuid}#${cx}#${cz}#${attrSig}#${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}#${mesh.renderOrder}`;
    let g = groups.get(key);
    if (!g) {
      g = { material: mat, meshes: [], cast: mesh.castShadow, recv: mesh.receiveShadow, order: mesh.renderOrder };
      groups.set(key, g);
    }
    g.meshes.push(mesh);
  });

  let merged = 0;
  const removed = new Set<THREE.Mesh>();
  const created: THREE.BufferGeometry[] = [];
  groups.forEach((g, key) => {
    if (g.meshes.length < 2) return;
    const parts = g.meshes.map((m) => {
      const c = m.geometry.clone();
      c.applyMatrix4(m.matrixWorld);
      return c;
    });
    let geo: THREE.BufferGeometry | null = null;
    try { geo = mergeGeometries(parts, false); } catch { geo = null; }
    parts.forEach((c) => c.dispose());
    if (!geo) return;
    geo.computeBoundingBox();
    const ctr = new THREE.Vector3();
    (geo.boundingBox as THREE.Box3).getCenter(ctr);
    geo.translate(-ctr.x, -ctr.y, -ctr.z);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const out = new THREE.Mesh(geo, g.material);
    out.position.copy(ctr);
    out.updateMatrix();
    out.name = `hk_static_${key.split('#').slice(1, 3).join('_')}`;
    out.castShadow = g.cast;
    out.receiveShadow = g.recv;
    out.renderOrder = g.order;
    out.frustumCulled = true;
    root.add(out);
    g.meshes.forEach((m) => { m.parent?.remove(m); removed.add(m); });
    created.push(geo);
    merged++;
  });

  if (removed.size > 0) {
    const stillUsed = new Set<THREE.BufferGeometry>();
    root.traverse((obj) => { const m = obj as THREE.Mesh; if (m.isMesh && m.geometry) stillUsed.add(m.geometry); });
    for (let i = sharedGeometries.length - 1; i >= 0; i--) {
      if (!stillUsed.has(sharedGeometries[i])) { sharedGeometries[i].dispose(); sharedGeometries.splice(i, 1); }
    }
    sharedGeometries.push(...created);
  }
  let after = 0;
  root.traverse((obj) => { if ((obj as THREE.Mesh).isMesh) after++; });
  return { before, after, merged };
}

// Classified by looking at each material's texture in assets/hongkong_city.glb.
const HK_ASPHALT_MATERIALS = new Set([46, 47, 48, 64, 71].map((n) => `material_041_${n}`));
const HK_PAVING_MATERIALS = new Set([26, 44, 45, 80].map((n) => `material_041_${n}`));
const HK_GLASS_MATERIALS = new Set([52, 84].map((n) => `material_041_${n}`));
const WALL_STEP_HEIGHT = 0.3;
const WALL_SLAB_M = 8;

/**
 * Turns one steep triangle into 2D wall segments whose height range is the height of the triangle *in that
 * stretch*. Giving every piece the whole triangle's range made long sloped parapets and ramp sides block
 * roads far above or below them (invisible walls).
 */
function pushWallTriangle(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  push: (ax: number, az: number, bx: number, bz: number, minY: number, maxY: number) => void
) {
  let from = a;
  let to = b;
  let span = Math.hypot(b.x - a.x, b.z - a.z);
  const bc = Math.hypot(c.x - b.x, c.z - b.z);
  const ca = Math.hypot(a.x - c.x, a.z - c.z);
  if (bc > span) { from = b; to = c; span = bc; }
  if (ca > span) { from = c; to = a; span = ca; }
  if (span < 1e-6) return;
  const ux = (to.x - from.x) / span;
  const uz = (to.z - from.z) / span;
  const pts = [a, b, c].map((p) => ({
    u: (p.x - from.x) * ux + (p.z - from.z) * uz,
    v: (p.z - from.z) * ux - (p.x - from.x) * uz,
    y: p.y,
  }));
  const u0 = Math.min(pts[0].u, pts[1].u, pts[2].u);
  const u1 = Math.max(pts[0].u, pts[1].u, pts[2].u);
  const slabs = Math.max(1, Math.ceil((u1 - u0) / WALL_SLAB_M));
  for (let s = 0; s < slabs; s++) {
    const lo = u0 + ((u1 - u0) * s) / slabs;
    const hi = u0 + ((u1 - u0) * (s + 1)) / slabs;
    let minY = Infinity;
    let maxY = -Infinity;
    let vSum = 0;
    let n = 0;
    const take = (v: number, y: number) => {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      vSum += v;
      n++;
    };
    for (let i = 0; i < 3; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % 3];
      if (p.u >= lo - 1e-6 && p.u <= hi + 1e-6) take(p.v, p.y);
      for (const cut of [lo, hi]) {
        if ((p.u - cut) * (q.u - cut) < 0) {
          const t = (cut - p.u) / (q.u - p.u);
          take(p.v + (q.v - p.v) * t, p.y + (q.y - p.y) * t);
        }
      }
    }
    if (!n) continue;
    const v = vSum / n;
    push(
      from.x + ux * lo - uz * v, from.z + uz * lo + ux * v,
      from.x + ux * hi - uz * v, from.z + uz * hi + ux * v,
      minY, maxY
    );
  }
}

async function buildHongKongWorld(
  scene: THREE.Scene,
  onProgress?: (pct: number, stageAr: string) => void
): Promise<TrackWorld | null> {
  onProgress?.(18, 'جاري تحميل خريطة هونج كونج الأصلية...');
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = configureSafeGltfTextures(new GLTFLoader());

  // One full download cached in memory (no Range probe: a cached 4-byte partial response made
  // GLTFLoader fail with "Invalid DataView length 12").
  let buffer: ArrayBuffer | null = hongKongGlbBufferCache;
  if (!buffer) {
    const assetBase = resolveAssetBase('assets');
    const modelsBase = resolveAssetBase('models');
    const candidates = [
      new URL('hongkong_city.glb', assetBase).href,
      new URL('hongkong_city.glb', modelsBase).href,
    ];
    for (const url of candidates) {
      for (const cacheMode of ['default', 'reload'] as const) {
        try {
          const res = await fetch(url, { cache: cacheMode });
          if (!res.ok) continue;
          const total = Number(res.headers.get('content-length')) || 0;
          let data: Uint8Array;
          if (res.body && total > 0) {
            const reader = res.body.getReader();
            data = new Uint8Array(total);
            let got = 0;
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              if (got + value.length > data.length) {
                const bigger = new Uint8Array(Math.max(data.length * 2, got + value.length));
                bigger.set(data.subarray(0, got));
                data = bigger;
              }
              data.set(value, got);
              got += value.length;
              const pct = Math.min(1, got / total);
              onProgress?.(20 + pct * 55, `جاري تحميل خريطة هونج كونج الأصلية... ${Math.round(pct * 100)}%`);
            }
            data = data.subarray(0, got);
          } else {
            data = new Uint8Array(await res.arrayBuffer());
          }
          if (data.length > 12 && data[0] === 0x67 && data[1] === 0x6c && data[2] === 0x54 && data[3] === 0x46) {
            buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
            hongKongGlbBufferCache = buffer;
            break;
          }
        } catch (err) {
          if (cacheMode === 'reload') {
            console.warn('Hong Kong city GLB download failed:', url, err);
          }
        }
      }
      if (buffer) break;
    }
  } else {
    onProgress?.(72, 'جاري تجهيز خريطة هونج كونج الأصلية...');
  }
  if (!buffer) {
    console.warn('Hong Kong city GLB unavailable; falling back to built-in skyline.');
    return null;
  }

  let gltf: import('three/examples/jsm/loaders/GLTFLoader.js').GLTF;
  try {
    gltf = await loader.parseAsync(buffer, '');
  } catch (err) {
    console.warn('Hong Kong city GLB failed to parse; using built-in skyline:', err);
    hongKongGlbBufferCache = null;
    return null;
  }

  onProgress?.(78, 'جاري تجهيز مسارات وطرق هونج كونج...');
  const root = new THREE.Group();
  root.name = 'HongKongRaceWorld';

  const city = gltf.scene;
  city.name = 'HongKongCityEnvironment';
  city.scale.setScalar(HONG_KONG_SCALE);
  city.position.set(
    -HONG_KONG_SPAWN_RAW.x,
    -HONG_KONG_SPAWN_RAW.y,
    -HONG_KONG_SPAWN_RAW.z
  );
  root.add(city);

  // Procedural Victoria Harbour water surface with layered ripples (zero external assets).
  const hkHarborCanvas = document.createElement('canvas');
  hkHarborCanvas.width = 512;
  hkHarborCanvas.height = 512;
  const hkHarborCtx = hkHarborCanvas.getContext('2d');
  if (hkHarborCtx) {
    hkHarborCtx.fillStyle = '#092434';
    hkHarborCtx.fillRect(0, 0, 512, 512);
    let hSeed = 19412;
    for (let i = 0; i < 420; i++) {
      hSeed = (hSeed * 1664525 + 1013904223) | 0;
      const wx = (hSeed >>> 16) & 511;
      hSeed = (hSeed * 1664525 + 1013904223) | 0;
      const wy = (hSeed >>> 16) & 511;
      hSeed = (hSeed * 1664525 + 1013904223) | 0;
      const len = 28 + ((hSeed >>> 8) & 63);
      const bright = (i & 3) === 0;
      hkHarborCtx.fillStyle = bright ? 'rgba(130, 195, 225, 0.14)' : 'rgba(18, 72, 98, 0.28)';
      hkHarborCtx.fillRect(wx, wy, len, 2 + (i & 1));
    }
  }
  const hkHarborTex = new THREE.CanvasTexture(hkHarborCanvas);
  hkHarborTex.colorSpace = THREE.SRGBColorSpace;
  hkHarborTex.wrapS = THREE.RepeatWrapping;
  hkHarborTex.wrapT = THREE.RepeatWrapping;
  hkHarborTex.repeat.set(36, 36);

  const harborGeo = new THREE.PlaneGeometry(8000, 8000);
  harborGeo.rotateX(-Math.PI / 2);
  const harborMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: hkHarborTex,
    roughness: 0.22,
    metalness: 0.42,
    envMapIntensity: 1.35,
  });
  const harborSkirt = new THREE.Mesh(harborGeo, harborMat);
  harborSkirt.position.set(0, -48, 0);
  harborSkirt.receiveShadow = true;
  root.add(harborSkirt);

  // Crisp procedural red-and-white reflective chevron texture for untextured red barrier strips.
  const hkChevronCanvas = document.createElement('canvas');
  hkChevronCanvas.width = 256;
  hkChevronCanvas.height = 64;
  const hkChevCtx = hkChevronCanvas.getContext('2d');
  if (hkChevCtx) {
    hkChevCtx.fillStyle = '#c8102e';
    hkChevCtx.fillRect(0, 0, 256, 64);
    hkChevCtx.fillStyle = '#f4f6f9';
    for (let x = -64; x < 320; x += 64) {
      hkChevCtx.beginPath();
      hkChevCtx.moveTo(x, 64);
      hkChevCtx.lineTo(x + 28, 64);
      hkChevCtx.lineTo(x + 56, 32);
      hkChevCtx.lineTo(x + 28, 0);
      hkChevCtx.lineTo(x, 0);
      hkChevCtx.lineTo(x + 28, 32);
      hkChevCtx.closePath();
      hkChevCtx.fill();
    }
    hkChevCtx.fillStyle = 'rgba(15, 20, 28, 0.35)';
    hkChevCtx.fillRect(0, 0, 256, 5);
    hkChevCtx.fillRect(0, 59, 256, 5);
  }
  const hkChevronTex = new THREE.CanvasTexture(hkChevronCanvas);
  hkChevronTex.colorSpace = THREE.SRGBColorSpace;
  hkChevronTex.wrapS = THREE.RepeatWrapping;
  hkChevronTex.wrapT = THREE.ClampToEdgeWrapping;
  hkChevronTex.repeat.set(6, 1);

  scene.add(root);
  root.updateMatrixWorld(true);

  const sharedGeometries: THREE.BufferGeometry[] = [harborGeo];
  const sharedMaterials = new Set<THREE.Material>([harborMat]);
  const diffuseTextures = new Set<THREE.Texture>([hkHarborTex, hkChevronTex]);
  const chevronMats: THREE.MeshStandardMaterial[] = [];
  const CELL_SIZE = 40;
  const surfaceGrid = new Map<number, THREE.Mesh[]>();
  const surfaceKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  const allBounds = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  const tmpSize = new THREE.Vector3();

  let lastWetness = 0;
  let lastRoadTime = 0;
  const roadMats: { mat: THREE.MeshStandardMaterial; baseRough: number; baseEnv: number; uniforms?: { uWet: { value: number }; uTime: { value: number } } }[] = [];
  city.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) sharedGeometries.push(mesh.geometry);
    const nodeName = `${mesh.parent?.name ?? ''} ${mesh.name}`;
    // The GLB carries 28 red-and-white chevron boards (8 m tall) at the outskirts. They have no collision, so
    // leaving them visible made cars appear to drive through walls: hide them. The play area is limited by an
    // invisible, soft boundary instead (see playAreaEdge).
    if (/chevron/i.test(nodeName)) {
      mesh.visible = false;
      mesh.userData.hkBoundaryMarker = true;
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => { if (m) sharedMaterials.add(m); });
      return;
    }
    const isBackdrop = /backdrop/i.test(nodeName);
    const isRoadMark = /road.?mark|lane.?mark|decal|stripe|zebra|crosswalk|arrow/i.test(nodeName);
    const isChevronStrip = /chevron|red.?strip|warning.?strip/i.test(nodeName);
    const isBarrier = /barrier|guardrail|parapet|jersey|median/i.test(nodeName) && !isChevronStrip && !isRoadMark;
    const isSidewalkOrCurb = /sidewalk|pavement|curb|kerb|plaza/i.test(nodeName);
    const isBridgeOrRoad = /bridge|road|asphalt|deck|ramp|highway|overpass|street|tunnel|junction/i.test(nodeName) && !isRoadMark;
    const isProp = /prop_/i.test(nodeName) && !isBridgeOrRoad && !isBarrier && !isChevronStrip && !isRoadMark;
    const nameGlass = /glass|window/i.test(nodeName);

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      if (!m) return;
      sharedMaterials.add(m);
      const std = m as THREE.MeshStandardMaterial;
      // The GLB's node names are generic ("unit_*", "prop_*"); only the material tells what a surface is.
      const isAsphalt = HK_ASPHALT_MATERIALS.has(m.name);
      const isPaving = isSidewalkOrCurb || HK_PAVING_MATERIALS.has(m.name);
      const isGlass = nameGlass || HK_GLASS_MATERIALS.has(m.name);
      const isRoad = isBridgeOrRoad || isAsphalt;
      const isCoarseAniso = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches) ? 4 : 8;
      for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.emissiveMap]) {
        if (!tex) continue;
        if (tex === std.map || tex === std.emissiveMap) tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = Math.min(isCoarseAniso, Math.max(tex.anisotropy || 1, isCoarseAniso));
        diffuseTextures.add(tex);
      }
      // Preserve doubleSided flag from the original Hong Kong GLB so thin facades, signs,
      // and bridge undersides never disappear when viewed from reverse angles.
      if (std.side !== THREE.DoubleSide && (isRoad || isBarrier || isChevronStrip || isRoadMark || std.transparent || std.alphaTest > 0)) {
        std.side = THREE.DoubleSide;
      }
      if (isRoadMark) {
        // Bond painted lane lines crisply to asphalt without flickering or z-fighting
        std.polygonOffset = true;
        std.polygonOffsetFactor = -2;
        std.polygonOffsetUnits = -2;
        std.roughness = Math.max(0.56, Math.min(0.78, std.roughness || 0.66));
        std.metalness = 0.02;
        std.envMapIntensity = 0.55;
        std.needsUpdate = true;
      } else if (isChevronStrip) {
        if (!std.map) {
          std.map = hkChevronTex;
          std.color.setHex(0xffffff);
        }
        std.roughness = 0.42;
        std.metalness = 0.08;
        std.envMapIntensity = 0.72;
        std.emissive.setHex(0x881120);
        std.emissiveIntensity = 0.04;
        std.needsUpdate = true;
        if (!chevronMats.includes(std)) chevronMats.push(std);
      } else if (isBarrier) {
        // Authentic concrete Jersey barriers / galvanized steel guardrails (not glowing red strips)
        std.roughness = Math.max(0.68, Math.min(0.92, std.roughness || 0.78));
        std.metalness = std.map ? Math.min(std.metalness || 0.12, 0.36) : 0.14;
        std.envMapIntensity = 0.68;
        std.emissive.setHex(0x000000);
        std.emissiveIntensity = 0;
        std.needsUpdate = true;
      } else if (isPaving) {
        std.roughness = Math.max(0.84, Math.min(0.96, std.roughness || 0.89));
        std.metalness = 0.02;
        std.envMapIntensity = 0.48;
        std.needsUpdate = true;
      } else if (isGlass) {
        std.roughness = Math.min(Math.max(std.roughness || 0.14, 0.08), 0.22);
        std.metalness = Math.max(Math.min(std.metalness || 0.52, 0.68), 0.44);
        if (!std.map && std.color && std.color.getHex() < 0x1a222c) {
          std.color.setHex(0x3e5468);
        }
        std.envMapIntensity = 0.98;
      } else if (isRoad) {
        // Realistic matte mineral asphalt by day; wet sheen & puddles drive reflections in rain
        const baseRough = Math.max(0.78, Math.min(0.95, std.roughness || 0.88));
        std.roughness = baseRough;
        std.metalness = Math.min(std.metalness || 0.02, 0.03);
        std.envMapIntensity = 0.72;
        if (!roadMats.some((r) => r.mat === std)) {
          const uniforms = attachAsphaltRealismShader(std, false, 0.12);
          roadMats.push({ mat: std, baseRough, baseEnv: 0.72, uniforms });
        }
      } else {
        std.envMapIntensity = Math.min(Math.max(std.envMapIntensity || 0.7, 0.55), 0.76);
      }
    });

    tmpBox.setFromObject(mesh);
    if (tmpBox.isEmpty()) return;
    tmpBox.getSize(tmpSize);
    if (!isBackdrop) allBounds.union(tmpBox);

    const isFlatRoad = tmpSize.y < 14 && (tmpSize.x * tmpSize.z) > 250;
    const isCoarseMobile = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    mesh.receiveShadow = true;
    mesh.castShadow = !isCoarseMobile && !isBackdrop && !isFlatRoad && !isProp && !isChevronStrip && !isRoadMark;
    mesh.frustumCulled = true;

    // Index drivable road/bridge/ramp meshes (skip backdrop, decorative decals, barriers & pure building facades
    // so raycasts never snap cars upward onto guardrails or skyscraper ledges).
    const isPureBuilding = /building|tower|skyscraper|facade|roof/i.test(nodeName) && !isBridgeOrRoad;
    if (!isBackdrop && !isChevronStrip && !isRoadMark && !isBarrier && !isPureBuilding && (!isProp || isBridgeOrRoad)) {
      const gx0 = Math.floor(tmpBox.min.x / CELL_SIZE);
      const gx1 = Math.floor(tmpBox.max.x / CELL_SIZE);
      const gz0 = Math.floor(tmpBox.min.z / CELL_SIZE);
      const gz1 = Math.floor(tmpBox.max.z / CELL_SIZE);
      if ((gx1 - gx0 + 1) * (gz1 - gz0 + 1) <= 1024) {
        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gz = gz0; gz <= gz1; gz++) {
            const key = surfaceKey(gx, gz);
            let bucket = surfaceGrid.get(key);
            if (!bucket) {
              bucket = [];
              surfaceGrid.set(key, bucket);
            }
            bucket.push(mesh);
          }
        }
      }
    }
  });

  // ---- Solid wall collision index: buildings, bridge piers/parapets, and red chevron strips ----
  const WALL_CELL = 8;
  const wallSegs: number[] = []; // ax, az, bx, bz, minY, maxY per segment
  const wallHash = new Map<number, number[]>();
  const wallKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  const pushWallSeg = (ax: number, az: number, bx: number, bz: number, minY: number, maxY: number) => {
    const dx = bx - ax;
    const dz = bz - az;
    const d = Math.hypot(dx, dz);
    if (d < 0.12 || d > 2000) return;
    // Long facade/bridge-side edges used to be dropped outright (>140m), creating
    // large collision holes. Split them into short, spatially-indexed segments.
    const pieces = Math.max(1, Math.ceil(d / 8));
    for (let part = 0; part < pieces; part++) {
      const t0 = part / pieces;
      const t1 = (part + 1) / pieces;
      const sx = ax + dx * t0, sz = az + dz * t0;
      const ex = ax + dx * t1, ez = az + dz * t1;
      const sid = wallSegs.length / 6;
      wallSegs.push(sx, sz, ex, ez, minY, maxY);
      const c0x = Math.floor(Math.min(sx, ex) / WALL_CELL);
      const c1x = Math.floor(Math.max(sx, ex) / WALL_CELL);
      const c0z = Math.floor(Math.min(sz, ez) / WALL_CELL);
      const c1z = Math.floor(Math.max(sz, ez) / WALL_CELL);
      for (let cx = c0x; cx <= c1x; cx++) {
        for (let cz = c0z; cz <= c1z; cz++) {
          const key = wallKey(cx, cz);
          let list = wallHash.get(key);
          if (!list) { list = []; wallHash.set(key, list); }
          list.push(sid);
        }
      }
    }
  };
  {
    const va = new THREE.Vector3();
    const vb = new THREE.Vector3();
    const vc = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    city.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry || !mesh.visible || mesh.userData.hkBoundaryMarker) return;
      const nodeName = `${mesh.parent?.name ?? ''} ${mesh.name}`;
      // Skip hidden outskirt chevron boards, distant backdrop and flat painted decals/road markings only.
      // Keep ALL buildings, bridge piers, abutments, concrete walls, parapets & guardrails solid!
      const isActualBarrier = /barrier|guardrail|parapet|wall|fence|rail|pier|abut/i.test(nodeName);
      if (/backdrop/i.test(nodeName)) return;
      if (!isActualBarrier && /road.?mark|lane.?mark|decal|paint|zebra|arrow/i.test(nodeName)) return;
      const pos = mesh.geometry.getAttribute('position');
      if (!pos) return;
      const index = mesh.geometry.getIndex();
      const triCount = index ? index.count / 3 : pos.count / 3;
      // root.updateMatrixWorld(true) was already run before traversal; avoid expensive redundant calls per mesh.
      const m = mesh.matrixWorld;
      for (let t = 0; t < triCount; t++) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
        va.fromBufferAttribute(pos, i0).applyMatrix4(m);
        vb.fromBufferAttribute(pos, i1).applyMatrix4(m);
        vc.fromBufferAttribute(pos, i2).applyMatrix4(m);
        e1.subVectors(vb, va);
        e2.subVectors(vc, va);
        nrm.crossVectors(e1, e2);
        const len = nrm.length();
        if (len < 1e-6) continue;
        // Exclude flat road/roof triangles; keep building walls, sloped Jersey barriers, arched tunnel walls, piers & parapets.
        if (Math.abs(nrm.y / len) > 0.78) continue;
        const minY = Math.min(va.y, vb.y, vc.y);
        const maxY = Math.max(va.y, vb.y, vc.y);
        if (maxY - minY < 0.22) continue;
        pushWallTriangle(va, vb, vc, pushWallSeg);
      }
    });
  }
  // Zero-allocation duplicate guard so segments spanning multiple spatial cells are tested once per query.
  const wallSeen = new Uint32Array(Math.max(1, wallSegs.length / 6));
  let wallStamp = 0;
  const wallHit: NonNullable<TrackWorld['wallHit']> = (x, z, r, yBottom, prevX, prevZ) => {
    wallStamp++;
    if (wallStamp >= 0xffffffff) {
      wallSeen.fill(0);
      wallStamp = 1;
    }
    const c0x = Math.floor((x - r) / WALL_CELL);
    const c1x = Math.floor((x + r) / WALL_CELL);
    const c0z = Math.floor((z - r) / WALL_CELL);
    const c1z = Math.floor((z + r) / WALL_CELL);
    let bestPen = 0;
    let bnx = 0;
    let bnz = 0;
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const list = wallHash.get(wallKey(cx, cz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const sid = list[k];
          if (wallSeen[sid] === wallStamp) continue;
          wallSeen[sid] = wallStamp;
          const o = sid * 6;
          // Proper vertical separation: prevents cars under a bridge from colliding with upper parapets,
          // and cars on a bridge deck from colliding with lower-road walls, while catching tall vans/buses.
          // Anything lower than WALL_STEP_HEIGHT is a kerb the wheels can mount, not a wall.
          if (wallSegs[o + 5] < yBottom + WALL_STEP_HEIGHT || wallSegs[o + 4] > yBottom + 2.85) continue;
          const ax = wallSegs[o], az = wallSegs[o + 1];
          const dx = wallSegs[o + 2] - ax, dz = wallSegs[o + 3] - az;
          const l2 = dx * dx + dz * dz;
          let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = ax + dx * t, qz = az + dz * t;
          let nx = x - qx, nz = z - qz;
          const distSq = nx * nx + nz * nz;
          if (distSq >= r * r) continue;
          const dist = Math.sqrt(distSq);
          if (dist < 1e-4) {
            nx = prevX - qx; nz = prevZ - qz;
            let dl = Math.hypot(nx, nz);
            if (dl < 1e-4) {
              nx = -dz; nz = dx;
              dl = Math.hypot(nx, nz) || 1;
              if ((x - prevX) * nx + (z - prevZ) * nz > 0) { nx = -nx; nz = -nz; }
            }
            nx /= dl; nz /= dl;
          } else {
            nx /= dist; nz /= dist;
          }
          const pen = r - dist;
          if (pen > bestPen) { bestPen = pen; bnx = nx; bnz = nz; }
        }
      }
    }
    return bestPen > 0 ? { nx: bnx, nz: bnz, pen: bestPen } : null;
  };

  // Reusable raycaster, cached static normal matrices & zero-GC per-frame sample cache.
  const raycaster = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDown = new THREE.Vector3(0, -1, 0);
  const rayUp = new THREE.Vector3(0, 1, 0);
  const hitNormal = new THREE.Vector3();
  const meshNormalCache = new WeakMap<THREE.Object3D, THREE.Matrix3>();
  const meshRoadNameCache = new WeakMap<THREE.Object3D, boolean>();
  const rayHits: THREE.Intersection[] = [];
  const SEAM_OFFSETS_TIGHT: ReadonlyArray<readonly [number, number]> = [
    [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35],
  ];
  const SEAM_OFFSETS_WIDE: ReadonlyArray<readonly [number, number]> = [
    [0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75],
  ];
  const ROAD_NAME_RE = /bridge|road|asphalt|deck|ramp|highway|overpass|street|tunnel|junction/i;
  const getCachedNormalMat = (obj: THREE.Object3D): THREE.Matrix3 => {
    let m = meshNormalCache.get(obj);
    if (!m) {
      m = new THREE.Matrix3().getNormalMatrix(obj.matrixWorld);
      meshNormalCache.set(obj, m);
    }
    return m;
  };
  const isRoadNameMesh = (obj: THREE.Object3D): boolean => {
    let ok = meshRoadNameCache.get(obj);
    if (ok === undefined) {
      ok = ROAD_NAME_RE.test(`${obj.parent?.name ?? ''} ${obj.name}`);
      meshRoadNameCache.set(obj, ok);
    }
    return ok;
  };
  const SAMPLE_CACHE_CAP = 64;
  const sCacheX = new Float64Array(SAMPLE_CACHE_CAP);
  const sCacheZ = new Float64Array(SAMPLE_CACHE_CAP);
  const sCacheRef = new Float64Array(SAMPLE_CACHE_CAP);
  const sCacheVal = new Float64Array(SAMPLE_CACHE_CAP);
  const sCacheHit = new Uint8Array(SAMPLE_CACHE_CAP);
  let sCacheLen = 0;
  let sCacheCursor = 0;
  const resetSampleCache = () => {
    sCacheLen = 0;
    sCacheCursor = 0;
  };

  const sampleRoadRay = (x: number, z: number, refY: number, upPad: number, maxDrop: number): number | null => {
    const bucket = surfaceGrid.get(surfaceKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    if (!bucket || bucket.length === 0) return null;
    rayOrigin.set(x, refY + upPad, z);
    raycaster.set(rayOrigin, rayDown);
    raycaster.near = 0;
    raycaster.far = upPad + maxDrop;
    rayHits.length = 0;
    raycaster.intersectObjects(bucket, false, rayHits);
    let bestUpY: number | null = null;
    let bestUpScore = Infinity;
    let bestFlippedY: number | null = null;
    let bestFlippedScore = Infinity;
    for (let i = 0; i < rayHits.length; i++) {
      const hit = rayHits[i];
      if (!hit.face) continue;
      hitNormal.copy(hit.face.normal).applyMatrix3(getCachedNormalMat(hit.object)).normalize();
      if (Math.abs(hitNormal.y) < 0.55) continue;
      const dy = hit.point.y - refY;
      // Strongly prefer the current road deck over overhead bridges AND nearby raised curb/median lips.
      const score = dy > 1.5 ? Math.abs(dy) * 4.5 : dy > 0.65 ? Math.abs(dy) * 2.8 : Math.abs(dy);
      if (hitNormal.y > 0.55 && score < bestUpScore) {
        bestUpScore = score;
        bestUpY = hit.point.y;
      } else if (hitNormal.y < -0.55 && Math.abs(dy) <= 1.2 && score < bestFlippedScore && isRoadNameMesh(hit.object)) {
        // Only accept an inverted face when it lies directly at the car's road level
        // (single-sided flipped GLB road mesh), never overhead bridge undersides/ceilings.
        bestFlippedScore = score;
        bestFlippedY = hit.point.y;
      }
    }
    return bestUpY !== null ? bestUpY : bestFlippedY;
  };

  const sampleBestSeamOffset = (x: number, z: number, refY: number, offsets: ReadonlyArray<readonly [number, number]>): number | null => {
    let bestY: number | null = null;
    let bestDy = Infinity;
    let agreeSum = 0;
    let agreeN = 0;
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i];
      const near = sampleRoadRay(x + off[0], z + off[1], refY, 2.4, 8.0);
      if (near === null) continue;
      const dy = Math.abs(near - refY);
      if (dy < bestDy) {
        bestDy = dy;
        bestY = near;
      }
    }
    if (bestY === null) return null;
    // Average matching neighbors across hairline seams so height glides cleanly without pops
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i];
      const near = sampleRoadRay(x + off[0], z + off[1], refY, 2.4, 8.0);
      if (near !== null && Math.abs(near - bestY) < 0.16) {
        agreeSum += near;
        agreeN++;
      }
    }
    return agreeN > 0 ? agreeSum / agreeN : bestY;
  };

  const sampleRoadY = (x: number, z: number, refY: number): number | null => {
    for (let i = 0; i < sCacheLen; i++) {
      if (
        Math.abs(x - sCacheX[i]) < 0.08 &&
        Math.abs(z - sCacheZ[i]) < 0.08 &&
        Math.abs(refY - sCacheRef[i]) < 0.5
      ) {
        return sCacheHit[i] ? sCacheVal[i] : null;
      }
    }
    // Primary sample: allows climbing steep ramps (~3.2m) while staying planted across slopes/bridges (~32m).
    let result: number | null = sampleRoadRay(x, z, refY, 3.2, 32.0);
    if (result === null) {
      // Two-ring closest-height seam bridge prevents hairline gaps from snapping cars onto raised curbs.
      result = sampleBestSeamOffset(x, z, refY, SEAM_OFFSETS_TIGHT);
    }
    if (result === null) {
      result = sampleBestSeamOffset(x, z, refY, SEAM_OFFSETS_WIDE);
    }
    if (result === null) {
      // Deep downward rescue ray so falling off an elevated deck lands on lower road/harbor instead of floating.
      result = sampleRoadRay(x, z, refY, 1.5, 90.0);
    }
    const slot = sCacheCursor;
    sCacheX[slot] = x;
    sCacheZ[slot] = z;
    sCacheRef[slot] = refY;
    if (result !== null) {
      sCacheHit[slot] = 1;
      sCacheVal[slot] = result;
    } else {
      sCacheHit[slot] = 0;
      sCacheVal[slot] = 0;
    }
    sCacheCursor = (slot + 1) % SAMPLE_CACHE_CAP;
    if (sCacheLen < SAMPLE_CACHE_CAP) sCacheLen++;
    return result;
  };

  const sampleCeilingY = (x: number, z: number, fromY: number): number | null => {
    const bucket = surfaceGrid.get(surfaceKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    if (!bucket || bucket.length === 0) return null;
    rayOrigin.set(x, fromY + 0.25, z);
    raycaster.set(rayOrigin, rayUp);
    raycaster.near = 0;
    // Detect both low tunnel ceilings (~4m) AND elevated bridge/overpass undersides (~6–12m)
    raycaster.far = 12.0;
    rayHits.length = 0;
    raycaster.intersectObjects(bucket, false, rayHits);
    let bestY: number | null = null;
    for (let i = 0; i < rayHits.length; i++) {
      const hit = rayHits[i];
      if (!hit.face) continue;
      hitNormal.copy(hit.face.normal).applyMatrix3(getCachedNormalMat(hit.object)).normalize();
      if (Math.abs(hitNormal.y) < 0.55) continue;
      if (hit.point.y <= fromY + 0.8) continue;
      if (bestY === null || hit.point.y < bestY) bestY = hit.point.y;
    }
    return bestY;
  };

  // Refine every waypoint's exact elevation against the actual Hong Kong GLB asphalt.
  const rawWaypoints = createMapWaypoints('hongkong');
  const waypoints: { x: number; y: number; z: number }[] = rawWaypoints.map((wp) => {
    const approxY = wp.y ?? 0;
    const hitY = sampleRoadY(wp.x, wp.z, approxY);
    return { x: wp.x, y: hitY ?? approxY, z: wp.z };
  });

  // Compute safe start heading pointing straight down the first Hong Kong road segment.
  const firstWp = waypoints[0] ?? { x: 0, y: 0, z: 0 };
  const secondWp = waypoints[1] ?? { x: 1, y: 0, z: 0 };
  const startHeading = Math.atan2(-(secondWp.x - firstWp.x), -(secondWp.z - firstWp.z));

  // Invisible, soft play-area limit: inside the road loop everything is open; outside, the car may go
  // a margin beyond the loop (the old chevron boards stood within ~85 m of it).
  const edgeOut = { d: 0, nx: 0, nz: 0 };
  const playAreaEdge: NonNullable<TrackWorld['playAreaEdge']> = (x, z) => {
    const n = waypoints.length;
    let inside = false;
    let bestD2 = Infinity;
    let bx = 0;
    let bz = 0;
    for (let i = 0; i < n; i++) {
      const a = waypoints[i];
      const b = waypoints[(i + 1) % n];
      if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - a.x) * dx + (z - a.z) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - (a.x + dx * t);
      const ez = z - (a.z + dz * t);
      const d2 = ex * ex + ez * ez;
      if (d2 < bestD2) { bestD2 = d2; bx = ex; bz = ez; }
    }
    const d = Math.sqrt(bestD2);
    const inv = d > 1e-6 ? 1 / d : 0;
    edgeOut.d = inside ? 0 : d;
    edgeOut.nx = bx * inv;
    edgeOut.nz = bz * inv;
    return edgeOut;
  };

  const cityBounds = allBounds.isEmpty()
    ? { minX: -900, maxX: 900, minZ: -900, maxZ: 900 }
    : {
        minX: allBounds.min.x,
        maxX: allBounds.max.x,
        minZ: allBounds.min.z,
        maxZ: allBounds.max.z,
      };

  // Static scenery is merged per material/chunk for rendering. The original meshes that road/ceiling probes
  // raycast (surfaceGrid) are only detached from the scene graph: they keep their final matrixWorld and
  // geometry, and Raycaster ignores visibility/parenting, so physics sampling is byte-for-byte unchanged.
  try {
    const stats = await mergeStaticCityMeshes(city, root, new Set<THREE.Object3D>(), sharedGeometries);
    root.userData.hkMerge = stats;
  } catch (err) {
    console.warn('Hong Kong static mesh merge skipped:', err);
  }
  root.updateMatrixWorld(true);
  root.traverse((obj) => { obj.matrixAutoUpdate = false; });
  onProgress?.(98, 'اكتمل تجهيز خريطة هونج كونج!');

  return {
    mapId: 'hongkong',
    nameAr: 'هونج كونج',
    waypoints,
    getRoadSurfaceAt: (x, z, maxDistance = 60, referenceY = 0) => {
      const y = sampleRoadY(x, z, referenceY);
      if (y !== null) return { distance: 0, y };
      if (
        x >= cityBounds.minX &&
        x <= cityBounds.maxX &&
        z >= cityBounds.minZ &&
        z <= cityBounds.maxZ &&
        maxDistance >= 10
      ) {
        // Fallback floor clamp (harbor level) so cars never float indefinitely if off a mesh edge.
        return { distance: 6, y: Math.max(-48, referenceY - 4) };
      }
      return null;
    },
    getRenderedRoadY: (x, z, fromY) => sampleRoadY(x, z, fromY),
    getCeilingY: (x, z, fromY) => sampleCeilingY(x, z, fromY),
    resetSampleCache,
    startHeading,
    distanceLabelAr: '2.4 كم',
    bounds: cityBounds,
    playAreaEdge,
    fuelStations: [],
    checkpoints: [],
    solids: {},
    speedBumps: [],
    challengeGates: [],
    ready: Promise.resolve(),
    hongKongAssetMissing: false,
    wallHit,
    setDrawDistance: () => {},
    setDayNightState: (nightBlend = 0, goldenBlend = 0) => {
      const nb = Math.max(0, Math.min(1, nightBlend));
      const gb = Math.max(0, Math.min(1, goldenBlend));
      const glow = Math.max(nb, gb * 0.45);
      harborMat.color.setRGB(
        1 - nb * 0.55,
        1 - nb * 0.48,
        1 - nb * 0.34
      );
      for (let i = 0; i < chevronMats.length; i++) {
        chevronMats[i].emissiveIntensity = 0.22 + glow * 1.15;
      }
    },
    setTextureAnisotropy: (anisotropy) => {
      const a = Math.max(1, anisotropy);
      diffuseTextures.forEach((tex) => {
        if (tex.anisotropy !== a) {
          tex.anisotropy = a;
          tex.needsUpdate = true;
        }
      });
    },
    update: (dt, _now, _reflectionStrength, _px, _pz, roadWetness = 0) => {
      hkHarborTex.offset.x = (hkHarborTex.offset.x + dt * 0.018) % 1;
      hkHarborTex.offset.y = (hkHarborTex.offset.y + dt * 0.011) % 1;
      lastRoadTime += dt;
      const wet = Math.max(0, Math.min(1, roadWetness));
      for (let i = 0; i < roadMats.length; i++) {
        const entry = roadMats[i];
        if (entry.uniforms) {
          entry.uniforms.uWet.value = wet;
          entry.uniforms.uTime.value = lastRoadTime;
        }
      }
      if (roadMats.length > 0 && Math.abs(wet - lastWetness) > 0.015) {
        lastWetness = wet;
        for (let i = 0; i < roadMats.length; i++) {
          const entry = roadMats[i];
          entry.mat.roughness = entry.baseRough * (1 - wet * 0.68);
          entry.mat.envMapIntensity = entry.baseEnv + wet * 1.15;
        }
      }
    },
    prewarm: () => {},
    checkLampHit: (_px, _pz, _speedMs, vx, vz) => ({ hit: false, vx, vz }),
    dispose: () => {
      scene.remove(root);
      sharedGeometries.forEach((g) => g.dispose());
      sharedMaterials.forEach((m) => {
        for (const value of Object.values(m)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        m.dispose();
      });
      hkHarborTex.dispose();
      hkChevronTex.dispose();
      diffuseTextures.clear();
      surfaceGrid.clear();
    },
  };
}

async function buildExtremeCityWorld(
  scene: THREE.Scene,
  onProgress?: (pct: number, stageAr: string) => void
): Promise<TrackWorld> {
  onProgress?.(16, 'جاري تحميل خريطة المدينة الجديدة...');
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = configureSafeGltfTextures(new GLTFLoader());

  let buffer: ArrayBuffer | null = extremeCityGlbBufferCache;
  if (!buffer) {
    const modelsBase = resolveAssetBase('models');
    const assetBase = resolveAssetBase('assets');
    const fileName = 'extreme_car_driving_simulator_-_1.0_map.glb';
    const candidates = [
      new URL(fileName, modelsBase).href,
      new URL(fileName, assetBase).href,
    ];
    for (const url of candidates) {
      for (const cacheMode of ['default', 'reload'] as const) {
        try {
          const res = await fetch(url, { cache: cacheMode });
          if (!res.ok) continue;
          const total = Number(res.headers.get('content-length')) || 0;
          let data: Uint8Array;
          if (res.body && total > 0) {
            const reader = res.body.getReader();
            data = new Uint8Array(total);
            let got = 0;
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              if (got + value.length > data.length) {
                const bigger = new Uint8Array(Math.max(data.length * 2, got + value.length));
                bigger.set(data.subarray(0, got));
                data = bigger;
              }
              data.set(value, got);
              got += value.length;
              const pct = Math.min(1, got / total);
              onProgress?.(18 + pct * 56, `جاري تحميل خريطة المدينة الجديدة... ${Math.round(pct * 100)}%`);
            }
            data = data.subarray(0, got);
          } else {
            data = new Uint8Array(await res.arrayBuffer());
          }
          if (data.length > 12 && data[0] === 0x67 && data[1] === 0x6c && data[2] === 0x54 && data[3] === 0x46) {
            buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
            extremeCityGlbBufferCache = buffer;
            break;
          }
        } catch (err) {
          if (cacheMode === 'reload') {
            console.warn('Extreme City GLB download failed:', url, err);
          }
        }
      }
      if (buffer) break;
    }
  } else {
    onProgress?.(72, 'جاري تجهيز خريطة المدينة الجديدة...');
  }
  if (!buffer) {
    throw new Error('ملف خريطة المدينة extreme_car_driving_simulator_-_1.0_map.glb غير متوفر');
  }

  let gltf: import('three/examples/jsm/loaders/GLTFLoader.js').GLTF;
  try {
    gltf = await loader.parseAsync(buffer, '');
  } catch (err) {
    extremeCityGlbBufferCache = null;
    console.warn('Extreme City GLB failed to parse:', err);
    throw new Error('فشل تحميل ملف خريطة المدينة extreme_car_driving_simulator_-_1.0_map.glb');
  }

  onProgress?.(78, 'جاري تجهيز شوارع المدينة وتصادم المباني...');
  const root = new THREE.Group();
  root.name = 'ExtremeCityRaceWorld';

  const city = gltf.scene;
  city.name = 'ExtremeCityEnvironment';
  city.scale.set(
    EXTREME_CITY_SCALE * EXTREME_CITY_WIDTH_MULT,
    EXTREME_CITY_SCALE * EXTREME_CITY_HEIGHT_MULT,
    EXTREME_CITY_SCALE * EXTREME_CITY_WIDTH_MULT
  );
  city.position.set(
    -EXTREME_CITY_SPAWN_RAW.x * EXTREME_CITY_WIDTH_MULT,
    -EXTREME_CITY_SPAWN_RAW.y * EXTREME_CITY_HEIGHT_MULT,
    -EXTREME_CITY_SPAWN_RAW.z * EXTREME_CITY_WIDTH_MULT
  );
  root.add(city);

  // Subtle surrounding horizon ground plane beneath the city so outer borders never show a void gap.
  const skirtGeo = new THREE.PlaneGeometry(7600, 7600);
  skirtGeo.rotateX(-Math.PI / 2);
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x2e353d,
    roughness: 0.96,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });
  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
  skirtMesh.position.set(0, -0.22, 0);
  skirtMesh.receiveShadow = true;
  skirtMesh.castShadow = false;
  root.add(skirtMesh);

  scene.add(root);
  root.updateMatrixWorld(true);

  const sharedGeometries: THREE.BufferGeometry[] = [skirtGeo];
  const sharedMaterials = new Set<THREE.Material>([skirtMat]);
  const diffuseTextures = new Set<THREE.Texture>();
  const CELL_SIZE = 40;
  const surfaceGrid = new Map<number, THREE.Mesh[]>();
  const surfaceKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  const allBounds = new THREE.Box3();
  const streetBounds = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  const tmpSize = new THREE.Vector3();
  const isCoarseMobile =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  const hasAncestorNamed = (obj: THREE.Object3D, name: string): boolean => {
    for (let p: THREE.Object3D | null = obj; p; p = p.parent) {
      if (p.name === name) return true;
    }
    return false;
  };

  let buildingsGroup: THREE.Object3D | null = null;
  const cityNight = { value: 0 };
  const windowMats = new Set<THREE.MeshStandardMaterial>();
  let lastWetness = 0;
  let lastRoadTime = 0;
  let lastTintR = 1;
  let lastTintG = 1;
  let lastTintB = 1;
  const roadMats: { mat: THREE.MeshStandardMaterial; baseRough: number; baseEnv: number; baseColor: THREE.Color; uniforms?: { uWet: { value: number }; uTime: { value: number } } }[] = [];
  const cityTintMats: { mat: THREE.MeshStandardMaterial; baseColor: THREE.Color; baseRough: number; isSidewalk: boolean }[] = [];
  const seenTintMats = new Set<THREE.Material>();
  const buildingMeshes: THREE.Mesh[] = [];
  const testTrackMeshes: THREE.Mesh[] = [];

  city.traverse((obj) => {
    if (obj.name === 'Buildings' && !buildingsGroup) buildingsGroup = obj;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    sharedGeometries.push(mesh.geometry);

    const inBuildings = hasAncestorNamed(mesh, 'Buildings');
    const inTestTrack = hasAncestorNamed(mesh, 'Test_track');
    const inStreets = hasAncestorNamed(mesh, 'Streets');
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    let isAsphaltMesh = false;
    mats.forEach((m) => {
      if (!m) return;
      sharedMaterials.add(m);
      const std = m as THREE.MeshStandardMaterial;
      const matName = std.name || '';
      const targetAniso = isCoarseMobile ? 8 : 16;
      for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.emissiveMap]) {
        if (!tex) continue;
        if (tex === std.map || tex === std.emissiveMap) tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = Math.max(tex.anisotropy || 1, targetAniso);
        diffuseTextures.add(tex);
      }
      if (std.side !== THREE.DoubleSide) {
        std.side = THREE.DoubleSide;
      }
      const isRoadMat = /^(Street|Street-T|Street-X|Crossing)$/i.test(matName) || /tarmac/i.test(matName);
      const isSidewalkMat = /sidewalk|pavimento/i.test(matName);
      const isGrassMat = /grass|natural/i.test(matName);
      const isWindowGlass = /glass|window|vitrine/i.test(matName);
      if (inBuildings && !isRoadMat && !isSidewalkMat && !isGrassMat && std.map) windowMats.add(std);
      if (isRoadMat) {
        isAsphaltMesh = true;
        const baseRough = Math.max(0.78, Math.min(0.95, std.roughness || 0.88));
        std.roughness = baseRough;
        std.metalness = Math.min(std.metalness || 0.02, 0.03);
        std.envMapIntensity = 0.70;
        if (!roadMats.some((r) => r.mat === std)) {
          const uniforms = isCoarseMobile ? undefined : attachAsphaltRealismShader(std, false);
          roadMats.push({ mat: std, baseRough, baseEnv: 0.70, baseColor: std.color.clone(), uniforms });
        }
      } else if (isSidewalkMat) {
        std.roughness = 0.88;
        std.metalness = 0.02;
        std.envMapIntensity = 0.48;
        if (!seenTintMats.has(std)) {
          seenTintMats.add(std);
          cityTintMats.push({ mat: std, baseColor: std.color.clone(), baseRough: 0.88, isSidewalk: true });
        }
      } else if (isGrassMat) {
        std.roughness = 0.94;
        std.metalness = 0.01;
        std.envMapIntensity = 0.40;
        if (!seenTintMats.has(std)) {
          seenTintMats.add(std);
          cityTintMats.push({ mat: std, baseColor: std.color.clone(), baseRough: 0.94, isSidewalk: false });
        }
      } else if (isWindowGlass) {
        std.roughness = Math.min(Math.max(std.roughness || 0.14, 0.08), 0.22);
        std.metalness = Math.max(Math.min(std.metalness || 0.50, 0.68), 0.42);
        std.envMapIntensity = 0.98;
      } else if (inBuildings) {
        std.roughness = Math.max(0.72, Math.min(0.92, std.roughness || 0.82));
        std.metalness = Math.min(std.metalness || 0.06, 0.18);
        std.envMapIntensity = 0.72;
        if (!seenTintMats.has(std)) {
          seenTintMats.add(std);
          cityTintMats.push({ mat: std, baseColor: std.color.clone(), baseRough: std.roughness, isSidewalk: false });
        }
      }
    });

    tmpBox.setFromObject(mesh);
    if (tmpBox.isEmpty()) return;
    tmpBox.getSize(tmpSize);
    allBounds.union(tmpBox);
    if (inStreets || inTestTrack) streetBounds.union(tmpBox);

    mesh.receiveShadow = true;
    mesh.castShadow = !isCoarseMobile && inBuildings && tmpSize.y > 2.2;
    mesh.frustumCulled = true;

    if (inBuildings) {
      buildingMeshes.push(mesh);
    } else if (inTestTrack) {
      testTrackMeshes.push(mesh);
    }

    // Index all drivable road, sidewalk, park & test-track meshes (never Buildings!).
    if (!inBuildings && (inStreets || inTestTrack || isAsphaltMesh)) {
      const gx0 = Math.floor(tmpBox.min.x / CELL_SIZE);
      const gx1 = Math.floor(tmpBox.max.x / CELL_SIZE);
      const gz0 = Math.floor(tmpBox.min.z / CELL_SIZE);
      const gz1 = Math.floor(tmpBox.max.z / CELL_SIZE);
      if ((gx1 - gx0 + 1) * (gz1 - gz0 + 1) <= 1024) {
        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gz = gz0; gz <= gz1; gz++) {
            const key = surfaceKey(gx, gz);
            let bucket = surfaceGrid.get(key);
            if (!bucket) {
              bucket = [];
              surfaceGrid.set(key, bucket);
            }
            bucket.push(mesh);
          }
        }
      }
    }
  });

  // ---- Dual-layer airtight building collision ----
  // Layer 1: Spatial-hashed vertical/sloped wall segments from every building mesh & test-track barrier.
  const WALL_CELL = 8;
  const wallKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  const wallSegs: number[] = []; // [ax, az, bx, bz, minY, maxY]
  const wallHash = new Map<number, number[]>();
  const pushWallSeg = (ax: number, az: number, bx: number, bz: number, minY: number, maxY: number) => {
    const dx = bx - ax;
    const dz = bz - az;
    const d = Math.hypot(dx, dz);
    if (d < 0.08) return;
    const pieces = Math.max(1, Math.ceil(d / 8));
    for (let part = 0; part < pieces; part++) {
      const t0 = part / pieces;
      const t1 = (part + 1) / pieces;
      const sx = ax + dx * t0;
      const sz = az + dz * t0;
      const ex = ax + dx * t1;
      const ez = az + dz * t1;
      const sid = wallSegs.length / 6;
      wallSegs.push(sx, sz, ex, ez, minY, maxY);
      const c0x = Math.floor(Math.min(sx, ex) / WALL_CELL);
      const c1x = Math.floor(Math.max(sx, ex) / WALL_CELL);
      const c0z = Math.floor(Math.min(sz, ez) / WALL_CELL);
      const c1z = Math.floor(Math.max(sz, ez) / WALL_CELL);
      for (let cx = c0x; cx <= c1x; cx++) {
        for (let cz = c0z; cz <= c1z; cz++) {
          const key = wallKey(cx, cz);
          let list = wallHash.get(key);
          if (!list) {
            list = [];
            wallHash.set(key, list);
          }
          list.push(sid);
        }
      }
    }
  };

  {
    const va = new THREE.Vector3();
    const vb = new THREE.Vector3();
    const vc = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    const solidMeshes = buildingMeshes.concat(testTrackMeshes);
    for (let mi = 0; mi < solidMeshes.length; mi++) {
      const mesh = solidMeshes[mi];
      const isBuilding = mi < buildingMeshes.length;
      const pos = mesh.geometry.getAttribute('position');
      if (!pos) continue;
      const index = mesh.geometry.getIndex();
      const triCount = index ? index.count / 3 : pos.count / 3;
      const m = mesh.matrixWorld;
      for (let t = 0; t < triCount; t++) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
        va.fromBufferAttribute(pos, i0).applyMatrix4(m);
        vb.fromBufferAttribute(pos, i1).applyMatrix4(m);
        vc.fromBufferAttribute(pos, i2).applyMatrix4(m);
        e1.subVectors(vb, va);
        e2.subVectors(vc, va);
        nrm.crossVectors(e1, e2);
        const len = nrm.length();
        if (len < 1e-6) continue;
        // Buildings: block every vertical/angled wall surface; Test_track: keep steep barrier walls only (ramps stay drivable).
        const maxNy = isBuilding ? 0.72 : 0.42;
        if (Math.abs(nrm.y / len) > maxNy) continue;
        const minY = Math.min(va.y, vb.y, vc.y);
        const maxY = Math.max(va.y, vb.y, vc.y);
        if (maxY - minY < (isBuilding ? 0.25 : 0.65)) continue;
        pushWallSeg(va.x, va.z, vb.x, vb.z, minY, maxY);
        pushWallSeg(vb.x, vb.z, vc.x, vc.z, minY, maxY);
        pushWallSeg(vc.x, vc.z, va.x, va.z, minY, maxY);
      }
    }
  }

  // Layer 2: Solid building core footprint AABBs (inset 0.25 m inside exterior wall triangles)
  // guarantees a car can NEVER tunnel into or stay trapped inside ANY building at any speed.
  interface BuildingFootprint {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    minY: number;
    maxY: number;
  }
  const buildingBoxes: BuildingFootprint[] = [];
  const buildingGrid = new Map<number, number[]>();
  const B_CELL = 24;
  if (buildingsGroup) {
    const bChildren = (buildingsGroup as THREE.Object3D).children;
    for (let i = 0; i < bChildren.length; i++) {
      tmpBox.setFromObject(bChildren[i]);
      if (tmpBox.isEmpty()) continue;
      const sx = tmpBox.max.x - tmpBox.min.x;
      const sz = tmpBox.max.z - tmpBox.min.z;
      const sy = tmpBox.max.y - tmpBox.min.y;
      if (sx < 1.5 || sz < 1.5 || sy < 1.5) continue;
      const inset = Math.min(0.25, Math.min(sx, sz) * 0.08);
      const fp: BuildingFootprint = {
        minX: tmpBox.min.x + inset,
        maxX: tmpBox.max.x - inset,
        minZ: tmpBox.min.z + inset,
        maxZ: tmpBox.max.z - inset,
        minY: tmpBox.min.y,
        maxY: tmpBox.max.y,
      };
      const bid = buildingBoxes.length;
      buildingBoxes.push(fp);
      const c0x = Math.floor(fp.minX / B_CELL);
      const c1x = Math.floor(fp.maxX / B_CELL);
      const c0z = Math.floor(fp.minZ / B_CELL);
      const c1z = Math.floor(fp.maxZ / B_CELL);
      for (let cx = c0x; cx <= c1x; cx++) {
        for (let cz = c0z; cz <= c1z; cz++) {
          const key = wallKey(cx, cz);
          let list = buildingGrid.get(key);
          if (!list) {
            list = [];
            buildingGrid.set(key, list);
          }
          list.push(bid);
        }
      }
    }
  }

  let wallSeen = new Uint32Array(Math.max(1, wallSegs.length / 6));
  const boxSeen = new Uint32Array(Math.max(1, buildingBoxes.length));
  let wallStamp = 0;
  const wallHit: NonNullable<TrackWorld['wallHit']> = (x, z, r, yBottom, prevX, prevZ) => {
    wallStamp++;
    if (wallStamp >= 0xffffffff) {
      wallSeen.fill(0);
      boxSeen.fill(0);
      wallStamp = 1;
    }
    let bestPen = 0;
    let bnx = 0;
    let bnz = 0;

    // 1) Exact wall triangle segments
    const c0x = Math.floor((x - r) / WALL_CELL);
    const c1x = Math.floor((x + r) / WALL_CELL);
    const c0z = Math.floor((z - r) / WALL_CELL);
    const c1z = Math.floor((z + r) / WALL_CELL);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const list = wallHash.get(wallKey(cx, cz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const sid = list[k];
          if (wallSeen[sid] === wallStamp) continue;
          wallSeen[sid] = wallStamp;
          const o = sid * 6;
          if (wallSegs[o + 5] < yBottom + 0.14 || wallSegs[o + 4] > yBottom + 2.85) continue;
          const ax = wallSegs[o];
          const az = wallSegs[o + 1];
          const dx = wallSegs[o + 2] - ax;
          const dz = wallSegs[o + 3] - az;
          const l2 = dx * dx + dz * dz;
          let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = ax + dx * t;
          const qz = az + dz * t;
          let nx = x - qx;
          let nz = z - qz;
          const distSq = nx * nx + nz * nz;
          if (distSq >= r * r) continue;
          const dist = Math.sqrt(distSq);
          if (dist < 1e-4) {
            nx = prevX - qx;
            nz = prevZ - qz;
            let dl = Math.hypot(nx, nz);
            if (dl < 1e-4) {
              nx = -dz;
              nz = dx;
              dl = Math.hypot(nx, nz) || 1;
              if ((x - prevX) * nx + (z - prevZ) * nz > 0) {
                nx = -nx;
                nz = -nz;
              }
            }
            nx /= dl;
            nz /= dl;
          } else {
            nx /= dist;
            nz /= dist;
          }
          const pen = r - dist;
          if (pen > bestPen) {
            bestPen = pen;
            bnx = nx;
            bnz = nz;
          }
        }
      }
    }

    // 2) Solid building footprint containment guard (blocks tunneling even at 350+ km/h)
    const b0x = Math.floor((x - r) / B_CELL);
    const b1x = Math.floor((x + r) / B_CELL);
    const b0z = Math.floor((z - r) / B_CELL);
    const b1z = Math.floor((z + r) / B_CELL);
    for (let cx = b0x; cx <= b1x; cx++) {
      for (let cz = b0z; cz <= b1z; cz++) {
        const list = buildingGrid.get(wallKey(cx, cz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const bid = list[k];
          if (boxSeen[bid] === wallStamp) continue;
          boxSeen[bid] = wallStamp;
          const b = buildingBoxes[bid];
          if (b.maxY < yBottom + 0.18 || b.minY > yBottom + 2.85) continue;
          const exMinX = b.minX - r;
          const exMaxX = b.maxX + r;
          const exMinZ = b.minZ - r;
          const exMaxZ = b.maxZ + r;
          if (x <= exMinX || x >= exMaxX || z <= exMinZ || z >= exMaxZ) continue;
          // Strictly inside expanded footprint -> push out along shortest axis
          const dLeft = x - exMinX;
          const dRight = exMaxX - x;
          const dTop = z - exMinZ;
          const dBottom = exMaxZ - z;
          let pen = dLeft;
          let nx = -1;
          let nz = 0;
          if (dRight < pen) { pen = dRight; nx = 1; nz = 0; }
          if (dTop < pen) { pen = dTop; nx = 0; nz = -1; }
          if (dBottom < pen) { pen = dBottom; nx = 0; nz = 1; }
          if (pen > bestPen) {
            bestPen = pen;
            bnx = nx;
            bnz = nz;
          }
        }
      }
    }

    return bestPen > 0 ? { nx: bnx, nz: bnz, pen: bestPen } : null;
  };

  // ---- Fast ground/road surface raycasting ----
  const raycaster = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDown = new THREE.Vector3(0, -1, 0);
  const hitNormal = new THREE.Vector3();
  const meshNormalCache = new WeakMap<THREE.Object3D, THREE.Matrix3>();
  const rayHits: THREE.Intersection[] = [];
  const getCachedNormalMat = (obj: THREE.Object3D): THREE.Matrix3 => {
    let m = meshNormalCache.get(obj);
    if (!m) {
      m = new THREE.Matrix3().getNormalMatrix(obj.matrixWorld);
      meshNormalCache.set(obj, m);
    }
    return m;
  };
  const CACHE_SLOTS = 8;
  const cacheX = new Float64Array(CACHE_SLOTS);
  const cacheZ = new Float64Array(CACHE_SLOTS);
  const cacheFromY = new Float64Array(CACHE_SLOTS);
  const cacheRes = new Float64Array(CACHE_SLOTS);
  const cacheValid = new Uint8Array(CACHE_SLOTS);
  let cachePtr = 0;
  const resetSampleCache = () => {
    cacheValid.fill(0);
    cachePtr = 0;
  };
  const sampleRoadY = (x: number, z: number, fromY: number): number | null => {
    for (let i = 0; i < CACHE_SLOTS; i++) {
      if (
        cacheValid[i] &&
        Math.abs(x - cacheX[i]) < 0.08 &&
        Math.abs(z - cacheZ[i]) < 0.08 &&
        Math.abs(fromY - cacheFromY[i]) < 0.35
      ) {
        return cacheValid[i] === 2 ? cacheRes[i] : null;
      }
    }
    const bucket = surfaceGrid.get(surfaceKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    if (!bucket || bucket.length === 0) return null;
    const startY = Math.max(fromY + 2.8, 4.0);
    rayOrigin.set(x, startY, z);
    raycaster.set(rayOrigin, rayDown);
    raycaster.near = 0;
    raycaster.far = Math.max(12, startY + 6.0);
    rayHits.length = 0;
    raycaster.intersectObjects(bucket, false, rayHits);
    let bestY: number | null = null;
    for (let i = 0; i < rayHits.length; i++) {
      const hit = rayHits[i];
      if (!hit.face) continue;
      hitNormal.copy(hit.face.normal).applyMatrix3(getCachedNormalMat(hit.object)).normalize();
      if (hitNormal.y < 0.50) continue;
      if (bestY === null || hit.point.y > bestY) bestY = hit.point.y;
    }
    cacheX[cachePtr] = x;
    cacheZ[cachePtr] = z;
    cacheFromY[cachePtr] = fromY;
    if (bestY !== null) {
      cacheRes[cachePtr] = bestY;
      cacheValid[cachePtr] = 2;
    } else {
      cacheValid[cachePtr] = 1;
    }
    cachePtr = (cachePtr + 1) & (CACHE_SLOTS - 1);
    return bestY;
  };

  windowMats.forEach((mat) => addWindowLights(mat, cityNight));

  // ---- Lamp posts and palms on the sidewalks beside the race loop ----
  const lampSpots: StreetSpot[] = [];
  const palmSpots: StreetSpot[] = [];
  {
    const loop = createMapWaypoints('extreme_city');
    const probe = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const from = new THREE.Vector3();
    const surfaceAt = (x: number, z: number, y: number) => {
      const bucket = surfaceGrid.get(surfaceKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
      if (!bucket) return null;
      from.set(x, y + 6, z);
      probe.set(from, down);
      probe.far = 14;
      const hit = probe.intersectObjects(bucket, false)[0];
      if (!hit) return null;
      const material = (hit.object as THREE.Mesh).material;
      const name = (Array.isArray(material) ? material[hit.face?.materialIndex ?? 0] : material)?.name ?? '';
      return { y: hit.point.y, name };
    };
    let travelled = 0;
    let slot = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.1) continue;
      const dx = (b.x - a.x) / len;
      const dz = (b.z - a.z) / len;
      for (; travelled < len; travelled += 17) {
        const cx = a.x + dx * travelled;
        const cz = a.z + dz * travelled;
        const isLamp = slot++ % 2 === 0;
        for (const side of [-1, 1]) {
          const nx = -dz * side;
          const nz = dx * side;
          let seenRoad = false;
          for (let off = 6; off < 34; off += 0.75) {
            const here = surfaceAt(cx + nx * off, cz + nz * off, a.y ?? 0);
            if (!here) continue;
            if (/street|crossing|tarmac/i.test(here.name)) {
              seenRoad = true;
            } else if (seenRoad && /sidewalk|pavimento/i.test(here.name)) {
              // Step in from the kerb, and only where the pole is still on the sidewalk.
              const x = cx + nx * (off + 1.2);
              const z = cz + nz * (off + 1.2);
              const inner = surfaceAt(x, z, a.y ?? 0);
              if (inner && /sidewalk|pavimento/i.test(inner.name)) {
                (isLamp ? lampSpots : palmSpots).push({ x, y: inner.y, z, toRoadX: -nx, toRoadZ: -nz });
              }
              break;
            }
          }
        }
      }
      travelled -= len;
    }
    // Poles and trunks are solid.
    for (const spot of [...lampSpots, ...palmSpots]) {
      const h = 0.22;
      const top = spot.y + 6;
      pushWallSeg(spot.x - h, spot.z - h, spot.x + h, spot.z - h, spot.y, top);
      pushWallSeg(spot.x + h, spot.z - h, spot.x + h, spot.z + h, spot.y, top);
      pushWallSeg(spot.x + h, spot.z + h, spot.x - h, spot.z + h, spot.y, top);
      pushWallSeg(spot.x - h, spot.z + h, spot.x - h, spot.z - h, spot.y, top);
    }
    wallSeen = new Uint32Array(Math.max(1, wallSegs.length / 6));
  }

  const rawWaypoints = createMapWaypoints('extreme_city');
  const waypoints = rawWaypoints.map((wp) => {
    const approxY = wp.y ?? 0;
    const hitY = sampleRoadY(wp.x, wp.z, approxY);
    return { x: wp.x, y: hitY ?? approxY, z: wp.z };
  });
  const firstWp = waypoints[0] ?? { x: 0, y: 0, z: 0 };
  const secondWp = waypoints[1] ?? { x: 1, y: 0, z: 0 };
  const startHeading = Math.atan2(-(secondWp.x - firstWp.x), -(secondWp.z - firstWp.z));

  const cityBounds = allBounds.isEmpty()
    ? { minX: -550, maxX: 490, minZ: -580, maxZ: 210 }
    : {
        minX: allBounds.min.x,
        maxX: allBounds.max.x,
        minZ: allBounds.min.z,
        maxZ: allBounds.max.z,
      };
  const playMinX = (streetBounds.isEmpty() ? cityBounds.minX : streetBounds.min.x) + 4;
  const playMaxX = (streetBounds.isEmpty() ? cityBounds.maxX : streetBounds.max.x) - 4;
  const playMinZ = (streetBounds.isEmpty() ? cityBounds.minZ : streetBounds.min.z) + 4;
  const playMaxZ = (streetBounds.isEmpty() ? cityBounds.maxZ : streetBounds.max.z) - 4;

  const edgeOut = { d: 0, nx: 0, nz: 0 };
  const playAreaEdge: NonNullable<TrackWorld['playAreaEdge']> = (x, z) => {
    let dx = 0;
    let dz = 0;
    if (x < playMinX) dx = x - playMinX;
    else if (x > playMaxX) dx = x - playMaxX;
    if (z < playMinZ) dz = z - playMinZ;
    else if (z > playMaxZ) dz = z - playMaxZ;
    const rawD = Math.hypot(dx, dz);
    // Engine adds a 150m margin (soft zone starts at 120m); offset by 120m so deceleration ramps smoothly from 0 at the outer edge.
    edgeOut.d = rawD > 0 ? rawD + 120 : 0;
    edgeOut.nx = rawD > 1e-6 ? dx / rawD : 0;
    edgeOut.nz = rawD > 1e-6 ? dz / rawD : 0;
    return edgeOut;
  };

  try {
    const stats = await mergeStaticCityMeshes(city, root, new Set<THREE.Object3D>(), sharedGeometries);
    root.userData.ecMerge = stats;
  } catch (err) {
    console.warn('Extreme City static mesh merge skipped:', err);
  }
  const streetscape = createStreetscape(root, lampSpots, palmSpots);
  root.userData.streetscape = { lamps: lampSpots.length, palms: palmSpots.length };
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });
  onProgress?.(98, 'اكتمل تجهيز خريطة المدينة الجديدة!');

  return {
    mapId: 'extreme_city',
    nameAr: 'مدينة القيادة الحرة',
    waypoints,
    getRoadSurfaceAt: (x, z, _maxDistance = 60, referenceY = 0) => {
      const y = sampleRoadY(x, z, referenceY);
      if (y !== null) return { distance: 0, y };
      if (x >= cityBounds.minX && x <= cityBounds.maxX && z >= cityBounds.minZ && z <= cityBounds.maxZ) {
        return { distance: 0.5, y: 0 };
      }
      return null;
    },
    getRenderedRoadY: (x, z, fromY) => sampleRoadY(x, z, fromY),
    resetSampleCache,
    startHeading,
    distanceLabelAr: '2.6 كم',
    bounds: cityBounds,
    playAreaEdge,
    fuelStations: [],
    checkpoints: [],
    solids: {},
    speedBumps: [],
    challengeGates: [],
    ready: Promise.resolve(),
    wallHit,
    setDrawDistance: () => {},
    setDayNightState: (nightBlend = 0, goldenBlend = 0) => {
      const nb = Math.max(0, Math.min(1, nightBlend));
      const gb = Math.max(0, Math.min(1, goldenBlend)) * (1 - nb);
      const db = Math.max(0, 1 - nb - gb);
      // Modulate surrounding skirt, buildings, sidewalks, park & roads harmoniously across Day / Golden Hour / Night.
      const tr = db * 1.0 + gb * 1.06 + nb * 0.46;
      const tg = db * 1.0 + gb * 0.91 + nb * 0.50;
      const tb = db * 1.0 + gb * 0.78 + nb * 0.66;
      lastTintR = tr;
      lastTintG = tg;
      lastTintB = tb;
      cityNight.value = nb;
      streetscape.setNight(Math.max(nb, gb * 0.4));
      setPalmDaylight(1 - nb * 0.8 - gb * 0.15);
      skirtMat.color.setRGB(0.18 * tr, 0.21 * tg, 0.24 * tb);
      for (let i = 0; i < cityTintMats.length; i++) {
        const entry = cityTintMats[i];
        entry.mat.color.setRGB(
          entry.baseColor.r * tr,
          entry.baseColor.g * tg,
          entry.baseColor.b * tb
        );
      }
      const wetDark = 1 - lastWetness * 0.26;
      for (let i = 0; i < roadMats.length; i++) {
        const entry = roadMats[i];
        entry.mat.color.setRGB(
          entry.baseColor.r * tr * wetDark,
          entry.baseColor.g * tg * wetDark,
          entry.baseColor.b * tb * wetDark
        );
      }
    },
    setTextureAnisotropy: (anisotropy) => {
      const a = Math.max(1, anisotropy);
      diffuseTextures.forEach((tex) => {
        if (tex.anisotropy !== a) {
          tex.anisotropy = a;
          tex.needsUpdate = true;
        }
      });
    },
    update: (dt, _now, _reflectionStrength, _px, _pz, roadWetness = 0) => {
      lastRoadTime += dt;
      const wet = Math.max(0, Math.min(1, roadWetness));
      for (let i = 0; i < roadMats.length; i++) {
        const entry = roadMats[i];
        if (entry.uniforms) {
          entry.uniforms.uWet.value = wet;
          entry.uniforms.uTime.value = lastRoadTime;
        }
      }
      if (Math.abs(wet - lastWetness) > 0.015) {
        lastWetness = wet;
        const wetDark = 1 - wet * 0.26;
        for (let i = 0; i < roadMats.length; i++) {
          const entry = roadMats[i];
          entry.mat.roughness = entry.baseRough * (1 - wet * 0.70);
          entry.mat.envMapIntensity = entry.baseEnv + wet * 1.25;
          entry.mat.color.setRGB(
            entry.baseColor.r * lastTintR * wetDark,
            entry.baseColor.g * lastTintG * wetDark,
            entry.baseColor.b * lastTintB * wetDark
          );
        }
        for (let i = 0; i < cityTintMats.length; i++) {
          const entry = cityTintMats[i];
          if (entry.isSidewalk) {
            entry.mat.roughness = entry.baseRough * (1 - wet * 0.42);
          }
        }
      }
    },
    prewarm: () => {},
    checkLampHit: (_px, _pz, _speedMs, vx, vz) => ({ hit: false, vx, vz }),
    dispose: () => {
      scene.remove(root);
      sharedGeometries.forEach((g) => g.dispose());
      sharedMaterials.forEach((m) => {
        for (const value of Object.values(m)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        m.dispose();
      });
      streetscape.dispose();
      diffuseTextures.clear();
      surfaceGrid.clear();
      wallHash.clear();
      buildingGrid.clear();
    },
  };
}

export async function buildTrackWorld(scene: THREE.Scene, mapId: RaceMapId, onProgress?: (pct: number, stageAr: string) => void): Promise<TrackWorld> {
  let hongKongAssetMissing = false;
  if (mapId === 'hongkong') {
    const hkWorld = await buildHongKongWorld(scene, onProgress);
    if (hkWorld) return hkWorld;
    hongKongAssetMissing = true;
  }
  if (mapId === 'extreme_city') {
    return await buildExtremeCityWorld(scene, onProgress);
  }
  const isHongKong = mapId === 'hongkong';
  const root = new THREE.Group();
  root.name = 'GeneratedStraightRaceRoad';

  const roadLength = 80000;
  const roadHalfWidth = 18;
  const shoulderWidth = 5;
  const roadStart = -roadLength / 2;
  const roadEnd = roadLength / 2;
  // Keep vertex coordinates local to short sections. Huge single planes lose float precision
  // as the car moves far down the 80 km track, making markings appear to tear or flicker.
  const sectionLength = 2000;
  const sectionCount = Math.ceil(roadLength / sectionLength);
  const roadGeometries: THREE.BufferGeometry[] = [];
  const groundGeometries: THREE.BufferGeometry[] = [];
  const markingGeometries: THREE.BufferGeometry[] = [];

  const groundMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });
  const isCoarsePhoneEarly =
    typeof window !== 'undefined' &&
    Boolean(
      window.matchMedia?.('(pointer: coarse)').matches ||
        (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 820)
    );
  const defaultTexAniso = isCoarsePhoneEarly ? 4 : 8;
  const asphaltMaterial: THREE.MeshStandardMaterial = isCoarsePhoneEarly
    ? new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.48,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.02,
        clearcoat: 0.04,
        clearcoatRoughness: 0.72,
        envMapIntensity: 0.72,
      });
  const asphaltShaderUniforms = isCoarsePhoneEarly
    ? null
    : attachAsphaltRealismShader(asphaltMaterial, true);
  let highwayRoadTime = 0;
  const windTime = { value: 0 };
  // Procedural PBR asphalt: 1024x1024 on desktop, lightweight 512x512 albedo/rough + 256x256 normal on phones
  const aSize = isCoarsePhoneEarly ? 512 : 1024;
  const nSize = isCoarsePhoneEarly ? 256 : 1024;
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = aSize;
  asphaltCanvas.height = aSize;
  const asphaltCtx = asphaltCanvas.getContext('2d');
  const asphaltRoughCanvas = document.createElement('canvas');
  asphaltRoughCanvas.width = aSize;
  asphaltRoughCanvas.height = aSize;
  const asphaltRoughCtx = asphaltRoughCanvas.getContext('2d');
  const asphaltHeightData = new Uint8Array(nSize * nSize);

  if (asphaltCtx && asphaltRoughCtx) {
    asphaltCtx.fillStyle = '#33363b';
    asphaltCtx.fillRect(0, 0, aSize, aSize);
    asphaltRoughCtx.fillStyle = '#e0e0e0';
    asphaltRoughCtx.fillRect(0, 0, aSize, aSize);
    asphaltHeightData.fill(128);

    // Subtle longitudinal tarmac tonal variation so the straight feels organic
    let seed = 80421;
    const blobCount = isCoarsePhoneEarly ? 24 : 54;
    for (let bi = 0; bi < blobCount; bi++) {
      seed = (seed * 1664525 + 1013904223) | 0;
      const bx = (seed >>> 16) & (aSize - 1);
      seed = (seed * 1664525 + 1013904223) | 0;
      const by = (seed >>> 16) & (aSize - 1);
      const br = (isCoarsePhoneEarly ? 32 : 64) + ((seed >>> 8) & (isCoarsePhoneEarly ? 63 : 127));
      const bg = asphaltCtx.createRadialGradient(bx, by, 4, bx, by, br);
      const darker = (bi & 1) === 0;
      bg.addColorStop(0, darker ? 'rgba(20,23,27,0.20)' : 'rgba(68,72,78,0.16)');
      bg.addColorStop(1, 'rgba(46,50,54,0)');
      asphaltCtx.fillStyle = bg;
      asphaltCtx.fillRect(bx - br, by - br, br * 2, br * 2);
    }

    // Rectangular asphalt repair patches with tar-sealed perimeter seams (no tiling repetition)
    const patchCount = isCoarsePhoneEarly ? 4 : 7;
    for (let pi = 0; pi < patchCount; pi++) {
      seed = (seed * 1664525 + 1013904223) | 0;
      const px0 = ((seed >>> 16) & (aSize - 1)) * 0.72;
      seed = (seed * 1664525 + 1013904223) | 0;
      const py0 = (seed >>> 16) & (aSize - 1);
      const pw = Math.round((0.08 + ((seed >>> 8) & 15) / 90) * aSize);
      const ph = Math.round((0.04 + ((seed >>> 4) & 15) / 140) * aSize);
      asphaltCtx.fillStyle = (pi & 1) === 0 ? 'rgba(34,37,42,0.52)' : 'rgba(62,65,70,0.44)';
      asphaltCtx.fillRect(px0, py0, pw, ph);
      asphaltCtx.strokeStyle = 'rgba(14,16,19,0.58)';
      asphaltCtx.lineWidth = Math.max(1.5, aSize / 512);
      asphaltCtx.strokeRect(px0, py0, pw, ph);
      asphaltRoughCtx.fillStyle = (pi & 1) === 0 ? 'rgba(182,182,182,0.65)' : 'rgba(218,218,218,0.65)';
      asphaltRoughCtx.fillRect(px0, py0, pw, ph);
      asphaltRoughCtx.strokeStyle = 'rgba(72,72,72,0.85)';
      asphaltRoughCtx.lineWidth = Math.max(1.5, aSize / 512);
      asphaltRoughCtx.strokeRect(px0, py0, pw, ph);
    }

    // Crisp mineral aggregate grain (quartz, basalt, tar flecks)
    const fleckCount = isCoarsePhoneEarly ? 26000 : 120000;
    for (let i = 0; i < fleckCount; i++) {
      seed = (seed * 1664525 + 1013904223) | 0;
      const x = (seed >>> 16) & (aSize - 1);
      seed = (seed * 1664525 + 1013904223) | 0;
      const y = (seed >>> 16) & (aSize - 1);
      seed = (seed * 1664525 + 1013904223) | 0;
      const v = seed & 67;
      const shade = 34 + v;
      const alpha = 0.09 + ((seed >>> 8) & 15) / 100;
      const w = 1 + (seed & 1);
      const h = 1 + ((seed >>> 1) & 1);
      asphaltCtx.fillStyle = `rgba(${shade},${shade + 1},${shade + 3},${alpha})`;
      asphaltCtx.fillRect(x, y, w, h);
      const nx = Math.min(nSize - 1, Math.floor((x / aSize) * nSize));
      const ny = Math.min(nSize - 1, Math.floor((y / aSize) * nSize));
      asphaltHeightData[ny * nSize + nx] = Math.max(36, Math.min(224, 96 + v * 2));
    }

    // Polished tire-track wear lanes aligned precisely to the 6 lanes at z = ±3.0, ±8.6, ±14.2 (road width 36m, repeat.y = 1)
    const laneCenterNorms = [0.105, 0.261, 0.417, 0.583, 0.739, 0.895];
    const halfRutPx = Math.round(0.022 * aSize);
    for (const norm of laneCenterNorms) {
      const centerPx = norm * aSize;
      // Subtle center-lane oil/soot darkening between wheels
      const oilGrad = asphaltCtx.createLinearGradient(0, centerPx - halfRutPx * 1.4, 0, centerPx + halfRutPx * 1.4);
      oilGrad.addColorStop(0, 'rgba(12,14,16,0)');
      oilGrad.addColorStop(0.5, 'rgba(12,14,16,0.16)');
      oilGrad.addColorStop(1, 'rgba(12,14,16,0)');
      asphaltCtx.fillStyle = oilGrad;
      asphaltCtx.fillRect(0, centerPx - halfRutPx * 1.4, aSize, halfRutPx * 2.8);

      for (const wheelOff of [-0.023 * aSize, 0.023 * aSize]) {
        const laneY = centerPx + wheelOff;
        const grad = asphaltCtx.createLinearGradient(0, laneY - halfRutPx, 0, laneY + halfRutPx);
        grad.addColorStop(0, 'rgba(10,12,15,0)');
        grad.addColorStop(0.5, 'rgba(10,12,15,0.28)');
        grad.addColorStop(1, 'rgba(10,12,15,0)');
        asphaltCtx.fillStyle = grad;
        asphaltCtx.fillRect(0, laneY - halfRutPx, aSize, halfRutPx * 2);

        const rGrad = asphaltRoughCtx.createLinearGradient(0, laneY - halfRutPx, 0, laneY + halfRutPx);
        rGrad.addColorStop(0, 'rgba(182,182,182,0)');
        rGrad.addColorStop(0.5, 'rgba(112,112,112,0.72)');
        rGrad.addColorStop(1, 'rgba(182,182,182,0)');
        asphaltRoughCtx.fillStyle = rGrad;
        asphaltRoughCtx.fillRect(0, laneY - halfRutPx, aSize, halfRutPx * 2);
      }
    }

    // Subtle curb gutter dust/grime along both outer road edges
    const gutterH = Math.round(aSize * 0.045);
    const gTop = asphaltCtx.createLinearGradient(0, 0, 0, gutterH);
    gTop.addColorStop(0, 'rgba(26,24,20,0.45)');
    gTop.addColorStop(1, 'rgba(26,24,20,0)');
    asphaltCtx.fillStyle = gTop;
    asphaltCtx.fillRect(0, 0, aSize, gutterH);
    const gBot = asphaltCtx.createLinearGradient(0, aSize, 0, aSize - gutterH);
    gBot.addColorStop(0, 'rgba(26,24,20,0.45)');
    gBot.addColorStop(1, 'rgba(26,24,20,0)');
    asphaltCtx.fillStyle = gBot;
    asphaltCtx.fillRect(0, aSize - gutterH, aSize, gutterH);

    // Subtle longitudinal paving joint & realistic tar-sealed branching cracks with weathered halos
    const midY = Math.round(aSize * 0.5);
    asphaltCtx.fillStyle = 'rgba(14,16,19,0.52)';
    asphaltCtx.fillRect(0, midY - 1, aSize, Math.max(2, Math.round(aSize / 300)));
    asphaltRoughCtx.fillStyle = 'rgba(84,84,84,0.82)';
    asphaltRoughCtx.fillRect(0, midY - 1, aSize, Math.max(2, Math.round(aSize / 300)));

    for (let cr = 0; cr < (isCoarsePhoneEarly ? 6 : 11); cr++) {
      let cx = (cr * 173 + 64) & (aSize - 1);
      let cy = (cr * 139 + 30) & (aSize - 1);
      // Weathered dark halo first
      asphaltCtx.strokeStyle = 'rgba(18,20,24,0.28)';
      asphaltCtx.lineWidth = Math.max(3, aSize / 180);
      asphaltCtx.beginPath();
      asphaltCtx.moveTo(cx, cy);
      const pts: [number, number][] = [[cx, cy]];
      for (let seg = 0; seg < 7; seg++) {
        seed = (seed * 1664525 + 1013904223) | 0;
        cx += ((seed >>> 16) & 63) - 14;
        cy += ((seed >>> 8) & 31) - 16;
        pts.push([cx, cy]);
        asphaltCtx.lineTo(cx, cy);
      }
      asphaltCtx.stroke();
      // Crisp bitumen crack core
      asphaltCtx.strokeStyle = 'rgba(10,12,15,0.68)';
      asphaltCtx.lineWidth = Math.max(1.2, aSize / 512);
      asphaltCtx.beginPath();
      asphaltCtx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) asphaltCtx.lineTo(pts[k][0], pts[k][1]);
      asphaltCtx.stroke();
      asphaltRoughCtx.strokeStyle = 'rgba(66,66,66,0.85)';
      asphaltRoughCtx.lineWidth = Math.max(1.5, aSize / 480);
      asphaltRoughCtx.beginPath();
      asphaltRoughCtx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) asphaltRoughCtx.lineTo(pts[k][0], pts[k][1]);
      asphaltRoughCtx.stroke();
    }
  }

  // Tileable aggregate normal map (1024px on desktop, lightweight 256px on phones so mobile tarmac isn't plastic!)
  const normalBuf = new Uint8Array(nSize * nSize * 4);
  {
    const strength = isCoarsePhoneEarly ? 0.95 : 1.15;
    for (let y = 0; y < nSize; y++) {
      const y0 = (y - 1 + nSize) & (nSize - 1);
      const y1 = (y + 1) & (nSize - 1);
      for (let x = 0; x < nSize; x++) {
        const x0 = (x - 1 + nSize) & (nSize - 1);
        const x1 = (x + 1) & (nSize - 1);
        const dx = ((asphaltHeightData[y * nSize + x1] - asphaltHeightData[y * nSize + x0]) / 255) * strength;
        const dy = ((asphaltHeightData[y1 * nSize + x] - asphaltHeightData[y0 * nSize + x]) / 255) * strength;
        const nz = 1.0;
        const invLen = 1.0 / Math.hypot(dx, dy, nz);
        const idx = (y * nSize + x) * 4;
        normalBuf[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
        normalBuf[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
        normalBuf[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
        normalBuf[idx + 3] = 255;
      }
    }
  }

  const asphaltTexture = new THREE.CanvasTexture(asphaltCanvas);
  asphaltTexture.colorSpace = THREE.SRGBColorSpace;
  asphaltTexture.wrapS = THREE.RepeatWrapping;
  asphaltTexture.wrapT = THREE.RepeatWrapping;
  // Crisp ~24m tile along each 2000m section; single span across full 36m width so 6 lane wheel tracks align cleanly!
  asphaltTexture.repeat.set(84, 1);
  asphaltTexture.anisotropy = defaultTexAniso;

  const asphaltNormalMap = new THREE.DataTexture(normalBuf, nSize, nSize, THREE.RGBAFormat);
  asphaltNormalMap.wrapS = THREE.RepeatWrapping;
  asphaltNormalMap.wrapT = THREE.RepeatWrapping;
  asphaltNormalMap.repeat.set(84, 1);
  asphaltNormalMap.anisotropy = defaultTexAniso;
  asphaltNormalMap.generateMipmaps = true;
  asphaltNormalMap.minFilter = THREE.LinearMipmapLinearFilter;
  asphaltNormalMap.magFilter = THREE.LinearFilter;
  asphaltNormalMap.needsUpdate = true;

  const asphaltRoughnessMap = new THREE.CanvasTexture(asphaltRoughCanvas);
  asphaltRoughnessMap.wrapS = THREE.RepeatWrapping;
  asphaltRoughnessMap.wrapT = THREE.RepeatWrapping;
  asphaltRoughnessMap.repeat.set(84, 1);
  asphaltRoughnessMap.anisotropy = defaultTexAniso;

  asphaltMaterial.map = asphaltTexture;
  asphaltMaterial.normalMap = asphaltNormalMap;
  asphaltMaterial.normalScale.set(isCoarsePhoneEarly ? 0.65 : 0.94, isCoarsePhoneEarly ? 0.65 : 0.94);
  asphaltMaterial.roughnessMap = asphaltRoughnessMap;
  let lastAppliedWetness = -1;

  // Procedural 512x512 ground texture (urban coastal rock/concrete plaza on HK; dry sunlit aggregate on straight)
  const gSize = 512;
  const groundCanvas = document.createElement('canvas');
  groundCanvas.width = gSize;
  groundCanvas.height = gSize;
  const gCtx = groundCanvas.getContext('2d');
  if (gCtx) {
    gCtx.fillStyle = isHongKong ? '#4b5257' : '#857f6e';
    gCtx.fillRect(0, 0, gSize, gSize);
    let gs = isHongKong ? 60417 : 21983;
    for (let bi = 0; bi < 42; bi++) {
      gs = (gs * 1664525 + 1013904223) | 0;
      const bx = (gs >>> 16) & 511;
      gs = (gs * 1664525 + 1013904223) | 0;
      const by = (gs >>> 16) & 511;
      const br = 36 + ((gs >>> 8) & 80);
      const grad = gCtx.createRadialGradient(bx, by, 4, bx, by, br);
      if (isHongKong) {
        grad.addColorStop(0, (bi & 1) === 0 ? 'rgba(56,64,68,0.28)' : 'rgba(92,99,102,0.20)');
        grad.addColorStop(1, 'rgba(75,82,87,0)');
      } else {
        grad.addColorStop(0, (bi & 1) === 0 ? 'rgba(112,102,84,0.28)' : 'rgba(164,152,126,0.22)');
        grad.addColorStop(1, 'rgba(133,127,110,0)');
      }
      gCtx.fillStyle = grad;
      gCtx.fillRect(bx - br, by - br, br * 2, br * 2);
    }
    for (let i = 0; i < 24000; i++) {
      gs = (gs * 1664525 + 1013904223) | 0;
      const x = (gs >>> 16) & 511;
      gs = (gs * 1664525 + 1013904223) | 0;
      const y = (gs >>> 16) & 511;
      const v = gs & 39;
      if (isHongKong) {
        const s = 58 + v;
        gCtx.fillStyle = `rgba(${s},${s + 4},${s + 7},0.16)`;
      } else {
        const s = 110 + v;
        gCtx.fillStyle = `rgba(${s + 14},${s + 6},${s - 10},0.17)`;
      }
      gCtx.fillRect(x, y, 2, 2);
    }
    if (isHongKong) {
      // Faint architectural block paving grid beneath city districts
      gCtx.fillStyle = 'rgba(28,32,36,0.14)';
      for (let p = 0; p < gSize; p += 64) {
        gCtx.fillRect(p, 0, 2, gSize);
        gCtx.fillRect(0, p, gSize, 2);
      }
    }
  }
  const groundTexture = new THREE.CanvasTexture(groundCanvas);
  groundTexture.colorSpace = THREE.SRGBColorSpace;
  groundTexture.wrapS = THREE.RepeatWrapping;
  groundTexture.wrapT = THREE.RepeatWrapping;
  groundTexture.repeat.set(140, 60);
  groundTexture.anisotropy = defaultTexAniso;
  groundMaterial.map = groundTexture;

  // Procedural 512x512 concrete shoulder texture with slab expansion joints & subtle curb grit
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 512;
  shCanvas.height = 512;
  const shCtx = shCanvas.getContext('2d');
  if (shCtx) {
    shCtx.fillStyle = isHongKong ? '#7e8489' : '#a09e93';
    shCtx.fillRect(0, 0, 512, 512);
    let ss = 49127;
    for (let i = 0; i < 18000; i++) {
      ss = (ss * 1664525 + 1013904223) | 0;
      const sx = (ss >>> 16) & 511;
      ss = (ss * 1664525 + 1013904223) | 0;
      const sy = (ss >>> 16) & 511;
      const v = 112 + (ss & 43);
      shCtx.fillStyle = `rgba(${v},${v + 2},${v + 1},0.16)`;
      shCtx.fillRect(sx, sy, 2, 2);
    }
    shCtx.fillStyle = 'rgba(42,46,50,0.28)';
    for (let j = 0; j < 512; j += 128) shCtx.fillRect(j, 0, 3, 512);
    shCtx.fillStyle = 'rgba(30,34,38,0.18)';
    shCtx.fillRect(0, 0, 512, 24);
    shCtx.fillRect(0, 488, 512, 24);
  }
  const shoulderTexture = new THREE.CanvasTexture(shCanvas);
  shoulderTexture.colorSpace = THREE.SRGBColorSpace;
  shoulderTexture.wrapS = THREE.RepeatWrapping;
  shoulderTexture.wrapT = THREE.RepeatWrapping;
  shoulderTexture.repeat.set(160, 1);
  shoulderTexture.anisotropy = defaultTexAniso;

  // Lightweight shared tileable concrete normal + roughness maps (curbs, shoulders, bridges, barriers, sidewalks)
  const cnSize = 256;
  const cnHeight = new Uint8Array(cnSize * cnSize);
  const cnRoughCanvas = document.createElement('canvas');
  cnRoughCanvas.width = cnSize;
  cnRoughCanvas.height = cnSize;
  const cnRoughCtx = cnRoughCanvas.getContext('2d');
  if (cnRoughCtx) {
    cnRoughCtx.fillStyle = '#dadada';
    cnRoughCtx.fillRect(0, 0, cnSize, cnSize);
    cnHeight.fill(128);
    let cs = 61231;
    for (let i = 0; i < 14000; i++) {
      cs = (cs * 1664525 + 1013904223) | 0;
      const cx = (cs >>> 16) & (cnSize - 1);
      cs = (cs * 1664525 + 1013904223) | 0;
      const cy = (cs >>> 16) & (cnSize - 1);
      const hv = 86 + (cs & 83);
      cnHeight[cy * cnSize + cx] = hv;
      const rv = 190 + (cs & 55);
      cnRoughCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      cnRoughCtx.fillRect(cx, cy, 2, 2);
    }
    cnRoughCtx.fillStyle = 'rgba(130,130,130,0.65)';
    for (let j = 0; j < cnSize; j += 64) {
      cnRoughCtx.fillRect(j, 0, 2, cnSize);
      cnRoughCtx.fillRect(0, j, cnSize, 2);
      for (let k = 0; k < cnSize; k++) {
        cnHeight[k * cnSize + j] = 64;
        cnHeight[j * cnSize + k] = 64;
      }
    }
  }
  const cnBuf = new Uint8Array(cnSize * cnSize * 4);
  for (let y = 0; y < cnSize; y++) {
    const y0 = (y - 1 + cnSize) & (cnSize - 1);
    const y1 = (y + 1) & (cnSize - 1);
    for (let x = 0; x < cnSize; x++) {
      const x0 = (x - 1 + cnSize) & (cnSize - 1);
      const x1 = (x + 1) & (cnSize - 1);
      const dx = ((cnHeight[y * cnSize + x1] - cnHeight[y * cnSize + x0]) / 255) * 0.9;
      const dy = ((cnHeight[y1 * cnSize + x] - cnHeight[y0 * cnSize + x]) / 255) * 0.9;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const idx = (y * cnSize + x) * 4;
      cnBuf[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      cnBuf[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      cnBuf[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      cnBuf[idx + 3] = 255;
    }
  }
  const concreteNormalTex = new THREE.DataTexture(cnBuf, cnSize, cnSize, THREE.RGBAFormat);
  concreteNormalTex.wrapS = THREE.RepeatWrapping;
  concreteNormalTex.wrapT = THREE.RepeatWrapping;
  concreteNormalTex.repeat.set(6, 2);
  concreteNormalTex.generateMipmaps = true;
  concreteNormalTex.minFilter = THREE.LinearMipmapLinearFilter;
  concreteNormalTex.magFilter = THREE.LinearFilter;
  concreteNormalTex.anisotropy = defaultTexAniso;
  concreteNormalTex.needsUpdate = true;
  const concreteRoughTex = new THREE.CanvasTexture(cnRoughCanvas);
  concreteRoughTex.wrapS = THREE.RepeatWrapping;
  concreteRoughTex.wrapT = THREE.RepeatWrapping;
  concreteRoughTex.repeat.set(6, 2);
  concreteRoughTex.anisotropy = defaultTexAniso;

  const shoulderMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: shoulderTexture,
    normalMap: concreteNormalTex,
    normalScale: new THREE.Vector2(0.52, 0.52),
    roughnessMap: concreteRoughTex,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.48,
  });
  // Physical beveled concrete road curb along both carriageway edges (prevents flat-ribbon appearance)
  const curbGeo = new THREE.BoxGeometry(sectionLength + 0.4, 0.16, 0.42);
  const curbMaterial = new THREE.MeshStandardMaterial({
    color: 0xbec3c7,
    map: shoulderTexture,
    normalMap: concreteNormalTex,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: concreteRoughTex,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.48,
  });
  const seamBaseMat = new THREE.MeshStandardMaterial({
    color: 0x202428,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.25,
  });
  // Subtle weathered grain texture so painted road markings blend physically onto asphalt instead of looking plastic
  const mkCanvas = document.createElement('canvas');
  mkCanvas.width = 128;
  mkCanvas.height = 128;
  const mkCtx = mkCanvas.getContext('2d');
  if (mkCtx) {
    mkCtx.fillStyle = '#ece8da';
    mkCtx.fillRect(0, 0, 128, 128);
    let ms = 90113;
    for (let i = 0; i < 1800; i++) {
      ms = (ms * 1664525 + 1013904223) | 0;
      const mx = (ms >>> 16) & 127;
      ms = (ms * 1664525 + 1013904223) | 0;
      const my = (ms >>> 16) & 127;
      mkCtx.fillStyle = (ms & 7) === 0 ? 'rgba(65,68,72,0.34)' : 'rgba(255,252,242,0.22)';
      mkCtx.fillRect(mx, my, 2, 2);
    }
  }
  const markingTex = new THREE.CanvasTexture(mkCanvas);
  markingTex.colorSpace = THREE.SRGBColorSpace;
  markingTex.wrapS = THREE.RepeatWrapping;
  markingTex.wrapT = THREE.RepeatWrapping;
  markingTex.repeat.set(4, 1);

  // PBR retroreflective road markings: crisp weathered paint by day, softly reflective in headlights at night
  const markingMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4f0df,
    map: markingTex,
    emissive: 0xfff8dc,
    emissiveIntensity: 0.0,
    roughness: 0.68,
    metalness: 0.02,
    envMapIntensity: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const yellowMaterial = new THREE.MeshStandardMaterial({
    color: 0xdcb42a,
    map: markingTex,
    emissive: 0xffd24d,
    emissiveIntensity: 0.0,
    roughness: 0.66,
    metalness: 0.02,
    envMapIntensity: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const catEyeWhiteGeo = new THREE.BoxGeometry(0.18, 0.045, 0.14);
  const catEyeAmberGeo = new THREE.BoxGeometry(0.18, 0.045, 0.14);
  const catEyeWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 0.22,
    roughness: 0.2,
    metalness: 0.35,
  });
  const catEyeAmberMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xffa500,
    emissiveIntensity: 0.28,
    roughness: 0.2,
    metalness: 0.35,
  });

  const sectionGroups: { x: number; group: THREE.Group; micro: THREE.Object3D[] }[] = [];
  const getSectionGroup = (sectionIdx: number, centerX: number): { group: THREE.Group; micro: THREE.Object3D[] } => {
    let entry = sectionGroups[sectionIdx];
    if (!entry) {
      const group = new THREE.Group();
      group.name = `RoadSection_${sectionIdx}`;
      group.visible = Math.abs(centerX - (roadStart + 65)) <= 3600 + sectionLength;
      root.add(group);
      entry = { x: centerX, group, micro: [] };
      sectionGroups[sectionIdx] = entry;
    }
    return entry;
  };

  const addPlaneSection = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    collection: THREE.BufferGeometry[],
    receiveShadow = false,
    parent: THREE.Object3D = root,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    collection.push(geometry);
  };

  for (let section = 0; section < sectionCount; section++) {
    const centerX = roadStart + section * sectionLength + sectionLength / 2;
    const actualLength = Math.min(sectionLength, roadEnd - (roadStart + section * sectionLength));
    const secEntry = getSectionGroup(section, centerX);
    const secGroup = secEntry.group;
    // On Hong Kong keep ground only on the urban land side so Victoria Harbour water is never buried under dirt.
    if (isHongKong) {
      const groundGeometry = new THREE.PlaneGeometry(actualLength + 20, 526);
      addPlaneSection(groundGeometry, groundMaterial, centerX, -0.12, 187.3, groundGeometries, true, secGroup);
    }

    // Continuous dark under-seam foundation prevents any hairline sky/ground gap between road sections
    const seamBedGeo = new THREE.PlaneGeometry(actualLength + 2.5, (roadHalfWidth + shoulderWidth) * 2 + 1.2);
    addPlaneSection(seamBedGeo, seamBaseMat, centerX, -0.012, 0, roadGeometries, false, secGroup);

    const asphaltGeometry = new THREE.PlaneGeometry(actualLength, roadHalfWidth * 2);
    addPlaneSection(asphaltGeometry, asphaltMaterial, centerX, 0.012, 0, roadGeometries, true, secGroup);

    for (const side of [-1, 1]) {
      const shoulderGeometry = new THREE.PlaneGeometry(actualLength + 0.4, shoulderWidth);
      addPlaneSection(
        shoulderGeometry, shoulderMaterial, centerX, 0.002,
        side * (roadHalfWidth + shoulderWidth / 2), roadGeometries, true, secGroup
      );
      // Raised concrete curb separating asphalt carriageway from shoulder for authentic 3D road profile
      const curbMesh = new THREE.Mesh(curbGeo, curbMaterial);
      curbMesh.position.set(centerX, 0.078, side * (roadHalfWidth + 0.21));
      curbMesh.receiveShadow = true;
      secGroup.add(curbMesh);
    }

    // Solid white shoulder edge lines bonded flush to the asphalt (no floating gaps)
    for (const edgeZ of [-roadHalfWidth + 1.05, roadHalfWidth - 1.05]) {
      const edgeGeometry = new THREE.PlaneGeometry(actualLength, 0.28);
      addPlaneSection(edgeGeometry, markingMaterial, centerX, 0.017, edgeZ, markingGeometries, false, secGroup);
    }
    // Crisp double solid yellow center divider (no overlapping white dashes!)
    for (const cyZ of [-0.24, 0.24]) {
      const centerLineGeometry = new THREE.PlaneGeometry(actualLength, 0.18);
      addPlaneSection(centerLineGeometry, yellowMaterial, centerX, 0.017, cyZ, markingGeometries, false, secGroup);
    }

    // Real 3-lane-per-direction dashed white lane dividers at z = ±5.8m and ±11.4m
    const localDashPositions: number[] = [];
    const localDashIndices: number[] = [];
    const laneDividersZ = [-11.4, -5.8, 5.8, 11.4];
    const sectionStart = roadStart + section * sectionLength;
    const sectionEnd = sectionStart + actualLength;
    const dashStep = 18;
    const firstDash = Math.ceil((sectionStart + 9 - roadStart) / dashStep) * dashStep + roadStart;
    for (let dashX = firstDash; dashX < sectionEnd - 6; dashX += dashStep) {
      const localX = dashX - centerX;
      const halfLength = 2.75;
      const halfWidth = 0.095;
      for (let li = 0; li < laneDividersZ.length; li++) {
        const lz = laneDividersZ[li];
        const base = localDashPositions.length / 3;
        localDashPositions.push(
          localX - halfLength, 0.018, lz - halfWidth,
          localX + halfLength, 0.018, lz - halfWidth,
          localX + halfLength, 0.018, lz + halfWidth,
          localX - halfLength, 0.018, lz + halfWidth,
        );
        localDashIndices.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
    const dashGeometry = new THREE.BufferGeometry();
    dashGeometry.setAttribute('position', new THREE.Float32BufferAttribute(localDashPositions, 3));
    dashGeometry.setIndex(localDashIndices);
    dashGeometry.computeVertexNormals();
    const dashMesh = new THREE.Mesh(dashGeometry, markingMaterial);
    dashMesh.position.set(centerX, 0, 0);
    secGroup.add(dashMesh);
    markingGeometries.push(dashGeometry);

    // Instanced retroreflective road cat's-eyes aligned precisely to the double yellow center & lane lines
    const studSpacing = 24;
    const firstStud = Math.ceil((sectionStart + 10) / studSpacing) * studSpacing;
    const studCountPerRow = Math.max(0, Math.floor((sectionEnd - 10 - firstStud) / studSpacing) + 1);
    if (studCountPerRow > 0) {
      const catDummy = new THREE.Object3D();
      const centerStuds = new THREE.InstancedMesh(catEyeAmberGeo, catEyeAmberMat, studCountPerRow);
      const edgeStuds = new THREE.InstancedMesh(catEyeWhiteGeo, catEyeWhiteMat, studCountPerRow * 6);
      let ci = 0;
      let ei = 0;
      for (let sx = firstStud; sx <= sectionEnd - 10; sx += studSpacing) {
        const lx = sx - centerX;
        catDummy.position.set(lx, 0.024, 0);
        catDummy.updateMatrix();
        centerStuds.setMatrixAt(ci++, catDummy.matrix);
        for (const mz of [-roadHalfWidth + 1.05, -11.4, -5.8, 5.8, 11.4, roadHalfWidth - 1.05]) {
          catDummy.position.set(lx, 0.024, mz);
          catDummy.updateMatrix();
          edgeStuds.setMatrixAt(ei++, catDummy.matrix);
        }
      }
      centerStuds.count = ci;
      edgeStuds.count = ei;
      centerStuds.position.x = centerX;
      edgeStuds.position.x = centerX;
      centerStuds.computeBoundingSphere();
      edgeStuds.computeBoundingSphere();
      centerStuds.frustumCulled = true;
      edgeStuds.frustumCulled = true;
      secGroup.add(centerStuds, edgeStuds);
      secEntry.micro.push(centerStuds, edgeStuds);
    }
  }

  // Photorealistic roadside lighting hardware: brushed galvanized steel, tapered shaft,
  // engineered flange, visible anchor bolts, welded collars and a shaped LED luminaire.
  const poleCanvas = document.createElement('canvas');
  poleCanvas.width = 128; poleCanvas.height = 512;
  const poleCtx = poleCanvas.getContext('2d');
  if (poleCtx) {
    const metalGradient = poleCtx.createLinearGradient(0, 0, 128, 0);
    metalGradient.addColorStop(0, '#353a3e');
    metalGradient.addColorStop(0.18, '#70777b');
    metalGradient.addColorStop(0.36, '#969da0');
    metalGradient.addColorStop(0.52, '#5d6468');
    metalGradient.addColorStop(0.78, '#858b8e');
    metalGradient.addColorStop(1, '#3b4145');
    poleCtx.fillStyle = metalGradient;
    poleCtx.fillRect(0, 0, 128, 512);
    // Fine vertical brushed-metal streaks, subdued enough to avoid a cartoon sheen.
    let metalSeed = 36127;
    for (let i = 0; i < 950; i++) {
      metalSeed = (metalSeed * 1664525 + 1013904223) | 0;
      const x = (metalSeed >>> 16) & 127;
      metalSeed = (metalSeed * 1664525 + 1013904223) | 0;
      const alpha = 0.025 + ((metalSeed >>> 8) & 15) / 500;
      poleCtx.fillStyle = (metalSeed & 1) ? 'rgba(255,255,255,' + alpha + ')' : 'rgba(10,12,14,' + alpha + ')';
      poleCtx.fillRect(x, 0, 1, 512);
    }
  }
  const poleTexture = new THREE.CanvasTexture(poleCanvas);
  poleTexture.colorSpace = THREE.SRGBColorSpace;
  poleTexture.wrapS = THREE.RepeatWrapping;
  poleTexture.wrapT = THREE.ClampToEdgeWrapping;
  poleTexture.anisotropy = defaultTexAniso;
  const poleMaterial = new THREE.MeshStandardMaterial({
    color: 0xa4aaad, map: poleTexture, metalness: 0.78, roughness: 0.44, envMapIntensity: 0.72,
  });
  const baseMaterial = new THREE.MeshStandardMaterial({ color: 0x555b60, metalness: 0.72, roughness: 0.58 });
  const armMaterial = new THREE.MeshStandardMaterial({ color: 0x555c61, metalness: 0.76, roughness: 0.4 });
  const collarMaterial = new THREE.MeshStandardMaterial({ color: 0x737a7e, metalness: 0.82, roughness: 0.36 });
  const boltMaterial = new THREE.MeshStandardMaterial({ color: 0x9da2a4, metalness: 0.88, roughness: 0.3 });
  const lampMaterial = new THREE.MeshStandardMaterial({
    color: 0x777d82, metalness: 0.58, roughness: 0.38,
  });
  const poleGeometry = new THREE.CylinderGeometry(0.085, 0.17, 9.2, 20, 8, false);
  const baseGeometry = new THREE.CylinderGeometry(0.34, 0.39, 0.48, 20, 2);
  const collarGeometry = new THREE.CylinderGeometry(0.13, 0.13, 0.12, 20, 1);
  const boltGeometry = new THREE.CylinderGeometry(0.045, 0.045, 0.065, 6, 1);
  // Real outreach arm: rises from the pole top, bends over the carriageway and dips slightly (local +z = towards the road).
  const armCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 8.85, 0),
    new THREE.Vector3(0, 9.85, 0.45),
    new THREE.Vector3(0, 9.38, 1.95)
  );
  const armGeometry = new THREE.TubeGeometry(armCurve, 14, 0.058, 10, false);
  // Cobra-head LED luminaire: smooth ellipsoid housing + flat luminous diffuser underneath.
  const lampGeometry = new THREE.SphereGeometry(1, 20, 10);
  lampGeometry.scale(0.56, 0.12, 0.25);
  const lampLensGeometry = new THREE.BoxGeometry(0.72, 0.02, 0.3);
  const doorGeometry = new THREE.BoxGeometry(0.17, 0.55, 0.035);
  const lampLensMaterial = new THREE.MeshStandardMaterial({
    color: 0xf5e8c8, emissive: 0xffd98a, emissiveIntensity: 0.12,
    metalness: 0.05, roughness: 0.30,
  });

  // Directional photometric light pools aligned under each roadside pole arm (prevents doubled additive wash at z=0).
  const lampPoolCanvas = document.createElement('canvas');
  lampPoolCanvas.width = 512;
  lampPoolCanvas.height = 512;
  const lampPoolCtx = lampPoolCanvas.getContext('2d');
  if (lampPoolCtx) {
    const glow = lampPoolCtx.createRadialGradient(256, 256, 12, 256, 256, 250);
    glow.addColorStop(0, 'rgba(255, 232, 182, 0.72)');
    glow.addColorStop(0.28, 'rgba(255, 214, 142, 0.36)');
    glow.addColorStop(0.62, 'rgba(255, 198, 118, 0.10)');
    glow.addColorStop(1, 'rgba(255, 190, 104, 0)');
    lampPoolCtx.fillStyle = glow;
    lampPoolCtx.fillRect(0, 0, 512, 512);
  }
  const lampPoolTexture = new THREE.CanvasTexture(lampPoolCanvas);
  lampPoolTexture.colorSpace = THREE.SRGBColorSpace;
  const lampPoolMaterial = new THREE.MeshBasicMaterial({
    map: lampPoolTexture,
    color: 0xffdfad,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
  });
  const lampPoolGeometry = new THREE.PlaneGeometry(46, 24).rotateX(-Math.PI / 2);

  const poleSpacing = 120;
  const poleStart = roadStart + 60;
  for (let section = 0; section < sectionCount; section++) {
    const centerX = roadStart + section * sectionLength + sectionLength / 2;
    const sectionStart = roadStart + section * sectionLength;
    const sectionEnd = sectionStart + Math.min(sectionLength, roadEnd - sectionStart);
    const firstPoleX = poleStart + Math.ceil((sectionStart - poleStart) / poleSpacing) * poleSpacing;
    const poleCount = Math.max(0, Math.floor((sectionEnd - 1 - firstPoleX) / poleSpacing) + 1);
    if (!poleCount) continue;

    const capacity = poleCount * 2;
    const poleInstances = new THREE.InstancedMesh(poleGeometry, poleMaterial, capacity);
    const baseInstances = new THREE.InstancedMesh(baseGeometry, baseMaterial, capacity);
    const collarInstances = new THREE.InstancedMesh(collarGeometry, collarMaterial, capacity * 3);
    const doorInstances = new THREE.InstancedMesh(doorGeometry, armMaterial, capacity);
    const boltInstances = new THREE.InstancedMesh(boltGeometry, boltMaterial, capacity * 4);
    const armInstances = new THREE.InstancedMesh(armGeometry, armMaterial, capacity);
    const lampInstances = new THREE.InstancedMesh(lampGeometry, lampMaterial, capacity);
    const lensInstances = new THREE.InstancedMesh(lampLensGeometry, lampLensMaterial, capacity);
    const lampPoolInstances = new THREE.InstancedMesh(lampPoolGeometry, lampPoolMaterial, capacity);
    const dummy = new THREE.Object3D();
    let instance = 0;
    let collarIndex = 0;
    let boltIndex = 0;
    for (let poleX = firstPoleX; poleX < sectionEnd - 1; poleX += poleSpacing) {
      const localX = poleX - centerX;
      for (const side of [-1, 1]) {
        const z = side * (roadHalfWidth + shoulderWidth + 2.4);
        dummy.position.set(localX, 4.85, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleInstances.setMatrixAt(instance, dummy.matrix);

        dummy.position.set(localX, 0.24, z);
        dummy.updateMatrix();
        baseInstances.setMatrixAt(instance, dummy.matrix);

        // Raised metal collars and four real-looking flange anchor bolts per base.
        for (const collarY of [0.57, 4.6, 8.42]) {
          dummy.position.set(localX, collarY, z);
          dummy.updateMatrix();
          collarInstances.setMatrixAt(collarIndex++, dummy.matrix);
        }
        for (let bolt = 0; bolt < 4; bolt++) {
          const angle = bolt * Math.PI / 2 + Math.PI / 4;
          dummy.position.set(localX + Math.cos(angle) * 0.245, 0.49, z + Math.sin(angle) * 0.245);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          boltInstances.setMatrixAt(boltIndex++, dummy.matrix);
        }

        // Maintenance hatch on the pole, facing away from traffic.
        dummy.position.set(localX, 1.25, z + side * 0.17);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        doorInstances.setMatrixAt(instance, dummy.matrix);

        // Curved outreach arm bending over the carriageway.
        dummy.position.set(localX, 0, z);
        dummy.rotation.set(0, side > 0 ? Math.PI : 0, 0);
        dummy.updateMatrix();
        armInstances.setMatrixAt(instance, dummy.matrix);

        // Luminaire hangs at the end of the arm, tilted slightly toward the lane.
        dummy.position.set(localX, 9.3, z - side * 1.95);
        dummy.rotation.set(0.05 * side, 0, 0);
        dummy.updateMatrix();
        lampInstances.setMatrixAt(instance, dummy.matrix);

        dummy.position.set(localX, 9.19, z - side * 1.95);
        dummy.rotation.set(0.05 * side, 0, 0);
        dummy.updateMatrix();
        lensInstances.setMatrixAt(instance, dummy.matrix);

        // Pool aligned beneath each pole arm so warm streetlamp spill reads physically on the asphalt lanes.
        dummy.position.set(localX, 0.032, side * 9.5);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lampPoolInstances.setMatrixAt(instance, dummy.matrix);
        instance++;
      }
    }
    poleInstances.count = instance;
    baseInstances.count = instance;
    collarInstances.count = collarIndex;
    boltInstances.count = boltIndex;
    armInstances.count = instance;
    doorInstances.count = instance;
    lampInstances.count = instance;
    lensInstances.count = instance;
    lampPoolInstances.count = instance;
    const secEntry = getSectionGroup(section, centerX);
    const secGroup = secEntry.group;
    for (const instanced of [poleInstances, baseInstances, collarInstances, boltInstances, armInstances, doorInstances, lampInstances, lensInstances, lampPoolInstances]) {
      instanced.computeBoundingSphere();
      // Only cars cast shadows in the tight player shadow frustum; poles/bolts/additive pools skip the shadow pass.
      instanced.castShadow = false;
      instanced.receiveShadow = instanced === poleInstances || instanced === baseInstances || instanced === armInstances;
      instanced.frustumCulled = true;
      instanced.position.x = centerX;
      secGroup.add(instanced);
    }
    secEntry.micro.push(collarInstances, boltInstances, doorInstances);
  }


  // Full-length realistic galvanized highway guardrails on both sides.
  // Repeated as local instanced meshes per 2 km road section to preserve precision
  // and avoid high-speed shimmer/z-fighting on the 80 km straight.
  const barrierMaterial = new THREE.MeshStandardMaterial({
    color: 0xa2abb2, metalness: 0.88, roughness: 0.28, envMapIntensity: 1.25,
  });
  const barrierPostMaterial = new THREE.MeshStandardMaterial({
    color: 0x6b7379, metalness: 0.82, roughness: 0.4, envMapIntensity: 1.05,
  });
  // W-beam corrugated profile (u = depth towards the road, v = height), extruded along the road.
  const beamFront: Array<[number, number]> = [[0, 0], [0.045, 0.08], [0, 0.16], [0.045, 0.24], [0, 0.32]];
  const beamShape = new THREE.Shape();
  beamShape.moveTo(beamFront[0][0], beamFront[0][1]);
  for (let i = 1; i < beamFront.length; i++) beamShape.lineTo(beamFront[i][0], beamFront[i][1]);
  for (let i = beamFront.length - 1; i >= 0; i--) beamShape.lineTo(beamFront[i][0] + 0.012, beamFront[i][1]);
  beamShape.closePath();
  const barrierRailGeometry = new THREE.ExtrudeGeometry(beamShape, { depth: 4.08, bevelEnabled: false, steps: 1 });
  // Centre it: extrusion runs along +z, rotate so it runs along x, centred on the panel; y centred on the beam.
  barrierRailGeometry.translate(-0.03, -0.16, -2.04);
  barrierRailGeometry.rotateY(Math.PI / 2);
  const barrierPostGeometry = new THREE.BoxGeometry(0.12, 0.92, 0.12);
  const barrierReflectorGeometry = new THREE.BoxGeometry(0.055, 0.18, 0.018);
  const barrierReflectorMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4efcf, emissive: 0xffdf80, emissiveIntensity: 0.18,
    metalness: 0.14, roughness: 0.24,
  });
  const barrierSpacing = 4;
  const barrierOffsetZ = roadHalfWidth + shoulderWidth + 0.42;
  for (let section = 0; !isHongKong && section < sectionCount; section++) {
    const centerX = roadStart + section * sectionLength + sectionLength / 2;
    const sectionStart = roadStart + section * sectionLength;
    const actualLength = Math.min(sectionLength, roadEnd - sectionStart);
    const panelCount = Math.ceil(actualLength / barrierSpacing);
    const railInstances = new THREE.InstancedMesh(barrierRailGeometry, barrierMaterial, panelCount * 2);
    const postInstances = new THREE.InstancedMesh(barrierPostGeometry, barrierPostMaterial, panelCount * 2);
    const reflectorInstances = new THREE.InstancedMesh(barrierReflectorGeometry, barrierReflectorMaterial, panelCount * 2);
    const dummy = new THREE.Object3D();
    let railIndex = 0;
    let postIndex = 0;
    let reflectorIndex = 0;
    for (let i = 0; i < panelCount; i++) {
      const worldX = sectionStart + Math.min(i * barrierSpacing + barrierSpacing / 2, actualLength - 0.5);
      const localX = worldX - centerX;
      for (const side of [-1, 1]) {
        const z = side * barrierOffsetZ;
        dummy.position.set(localX, 0.50, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postInstances.setMatrixAt(postIndex++, dummy.matrix);

        // W-beam sits on the road side of the post, corrugations facing the lane.
        dummy.position.set(localX, 0.79, z - side * 0.075);
        dummy.rotation.set(0, side > 0 ? 0 : Math.PI, 0);
        dummy.updateMatrix();
        railInstances.setMatrixAt(railIndex++, dummy.matrix);
        dummy.rotation.set(0, 0, 0);

        // Small pale retro-reflective markers on the road-facing side of each post.
        dummy.position.set(localX, 0.79, z - side * 0.125);
        dummy.updateMatrix();
        reflectorInstances.setMatrixAt(reflectorIndex++, dummy.matrix);
      }
    }
    railInstances.count = railIndex;
    postInstances.count = postIndex;
    reflectorInstances.count = reflectorIndex;
    const secEntry = getSectionGroup(section, centerX);
    const secGroup = secEntry.group;
    for (const instanced of [railInstances, postInstances, reflectorInstances]) {
      instanced.computeBoundingSphere();
      instanced.castShadow = false;
      instanced.receiveShadow = instanced !== reflectorInstances;
      instanced.frustumCulled = true;
      instanced.position.x = centerX;
      secGroup.add(instanced);
    }
    secEntry.micro.push(reflectorInstances);
  }

  // Subtle start/finish marking, localized around the start line.
  const finish = new THREE.Mesh(new THREE.PlaneGeometry(3.2, roadHalfWidth * 2 - 2), markingMaterial);
  finish.rotation.x = -Math.PI / 2;
  finish.position.set(roadStart + 65, 0.020, 0);
  root.add(finish);

  const waypoints = Array.from({ length: 401 }, (_, i) => ({
    x: isHongKong && i === 0 ? roadStart + 65 : roadStart + (i / 400) * roadLength,
    y: isHongKong ? 0.012 : 0,
    z: 0,
  }));

  // Roadside architecture: load only verified bundled GLBs from /models so zero 404 requests fire.
  // Hong Kong uses its dedicated high-contrast procedural glass skyscraper skyline below.
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const { mergeGeometries } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  const buildingLoader = configureSafeGltfTextures(new GLTFLoader());
  const buildingFiles: string[] = ['brick-building.glb'];
  const buildingByteWeights: number[] = [865000];
  const buildingByteTotal = Math.max(1, buildingByteWeights.reduce((sum, value) => sum + value, 0));
  const buildingBytesLoaded = buildingFiles.map(() => 0);
  const buildingTemplates: THREE.Group[] = [];
  const buildingSharedGeometries: THREE.BufferGeometry[] = [];
  const buildingSharedMaterials = new Set<THREE.Material>();
  const buildingInstances: { x: number; group: THREE.Group }[] = [];
  const baseHref = typeof document !== 'undefined' && document.baseURI
    ? document.baseURI
    : (typeof window !== 'undefined' ? window.location.href : 'http://localhost/');
  const basePrefix = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  const modelsBase = new URL(`${basePrefix.endsWith('/') ? basePrefix : `${basePrefix}/`}models/`, baseHref);
  const reportBuildingDownload = () => {
    if (buildingFiles.length === 0) return;
    const fraction = buildingBytesLoaded.reduce((sum, value) => sum + value, 0) / buildingByteTotal;
    onProgress?.(42 + Math.min(1, fraction) * 4, `جاري تحميل مباني المدينة... ${Math.round(Math.min(1, fraction) * 100)}%`);
  };

  const buildingResults = await Promise.all(buildingFiles.map(async (file, index) => {
    try {
      const gltf = await buildingLoader.loadAsync(new URL(file, modelsBase).href, (event) => {
        if (event.total > 0) {
          buildingBytesLoaded[index] = buildingByteWeights[index] * Math.min(1, event.loaded / event.total);
          reportBuildingDownload();
        }
      });
      buildingBytesLoaded[index] = buildingByteWeights[index];
      reportBuildingDownload();
      return { file, gltf };
    } catch (error) {
      console.warn('Roadside building asset skipped:', file, error);
      buildingBytesLoaded[index] = buildingByteWeights[index];
      reportBuildingDownload();
      return null;
    }
  }));
  const loadedBuildings = buildingResults.filter(
    (result): result is { file: string; gltf: import('three/examples/jsm/loaders/GLTFLoader.js').GLTF } => result !== null
  );

  const buildingManagedTextures = new Set<THREE.Texture>();
  const isCoarsePhone = isCoarsePhoneEarly;
  const initialBuildingAniso = isCoarsePhone ? 2 : 8;

  onProgress?.(46, 'تم تحميل ملفات المباني، جاري إصلاح مواضعها وتحسينها...');
  for (let modelIndex = 0; modelIndex < loadedBuildings.length; modelIndex++) {
    const { file, gltf } = loadedBuildings[modelIndex];
    const sourceRoot = gltf.scene;
    sourceRoot.updateMatrixWorld(true);
    const materialGeometryMap = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
    sourceRoot.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !(mesh.geometry instanceof THREE.BufferGeometry)) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const material = materials[0];
      if (!material) return;
      buildingSharedMaterials.add(material);
      const std = material as THREE.MeshStandardMaterial;
      if (!std.transparent && !(std.alphaTest > 0)) {
        // Solid skyscraper walls only need outward faces — cuts mobile fragment fill-rate nearly in half.
        std.side = THREE.FrontSide;
      }
      if ('envMapIntensity' in std && typeof std.envMapIntensity === 'number') {
        std.envMapIntensity = Math.min(Math.max(std.envMapIntensity, 0.58), 0.78);
      }
      for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.emissiveMap]) {
        if (!tex) continue;
        if (tex === std.map || tex === std.emissiveMap) tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        if (tex.anisotropy < initialBuildingAniso) {
          tex.anisotropy = initialBuildingAniso;
          tex.needsUpdate = true;
        }
        buildingManagedTextures.add(tex);
      }
      const signature = Object.entries(mesh.geometry.attributes).sort(([a], [b]) => a.localeCompare(b)).map(([name, attribute]) => `${name}:${attribute.itemSize}:${attribute.normalized}:${attribute.array.constructor.name}`).join('|') + ':index=' + Boolean(mesh.geometry.index);
      const key = material.uuid + ':' + signature;
      const geometry = mesh.geometry.clone();
      geometry.applyMatrix4(mesh.matrixWorld);
      // Preserve authored crisp skyscraper normals; only compute when missing to prevent rounded shading & slow load stalls.
      if (!geometry.getAttribute('normal')) {
        geometry.computeVertexNormals();
      }
      const bucket = materialGeometryMap.get(key) ?? { material, geometries: [] };
      bucket.geometries.push(geometry);
      materialGeometryMap.set(key, bucket);
    });

    const mergedRoot = new THREE.Group();
    mergedRoot.name = 'OptimizedRoadsideBuilding_' + file;
    for (const { material, geometries } of materialGeometryMap.values()) {
      let merged: THREE.BufferGeometry | null = null;
      try {
        merged = mergeGeometries(geometries, false);
      } catch (error) {
        console.warn('Building geometry merge skipped; retaining mesh parts:', file, error);
      }
      if (merged) {
        geometries.forEach((geometry) => geometry.dispose());
        merged.computeBoundingBox();
        merged.computeBoundingSphere();
        buildingSharedGeometries.push(merged);
        const mesh = new THREE.Mesh(merged, material);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.frustumCulled = true;
        mergedRoot.add(mesh);
      } else {
        for (const geometry of geometries) {
          geometry.computeBoundingBox();
          geometry.computeBoundingSphere();
          buildingSharedGeometries.push(geometry);
          const mesh = new THREE.Mesh(geometry, material);
          mesh.castShadow = false;
          mesh.receiveShadow = true;
          mesh.frustumCulled = true;
          mergedRoot.add(mesh);
        }
      }
    }

    mergedRoot.updateMatrixWorld(true);
    const modelBounds = new THREE.Box3().setFromObject(mergedRoot);
    if (!modelBounds.isEmpty()) {
      const center = modelBounds.getCenter(new THREE.Vector3());
      const size = modelBounds.getSize(new THREE.Vector3());
      const normalized = new THREE.Group();
      normalized.add(mergedRoot);
      mergedRoot.position.set(-center.x, -modelBounds.min.y, -center.z);
      normalized.name = 'NormalizedRoadsideBuilding_' + file;
      normalized.userData.buildingSize = { x: size.x, y: size.y, z: size.z };
      buildingTemplates.push(normalized);
    } else {
      buildingTemplates.push(mergedRoot);
    }

    sourceRoot.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) mesh.geometry.dispose();
    });
    onProgress?.(46 + ((modelIndex + 1) / Math.max(1, loadedBuildings.length)), `جاري تجهيز مبنى ${modelIndex + 1}/${loadedBuildings.length}...`);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }

  // Remove billboard/image-like assets: models with an almost zero thickness
  // are flat facade cards, not genuine 3D buildings.
  const solidBuildingTemplates = buildingTemplates.filter((template) => {
    const d = template.userData.buildingSize as { x: number; y: number; z: number } | undefined;
    if (!d || d.y < 1) return false;
    const smallest = Math.min(d.x, d.z);
    const largest = Math.max(d.x, d.y, d.z);
    // Reject thin billboard/card meshes more aggressively: a true building must
    // have substantial depth as well as width and height.
    return smallest >= 2.8 && smallest / largest >= 0.085 && d.x >= 3.5 && d.z >= 3.5 && d.y >= 5;
  });
  // Deterministic city distribution across the whole 80 km course.
  // Scale every genuine 3D building by its height, so tiny source models are
  // enlarged and all buildings occupy a consistent realistic height range.
  let buildingSeed = 928371;
  const buildingRandom = () => {
    buildingSeed = (buildingSeed * 1664525 + 1013904223) | 0;
    return (buildingSeed >>> 0) / 4294967296;
  };
  const buildingSpacingMin = isHongKong ? 185 : 260;
  const buildingSpacingMax = isHongKong ? 290 : 420;
  let buildingIndex = 0;
  // Solid spatial collision map (80 m cells). Every barrier, building, bridge pier & gantry pillar registers here.
  const guardrailSolids: Record<string, SolidBox[]> = {};
  const addSolidBox = (box: SolidBox) => {
    const c0x = Math.floor((box.x - box.hw) / 80);
    const c1x = Math.floor((box.x + box.hw) / 80);
    const c0z = Math.floor((box.z - box.hd) / 80);
    const c1z = Math.floor((box.z + box.hd) / 80);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const key = `${cx},${cz}`;
        let list = guardrailSolids[key];
        if (!list) {
          list = [];
          guardrailSolids[key] = list;
        }
        list.push(box);
      }
    }
  };
  const placedBuildingBox = new THREE.Box3();
  const placedBuildingSize = new THREE.Vector3();
  const placedBuildingCenter = new THREE.Vector3();
  const hkBeaconPositions: THREE.Vector3[] = [];

  for (const side of solidBuildingTemplates.length ? [-1, 1] : []) {
    let buildingX = roadStart + 170 + (side === 1 ? 95 : 0);
    while (buildingX < roadEnd - 100) {
      const templateIndex = buildingIndex % solidBuildingTemplates.length;
      const template = solidBuildingTemplates[templateIndex];
      if (!template) break;
      const dimensions = template.userData.buildingSize as { x: number; y: number; z: number } | undefined;
      const sourceHeight = Math.max(1, dimensions?.y ?? 20);
      const targetHeight = isHongKong ? 64 + ((buildingIndex % 4) * 9) : 42;
      const uniformScale = Math.max(0.25, Math.min(40, targetHeight / sourceHeight));
      const inwardYaw = side === -1 ? Math.PI : 0;
      const modelDepth = Math.max(1, dimensions?.z ?? 18);
      const modelWidth = Math.max(1, dimensions?.x ?? 18);
      const rotatedDepth = Math.abs(Math.cos(inwardYaw)) * modelDepth + Math.abs(Math.sin(inwardYaw)) * modelWidth;
      const rotatedWidth = Math.abs(Math.sin(inwardYaw)) * modelDepth + Math.abs(Math.cos(inwardYaw)) * modelWidth;
      const scaledHalfDepth = rotatedDepth * uniformScale * 0.5;
      const scaledHalfWidth = rotatedWidth * uniformScale * 0.5;
      // Never place buildings across Hong Kong overpass decks/abutments (bridges stand every 960 m from roadStart + 260).
      if (isHongKong) {
        const rel = ((buildingX - (roadStart + 260)) % 960 + 960) % 960;
        const nearBridge = Math.min(rel, 960 - rel) < 16 + scaledHalfWidth;
        if (nearBridge) {
          buildingX += Math.max(58, scaledHalfWidth + 18);
          continue;
        }
      }
      const copy = template.clone(true);
      const file = template.name.replace('NormalizedRoadsideBuilding_', '') || 'building';
      copy.name = 'RoadsideBuilding_' + file + '_' + buildingIndex;
      copy.scale.setScalar(uniformScale);
      copy.rotation.set(0, inwardYaw, 0);
      const lateralOffset = barrierOffsetZ + (isHongKong ? 10 : 8) + scaledHalfDepth;
      // Seat buildings flush on the urban sidewalk top (y = 0.28 m in Hong Kong) so lobbies are never buried.
      copy.position.set(0, 0, 0);
      copy.updateMatrixWorld(true);
      const placedBounds = new THREE.Box3().setFromObject(copy);
      const groundCorrection = (placedBounds.isEmpty() ? 0 : -placedBounds.min.y) + (isHongKong ? 0.28 : 0);
      copy.position.set(buildingX, groundCorrection, side * lateralOffset);
      copy.updateMatrixWorld(true);
      // Verify actual transformed bounds never protrude into road barriers, bridges, or gantries on Hong Kong.
      placedBuildingBox.setFromObject(copy);
      if (isHongKong && !placedBuildingBox.isEmpty()) {
        placedBuildingBox.getSize(placedBuildingSize);
        placedBuildingBox.getCenter(placedBuildingCenter);
        const minClearZ = barrierOffsetZ + 2.2;
        const actualInnerZ = Math.abs(placedBuildingCenter.z) - placedBuildingSize.z * 0.5;
        if (actualInnerZ < minClearZ) {
          copy.position.z += side * (minClearZ - actualInnerZ);
          copy.updateMatrixWorld(true);
          placedBuildingBox.setFromObject(copy);
          placedBuildingBox.getSize(placedBuildingSize);
          placedBuildingBox.getCenter(placedBuildingCenter);
        }
        const relActual = ((placedBuildingCenter.x - (roadStart + 260)) % 960 + 960) % 960;
        const distBridge = Math.min(relActual, 960 - relActual);
        if (distBridge < 12.5 + placedBuildingSize.x * 0.5) {
          buildingX += Math.max(58, placedBuildingSize.x * 0.5 + 16);
          continue;
        }
      }
      // Register exact solid footprint for every building so cars can never pass through buildings.
      if (!placedBuildingBox.isEmpty()) {
        placedBuildingBox.getSize(placedBuildingSize);
        placedBuildingBox.getCenter(placedBuildingCenter);
        addSolidBox({
          x: placedBuildingCenter.x,
          z: placedBuildingCenter.z,
          hw: Math.max(1.5, placedBuildingSize.x * 0.5),
          hd: Math.max(1.5, placedBuildingSize.z * 0.5),
          h: Math.max(4, placedBuildingSize.y),
          minY: isHongKong ? 0 : undefined,
          maxY: isHongKong ? Math.max(4, placedBuildingBox.max.y) : undefined,
        });
        if (isHongKong && placedBuildingSize.y >= 46) {
          hkBeaconPositions.push(new THREE.Vector3(placedBuildingCenter.x, placedBuildingBox.max.y + 0.85, placedBuildingCenter.z));
        }
      }
      copy.visible = Math.abs(buildingX - (roadStart + 65)) <= 8200;
      copy.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = false;
          // Buildings sit outside the tight car shadow box; skipping PCF shadow reads on skyscrapers saves huge mobile GPU cost.
          mesh.receiveShadow = false;
        }
      });
      root.add(copy);
      buildingInstances.push({ x: buildingX, group: copy });
      buildingIndex++;
      buildingX += buildingSpacingMin + buildingRandom() * (buildingSpacingMax - buildingSpacingMin);
      if (buildingIndex % (isCoarsePhone ? 20 : 40) === 0) {
        onProgress?.(47 + Math.min(0.9, (buildingIndex / 700) * 0.9), `جاري توزيع مباني المدينة... ${buildingIndex} مبنى`);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
    }
  }
  onProgress?.(48, `اكتمل تجهيز المباني: ${buildingInstances.length} مبنى`);

  // Realistic built-in Hong Kong expressway architecture:
  // - Solid red-and-white reflective chevron barrier strips mounted on Jersey concrete bases
  // - Painted red/white inner rumble kerb strips along both asphalt edges
  // - Composite concrete box-girder overpasses/bridges with solid tapered piers & hazard chevron wraps
  // - Steel truss gantries with procedural HK directional signage & solid pillars
  // - Urban sidewalks, Victoria Harbour coastal seawall + animated wave water, Victoria Peak hillside
  const hongKongSharedGeometries: THREE.BufferGeometry[] = [];
  const hongKongSharedMaterials = new Set<THREE.Material>();
  const hkManagedTextures: THREE.Texture[] = [];
  const neonMaterials: THREE.MeshStandardMaterial[] = [];
  const hkChevronReflectiveMats: THREE.MeshStandardMaterial[] = [];
  const hkBridgeLightMats: THREE.MeshStandardMaterial[] = [];
  const hkWaterReflMats: { mat: THREE.MeshBasicMaterial; base: number; night: number; phase: number; lastGlow: number }[] = [];
  let hkTowerMatRef: THREE.MeshStandardMaterial | null = null;
  const hkBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xff2233,
    emissive: 0xff1122,
    emissiveIntensity: 1.8,
    roughness: 0.25,
    metalness: 0.1,
  });
  hongKongSharedMaterials.add(hkBeaconMat);
  let hkWaterTex: THREE.CanvasTexture | null = null;
  let hkWaterNormalTex: THREE.DataTexture | null = null;
  let hkBeaconTimer = 0;

  let terrainFlatHalf = 60;
  if (!isHongKong) {
    const footprint = new THREE.Box3();
    for (const b of buildingInstances) {
      footprint.setFromObject(b.group);
      if (!footprint.isEmpty()) {
        terrainFlatHalf = Math.max(terrainFlatHalf, Math.abs(footprint.min.z) + 12, Math.abs(footprint.max.z) + 12);
      }
    }
    // One shared geometry: its height field repeats exactly once per road section.
    const terrainGeo = createHighwayTerrainGeometry(sectionLength, terrainFlatHalf, 700, isCoarsePhone);
    groundGeometries.push(terrainGeo);
    groundMaterial.vertexColors = true;
    groundTexture.repeat.set(1, 1);
    const terrainNormal = createTerrainNormalMap(defaultTexAniso);
    terrainNormal.repeat.set(0.8, 0.8);
    groundMaterial.normalMap = terrainNormal;
    groundMaterial.normalScale.set(0.45, 0.45);
    hkManagedTextures.push(terrainNormal);
    addGroundVariation(groundMaterial, 0.3);
    for (let section = 0; section < sectionCount; section++) {
      const centerX = roadStart + section * sectionLength + sectionLength / 2;
      const terrain = new THREE.Mesh(terrainGeo, groundMaterial);
      terrain.position.set(centerX, -0.12, 0);
      terrain.receiveShadow = true;
      getSectionGroup(section, centerX).group.add(terrain);
    }
  }

  if (isHongKong) {

    // 1. Procedural Red-and-White Reflective Chevron Barrier Strip texture
    const chevCanvas = document.createElement('canvas');
    chevCanvas.width = 512;
    chevCanvas.height = 128;
    const chevCtx = chevCanvas.getContext('2d');
    if (chevCtx) {
      chevCtx.fillStyle = '#c8102e';
      chevCtx.fillRect(0, 0, 512, 128);
      chevCtx.fillStyle = '#f8fafc';
      for (let x = -128; x < 640; x += 96) {
        chevCtx.beginPath();
        chevCtx.moveTo(x, 128);
        chevCtx.lineTo(x + 42, 128);
        chevCtx.lineTo(x + 86, 64);
        chevCtx.lineTo(x + 42, 0);
        chevCtx.lineTo(x, 0);
        chevCtx.lineTo(x + 44, 64);
        chevCtx.closePath();
        chevCtx.fill();
      }
      // Subtle steel frame edging & rivet seams for realism
      chevCtx.fillStyle = 'rgba(18, 22, 28, 0.55)';
      chevCtx.fillRect(0, 0, 512, 9);
      chevCtx.fillRect(0, 119, 512, 9);
      chevCtx.fillStyle = 'rgba(20, 24, 30, 0.25)';
      for (let rx = 24; rx < 512; rx += 128) {
        chevCtx.fillRect(rx, 0, 3, 128);
      }
    }
    const chevTex = new THREE.CanvasTexture(chevCanvas);
    chevTex.colorSpace = THREE.SRGBColorSpace;
    chevTex.wrapS = THREE.RepeatWrapping;
    chevTex.wrapT = THREE.ClampToEdgeWrapping;
    chevTex.repeat.set(36, 1);
    hkManagedTextures.push(chevTex);

    const chevPierTex = chevTex.clone();
    chevPierTex.colorSpace = THREE.SRGBColorSpace;
    chevPierTex.repeat.set(2, 1);
    chevPierTex.needsUpdate = true;
    hkManagedTextures.push(chevPierTex);

    const chevRumbleTex = chevTex.clone();
    chevRumbleTex.colorSpace = THREE.SRGBColorSpace;
    chevRumbleTex.repeat.set(240, 1);
    chevRumbleTex.needsUpdate = true;
    hkManagedTextures.push(chevRumbleTex);

    // 2. Procedural poured architectural concrete texture for bridges, Jersey bases & sidewalks
    const concCanvas = document.createElement('canvas');
    concCanvas.width = 512;
    concCanvas.height = 512;
    const concCtx = concCanvas.getContext('2d');
    if (concCtx) {
      concCtx.fillStyle = '#8b9094';
      concCtx.fillRect(0, 0, 512, 512);
      let cSeed = 77315;
      for (let i = 0; i < 18000; i++) {
        cSeed = (cSeed * 1664525 + 1013904223) | 0;
        const cx = (cSeed >>> 16) & 511;
        cSeed = (cSeed * 1664525 + 1013904223) | 0;
        const cy = (cSeed >>> 16) & 511;
        const v = 112 + (cSeed & 47);
        concCtx.fillStyle = `rgba(${v},${v + 2},${v + 4},0.16)`;
        concCtx.fillRect(cx, cy, 2, 2);
      }
      // Formwork panel seams & vertical rain weathering
      concCtx.fillStyle = 'rgba(42, 46, 50, 0.22)';
      for (let sx = 0; sx < 512; sx += 128) concCtx.fillRect(sx, 0, 3, 512);
      for (let sy = 0; sy < 512; sy += 128) concCtx.fillRect(0, sy, 512, 3);
      for (let st = 0; st < 28; st++) {
        const sx = (st * 73) % 512;
        const g = concCtx.createLinearGradient(sx, 0, sx, 220);
        g.addColorStop(0, 'rgba(34, 38, 42, 0.2)');
        g.addColorStop(1, 'rgba(34, 38, 42, 0)');
        concCtx.fillStyle = g;
        concCtx.fillRect(sx, 0, 6 + (st % 5) * 3, 220);
      }
    }
    const concreteTex = new THREE.CanvasTexture(concCanvas);
    concreteTex.colorSpace = THREE.SRGBColorSpace;
    concreteTex.wrapS = THREE.RepeatWrapping;
    concreteTex.wrapT = THREE.RepeatWrapping;
    concreteTex.repeat.set(6, 2);
    hkManagedTextures.push(concreteTex);

    // 3. Procedural Hong Kong Expressway green overhead sign texture
    const hkSignCanvas = document.createElement('canvas');
    hkSignCanvas.width = 512;
    hkSignCanvas.height = 160;
    const hsCtx = hkSignCanvas.getContext('2d');
    if (hsCtx) {
      hsCtx.fillStyle = '#065f46';
      hsCtx.fillRect(0, 0, 512, 160);
      hsCtx.strokeStyle = '#f8fafc';
      hsCtx.lineWidth = 8;
      hsCtx.strokeRect(10, 10, 492, 140);
      hsCtx.fillStyle = '#f8fafc';
      hsCtx.font = 'bold 42px sans-serif';
      hsCtx.textAlign = 'center';
      hsCtx.fillText('CENTRAL  中環  ·  VICTORIA', 256, 68);
      hsCtx.font = 'bold 28px sans-serif';
      hsCtx.fillStyle = '#fde047';
      hsCtx.fillText('EXPRESSWAY  ↑  TSIM SHA TSUI  ↑', 256, 118);
    }
    const hkSignTex = new THREE.CanvasTexture(hkSignCanvas);
    hkSignTex.colorSpace = THREE.SRGBColorSpace;
    hkManagedTextures.push(hkSignTex);

    // 4. Procedural Victoria Harbour coastal water texture
    const wCanvas = document.createElement('canvas');
    wCanvas.width = 512;
    wCanvas.height = 512;
    const wCtx = wCanvas.getContext('2d');
    if (wCtx) {
      wCtx.fillStyle = '#082a3b';
      wCtx.fillRect(0, 0, 512, 512);
      let ws = 51093;
      for (let i = 0; i < 480; i++) {
        ws = (ws * 1664525 + 1013904223) | 0;
        const wx = (ws >>> 16) & 511;
        ws = (ws * 1664525 + 1013904223) | 0;
        const wy = (ws >>> 16) & 511;
        ws = (ws * 1664525 + 1013904223) | 0;
        const wl = 24 + ((ws >>> 8) & 72);
        wCtx.fillStyle = (i & 3) === 0 ? 'rgba(135, 206, 235, 0.16)' : 'rgba(12, 74, 102, 0.30)';
        wCtx.fillRect(wx, wy, wl, 2 + (i & 1));
      }
    }
    hkWaterTex = new THREE.CanvasTexture(wCanvas);
    hkWaterTex.colorSpace = THREE.SRGBColorSpace;
    hkWaterTex.wrapS = THREE.RepeatWrapping;
    hkWaterTex.wrapT = THREE.RepeatWrapping;
    hkWaterTex.repeat.set(80, 12);
    hkManagedTextures.push(hkWaterTex);

    // Tileable procedural water wave normal map for realistic sunlight, moon & neon harbour shimmer
    const wnSize = 256;
    const wnHeights = new Float32Array(wnSize * wnSize);
    for (let y = 0; y < wnSize; y++) {
      const v = (y / wnSize) * Math.PI * 2;
      for (let x = 0; x < wnSize; x++) {
        const u = (x / wnSize) * Math.PI * 2;
        wnHeights[y * wnSize + x] =
          Math.sin(u * 4 + v * 2) * 0.35 +
          Math.cos(u * 7 - v * 5) * 0.25 +
          Math.sin(u * 13 + v * 9) * 0.2 +
          Math.cos(u * 3 - v * 11) * 0.2;
      }
    }
    const wnBuf = new Uint8Array(wnSize * wnSize * 4);
    for (let y = 0; y < wnSize; y++) {
      const y0 = (y - 1 + wnSize) & (wnSize - 1);
      const y1 = (y + 1) & (wnSize - 1);
      for (let x = 0; x < wnSize; x++) {
        const x0 = (x - 1 + wnSize) & (wnSize - 1);
        const x1 = (x + 1) & (wnSize - 1);
        const dx = (wnHeights[y * wnSize + x1] - wnHeights[y * wnSize + x0]) * 0.65;
        const dy = (wnHeights[y1 * wnSize + x] - wnHeights[y0 * wnSize + x]) * 0.65;
        const invLen = 1 / Math.hypot(dx, dy, 1);
        const idx = (y * wnSize + x) * 4;
        wnBuf[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
        wnBuf[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
        wnBuf[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
        wnBuf[idx + 3] = 255;
      }
    }
    hkWaterNormalTex = new THREE.DataTexture(wnBuf, wnSize, wnSize, THREE.RGBAFormat);
    hkWaterNormalTex.wrapS = THREE.RepeatWrapping;
    hkWaterNormalTex.wrapT = THREE.RepeatWrapping;
    hkWaterNormalTex.repeat.set(96, 16);
    hkWaterNormalTex.generateMipmaps = true;
    hkWaterNormalTex.minFilter = THREE.LinearMipmapLinearFilter;
    hkWaterNormalTex.magFilter = THREE.LinearFilter;
    hkWaterNormalTex.needsUpdate = true;
    hkManagedTextures.push(hkWaterNormalTex);

    // Upgrade Hong Kong asphalt tone to realistic deep urban tarmac
    asphaltMaterial.color.setRGB(0.84, 0.86, 0.88);
    groundMaterial.color.setHex(0xffffff);

    // Shared PBR materials
    const jerseyMat = new THREE.MeshStandardMaterial({
      color: 0xbac0c5,
      map: concreteTex,
      normalMap: concreteNormalTex,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: concreteRoughTex,
      roughness: 0.90,
      metalness: 0.03,
      envMapIntensity: 0.52,
    });
    const chevBarrierMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: chevTex,
      roughness: 0.42,
      metalness: 0.08,
      emissive: 0xb91c1c,
      emissiveIntensity: 0.04,
      envMapIntensity: 0.72,
    });
    const chevPierMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: chevPierTex,
      roughness: 0.42,
      metalness: 0.08,
      emissive: 0xb91c1c,
      emissiveIntensity: 0.04,
      envMapIntensity: 0.70,
    });
    const chevRumbleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: chevRumbleTex,
      roughness: 0.80,
      metalness: 0.03,
      envMapIntensity: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const chevCapMat = new THREE.MeshStandardMaterial({
      color: 0xd0d5da,
      roughness: 0.40,
      metalness: 0.78,
      envMapIntensity: 0.78,
    });
    const rubyReflectorMat = new THREE.MeshStandardMaterial({
      color: 0xdd2233,
      emissive: 0xff1122,
      emissiveIntensity: 0.12,
      roughness: 0.24,
      metalness: 0.1,
    });
    const bridgeConcMat = new THREE.MeshStandardMaterial({
      color: 0xbec2c6,
      map: concreteTex,
      normalMap: concreteNormalTex,
      normalScale: new THREE.Vector2(0.62, 0.62),
      roughnessMap: concreteRoughTex,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.56,
    });
    const bridgeSteelMat = new THREE.MeshStandardMaterial({
      color: 0x2d3a4b,
      roughness: 0.38,
      metalness: 0.82,
      envMapIntensity: 0.86,
    });
    const bridgeSoffitLightMat = new THREE.MeshStandardMaterial({
      color: 0xf4e8cb,
      emissive: 0xffd27a,
      emissiveIntensity: 0.12,
      roughness: 0.26,
      metalness: 0.10,
    });
    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0x8a9096,
      map: concreteTex,
      normalMap: concreteNormalTex,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: concreteRoughTex,
      roughness: 0.90,
      metalness: 0.02,
      envMapIntensity: 0.48,
    });
    const hkWaterMat = isCoarsePhone
      ? new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: hkWaterTex,
          roughness: 0.18,
          metalness: 0.46,
          envMapIntensity: 0.78,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          map: hkWaterTex,
          normalMap: hkWaterNormalTex,
          normalScale: new THREE.Vector2(0.58, 0.58),
          roughness: 0.12,
          metalness: 0.58,
          clearcoat: 0.45,
          clearcoatRoughness: 0.12,
          ior: 1.333,
          envMapIntensity: 1.15,
        });
    const peakMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.38,
    });
    const hkSignMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hkSignTex,
      emissive: 0x064e3b,
      emissiveIntensity: 0.06,
      roughness: 0.40,
      metalness: 0.10,
    });

    const hkPromRailMat = new THREE.MeshStandardMaterial({
      color: 0x8e9cab,
      roughness: 0.34,
      metalness: 0.84,
      envMapIntensity: 0.85,
    });
    const hkBollardGlowMat = new THREE.MeshStandardMaterial({
      color: 0xf4e6be,
      emissive: 0xffc864,
      emissiveIntensity: 0.10,
      roughness: 0.28,
      metalness: 0.08,
    });
    const hkTreeTrunkMat = new THREE.MeshStandardMaterial({
      color: 0x4b3b2c,
      roughness: 0.95,
      metalness: 0.0,
    });
    const hkTreeLeafMat = new THREE.MeshStandardMaterial({
      color: 0x26583a,
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.42,
    });
    const hkPlanterMat = new THREE.MeshStandardMaterial({
      color: 0x5c646d,
      map: concreteTex,
      normalMap: concreteNormalTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: concreteRoughTex,
      roughness: 0.89,
      metalness: 0.03,
    });
    // Feathered soft wave-streak reflection texture (eliminates boxy floating neon rectangles on water)
    const wrCanvas = document.createElement('canvas');
    wrCanvas.width = 256;
    wrCanvas.height = 64;
    const wrCtx = wrCanvas.getContext('2d');
    if (wrCtx) {
      wrCtx.clearRect(0, 0, 256, 64);
      const wg = wrCtx.createRadialGradient(128, 32, 4, 128, 32, 120);
      wg.addColorStop(0, 'rgba(255,255,255,0.85)');
      wg.addColorStop(0.45, 'rgba(255,255,255,0.28)');
      wg.addColorStop(1, 'rgba(255,255,255,0)');
      wrCtx.fillStyle = wg;
      wrCtx.fillRect(0, 0, 256, 64);
    }
    const waterReflTex = new THREE.CanvasTexture(wrCanvas);
    waterReflTex.colorSpace = THREE.SRGBColorSpace;
    hkManagedTextures.push(waterReflTex);

    const hkWaterReflCyanMat = new THREE.MeshBasicMaterial({
      map: waterReflTex,
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.10,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const hkWaterReflPinkMat = new THREE.MeshBasicMaterial({
      map: waterReflTex,
      color: 0xe85a98,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const hkWaterReflGoldMat = new THREE.MeshBasicMaterial({
      map: waterReflTex,
      color: 0xf5be5a,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    hkChevronReflectiveMats.push(chevBarrierMat, chevPierMat, rubyReflectorMat);
    hkBridgeLightMats.push(bridgeSoffitLightMat, hkBollardGlowMat);
    hkWaterReflMats.push(
      { mat: hkWaterReflCyanMat, base: 0.02, night: 0.18, phase: 0.0, lastGlow: 0 },
      { mat: hkWaterReflPinkMat, base: 0.015, night: 0.14, phase: 2.1, lastGlow: 0 },
      { mat: hkWaterReflGoldMat, base: 0.02, night: 0.16, phase: 4.2, lastGlow: 0 }
    );
    for (const m of [
      jerseyMat, chevBarrierMat, chevPierMat, chevRumbleMat, chevCapMat, rubyReflectorMat,
      bridgeConcMat, bridgeSteelMat, bridgeSoffitLightMat, sidewalkMat, hkWaterMat, peakMat, hkSignMat,
      hkPromRailMat, hkBollardGlowMat, hkTreeTrunkMat, hkTreeLeafMat, hkPlanterMat,
      hkWaterReflCyanMat, hkWaterReflPinkMat, hkWaterReflGoldMat,
    ]) {
      hongKongSharedMaterials.add(m);
    }

    // Shared geometries for Hong Kong harbourfront promenade, bollards, planters, organic trees & water reflections
    const promRailTopGeo = new THREE.BoxGeometry(sectionLength, 0.11, 0.14);
    const promRailMidGeo = new THREE.BoxGeometry(sectionLength, 0.07, 0.09);
    const promPostGeo = new THREE.BoxGeometry(0.14, 1.15, 0.14);
    const bollardBodyGeo = new THREE.CylinderGeometry(0.13, 0.16, 1.05, 8);
    const bollardLensGeo = new THREE.CylinderGeometry(0.135, 0.135, 0.24, 8);
    const planterGeo = new THREE.BoxGeometry(2.8, 0.42, 2.8);
    const trunkGeo = new THREE.CylinderGeometry(0.19, 0.34, 3.8, 8);
    const displaceOrganic = (geo: THREE.BufferGeometry, amp: number, freq: number) => {
      const p = geo.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
        const n = 1 + Math.sin(vx * freq + vy * freq * 0.7) * Math.cos(vz * freq * 1.1) * amp;
        p.setXYZ(i, vx * n, vy * (0.94 + n * 0.08), vz * n);
      }
      geo.computeVertexNormals();
      return geo;
    };
    const canopyMainGeo = displaceOrganic(new THREE.IcosahedronGeometry(2.35, 1), 0.18, 1.35);
    canopyMainGeo.scale(1.24, 0.72, 1.18);
    const canopySideGeo = displaceOrganic(new THREE.IcosahedronGeometry(1.65, 1), 0.16, 1.6);
    canopySideGeo.scale(1.16, 0.78, 1.10);
    const waterReflRibbonGeo = new THREE.PlaneGeometry(78, 18);
    waterReflRibbonGeo.rotateX(-Math.PI / 2);
    hongKongSharedGeometries.push(
      promRailTopGeo, promRailMidGeo, promPostGeo, bollardBodyGeo, bollardLensGeo,
      planterGeo, trunkGeo, canopyMainGeo, canopySideGeo, waterReflRibbonGeo
    );

    // Sloped New Jersey concrete barrier profile extruded along X (per 2 km road section)
    const jerseyShape = new THREE.Shape();
    jerseyShape.moveTo(-0.46, 0);
    jerseyShape.lineTo(0.46, 0);
    jerseyShape.lineTo(0.32, 0.38);
    jerseyShape.lineTo(0.18, 1.12);
    jerseyShape.lineTo(-0.18, 1.12);
    jerseyShape.lineTo(-0.32, 0.38);
    jerseyShape.closePath();

    // Per-section continuous red-and-white chevron barrier strips, Jersey bases, sidewalks, rumble kerbs, harbor & Victoria Peak
    const hkBarrierZ = barrierOffsetZ - 0.18;
    const chevStripGeo = new THREE.BoxGeometry(sectionLength, 0.62, 0.16);
    const chevCapGeo = new THREE.BoxGeometry(sectionLength, 0.09, 0.46);
    const rumbleGeo = new THREE.PlaneGeometry(sectionLength, 0.72);
    rumbleGeo.rotateX(-Math.PI / 2);
    const sidewalkGeo = new THREE.BoxGeometry(sectionLength, 0.28, 28);
    const seawallGeo = new THREE.BoxGeometry(sectionLength, 3.8, 2.2);
    const harborGeo = new THREE.PlaneGeometry(sectionLength + 20, 420);
    harborGeo.rotateX(-Math.PI / 2);
    const peakGeo = new THREE.PlaneGeometry(sectionLength + 20, 260, 12, 4);
    peakGeo.rotateX(-Math.PI / 2);
    const pPos = peakGeo.getAttribute('position');
    const peakColors = new Float32Array(pPos.count * 3);
    for (let i = 0; i < pPos.count; i++) {
      const lx = pPos.getX(i);
      const lz = pPos.getZ(i); // -130 (near road) .. +130 (far mountain peak)
      const backFrac = Math.max(0, (lz + 130) / 260);
      const ridgeWave = Math.sin(lx * 0.0085) * 14 + Math.cos(lx * 0.021) * 8;
      const ridge = 18 + ridgeWave;
      pPos.setY(i, backFrac * backFrac * 86 + backFrac * ridge);
      const sunPatch = 0.5 + 0.5 * Math.sin(lx * 0.015 + lz * 0.02);
      const shade = 0.72 + backFrac * 0.32 + sunPatch * 0.12;
      // Richer subtropical hillside gradient: shaded coastal base -> lush emerald midslope -> sunlit ridge crest
      peakColors[i * 3] = (0.075 + backFrac * 0.095) * shade;
      peakColors[i * 3 + 1] = (0.165 + backFrac * 0.15) * shade;
      peakColors[i * 3 + 2] = (0.125 + backFrac * 0.065) * shade;
    }
    peakGeo.setAttribute('color', new THREE.BufferAttribute(peakColors, 3));
    peakGeo.computeVertexNormals();
    const reflGeo = new THREE.BoxGeometry(0.18, 0.14, 0.06);
    const reflSpacing = 24;
    const jerseyGeo = new THREE.ExtrudeGeometry(jerseyShape, { depth: sectionLength, bevelEnabled: false, steps: 1 });
    jerseyGeo.translate(0, 0, -sectionLength / 2);
    jerseyGeo.rotateY(Math.PI / 2);
    hongKongSharedGeometries.push(
      chevStripGeo, chevCapGeo, rumbleGeo, sidewalkGeo, seawallGeo, harborGeo, peakGeo, reflGeo, jerseyGeo
    );

    for (let section = 0; section < sectionCount; section++) {
      const centerX = roadStart + section * sectionLength + sectionLength / 2;
      const secEntry = getSectionGroup(section, centerX);
      const secGroup = secEntry.group;

      for (const side of [-1, 1]) {
        const z = side * hkBarrierZ;
        // Sloped concrete Jersey base
        const jersey = new THREE.Mesh(jerseyGeo, jerseyMat);
        jersey.position.set(centerX, 0, z);
        jersey.receiveShadow = true;
        secGroup.add(jersey);

        // Bold high-visibility red-and-white reflective chevron barrier strip mounted along the outer barrier wall
        const strip = new THREE.Mesh(chevStripGeo, chevBarrierMat);
        strip.position.set(centerX, 1.38, z - side * 0.14);
        strip.receiveShadow = true;
        secGroup.add(strip);

        // Brushed galvanized steel top rail cap
        const cap = new THREE.Mesh(chevCapGeo, chevCapMat);
        cap.position.set(centerX, 1.72, z);
        secGroup.add(cap);

        // Painted red-and-white edge rumble kerb strip bonded flush to asphalt
        const rumble = new THREE.Mesh(rumbleGeo, chevRumbleMat);
        rumble.position.set(centerX, 0.019, side * (roadHalfWidth - 0.36));
        secGroup.add(rumble);

        // Concrete urban sidewalk plaza extending cleanly underneath the skyscrapers
        const sidewalk = new THREE.Mesh(sidewalkGeo, sidewalkMat);
        sidewalk.position.set(centerX, 0.14, side * (barrierOffsetZ + 14.2));
        sidewalk.receiveShadow = true;
        secGroup.add(sidewalk);
      }

      // Instanced ruby-red night retro-reflectors along both red chevron barrier strips
      const reflPerSide = Math.floor(sectionLength / reflSpacing);
      const reflInst = new THREE.InstancedMesh(reflGeo, rubyReflectorMat, reflPerSide * 2);
      const rDummy = new THREE.Object3D();
      let ri = 0;
      for (let rx = 12; rx < sectionLength; rx += reflSpacing) {
        for (const side of [-1, 1]) {
          rDummy.position.set(rx - sectionLength / 2, 1.38, side * (hkBarrierZ - 0.23));
          rDummy.updateMatrix();
          reflInst.setMatrixAt(ri++, rDummy.matrix);
        }
      }
      reflInst.count = ri;
      reflInst.position.x = centerX;
      reflInst.computeBoundingSphere();
      reflInst.frustumCulled = true;
      secGroup.add(reflInst);
      secEntry.micro.push(reflInst);

      // Victoria Harbour waterfront (side = -1): seawall, promenade steel railing, warm bollards & animated water!
      const seawallZ = -(barrierOffsetZ + 52);
      const seawall = new THREE.Mesh(seawallGeo, jerseyMat);
      seawall.position.set(centerX, -1.6, seawallZ);
      secGroup.add(seawall);

      const railZ = -(barrierOffsetZ + 50.9);
      const railTop = new THREE.Mesh(promRailTopGeo, hkPromRailMat);
      railTop.position.set(centerX, 1.42, railZ);
      secGroup.add(railTop);
      const railMid = new THREE.Mesh(promRailMidGeo, hkPromRailMat);
      railMid.position.set(centerX, 0.92, railZ);
      secGroup.add(railMid);

      // Instanced promenade posts & warm glowing harbour bollards
      const bollardSpacing = 44;
      const bollardCount = Math.floor(sectionLength / bollardSpacing);
      const postInst = new THREE.InstancedMesh(promPostGeo, hkPromRailMat, bollardCount * 2);
      const bolBodyInst = new THREE.InstancedMesh(bollardBodyGeo, bridgeSteelMat, bollardCount);
      const bolGlowInst = new THREE.InstancedMesh(bollardLensGeo, hkBollardGlowMat, bollardCount);
      const pDummy = new THREE.Object3D();
      let pi = 0;
      let bi = 0;
      for (let bxOff = 20; bxOff < sectionLength && bi < bollardCount; bxOff += bollardSpacing) {
        const lx = bxOff - sectionLength / 2;
        pDummy.position.set(lx, 0.85, railZ);
        pDummy.updateMatrix();
        postInst.setMatrixAt(pi++, pDummy.matrix);
        pDummy.position.set(lx + bollardSpacing * 0.5, 0.85, railZ);
        pDummy.updateMatrix();
        postInst.setMatrixAt(pi++, pDummy.matrix);

        pDummy.position.set(lx, 0.78, railZ + 1.4);
        pDummy.updateMatrix();
        bolBodyInst.setMatrixAt(bi, pDummy.matrix);
        pDummy.position.set(lx, 1.18, railZ + 1.4);
        pDummy.updateMatrix();
        bolGlowInst.setMatrixAt(bi, pDummy.matrix);
        bi++;
      }
      postInst.count = pi;
      bolBodyInst.count = bi;
      bolGlowInst.count = bi;
      for (const inst of [postInst, bolBodyInst, bolGlowInst]) {
        inst.position.x = centerX;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        secGroup.add(inst);
        secEntry.micro.push(inst);
      }

      // Instanced lush Hong Kong subtropical boulevard trees & concrete planters on both sidewalks
      const treeSpacing = 88;
      const treesPerSide = Math.floor(sectionLength / treeSpacing);
      const maxTrees = treesPerSide * 2;
      const planterInst = new THREE.InstancedMesh(planterGeo, hkPlanterMat, maxTrees);
      const trunkInst = new THREE.InstancedMesh(trunkGeo, hkTreeTrunkMat, maxTrees);
      const canopyInst = new THREE.InstancedMesh(canopyMainGeo, hkTreeLeafMat, maxTrees);
      const canopySubInst = new THREE.InstancedMesh(canopySideGeo, hkTreeLeafMat, maxTrees);
      let ti = 0;
      for (let tx = 36; tx < sectionLength && ti + 1 < maxTrees; tx += treeSpacing) {
        // Keep clear of elevated bridge piers & gantry bases
        const wx = centerX + (tx - sectionLength / 2);
        const nearBridge = Math.abs((((wx - (roadStart + 260)) % 960) + 960) % 960) < 28;
        if (nearBridge) continue;
        for (const side of [-1, 1]) {
          const lx = tx - sectionLength / 2;
          const tz = side * (barrierOffsetZ + 7.2);
          const s = 0.88 + ((Math.abs(Math.sin(wx * 0.037 + side)) * 10) % 1) * 0.34;
          pDummy.position.set(lx, 0.42, tz);
          pDummy.scale.set(1, 1, 1);
          pDummy.rotation.set(0, 0, 0);
          pDummy.updateMatrix();
          planterInst.setMatrixAt(ti, pDummy.matrix);

          pDummy.position.set(lx, 2.35, tz);
          pDummy.scale.set(s, 0.9 + s * 0.14, s);
          pDummy.updateMatrix();
          trunkInst.setMatrixAt(ti, pDummy.matrix);

          pDummy.position.set(lx, 5.2 + s * 0.4, tz);
          pDummy.rotation.set(0, (wx * 0.13) % (Math.PI * 2), 0);
          pDummy.scale.set(s * 1.15, s * 0.85, s * 1.1);
          pDummy.updateMatrix();
          canopyInst.setMatrixAt(ti, pDummy.matrix);

          pDummy.position.set(lx + (side > 0 ? 1.05 : -1.05), 4.75, tz + side * 0.6);
          pDummy.scale.set(s * 0.9, s * 0.78, s * 0.95);
          pDummy.updateMatrix();
          canopySubInst.setMatrixAt(ti, pDummy.matrix);

          const shade = 0.84 + ((Math.abs(Math.sin(wx * 0.091 + side * 2.1)) * 10) % 1) * 0.34;
          const treeColor = new THREE.Color().setRGB(0.88 * shade, 1.0 * shade, 0.84 * shade);
          canopyInst.setColorAt(ti, treeColor);
          treeColor.multiplyScalar(1.06);
          canopySubInst.setColorAt(ti, treeColor);
          ti++;
        }
      }
      planterInst.count = ti;
      trunkInst.count = ti;
      canopyInst.count = ti;
      canopySubInst.count = ti;
      if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
      if (canopySubInst.instanceColor) canopySubInst.instanceColor.needsUpdate = true;
      pDummy.scale.set(1, 1, 1);
      pDummy.rotation.set(0, 0, 0);
      for (const inst of [planterInst, trunkInst, canopyInst, canopySubInst]) {
        inst.position.x = centerX;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        secGroup.add(inst);
        secEntry.micro.push(inst);
      }

      const harborWater = new THREE.Mesh(harborGeo, hkWaterMat);
      harborWater.position.set(centerX, -0.45, -(barrierOffsetZ + 262));
      secGroup.add(harborWater);

      // Soft skyline neon reflection shimmer bands across Victoria Harbour
      const reflBands = 10;
      for (let rb = 0; rb < reflBands; rb++) {
        const mat = rb % 3 === 0 ? hkWaterReflCyanMat : rb % 3 === 1 ? hkWaterReflPinkMat : hkWaterReflGoldMat;
        const ribbon = new THREE.Mesh(waterReflRibbonGeo, mat);
        const rx = centerX - sectionLength / 2 + 95 + rb * (sectionLength / reflBands);
        const rz = -(barrierOffsetZ + 84 + (rb % 4) * 32);
        ribbon.position.set(rx, -0.37, rz);
        ribbon.scale.set(0.85 + (rb % 3) * 0.35, 1, 1.0 + (rb % 2) * 0.55);
        secGroup.add(ribbon);
      }

      // Victoria Peak lush coastal mountain ridge rising behind the skyscrapers (side = +1)
      const peak = new THREE.Mesh(peakGeo, peakMat);
      peak.position.set(centerX, -1.0, barrierOffsetZ + 225);
      secGroup.add(peak);
    }

    // 5. Realistic Elevated Hong Kong Overpasses / Bridges (continuous 136 m span seated flush into abutments at ±68.42 m!)
    const bridgeDeckGeo = new THREE.BoxGeometry(14.8, 1.45, 136);
    const bridgeFasciaGeo = new THREE.BoxGeometry(15.2, 0.36, 136.4);
    const bridgeParapetGeo = new THREE.BoxGeometry(0.45, 1.35, 136);
    const bridgeChevGeo = new THREE.BoxGeometry(0.55, 0.72, 136);
    const bridgePierGeo = new THREE.CylinderGeometry(1.15, 1.42, 9.2, 12);
    const bridgePlinthGeo = new THREE.CylinderGeometry(1.65, 1.9, 0.65, 8);
    const bridgeWrapGeo = new THREE.CylinderGeometry(1.48, 1.56, 1.65, 12);
    const bridgeCapBeamGeo = new THREE.BoxGeometry(13.6, 1.15, 3.6);
    const bridgeLightGeo = new THREE.BoxGeometry(0.9, 0.14, 7.2);
    const bridgeAbutGeo = new THREE.BoxGeometry(15.2, 10.6, 8.0);
    hongKongSharedGeometries.push(
      bridgeDeckGeo, bridgeFasciaGeo, bridgeParapetGeo, bridgeChevGeo,
      bridgePierGeo, bridgePlinthGeo, bridgeWrapGeo, bridgeCapBeamGeo, bridgeLightGeo, bridgeAbutGeo
    );

    // Soft grounded underpass AO/shadow decal cast across the asphalt beneath every overpass deck
    // (guarantees convincing bridge depth even on mobile phones with shadows disabled).
    const bsCanvas = document.createElement('canvas');
    bsCanvas.width = 128;
    bsCanvas.height = 32;
    const bsCtx = bsCanvas.getContext('2d');
    if (bsCtx) {
      const bg = bsCtx.createLinearGradient(0, 0, 128, 0);
      bg.addColorStop(0, 'rgba(0,0,0,0)');
      bg.addColorStop(0.22, 'rgba(0,0,0,0.48)');
      bg.addColorStop(0.5, 'rgba(0,0,0,0.58)');
      bg.addColorStop(0.78, 'rgba(0,0,0,0.48)');
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      bsCtx.fillStyle = bg;
      bsCtx.fillRect(0, 0, 128, 32);
    }
    const bridgeShadowTex = new THREE.CanvasTexture(bsCanvas);
    hkManagedTextures.push(bridgeShadowTex);
    const bridgeShadowMat = new THREE.MeshBasicMaterial({
      map: bridgeShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const bridgeShadowGeo = new THREE.PlaneGeometry(24, roadHalfWidth * 2 + shoulderWidth * 2 + 4).rotateX(-Math.PI / 2);
    hongKongSharedMaterials.add(bridgeShadowMat);
    hongKongSharedGeometries.push(bridgeShadowGeo);

    const bridgePierZ = barrierOffsetZ + 3.8;
    const bridgeAbutZ = barrierOffsetZ + 45.0;
    for (let bx = roadStart + 260; bx < roadEnd - 240; bx += 960) {
      const bGrp = new THREE.Group();
      const deck = new THREE.Mesh(bridgeDeckGeo, bridgeConcMat);
      deck.position.set(bx, 9.8, 0);
      deck.receiveShadow = true;
      deck.castShadow = !isCoarsePhone;
      bGrp.add(deck);

      const underShadow = new THREE.Mesh(bridgeShadowGeo, bridgeShadowMat);
      underShadow.position.set(bx, 0.025, 0);
      bGrp.add(underShadow);

      const fascia = new THREE.Mesh(bridgeFasciaGeo, bridgeSteelMat);
      fascia.position.set(bx, 9.15, 0);
      bGrp.add(fascia);

      // Overhead red-and-white chevron parapet strips along both sides of the bridge (ALL SOLID!)
      // Plus solid bridge deck box so high-flying cars never pass through the deck from the side or below.
      addSolidBox({ x: bx, z: 0, hw: 7.6, hd: 68.2, h: 1.56, minY: 8.97, maxY: 10.525 });
      for (const edge of [-1, 1]) {
        const parapet = new THREE.Mesh(bridgeParapetGeo, bridgeConcMat);
        parapet.position.set(bx + edge * 7.15, 11.15, 0);
        parapet.castShadow = !isCoarsePhone;
        bGrp.add(parapet);

        const chev = new THREE.Mesh(bridgeChevGeo, chevBarrierMat);
        chev.position.set(bx + edge * 7.25, 11.35, 0);
        bGrp.add(chev);

        addSolidBox({ x: bx + edge * 7.2, z: 0, hw: 0.35, hd: 68.0, h: 1.4, minY: 10.45, maxY: 11.85 });
      }

      // Recessed warm underpass soffit lights beneath the bridge deck
      for (const lz of [-10, 0, 10]) {
        const lgt = new THREE.Mesh(bridgeLightGeo, bridgeSoffitLightMat);
        lgt.position.set(bx, 8.98, lz);
        bGrp.add(lgt);
      }

      // Twin heavy tapered concrete piers + plinth bases + red/white hazard chevron wraps (ALL SOLID!)
      for (const side of [-1, 1]) {
        const pz = side * bridgePierZ;
        const capBeam = new THREE.Mesh(bridgeCapBeamGeo, bridgeConcMat);
        capBeam.position.set(bx, 8.65, pz);
        capBeam.castShadow = !isCoarsePhone;
        bGrp.add(capBeam);
        addSolidBox({ x: bx, z: pz, hw: 6.8, hd: 1.8, h: 1.15, minY: 8.075, maxY: 9.225 });

        for (const pxOff of [-4.2, 4.2]) {
          const pierX = bx + pxOff;
          const pier = new THREE.Mesh(bridgePierGeo, bridgeConcMat);
          pier.position.set(pierX, 4.6, pz);
          pier.receiveShadow = true;
          pier.castShadow = !isCoarsePhone;
          bGrp.add(pier);

          const plinth = new THREE.Mesh(bridgePlinthGeo, jerseyMat);
          plinth.position.set(pierX, 0.32, pz);
          bGrp.add(plinth);

          const wrap = new THREE.Mesh(bridgeWrapGeo, chevPierMat);
          wrap.position.set(pierX, 1.38, pz);
          bGrp.add(wrap);

          addSolidBox({ x: pierX, z: pz, hw: 1.9, hd: 1.9, h: 9.2, minY: 0, maxY: 9.2 });
        }

        // Solid concrete outer bridge abutments
        const abut = new THREE.Mesh(bridgeAbutGeo, bridgeConcMat);
        abut.position.set(bx, 4.8, side * bridgeAbutZ);
        abut.castShadow = !isCoarsePhone;
        bGrp.add(abut);
        addSolidBox({ x: bx, z: side * bridgeAbutZ, hw: 7.7, hd: 4.1, h: 10.1, minY: 0, maxY: 10.1 });
      }

      bGrp.visible = Math.abs(bx - (roadStart + 65)) <= 8200;
      root.add(bGrp);
      buildingInstances.push({ x: bx, group: bGrp });
    }

    // 6. Upgraded Hong Kong Steel Truss Highway Gantries with green directional signs & neon blades
    const neonPalette = [0x00f0ff, 0xff2f92, 0xffb300, 0x38bdf8];
    const signGeo = new THREE.BoxGeometry(0.45, 7.5, 2.6);
    const frameGeo = new THREE.BoxGeometry(0.6, 8.2, 3.0);
    const gantryGeo = new THREE.BoxGeometry(1.1, 1.15, roadHalfWidth * 2 + shoulderWidth * 2 + 2.8);
    const pillarGeo = new THREE.BoxGeometry(1.15, 13.5, 1.15);
    const hkDirBoardGeo = new THREE.BoxGeometry(0.45, 2.85, 12.8);
    const stripGeo = new THREE.BoxGeometry(0.35, 0.35, roadHalfWidth * 2 - 4);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x16202e, roughness: 0.45, metalness: 0.72 });
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x1e2b3c, roughness: 0.38, metalness: 0.8 });
    hongKongSharedGeometries.push(signGeo, frameGeo, gantryGeo, pillarGeo, hkDirBoardGeo, stripGeo);
    hongKongSharedMaterials.add(frameMat);
    hongKongSharedMaterials.add(gantryMat);

    const signMeshesByColor = neonPalette.map((hex) => {
      const mat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 1.5,
        roughness: 0.25,
        metalness: 0.1,
      });
      neonMaterials.push(mat);
      hongKongSharedMaterials.add(mat);
      return mat;
    });

    for (let gx = roadStart + 320; gx < roadEnd - 200; gx += 720) {
      const gantryGroup = new THREE.Group();
      const cross = new THREE.Mesh(gantryGeo, gantryMat);
      cross.position.set(gx, 13.2, 0);
      gantryGroup.add(cross);
      addSolidBox({ x: gx, z: 0, hw: 0.55, hd: roadHalfWidth + shoulderWidth + 1.4, h: 1.15, minY: 12.625, maxY: 13.775 });

      const dirBoard = new THREE.Mesh(hkDirBoardGeo, hkSignMat);
      dirBoard.position.set(gx - 0.78, 13.35, 0);
      gantryGroup.add(dirBoard);

      for (const side of [-1, 1]) {
        const gpz = side * (barrierOffsetZ + 0.9);
        const pillar = new THREE.Mesh(pillarGeo, gantryMat);
        pillar.position.set(gx, 6.75, gpz);
        gantryGroup.add(pillar);
        addSolidBox({ x: gx, z: gpz, hw: 0.75, hd: 0.75, h: 13.5, minY: 0, maxY: 13.5 });

        const signMat = signMeshesByColor[Math.abs(Math.floor(gx / 720) + (side > 0 ? 1 : 0)) % signMeshesByColor.length];
        const frame = new THREE.Mesh(frameGeo, frameMat);
        frame.position.set(gx + 16, 12.5, side * (barrierOffsetZ + 2.6));
        gantryGroup.add(frame);

        const neon = new THREE.Mesh(signGeo, signMat);
        neon.position.set(gx + 16, 12.5, side * (barrierOffsetZ + 2.2));
        gantryGroup.add(neon);
      }

      const neonStripMat = signMeshesByColor[Math.abs(Math.floor(gx / 720)) % signMeshesByColor.length];
      const strip = new THREE.Mesh(stripGeo, neonStripMat);
      strip.position.set(gx - 0.55, 11.78, 0);
      gantryGroup.add(strip);

      gantryGroup.visible = Math.abs(gx - (roadStart + 65)) <= 8200;
      root.add(gantryGroup);
      buildingInstances.push({ x: gx, group: gantryGroup });
    }

    // 6b. Built-in Hong Kong Victoria Harbour multi-tier glass skyscraper skyline
    // (matched PBR diffuse + roughness + bump curtain-wall maps for realistic glass vs anodized mullions)
    const hkWinCanvas = document.createElement('canvas');
    hkWinCanvas.width = 512;
    hkWinCanvas.height = 1024;
    const hkWinCtx = hkWinCanvas.getContext('2d');
    const hkWinEmCanvas = document.createElement('canvas');
    hkWinEmCanvas.width = 512;
    hkWinEmCanvas.height = 1024;
    const hkWinEmCtx = hkWinEmCanvas.getContext('2d');
    const hkWinRoughCanvas = document.createElement('canvas');
    hkWinRoughCanvas.width = 512;
    hkWinRoughCanvas.height = 1024;
    const hkWinRoughCtx = hkWinRoughCanvas.getContext('2d');
    const hkWinBumpCanvas = document.createElement('canvas');
    hkWinBumpCanvas.width = 512;
    hkWinBumpCanvas.height = 1024;
    const hkWinBumpCtx = hkWinBumpCanvas.getContext('2d');
    if (hkWinCtx && hkWinEmCtx && hkWinRoughCtx && hkWinBumpCtx) {
      hkWinCtx.fillStyle = '#202b38';
      hkWinCtx.fillRect(0, 0, 512, 1024);
      hkWinEmCtx.fillStyle = '#000000';
      hkWinEmCtx.fillRect(0, 0, 512, 1024);
      // Anodized aluminum mullions/spandrels: satin-matte ~0.52 roughness, protruding (+bump)
      hkWinRoughCtx.fillStyle = '#848484';
      hkWinRoughCtx.fillRect(0, 0, 512, 1024);
      hkWinBumpCtx.fillStyle = '#dcdcdc';
      hkWinBumpCtx.fillRect(0, 0, 512, 1024);
      let ws = 77321;
      const wr = () => {
        ws = (ws * 1664525 + 1013904223) | 0;
        return (ws >>> 0) / 4294967296;
      };
      for (let row = 0; row < 48; row++) {
        const y = row * 21 + 4;
        const isMechFloor = row % 16 === 0 && row > 0;
        if (isMechFloor) {
          // Dark louvered mechanical / sky-lobby refuge floor (matte concrete/louvers)
          hkWinCtx.fillStyle = '#141c24';
          hkWinCtx.fillRect(0, row * 21, 512, 21);
          hkWinCtx.fillStyle = '#273545';
          hkWinRoughCtx.fillStyle = '#d8d8d8';
          hkWinRoughCtx.fillRect(0, row * 21, 512, 21);
          hkWinBumpCtx.fillStyle = '#606060';
          hkWinBumpCtx.fillRect(0, row * 21, 512, 21);
          for (let lx = 0; lx < 512; lx += 8) {
            hkWinCtx.fillRect(lx, row * 21 + 3, 4, 15);
            hkWinBumpCtx.fillStyle = '#b4b4b4';
            hkWinBumpCtx.fillRect(lx, row * 21 + 3, 3, 15);
          }
          continue;
        }
        const floorLit = wr() > 0.28;
        const floorWarm = wr() > 0.52;
        for (let col = 0; col < 16; col++) {
          const x = col * 32 + 4;
          const v = wr();
          // Realistic daytime sky-reflective architectural curtain-wall glass (no pitch-black boxes)
          hkWinCtx.fillStyle = v > 0.68 ? '#688fb0' : v > 0.34 ? '#4d6f8e' : '#395570';
          hkWinCtx.fillRect(x, y, 24, 13);
          // Subtle blinds / interior ceiling gradient inside window panes
          hkWinCtx.fillStyle = v > 0.5 ? 'rgba(225,240,255,0.16)' : 'rgba(28,42,58,0.18)';
          hkWinCtx.fillRect(x, y, 24, 4);
          // Glass roughness: smooth & reflective (0.10 - 0.19)
          const rVal = Math.round(24 + v * 20);
          hkWinRoughCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
          hkWinRoughCtx.fillRect(x, y, 24, 13);
          // Recessed window glass in bump map
          hkWinBumpCtx.fillStyle = '#484848';
          hkWinBumpCtx.fillRect(x, y, 24, 13);
          // Warm interior office glow or crisp LED office rooms at dusk/night
          if (floorLit && v > 0.36) {
            const c = floorWarm
              ? (v > 0.78 ? '#ffd89a' : '#ffe8c4')
              : (v > 0.72 ? '#a8e4ff' : '#d6ebff');
            hkWinEmCtx.fillStyle = c;
            hkWinEmCtx.fillRect(x + 1, y + 1, 22, 11);
          }
        }
        // Brushed anodized aluminum spandrel beam
        hkWinCtx.fillStyle = '#2d3947';
        hkWinCtx.fillRect(0, row * 21, 512, 3);
      }
      // Subtle vertical structural mullions across curtain wall
      hkWinCtx.fillStyle = 'rgba(42,54,68,0.72)';
      for (let col = 0; col < 16; col++) hkWinCtx.fillRect(col * 32, 0, 2, 1024);
    }
    const hkTowerDiffuseTex = new THREE.CanvasTexture(hkWinCanvas);
    hkTowerDiffuseTex.colorSpace = THREE.SRGBColorSpace;
    hkTowerDiffuseTex.wrapS = THREE.RepeatWrapping;
    hkTowerDiffuseTex.wrapT = THREE.RepeatWrapping;
    hkTowerDiffuseTex.anisotropy = initialBuildingAniso;
    const hkTowerEmissiveTex = new THREE.CanvasTexture(hkWinEmCanvas);
    hkTowerEmissiveTex.colorSpace = THREE.SRGBColorSpace;
    hkTowerEmissiveTex.wrapS = THREE.RepeatWrapping;
    hkTowerEmissiveTex.wrapT = THREE.RepeatWrapping;
    hkTowerEmissiveTex.anisotropy = initialBuildingAniso;
    const hkTowerRoughTex = new THREE.CanvasTexture(hkWinRoughCanvas);
    hkTowerRoughTex.wrapS = THREE.RepeatWrapping;
    hkTowerRoughTex.wrapT = THREE.RepeatWrapping;
    hkTowerRoughTex.anisotropy = initialBuildingAniso;
    const hkTowerBumpTex = new THREE.CanvasTexture(hkWinBumpCanvas);
    hkTowerBumpTex.wrapS = THREE.RepeatWrapping;
    hkTowerBumpTex.wrapT = THREE.RepeatWrapping;
    hkTowerBumpTex.anisotropy = initialBuildingAniso;
    hkManagedTextures.push(hkTowerDiffuseTex, hkTowerEmissiveTex, hkTowerRoughTex, hkTowerBumpTex);

    // Refined facade PBR: clearer glass reflections while keeping the window grid readable.
    // Conservative values avoid a large shader/performance cost on mobile.
    const hkTowerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hkTowerDiffuseTex,
      roughnessMap: hkTowerRoughTex,
      bumpMap: hkTowerBumpTex,
      bumpScale: 0.12,
      emissive: 0xe6f2ff,
      emissiveMap: hkTowerEmissiveTex,
      emissiveIntensity: 0.0,
      roughness: 0.56,
      metalness: 0.42,
      envMapIntensity: 1.02,
    });
    hkTowerMatRef = hkTowerMat;
    const hkTowerPodiumMat = new THREE.MeshStandardMaterial({
      color: 0x5c646d,
      map: concreteTex,
      normalMap: concreteNormalTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: concreteRoughTex,
      roughness: 0.88,
      metalness: 0.05,
      envMapIntensity: 0.52,
    });
    const hkTowerCapMat = new THREE.MeshStandardMaterial({
      color: 0x1c2836,
      roughness: 0.52,
      metalness: 0.60,
      envMapIntensity: 0.68,
    });
    const hkCrownNeonMat = new THREE.MeshStandardMaterial({
      color: 0xcbe8ff,
      emissive: 0x7dd3fc,
      emissiveIntensity: 0.12,
      roughness: 0.34,
      metalness: 0.18,
    });
    neonMaterials.push(hkCrownNeonMat);
    hongKongSharedMaterials.add(hkTowerMat);
    hongKongSharedMaterials.add(hkTowerPodiumMat);
    hongKongSharedMaterials.add(hkTowerCapMat);
    hongKongSharedMaterials.add(hkCrownNeonMat);

    // Sculpted multi-tier skyscraper geometries (wide podium + main glass shaft + setback upper crown + spire)
    // Still batched in InstancedMeshes so mobile FPS stays rock-solid while distant silhouettes read unmistakably real!
    const towerPodiumGeo = new THREE.BoxGeometry(1.12, 1, 1.10);
    towerPodiumGeo.translate(0, 0.5, 0);
    const towerBodyGeo = new THREE.BoxGeometry(1, 1, 1);
    towerBodyGeo.translate(0, 0.5, 0);
    const towerUpperGeo = new THREE.BoxGeometry(0.82, 1, 0.82);
    towerUpperGeo.translate(0, 0.5, 0);
    const towerCrownGeo = new THREE.CylinderGeometry(0.28, 0.48, 1, 4);
    towerCrownGeo.rotateY(Math.PI / 4);
    towerCrownGeo.translate(0, 0.5, 0);
    const towerSpireGeo = new THREE.CylinderGeometry(0.02, 0.08, 1, 6);
    towerSpireGeo.translate(0, 0.5, 0);
    const towerNeonGeo = new THREE.BoxGeometry(0.84, 1, 0.84);
    towerNeonGeo.translate(0, 0.5, 0);
    hongKongSharedGeometries.push(
      towerPodiumGeo, towerBodyGeo, towerUpperGeo, towerCrownGeo, towerSpireGeo, towerNeonGeo
    );

    const tDummy = new THREE.Object3D();
    const tColor = new THREE.Color();
    const nColor = new THREE.Color();
    const facadePalette = [0xa8c2d8, 0xbfd4e6, 0x97aec4, 0xcad6e2, 0x89a2b9, 0xb0c6d8];
    const crownNeonPalette = [0x38bdf8, 0xf472b6, 0xfcd34d, 0x67e8f9, 0x93c5fd];

    let hkSkySeed = 514229;
    const hkSkyRand = () => {
      hkSkySeed = (hkSkySeed * 1664525 + 1013904223) | 0;
      return (hkSkySeed >>> 0) / 4294967296;
    };

    const towersPerSec = isCoarsePhone ? 14 : 34;
    for (let si = 0; si < sectionCount; si++) {
      const sEntry = sectionGroups[si];
      if (!sEntry) continue;
      const sx0 = roadStart + si * sectionLength;
      const secPodiums = new THREE.InstancedMesh(towerPodiumGeo, hkTowerPodiumMat, towersPerSec);
      const secBodies = new THREE.InstancedMesh(towerBodyGeo, hkTowerMat, towersPerSec);
      const secUppers = new THREE.InstancedMesh(towerUpperGeo, hkTowerMat, towersPerSec);
      const secCrowns = new THREE.InstancedMesh(towerCrownGeo, hkTowerCapMat, towersPerSec);
      const secSpires = new THREE.InstancedMesh(towerSpireGeo, hkTowerCapMat, towersPerSec);
      const secNeons = new THREE.InstancedMesh(towerNeonGeo, hkCrownNeonMat, towersPerSec);
      let placed = 0;
      for (let ti = 0; ti < towersPerSec; ti++) {
        const isFrontRow = ti < Math.floor(towersPerSec * 0.55);
        const slotCount = isFrontRow ? Math.floor(towersPerSec * 0.55) : towersPerSec - Math.floor(towersPerSec * 0.55);
        const slotIdx = isFrontRow ? ti : ti - Math.floor(towersPerSec * 0.55);
        const tx = sx0 + ((slotIdx + 0.25 + hkSkyRand() * 0.5) / slotCount) * sectionLength;
        // Skip overpasses (every 960 m starting at roadStart + 260) so no tower clips a bridge deck/abutment.
        const relBridge = ((tx - (roadStart + 260)) % 960 + 960) % 960;
        const w = isFrontRow ? 26 + hkSkyRand() * 22 : 34 + hkSkyRand() * 32;
        const d = isFrontRow ? 24 + hkSkyRand() * 18 : 30 + hkSkyRand() * 26;
        if (Math.min(relBridge, 960 - relBridge) < 24 + w * 0.56) continue;

        const h = isFrontRow ? 48 + hkSkyRand() * 72 : 102 + hkSkyRand() * 114;
        const podiumH = isFrontRow ? 8 + hkSkyRand() * 5 : 10 + hkSkyRand() * 6;
        const mainH = (h - podiumH) * (0.64 + hkSkyRand() * 0.14);
        const upperH = h - podiumH - mainH;
        const tz = barrierOffsetZ + (isFrontRow ? 16 + d * 0.56 + hkSkyRand() * 10 : 66 + d * 0.56 + hkSkyRand() * 28);
        const baseY = 0.28;

        // Ground-level architectural stone/glass podium
        tDummy.position.set(tx, baseY, tz);
        tDummy.rotation.set(0, 0, 0);
        tDummy.scale.set(w, podiumH, d);
        tDummy.updateMatrix();
        secPodiums.setMatrixAt(placed, tDummy.matrix);

        // Main curtain-wall shaft
        tDummy.position.set(tx, baseY + podiumH, tz);
        tDummy.scale.set(w, mainH, d);
        tDummy.updateMatrix();
        secBodies.setMatrixAt(placed, tDummy.matrix);
        tColor.setHex(facadePalette[Math.floor(hkSkyRand() * facadePalette.length)]);
        secBodies.setColorAt(placed, tColor);

        // Recessed upper setback tower tier
        tDummy.position.set(tx, baseY + podiumH + mainH, tz);
        tDummy.scale.set(w, upperH, d);
        tDummy.updateMatrix();
        secUppers.setMatrixAt(placed, tDummy.matrix);
        secUppers.setColorAt(placed, tColor);

        // Tapered architectural roof crown + rooftop needle spire
        const crownH = 5 + hkSkyRand() * 12;
        tDummy.position.set(tx, baseY + h, tz);
        tDummy.scale.set(w * 0.85, crownH, d * 0.85);
        tDummy.updateMatrix();
        secCrowns.setMatrixAt(placed, tDummy.matrix);

        const spireH = h >= 88 ? 14 + hkSkyRand() * 26 : 0.01;
        tDummy.position.set(tx, baseY + h + crownH, tz);
        tDummy.scale.set(w * 0.25, spireH, d * 0.25);
        tDummy.updateMatrix();
        secSpires.setMatrixAt(placed, tDummy.matrix);

        // Restrained architectural crown rim light band
        tDummy.position.set(tx, baseY + h - 1.6, tz);
        tDummy.scale.set(w, 0.9, d);
        tDummy.updateMatrix();
        secNeons.setMatrixAt(placed, tDummy.matrix);
        nColor.setHex(crownNeonPalette[Math.floor(hkSkyRand() * crownNeonPalette.length)]);
        secNeons.setColorAt(placed, nColor);

        // Register solid collision for EVERY tower (both front AND back rows) matching actual podium footprint!
        addSolidBox({
          x: tx,
          z: tz,
          hw: w * 0.56,
          hd: d * 0.55,
          h: h + crownH,
          minY: 0,
          maxY: baseY + h + crownH,
        });
        if (h >= 78 && placed % 2 === 0) {
          hkBeaconPositions.push(new THREE.Vector3(tx, baseY + h + crownH + (spireH > 1 ? spireH : 1.0), tz));
        }
        placed++;
      }
      for (const inst of [secPodiums, secBodies, secUppers, secCrowns, secSpires, secNeons]) {
        inst.count = placed;
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
      }
      sEntry.group.add(secPodiums, secBodies, secUppers, secCrowns, secSpires, secNeons);
    }

    // 7. Rooftop red aviation warning beacons across tall Hong Kong skyscrapers (single InstancedMesh for zero draw overhead)
    if (hkBeaconPositions.length > 0) {
      const beaconGeo = new THREE.SphereGeometry(0.95, 8, 6);
      hongKongSharedGeometries.push(beaconGeo);
      const beaconInst = new THREE.InstancedMesh(beaconGeo, hkBeaconMat, hkBeaconPositions.length);
      const bDummy = new THREE.Object3D();
      for (let i = 0; i < hkBeaconPositions.length; i++) {
        const bp = hkBeaconPositions[i];
        bDummy.position.copy(bp);
        bDummy.updateMatrix();
        beaconInst.setMatrixAt(i, bDummy.matrix);
      }
      beaconInst.count = hkBeaconPositions.length;
      beaconInst.computeBoundingSphere();
      beaconInst.frustumCulled = false;
      root.add(beaconInst);
    }
  } else {
    // Rich roadside scenery along the 80 km straight racing highway (instanced, zero collision changes):
    // 1) Reflective green highway distance/speed signs every 500 m
    // 2) Perimeter highway fence posts & top rail behind the guardrails
    // Split a road-long InstancedMesh into one per section, so hidden and off-screen sections cost nothing.
    const addBySection = (source: THREE.InstancedMesh) => {
      const buckets = new Map<number, number[]>();
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < source.count; i++) {
        source.getMatrixAt(i, matrix);
        const section = THREE.MathUtils.clamp(Math.floor((matrix.elements[12] - roadStart) / sectionLength), 0, sectionCount - 1);
        const bucket = buckets.get(section);
        if (bucket) bucket.push(i);
        else buckets.set(section, [i]);
      }
      buckets.forEach((ids, section) => {
        const part = new THREE.InstancedMesh(source.geometry, source.material, ids.length);
        ids.forEach((id, n) => {
          source.getMatrixAt(id, matrix);
          part.setMatrixAt(n, matrix);
        });
        part.computeBoundingSphere();
        getSectionGroup(section, roadStart + section * sectionLength + sectionLength / 2).group.add(part);
      });
      source.dispose();
    };

    // 3) Distant desert/mountain ridge silhouettes flanking both horizons for strong depth & speed sense
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512;
    signCanvas.height = 256;
    const sCtx = signCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#0c5b38';
      sCtx.fillRect(0, 0, 512, 256);
      sCtx.strokeStyle = '#f8fafc';
      sCtx.lineWidth = 14;
      sCtx.strokeRect(14, 14, 484, 228);
      sCtx.fillStyle = '#f8fafc';
      sCtx.font = 'bold 58px Cairo, sans-serif';
      sCtx.textAlign = 'center';
      sCtx.textBaseline = 'middle';
      sCtx.fillText('طريق السباق السريع', 256, 86);
      sCtx.fillStyle = '#fde047';
      sCtx.font = 'bold 48px Chakra Petch, monospace';
      sCtx.fillText('MAX SPEED · 320', 256, 174);
    }
    const signTex = new THREE.CanvasTexture(signCanvas);
    signTex.colorSpace = THREE.SRGBColorSpace;
    hkManagedTextures.push(signTex);

    const signBoardMat = new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.34,
      metalness: 0.12,
      emissive: 0x0a2e1c,
      emissiveIntensity: 0.25,
    });
    const signPoleMat = new THREE.MeshStandardMaterial({
      color: 0x7a838c,
      roughness: 0.42,
      metalness: 0.78,
    });
    const speedBoardGeo = new THREE.BoxGeometry(0.18, 2.7, 5.4);
    const speedPoleGeo = new THREE.CylinderGeometry(0.12, 0.14, 6.2, 8);
    hongKongSharedMaterials.add(signBoardMat);
    hongKongSharedMaterials.add(signPoleMat);
    hongKongSharedGeometries.push(speedBoardGeo, speedPoleGeo);

    const signSpacing = 520;
    const signCount = Math.floor((roadEnd - roadStart - 400) / signSpacing) * 2;
    const signBoardInst = new THREE.InstancedMesh(speedBoardGeo, signBoardMat, Math.max(1, signCount));
    const signPoleInst = new THREE.InstancedMesh(speedPoleGeo, signPoleMat, Math.max(1, signCount * 2));
    const propDummy = new THREE.Object3D();
    let sIdx = 0;
    let spIdx = 0;
    for (let sx = roadStart + 320; sx < roadEnd - 220; sx += signSpacing) {
      for (const side of [-1, 1]) {
        const z = side * (barrierOffsetZ + 3.6);
        propDummy.position.set(sx, 5.5, z);
        propDummy.rotation.set(0, side > 0 ? Math.PI : 0, 0);
        propDummy.scale.set(1, 1, 1);
        propDummy.updateMatrix();
        signBoardInst.setMatrixAt(sIdx++, propDummy.matrix);
        for (const pOff of [-1.8, 1.8]) {
          propDummy.position.set(sx, 2.9, z + pOff);
          propDummy.rotation.set(0, 0, 0);
          propDummy.updateMatrix();
          signPoleInst.setMatrixAt(spIdx++, propDummy.matrix);
        }
      }
    }
    signBoardInst.count = sIdx;
    signPoleInst.count = spIdx;
    addBySection(signBoardInst);
    addBySection(signPoleInst);

    // Secondary outer steel fence framing the corridor behind the guardrails
    const fencePostGeo = new THREE.BoxGeometry(0.14, 2.3, 0.14);
    const fenceRailGeo = new THREE.BoxGeometry(16.0, 0.10, 0.08);
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0x5c646c, roughness: 0.55, metalness: 0.65 });
    hongKongSharedGeometries.push(fencePostGeo, fenceRailGeo);
    hongKongSharedMaterials.add(fenceMat);
    const fenceStep = 16;
    const fenceMaxCount = Math.ceil((roadEnd - roadStart) / fenceStep) * 2;
    const fencePostInst = new THREE.InstancedMesh(fencePostGeo, fenceMat, Math.max(1, fenceMaxCount));
    const fenceRailInst = new THREE.InstancedMesh(fenceRailGeo, fenceMat, Math.max(1, fenceMaxCount));
    let fIdx = 0;
    const fenceZOffset = barrierOffsetZ + 6.8;
    for (let fx = roadStart + 8; fx < roadEnd - 8; fx += fenceStep) {
      for (const side of [-1, 1]) {
        const z = side * fenceZOffset;
        propDummy.position.set(fx, 1.15, z);
        propDummy.rotation.set(0, 0, 0);
        propDummy.scale.set(1, 1, 1);
        propDummy.updateMatrix();
        fencePostInst.setMatrixAt(fIdx, propDummy.matrix);
        propDummy.position.set(fx + fenceStep * 0.5, 1.95, z);
        propDummy.updateMatrix();
        fenceRailInst.setMatrixAt(fIdx, propDummy.matrix);
        fIdx++;
      }
    }
    fencePostInst.count = fIdx;
    fenceRailInst.count = fIdx;
    addBySection(fencePostInst);
    addBySection(fenceRailInst);

    // Distant sculpted desert mountain ridges with smooth stratified rock shading (replaces flat low-poly cones)
    const buildOrganicRidgeGeo = (radius: number, height: number, segs: number, baseCol: [number, number, number], crestCol: [number, number, number], seedOff: number) => {
      const rocky = !isHongKong;
      const geo = new THREE.ConeGeometry(radius, height, rocky ? segs * 2 : segs, rocky ? 14 : 6);
      const pos = geo.getAttribute('position');
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        let vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
        const hNorm = Math.max(0, Math.min(1, (vy + height * 0.5) / height));
        const ang = Math.atan2(vz, vx);
        const erosion = 1 + Math.sin(ang * 5 + seedOff) * 0.22 + Math.cos(ang * 9 - hNorm * 4 + seedOff) * 0.14;
        const flare = hNorm < 0.25 ? 1 + (0.25 - hNorm) * 0.9 : 1;
        vx *= erosion * flare;
        vz *= erosion * flare;
        vy -= (1 - hNorm) * Math.abs(Math.sin(ang * 4 + seedOff)) * height * 0.12;
        if (hNorm > 0.78) vy *= 0.82 + Math.cos(ang * 3 + seedOff) * 0.12; // Natural eroded ridge peak, not sharp cone tip
        // Gullies and rock shelves; the angle-only inputs keep the cone's seam closed.
        let shade = 1;
        if (rocky && hNorm < 0.97) {
          const gully = Math.sin(ang * 13 + hNorm * 9 + seedOff) * Math.sin(ang * 7 - hNorm * 17);
          const crag = Math.sin(ang * 23 + hNorm * 31) * Math.sin(hNorm * 23 + ang * 3);
          const push = 1 + (gully * 0.13 + crag * 0.08) * (1 - hNorm * 0.5);
          vx *= push;
          vz *= push;
          vy += crag * height * 0.035;
          shade = 1 + gully * 0.16 + crag * 0.1;
        }
        pos.setXYZ(i, vx, vy, vz);
        const strata = (0.92 + 0.08 * Math.sin(hNorm * 18 + ang * 2)) * shade;
        colors[i * 3] = (baseCol[0] * (1 - hNorm) + crestCol[0] * hNorm) * strata;
        colors[i * 3 + 1] = (baseCol[1] * (1 - hNorm) + crestCol[1] * hNorm) * strata;
        colors[i * 3 + 2] = (baseCol[2] * (1 - hNorm) + crestCol[2] * hNorm) * strata;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      return geo;
    };
    const ridgeGeo = buildOrganicRidgeGeo(175, 130, 18, [0.46, 0.39, 0.31], [0.64, 0.56, 0.45], 1.2);
    ridgeGeo.scale(1.65, 1.0, 0.95);
    const ridgeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.32,
    });
    hongKongSharedGeometries.push(ridgeGeo);
    hongKongSharedMaterials.add(ridgeMat);
    const ridgeStep = 440;
    const ridgeCap = Math.ceil((roadEnd - roadStart) / ridgeStep) * 2;
    const ridgeInst = new THREE.InstancedMesh(ridgeGeo, ridgeMat, Math.max(1, ridgeCap));
    let rSeed = 44193;
    const rRand = () => {
      rSeed = (rSeed * 1664525 + 1013904223) | 0;
      return (rSeed >>> 0) / 4294967296;
    };
    let rIdx = 0;
    for (let rx = roadStart; rx < roadEnd; rx += ridgeStep) {
      for (const side of [-1, 1]) {
        const sX = 0.8 + rRand() * 1.1;
        const sY = 0.65 + rRand() * 1.35;
        const sZ = 0.75 + rRand() * 0.85;
        propDummy.position.set(rx + (rRand() - 0.5) * 140, 24 * sY - 16, side * (360 + rRand() * 240));
        if (!isHongKong) {
          // Seat the mountain on the terrain so hills never swallow it.
          const phase = (((propDummy.position.x - roadStart) % sectionLength) + sectionLength) % sectionLength;
          propDummy.position.y += highwayHeight(phase, propDummy.position.z, terrainFlatHalf, sectionLength) * 0.8;
        }
        propDummy.rotation.set(0, rRand() * Math.PI * 2, 0);
        propDummy.scale.set(sX, sY, sZ);
        propDummy.updateMatrix();
        ridgeInst.setMatrixAt(rIdx++, propDummy.matrix);
      }
    }
    ridgeInst.count = rIdx;
    addBySection(ridgeInst);

    // Second far atmospheric mountain ridge layer for deep horizon parallax
    const farRidgeGeo = buildOrganicRidgeGeo(290, 215, 20, [0.42, 0.46, 0.52], [0.56, 0.60, 0.66], 3.7);
    farRidgeGeo.scale(2.1, 1.0, 1.05);
    const farRidgeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.98,
      metalness: 0.0,
      envMapIntensity: 0.28,
    });
    hongKongSharedGeometries.push(farRidgeGeo);
    hongKongSharedMaterials.add(farRidgeMat);
    const farStep = 780;
    const farCap = Math.ceil((roadEnd - roadStart) / farStep) * 2;
    const farRidgeInst = new THREE.InstancedMesh(farRidgeGeo, farRidgeMat, Math.max(1, farCap));
    let frIdx = 0;
    for (let rx = roadStart; rx < roadEnd; rx += farStep) {
      for (const side of [-1, 1]) {
        const sX = 0.9 + rRand() * 1.1;
        const sY = 0.8 + rRand() * 1.4;
        const sZ = 0.9 + rRand() * 0.7;
        propDummy.position.set(rx + (rRand() - 0.5) * 260, 38 * sY - 24, side * (820 + rRand() * 320));
        propDummy.rotation.set(0, rRand() * Math.PI * 2, 0);
        propDummy.scale.set(sX, sY, sZ);
        propDummy.updateMatrix();
        farRidgeInst.setMatrixAt(frIdx++, propDummy.matrix);
      }
    }
    farRidgeInst.count = frIdx;
    addBySection(farRidgeInst);

    // Shoulder desert weathered boulders & organic scrub tufts (smooth displaced normals, zero low-poly cones)
    const rockGeo = new THREE.IcosahedronGeometry(1.35, 1);
    {
      const rp = rockGeo.getAttribute('position');
      for (let i = 0; i < rp.count; i++) {
        const vx = rp.getX(i), vy = rp.getY(i), vz = rp.getZ(i);
        const d = 1 + Math.sin(vx * 1.9 + vz * 1.4) * 0.22 + Math.cos(vy * 2.3 - vx) * 0.14;
        rp.setXYZ(i, vx * d, vy * (vy < 0 ? 0.58 : 0.88) * d, vz * d);
      }
      rockGeo.computeVertexNormals();
    }
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a7d6c, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.35 });
    const bushGeo = createGrassTuftGeometry(isCoarsePhone ? 16 : 30);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0xc2b26e, vertexColors: true, roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 0.32 });
    addWindSway(bushMat, windTime);
    hongKongSharedGeometries.push(rockGeo, bushGeo);
    hongKongSharedMaterials.add(rockMat);
    hongKongSharedMaterials.add(bushMat);
    const propStep = 95;
    const propCap = Math.ceil((roadEnd - roadStart) / propStep) * 2;
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, propCap));
    const tuftsPerStep = isHongKong ? 1 : isCoarsePhone ? 4 : 8;
    const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, Math.max(1, propCap * tuftsPerStep));
    let rkIdx = 0;
    let bshIdx = 0;
    for (let px = roadStart + 30; px < roadEnd - 30; px += propStep) {
      for (const side of [-1, 1]) {
        if (rRand() < 0.78 && rkIdx < propCap) {
          const rs = 0.7 + rRand() * 1.9;
          propDummy.position.set(px + (rRand() - 0.5) * 40, rs * 0.42, side * (fenceZOffset + 4.5 + rRand() * 28));
          propDummy.rotation.set(rRand() * 0.5, rRand() * Math.PI * 2, rRand() * 0.5);
          propDummy.scale.set(rs * (1 + rRand() * 0.5), rs * (0.55 + rRand() * 0.55), rs * (1 + rRand() * 0.4));
          propDummy.updateMatrix();
          rockInst.setMatrixAt(rkIdx++, propDummy.matrix);
        }
        for (let t = 0; t < tuftsPerStep; t++) {
          if (rRand() >= 0.65) continue;
          const bs = 0.7 + rRand() * 1.3;
          propDummy.position.set(px + (rRand() - 0.5) * 95, -0.12, side * (fenceZOffset + 1.0 + rRand() * 26));
          propDummy.rotation.set(0, rRand() * Math.PI * 2, 0);
          propDummy.scale.set(bs, bs * (0.75 + rRand() * 0.5), bs);
          propDummy.updateMatrix();
          bushInst.setMatrixAt(bshIdx++, propDummy.matrix);
        }
      }
    }
    rockInst.count = rkIdx;
    bushInst.count = bshIdx;
    addBySection(rockInst);
    addBySection(bushInst);

    // Date palm groves (the existing photo billboard), scattered in clusters on the straight highway
    if (!isHongKong) {
      const grove = isCoarsePhone ? 4 : 7;
      const groveStep = 260;
      const palmCap = Math.ceil((roadEnd - roadStart) / groveStep) * 2 * grove;
      const palmInst = new THREE.InstancedMesh(palmBillboardGeometry(), palmBillboardMaterial(), palmCap);
      let pIdx = 0;
      for (let gx = roadStart + 90; gx < roadEnd - 90; gx += groveStep) {
        for (const side of [-1, 1]) {
          if (rRand() < 0.4) continue;
          const groveZ = terrainFlatHalf + 6 + rRand() * 50;
          for (let n = 0; n < grove && pIdx < palmCap; n++) {
            const x = gx + (rRand() - 0.5) * 60;
            const z = side * (groveZ + (rRand() - 0.5) * 34);
            const scale = 0.65 + rRand() * 0.6;
            const ground = highwayHeight((((x - roadStart) % sectionLength) + sectionLength) % sectionLength, z, terrainFlatHalf, sectionLength);
            propDummy.position.set(x, ground - 0.3, z);
            propDummy.rotation.set(0, 0, 0);
            propDummy.scale.setScalar(scale);
            propDummy.updateMatrix();
            palmInst.setMatrixAt(pIdx++, propDummy.matrix);
          }
        }
      }
      palmInst.count = pIdx;
      addBySection(palmInst);
    }

    // Reflective roadside distance delineator posts every 120 m for intense speed perception
    const kmPostGeo = new THREE.BoxGeometry(0.16, 1.35, 0.24);
    const kmCapGeo = new THREE.BoxGeometry(0.20, 0.26, 0.26);
    const kmPostMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.1 });
    const kmCapMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    hongKongSharedGeometries.push(kmPostGeo, kmCapGeo);
    hongKongSharedMaterials.add(kmPostMat);
    hongKongSharedMaterials.add(kmCapMat);
    const kmStep = 120;
    const kmCap = Math.ceil((roadEnd - roadStart) / kmStep) * 2;
    const kmPostInst = new THREE.InstancedMesh(kmPostGeo, kmPostMat, Math.max(1, kmCap));
    const kmCapInst = new THREE.InstancedMesh(kmCapGeo, kmCapMat, Math.max(1, kmCap));
    let kIdx = 0;
    for (let kx = roadStart + 80; kx < roadEnd - 80; kx += kmStep) {
      for (const side of [-1, 1]) {
        const z = side * (barrierOffsetZ + 0.92);
        propDummy.position.set(kx, 0.68, z);
        propDummy.rotation.set(0, 0, 0);
        propDummy.scale.set(1, 1, 1);
        propDummy.updateMatrix();
        kmPostInst.setMatrixAt(kIdx, propDummy.matrix);
        propDummy.position.set(kx, 1.38, z);
        propDummy.updateMatrix();
        kmCapInst.setMatrixAt(kIdx, propDummy.matrix);
        kIdx++;
      }
    }
    kmPostInst.count = kIdx;
    kmCapInst.count = kIdx;
    addBySection(kmPostInst);
    addBySection(kmCapInst);
  }

  let lastBuildingPlayerX = roadStart + 65;
  let activeBuildingDrawRadius = 8200;
  scene.add(root);
  root.updateMatrixWorld(true);
  root.traverse((obj) => { obj.matrixAutoUpdate = false; });

  // Logical outer road-edge containment matched EXACTLY to the concrete barrier face (no false inner lip stopping cars inside the road).
  // Hong Kong aligns the solid wall to the exact Jersey concrete base (hkBarrierZ = barrierOffsetZ - 0.18, hd = 0.46)
  // and seals both ends of the 80 km expressway so cars can never drive off into empty void.
  const hkSolidBarrierZ = isHongKong ? barrierOffsetZ - 0.18 : barrierOffsetZ;
  const hkSolidBarrierHd = isHongKong ? 0.46 : 0.25;
  for (let cx = Math.floor(roadStart / 80); cx <= Math.floor(roadEnd / 80); cx++) {
    const x0 = Math.max(roadStart, cx * 80);
    const x1 = Math.min(roadEnd, cx * 80 + 80);
    if (x1 <= x0) continue;
    for (const side of [-1, 1]) {
      const z = side * hkSolidBarrierZ;
      addSolidBox({
        x: (x0 + x1) / 2,
        z,
        hw: (x1 - x0) / 2 + 0.05,
        hd: hkSolidBarrierHd,
        h: isHongKong ? 2.4 : 0.96,
        minY: isHongKong ? 0 : undefined,
        maxY: isHongKong ? 2.4 : undefined,
      });
    }
  }
  if (isHongKong) {
    for (const endX of [roadStart, roadEnd]) {
      addSolidBox({
        x: endX + (endX === roadStart ? -0.5 : 0.5),
        z: 0,
        hw: 0.5,
        hd: hkSolidBarrierZ + hkSolidBarrierHd,
        h: 3.0,
        minY: 0,
        maxY: 3.0,
      });
    }
  }

  const hkBridgeDeckHeightAt = (x: number, z: number): number | null => {
    if (!isHongKong || Math.abs(z) > 68) return null;
    if (x < roadStart + 260 - 7.4 || x >= roadEnd - 240 + 7.4) return null;
    const rel = ((x - (roadStart + 260)) % 960 + 960) % 960;
    return Math.min(rel, 960 - rel) <= 7.4 ? 10.525 : null;
  };
  const hkBridgeCeilingAt = (x: number, z: number, fromY: number): number | null => {
    if (!isHongKong || fromY >= 8.97 || Math.abs(z) > 68.2) return null;
    if (x < roadStart + 260 - 7.6 || x >= roadEnd - 240 + 7.6) return null;
    const rel = ((x - (roadStart + 260)) % 960 + 960) % 960;
    if (Math.min(rel, 960 - rel) > 7.6) return null;
    return Math.abs(z) <= 13.6 ? 8.91 : 8.97;
  };

  const roadSurfaceAt = (x: number, z: number, maxDistance: number, referenceY = 0) => {
    const deckY = isHongKong && referenceY >= 8.5 ? hkBridgeDeckHeightAt(x, z) : null;
    if (deckY !== null) return { distance: 0, y: deckY };
    const longitudinalDistance = Math.max(roadStart - x, 0, x - roadEnd);
    const lateralDistance = Math.max(Math.abs(z) - roadHalfWidth, 0);
    const distance = Math.hypot(longitudinalDistance, lateralDistance);
    const surfaceY = Math.abs(z) <= roadHalfWidth ? 0.012 : 0.002;
    return distance <= maxDistance
      ? { distance, y: surfaceY }
      : null;
  };

  return {
    mapId,
    nameAr: isHongKong ? 'هونج كونج' : 'طريق سباق مستقيم',
    waypoints,
    getRoadSurfaceAt: (x, z, maxDistance = 60, referenceY = 0) => roadSurfaceAt(x, z, maxDistance, referenceY),
    getRenderedRoadY: (x, z, fromY) => {
      const deckY = isHongKong && fromY >= 8.5 ? hkBridgeDeckHeightAt(x, z) : null;
      if (deckY !== null) return deckY;
      return Math.abs(z) <= roadHalfWidth ? 0.012 : 0.002;
    },
    getCeilingY: isHongKong ? hkBridgeCeilingAt : undefined,
    // The road runs along +X, so the car must face +X at the start (forward = (-sin h, -cos h)).
    startHeading: -Math.PI / 2,
    distanceLabelAr: '80 كم',
    bounds: isHongKong
      ? {
          minX: roadStart,
          maxX: roadEnd,
          minZ: -(hkSolidBarrierZ - hkSolidBarrierHd),
          maxZ: hkSolidBarrierZ - hkSolidBarrierHd,
        }
      : {
          minX: roadStart - 100,
          maxX: roadEnd + 100,
          minZ: -(roadHalfWidth + shoulderWidth + 100),
          maxZ: roadHalfWidth + shoulderWidth + 100,
        },
    fuelStations: [],
    checkpoints: [],
    solids: guardrailSolids,
    speedBumps: [],
    challengeGates: [],
    ready: Promise.resolve(),
    hongKongAssetMissing,
    setDrawDistance: (distance) => {
      const drawRadius = typeof distance === 'number'
        ? Math.max(1100, distance)
        : isCoarsePhone
          ? (distance === 'short' ? 1100 : distance === 'medium' ? 1800 : 2800)
          : (distance === 'short' ? 3600 : distance === 'medium' ? 6800 : 11500);
      const sectionCutoff = drawRadius + sectionLength + (isCoarsePhone ? 300 : 1200);
      const microCutoff = isCoarsePhone ? 650 : 2200;
      for (let i = 0; i < sectionGroups.length; i++) {
        const s = sectionGroups[i];
        if (!s) continue;
        const d = Math.abs(s.x - lastBuildingPlayerX);
        s.group.visible = d <= sectionCutoff;
        const showMicro = d <= microCutoff;
        for (let m = 0; m < s.micro.length; m++) s.micro[m].visible = showMicro;
      }
      for (let i = 0; i < buildingInstances.length; i++) {
        const b = buildingInstances[i];
        b.group.visible = Math.abs(b.x - lastBuildingPlayerX) <= drawRadius + (isCoarsePhone ? 150 : 400);
      }
      activeBuildingDrawRadius = drawRadius;
    },
    setDayNightState: (nightBlend = 0, goldenBlend = 0) => {
      const nb = Math.max(0, Math.min(1, nightBlend));
      const gb = Math.max(0, Math.min(1, goldenBlend));
      const lampOn = Math.max(nb, gb * 0.55);
      lampLensMaterial.emissiveIntensity = 0.10 + lampOn * 2.4;
      lampPoolMaterial.opacity = lampOn * 0.24;
      setPalmDaylight(1 - nb * 0.86 - gb * 0.15);
      barrierReflectorMaterial.emissiveIntensity = 0.04 + nb * 1.1;
      markingMaterial.emissiveIntensity = lampOn * 0.24;
      yellowMaterial.emissiveIntensity = lampOn * 0.28;
      catEyeWhiteMat.emissiveIntensity = 0.06 + lampOn * 1.45;
      catEyeAmberMat.emissiveIntensity = 0.08 + lampOn * 1.55;
      neonMaterials.forEach((mat) => {
        mat.emissiveIntensity = 0.12 + lampOn * 1.25;
      });
      hkChevronReflectiveMats.forEach((mat) => {
        mat.emissiveIntensity = 0.04 + lampOn * 0.52;
      });
      hkBridgeLightMats.forEach((mat) => {
        mat.emissiveIntensity = 0.10 + lampOn * 2.2;
      });
      hkWaterReflMats.forEach((entry) => {
        entry.lastGlow = lampOn;
        entry.mat.opacity = entry.base + lampOn * entry.night;
      });
      if (hkTowerMatRef) {
        // Glass skyscrapers reflect sky/sunlight naturally by day and glow warmly with varied offices at dusk/night
        hkTowerMatRef.emissiveIntensity = gb * 0.24 + nb * 0.98;
      }
      if (isHongKong && asphaltMaterial instanceof THREE.MeshPhysicalMaterial) {
        const curWet = Math.max(0, lastAppliedWetness);
        asphaltMaterial.clearcoat = 0.04 + curWet * 0.78 + lampOn * 0.06;
        asphaltMaterial.clearcoatRoughness = Math.max(0.04, 0.72 - curWet * 0.64 - lampOn * 0.08);
      }
    },
    setTextureAnisotropy: (anisotropy) => {
      const a = Math.max(1, Math.min(isCoarsePhone ? 4 : 8, anisotropy));
      for (const tex of [
        asphaltTexture,
        asphaltNormalMap,
        asphaltRoughnessMap,
        groundTexture,
        shoulderTexture,
        concreteNormalTex,
        concreteRoughTex,
        poleTexture,
        ...hkManagedTextures,
        ...buildingManagedTextures,
      ]) {
        if (tex.anisotropy !== a) {
          tex.anisotropy = a;
          tex.needsUpdate = true;
        }
      }
    },
    update: (dt, _now, _reflectionStrength, px, _pz, wetness = 0) => {
      if (hkWaterTex) {
        hkWaterTex.offset.x = (hkWaterTex.offset.x + dt * 0.022) % 1;
        hkWaterTex.offset.y = (hkWaterTex.offset.y + dt * 0.01) % 1;
      }
      if (hkWaterNormalTex) {
        hkWaterNormalTex.offset.x = (hkWaterNormalTex.offset.x - dt * 0.018 + 1) % 1;
        hkWaterNormalTex.offset.y = (hkWaterNormalTex.offset.y + dt * 0.026) % 1;
      }
      if (hkBeaconPositions.length > 0 || hkWaterReflMats.length > 0) {
        hkBeaconTimer += dt;
        if (hkBeaconPositions.length > 0) {
          const pulse = 0.5 + 0.5 * Math.sin(hkBeaconTimer * 2.8);
          hkBeaconMat.emissiveIntensity = 0.45 + pulse * 3.2;
        }
        // Gentle wave-synced shimmer across Victoria Harbour skyline neon reflections
        for (let i = 0; i < hkWaterReflMats.length; i++) {
          const entry = hkWaterReflMats[i];
          const wave = 0.86 + 0.14 * Math.sin(hkBeaconTimer * 1.9 + entry.phase);
          entry.mat.opacity = (entry.base + entry.lastGlow * entry.night) * wave;
        }
      }
      highwayRoadTime += dt;
      windTime.value = highwayRoadTime;
      const w = Math.max(0, Math.min(1, wetness));
      if (asphaltShaderUniforms) {
        asphaltShaderUniforms.uWet.value = w;
        asphaltShaderUniforms.uTime.value = highwayRoadTime;
      }
      if (Math.abs(w - lastAppliedWetness) > 0.02) {
        lastAppliedWetness = w;
        const base = isHongKong ? 0.86 : 1.0;
        const shade = base - w * 0.34;
        asphaltMaterial.color.setRGB(shade, shade, shade + w * 0.04);
        asphaltMaterial.roughness = 0.92 - w * 0.76;
        if (asphaltMaterial instanceof THREE.MeshPhysicalMaterial) {
          asphaltMaterial.clearcoat = 0.04 + w * 0.78;
          asphaltMaterial.clearcoatRoughness = Math.max(0.04, 0.72 - w * 0.64);
        }
        asphaltMaterial.envMapIntensity = 0.72 + w * 1.12;
      }
      // Recompute section, micro-detail & building visibility only after meaningful movement.
      if (Math.abs(px - lastBuildingPlayerX) >= 90) {
        lastBuildingPlayerX = px;
        const sectionCutoff = activeBuildingDrawRadius + sectionLength + (isCoarsePhone ? 300 : 1200);
        const microCutoff = isCoarsePhone ? 650 : 2200;
        for (let i = 0; i < sectionGroups.length; i++) {
          const s = sectionGroups[i];
          if (!s) continue;
          const d = Math.abs(s.x - px);
          s.group.visible = d <= sectionCutoff;
          if (s.group.visible) {
            const showMicro = d <= microCutoff;
            for (let m = 0; m < s.micro.length; m++) s.micro[m].visible = showMicro;
          }
        }
        const bCutoff = activeBuildingDrawRadius + (isCoarsePhone ? 150 : 400);
        for (let i = 0; i < buildingInstances.length; i++) {
          const b = buildingInstances[i];
          b.group.visible = Math.abs(b.x - px) <= bCutoff;
        }
      }
    },
    prewarm: () => {},
    checkLampHit: (_px, _pz, _speedMs, vx, vz) => ({ hit: false, vx, vz }),
    dispose: () => {
      scene.remove(root);
      roadGeometries.forEach((geometry) => geometry.dispose());
      groundGeometries.forEach((geometry) => geometry.dispose());
      markingGeometries.forEach((geometry) => geometry.dispose());
      asphaltTexture.dispose();
      asphaltNormalMap.dispose();
      asphaltRoughnessMap.dispose();
      groundTexture.dispose();
      shoulderTexture.dispose();
      concreteNormalTex.dispose();
      concreteRoughTex.dispose();
      markingTex.dispose();
      groundMaterial.dispose();
      asphaltMaterial.dispose();
      shoulderMaterial.dispose();
      curbGeo.dispose();
      curbMaterial.dispose();
      seamBaseMat.dispose();
      markingMaterial.dispose();
      yellowMaterial.dispose();
      catEyeWhiteGeo.dispose();
      catEyeAmberGeo.dispose();
      catEyeWhiteMat.dispose();
      catEyeAmberMat.dispose();
      poleTexture.dispose();
      poleGeometry.dispose();
      baseGeometry.dispose();
      collarGeometry.dispose();
      boltGeometry.dispose();
      armGeometry.dispose();
      doorGeometry.dispose();
      lampGeometry.dispose();
      lampLensGeometry.dispose();
      lampPoolGeometry.dispose();
      lampPoolTexture.dispose();
      lampPoolMaterial.dispose();
      poleMaterial.dispose();
      baseMaterial.dispose();
      collarMaterial.dispose();
      boltMaterial.dispose();
      armMaterial.dispose();
      lampMaterial.dispose();
      lampLensMaterial.dispose();
      barrierRailGeometry.dispose();
      barrierPostGeometry.dispose();
      barrierReflectorGeometry.dispose();
      barrierMaterial.dispose();
      barrierPostMaterial.dispose();
      barrierReflectorMaterial.dispose();
      (finish.geometry as THREE.BufferGeometry).dispose();
      buildingSharedGeometries.forEach((geometry) => geometry.dispose());
      buildingSharedMaterials.forEach((material) => {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        material.dispose();
      });
      hongKongSharedGeometries.forEach((geometry) => geometry.dispose());
      hongKongSharedMaterials.forEach((material) => {
        if (buildingSharedMaterials.has(material)) return;
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        material.dispose();
      });
      hkManagedTextures.forEach((tex) => tex.dispose());
    },
  };
}
