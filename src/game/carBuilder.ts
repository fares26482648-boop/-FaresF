import { attachCarModel } from './carModel';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { CarSpec, CarUpgrades, DEFAULT_CAR_UPGRADES } from './types';
import {
  createBrakeRotorNormalMap,
  createBrakeRotorTexture,
  createCarbonNormalMap,
  createCarbonTexture,
  createCockpitLeatherTextures,
  createContactShadowTexture,
  createCustomPlateTexture,
  createHoneycombGrilleTexture,
  createLicensePlateTexture,
  createMetallicFlakeNormalMap,
  createPoliceDoorCrestTexture,
  createSmokePuffTexture,
  createSoftGlowTexture,
  createTireRoughnessMap,
  createTireSidewallTexture,
  createTireTreadNormalMap,
  createTireTreadTexture,
  createVolumetricBeamTexture,
  createWheelBlurTexture,
  DynamicDashboardCluster,
} from './textures';

export interface WheelAssembly {
  steerPivot: THREE.Group;
  suspPivot: THREE.Group;
  spinGroup: THREE.Group;
  blurDisc: THREE.Mesh;
  blurMat: THREE.MeshBasicMaterial;
  baseY: number;
  xLocal: number;
  zLocal: number;
  isFront: boolean;
  side: -1 | 1;
}

export interface BuiltCar {
  group: THREE.Group;
  bodyTiltGroup: THREE.Group;
  paintMaterial: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  tailMaterial: THREE.MeshStandardMaterial;
  rotorMaterial: THREE.MeshStandardMaterial;
  activeWing: THREE.Object3D | null;
  steeringWheel: THREE.Group;
  wheels: WheelAssembly[];
  flames: THREE.Mesh[];
  backfireFlashes: THREE.Mesh[];
  headBeams: THREE.Mesh[];
  headGroundPools: THREE.Mesh[];
  headSpots: THREE.SpotLight[];
  tailPointLight: THREE.PointLight | null;
  tailGroundGlow: THREE.Mesh | null;
  exhaustPointLight: THREE.PointLight | null;
  underglow: THREE.Mesh;
  cockpitAnchor: THREE.Object3D;
  policeLights?: {
    red: THREE.MeshStandardMaterial;
    blue: THREE.MeshStandardMaterial;
    redHalo: THREE.Sprite;
    blueHalo: THREE.Sprite;
    wigwagL: THREE.Sprite;
    wigwagR: THREE.Sprite;
  };
  setPaintColor: (hex: string) => void;
  setEnvMap: (env: THREE.Texture | null) => void;
  setNightBeamIntensity: (factor: number) => void;
  setInteriorView: (active: boolean) => void;
  setRainWetness: (wetness: number) => void;
  setDust: (dust: number) => void;
  setTailGlow?: (glow: number) => void;
  dispose: () => void;
}

export interface SharedCarMaterials {
  carbonMat: THREE.MeshPhysicalMaterial;
  grilleMat: THREE.MeshStandardMaterial;
  intercoolerMat: THREE.MeshStandardMaterial;
  darkTrimMat: THREE.MeshStandardMaterial;
  wheelWellMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  mirrorGlassMat: THREE.MeshStandardMaterial;
  glassOpaqueMat: THREE.MeshPhysicalMaterial;
  clearLensMat: THREE.MeshPhysicalMaterial;
  headLedMat: THREE.MeshStandardMaterial;
  drlMat: THREE.MeshStandardMaterial;
  amberMarkerMat: THREE.MeshStandardMaterial;
  titaniumBlueMat: THREE.MeshStandardMaterial;
  scuderiaYellowMat: THREE.MeshStandardMaterial;
  plateMat: THREE.MeshStandardMaterial;
  headHaloMat: THREE.SpriteMaterial;
  tailHaloMat: THREE.SpriteMaterial;
  policeNavyMat: THREE.MeshStandardMaterial;
  policeGoldMat: THREE.MeshStandardMaterial;
  policeRedMat: THREE.MeshStandardMaterial;
  policeBlueMat: THREE.MeshStandardMaterial;
  policeCrestMat: THREE.MeshStandardMaterial;
  rimMats: Record<'silver' | 'black' | 'gold', THREE.MeshPhysicalMaterial>;
  tireMat: THREE.MeshStandardMaterial;
  sidewallMat: THREE.MeshStandardMaterial;
  rotorMat: THREE.MeshStandardMaterial;
  caliperMats: Map<string, THREE.MeshStandardMaterial>;
  flameOuterMat: THREE.MeshBasicMaterial;
  flameInnerMat: THREE.MeshBasicMaterial;
  backfireMat: THREE.MeshBasicMaterial;
  shadowPlaneMat: THREE.MeshBasicMaterial;
}

export interface SharedCarAssets {
  tireTex: THREE.CanvasTexture;
  tireNormal: THREE.DataTexture;
  tireRoughness: THREE.CanvasTexture;
  sidewallTex: THREE.CanvasTexture;
  rotorTex: THREE.CanvasTexture;
  rotorNormal: THREE.DataTexture;
  carbonTex: THREE.CanvasTexture;
  carbonNormal: THREE.DataTexture;
  paintFlakeNormal: THREE.DataTexture;
  grilleTex: THREE.CanvasTexture;
  plateTex: THREE.CanvasTexture;
  softGlowTex: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
  smokePuffTex: THREE.CanvasTexture;
  volBeamTex: THREE.CanvasTexture;
  wheelBlurTex: THREE.CanvasTexture;
  policeCrestTex: THREE.CanvasTexture;
  leatherDarkTex: THREE.CanvasTexture;
  leatherTanTex: THREE.CanvasTexture;
  leatherNormal: THREE.DataTexture;
  sharedMats: SharedCarMaterials;
}

export function createSharedCarAssets(anisotropy: number): SharedCarAssets {
  const leather = createCockpitLeatherTextures(anisotropy);
  const tireTex = createTireTreadTexture(anisotropy);
  const tireNormal = createTireTreadNormalMap(anisotropy);
  const tireRoughness = createTireRoughnessMap(anisotropy);
  const sidewallTex = createTireSidewallTexture(anisotropy);
  const rotorTex = createBrakeRotorTexture(anisotropy);
  const rotorNormal = createBrakeRotorNormalMap(anisotropy);
  const carbonTex = createCarbonTexture(anisotropy);
  const carbonNormal = createCarbonNormalMap(anisotropy);
  const paintFlakeNormal = createMetallicFlakeNormalMap(anisotropy);
  const grilleTex = createHoneycombGrilleTexture(anisotropy);
  const plateTex = createLicensePlateTexture(anisotropy);
  const softGlowTex = createSoftGlowTexture();
  const contactShadowTex = createContactShadowTexture();
  const smokePuffTex = createSmokePuffTexture();
  const volBeamTex = createVolumetricBeamTexture();
  const wheelBlurTex = createWheelBlurTexture();
  const policeCrestTex = createPoliceDoorCrestTexture(anisotropy);

  const sharedMats: SharedCarMaterials = {
    carbonMat: new THREE.MeshPhysicalMaterial({
      map: carbonTex,
      normalMap: carbonNormal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.42,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.65,
    }),
    grilleMat: new THREE.MeshStandardMaterial({
      map: grilleTex,
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.62,
      side: THREE.DoubleSide,
    }),
    intercoolerMat: new THREE.MeshStandardMaterial({
      color: 0x768290,
      roughness: 0.26,
      metalness: 0.9,
      envMapIntensity: 1.5,
    }),
    darkTrimMat: new THREE.MeshStandardMaterial({
      color: 0x0c0e13,
      roughness: 0.34,
      metalness: 0.44,
    }),
    wheelWellMat: new THREE.MeshStandardMaterial({
      color: 0x050608,
      roughness: 0.94,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    chromeMat: new THREE.MeshStandardMaterial({
      color: 0xf2f7fc,
      roughness: 0.07,
      metalness: 0.98,
      envMapIntensity: 2.0,
    }),
    mirrorGlassMat: new THREE.MeshStandardMaterial({
      color: 0xe2ebf5,
      roughness: 0.025,
      metalness: 1.0,
      envMapIntensity: 2.3,
    }),
    glassOpaqueMat: new THREE.MeshPhysicalMaterial({
      color: 0x091626,
      metalness: 0.34,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.2,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    }),
    clearLensMat: new THREE.MeshPhysicalMaterial({
      color: 0xecf8ff,
      metalness: 0.16,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.15,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
    headLedMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff8eb,
      emissiveIntensity: 3.0,
      roughness: 0.05,
    }),
    drlMat: new THREE.MeshStandardMaterial({
      color: 0xf0fcff,
      emissive: 0xc8f4ff,
      emissiveIntensity: 2.1,
    }),
    amberMarkerMat: new THREE.MeshStandardMaterial({
      color: 0x663000,
      emissive: 0xff8412,
      emissiveIntensity: 1.5,
      roughness: 0.15,
    }),
    titaniumBlueMat: new THREE.MeshStandardMaterial({
      color: 0x4b94ff,
      roughness: 0.14,
      metalness: 0.94,
      envMapIntensity: 1.85,
    }),
    scuderiaYellowMat: new THREE.MeshStandardMaterial({
      color: 0xf5cb11,
      roughness: 0.25,
      metalness: 0.22,
    }),
    plateMat: new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.3, metalness: 0.22 }),
    headHaloMat: new THREE.SpriteMaterial({
      map: softGlowTex,
      color: 0xfff3d8,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.26,
    }),
    tailHaloMat: new THREE.SpriteMaterial({
      map: softGlowTex,
      color: 0xff2216,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.3,
    }),
    policeNavyMat: new THREE.MeshStandardMaterial({
      color: 0x0f326e,
      metalness: 0.45,
      roughness: 0.22,
    }),
    policeGoldMat: new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.25,
      metalness: 0.35,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.12,
    }),
    policeRedMat: new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xff1e2d,
      emissiveIntensity: 5.5,
      roughness: 0.12,
    }),
    policeBlueMat: new THREE.MeshStandardMaterial({
      color: 0x1e3a8a,
      emissive: 0x1d7bff,
      emissiveIntensity: 0.4,
      roughness: 0.12,
    }),
    policeCrestMat: new THREE.MeshStandardMaterial({
      map: policeCrestTex,
      roughness: 0.2,
      metalness: 0.35,
      emissive: 0xffffff,
      emissiveMap: policeCrestTex,
      emissiveIntensity: 0.18,
    }),
    rimMats: {
      silver: new THREE.MeshPhysicalMaterial({
        color: 0xf6faff,
        roughness: 0.045,
        metalness: 0.99,
        clearcoat: 0.65,
        clearcoatRoughness: 0.06,
        envMapIntensity: 3.25,
      }),
      black: new THREE.MeshPhysicalMaterial({
        color: 0x16191e,
        roughness: 0.055,
        metalness: 0.98,
        clearcoat: 0.8,
        clearcoatRoughness: 0.06,
        envMapIntensity: 3.15,
      }),
      gold: new THREE.MeshPhysicalMaterial({
        color: 0xe6b54c,
        roughness: 0.048,
        metalness: 0.99,
        clearcoat: 0.65,
        clearcoatRoughness: 0.06,
        envMapIntensity: 3.25,
      }),
    },
    tireMat: new THREE.MeshStandardMaterial({
      map: tireTex,
      normalMap: tireNormal,
      normalScale: new THREE.Vector2(1.85, 1.85),
      roughnessMap: tireRoughness,
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.55,
    }),
    sidewallMat: new THREE.MeshStandardMaterial({
      map: sidewallTex,
      color: 0xffffff,
      roughness: 0.52,
      metalness: 0.04,
      transparent: true,
      alphaTest: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      envMapIntensity: 1.35,
    }),
    rotorMat: new THREE.MeshStandardMaterial({
      map: rotorTex,
      normalMap: rotorNormal,
      normalScale: new THREE.Vector2(1.3, 1.3),
      color: 0xffffff,
      roughness: 0.15,
      metalness: 0.98,
      envMapIntensity: 2.6,
      emissive: 0xff3b00,
      emissiveIntensity: 0,
    }),
    caliperMats: new Map(),
    flameOuterMat: new THREE.MeshBasicMaterial({
      color: 0x3ac8ff,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    flameInnerMat: new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    backfireMat: new THREE.MeshBasicMaterial({
      color: 0xff7b1c,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    shadowPlaneMat: new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  };

  return {
    tireTex,
    tireNormal,
    tireRoughness,
    sidewallTex,
    rotorTex,
    rotorNormal,
    carbonTex,
    carbonNormal,
    paintFlakeNormal,
    grilleTex,
    plateTex,
    softGlowTex,
    contactShadowTex,
    smokePuffTex,
    volBeamTex,
    wheelBlurTex,
    policeCrestTex,
    leatherDarkTex: leather.darkMap,
    leatherTanTex: leather.tanMap,
    leatherNormal: leather.normalMap,
    sharedMats,
  };
}

export function setSharedCarTextureAnisotropy(assets: SharedCarAssets, aniso: number) {
  const clamped = Math.max(1, Math.round(aniso));
  const texs: THREE.Texture[] = [
    assets.tireTex,
    assets.tireNormal,
    assets.tireRoughness,
    assets.sidewallTex,
    assets.rotorTex,
    assets.rotorNormal,
    assets.carbonTex,
    assets.carbonNormal,
    assets.paintFlakeNormal,
    assets.grilleTex,
    assets.plateTex,
    assets.policeCrestTex,
    assets.leatherDarkTex,
    assets.leatherTanTex,
    assets.leatherNormal,
  ];
  for (const t of texs) {
    if (t.anisotropy !== clamped) {
      t.anisotropy = clamped;
      t.needsUpdate = true;
    }
  }
}

export function setSharedCarEnvMap(assets: SharedCarAssets, env: THREE.Texture | null) {
  const m = assets.sharedMats;
  const list: THREE.MeshStandardMaterial[] = [
    m.carbonMat,
    m.intercoolerMat,
    m.chromeMat,
    m.mirrorGlassMat,
    m.glassOpaqueMat,
    m.clearLensMat,
    m.titaniumBlueMat,
    m.policeNavyMat,
    m.rimMats.silver,
    m.rimMats.black,
    m.rimMats.gold,
    m.tireMat,
    m.sidewallMat,
    m.rotorMat,
    ...m.caliperMats.values(),
  ];
  const enabled = Boolean(env);
  for (const mat of list) {
    if (mat.userData.baseEnvInt === undefined) {
      mat.userData.baseEnvInt = mat.envMapIntensity;
    }
    mat.envMapIntensity = enabled ? (mat.userData.baseEnvInt as number) : 0;
  }
}

export function disposeSharedCarAssets(assets: SharedCarAssets) {
  const m = assets.sharedMats;
  m.carbonMat.dispose();
  m.grilleMat.dispose();
  m.intercoolerMat.dispose();
  m.darkTrimMat.dispose();
  m.wheelWellMat.dispose();
  m.chromeMat.dispose();
  m.mirrorGlassMat.dispose();
  m.glassOpaqueMat.dispose();
  m.clearLensMat.dispose();
  m.headLedMat.dispose();
  m.drlMat.dispose();
  m.amberMarkerMat.dispose();
  m.titaniumBlueMat.dispose();
  m.scuderiaYellowMat.dispose();
  m.plateMat.dispose();
  m.headHaloMat.dispose();
  m.tailHaloMat.dispose();
  m.policeNavyMat.dispose();
  m.policeGoldMat.dispose();
  m.policeRedMat.dispose();
  m.policeBlueMat.dispose();
  m.policeCrestMat.dispose();
  m.rimMats.silver.dispose();
  m.rimMats.black.dispose();
  m.rimMats.gold.dispose();
  m.tireMat.dispose();
  m.sidewallMat.dispose();
  m.rotorMat.dispose();
  m.caliperMats.forEach((cm) => cm.dispose());
  m.flameOuterMat.dispose();
  m.flameInnerMat.dispose();
  m.backfireMat.dispose();
  m.shadowPlaneMat.dispose();

  assets.tireTex.dispose();
  assets.tireNormal.dispose();
  assets.tireRoughness.dispose();
  assets.sidewallTex.dispose();
  assets.rotorTex.dispose();
  assets.rotorNormal.dispose();
  assets.carbonTex.dispose();
  assets.carbonNormal.dispose();
  assets.paintFlakeNormal.dispose();
  assets.grilleTex.dispose();
  assets.plateTex.dispose();
  assets.softGlowTex.dispose();
  assets.contactShadowTex.dispose();
  assets.smokePuffTex.dispose();
  assets.volBeamTex.dispose();
  assets.wheelBlurTex.dispose();
  assets.policeCrestTex.dispose();
  assets.leatherDarkTex.dispose();
  assets.leatherTanTex.dispose();
  assets.leatherNormal.dispose();
}

interface CarProportions {
  zFront: number;
  zRear: number;
  wf: number;
  wr: number;
  wheelR: number;
  archR: number;
  halfW: number;
  cabinHalfW: number;
  noseBotY: number;
  noseTopY: number;
  hoodEndZ: number;
  hoodEndY: number;
  beltY: number;
  rearDeckZ: number;
  rearDeckY: number;
  tailTopY: number;
  tailBotY: number;
  isMidEngine: boolean;
  is458: boolean;
  isMuscle: boolean;
  isPorsche: boolean;
  isBedouin: boolean;
  isPickup: boolean;
}

export const LONG_STRETCH = 1.0;

function getCarProportions(spec: CarSpec): CarProportions {
  const is458 = spec.id === 'ferrari_458';
  const isMidEngine =
    is458 ||
    spec.id === 'lambo_svj' ||
    spec.id === 'ferrari_sf90' ||
    spec.id === 'audi_r8' ||
    spec.id === 'mclaren_765lt';
  const isMuscle = spec.id === 'dodge_hellcat';
  const isPorsche = spec.id === 'porsche_gt3rs';
  const isBedouin = Boolean(spec.isBedouin4x4);
  const isPickup = spec.bedouinStyle === 'pickup';

  const zFront = Math.min(...spec.bodyProfile.map((p) => p[0])) * LONG_STRETCH;
  const zRear = Math.max(...spec.bodyProfile.map((p) => p[0])) * LONG_STRETCH;

  const halfW = spec.width * 0.62;
  const cabinHalfW = spec.cabinWidth * 0.60;

  return {
    zFront,
    zRear,
    wf: spec.wheelBaseFront * LONG_STRETCH,
    wr: spec.wheelBaseRear * LONG_STRETCH,
    wheelR: spec.wheelRadius,
    archR: spec.wheelRadius + (isBedouin ? 0.115 : 0.078),
    halfW,
    cabinHalfW,
    noseBotY: isBedouin ? 0.36 : is458 ? 0.175 : isMidEngine ? 0.19 : isPorsche ? 0.21 : isMuscle ? 0.25 : 0.22,
    noseTopY: isBedouin ? 0.94 : is458 ? 0.47 : isMidEngine ? 0.54 : isPorsche ? 0.60 : isMuscle ? 0.80 : 0.69,
    hoodEndZ: spec.cabinProfile[0][0] * LONG_STRETCH,
    hoodEndY: isBedouin ? 1.05 : is458 ? 0.83 : isMidEngine ? 0.84 : isPorsche ? 0.87 : isMuscle ? 0.99 : 0.92,
    beltY: isBedouin ? 1.09 : is458 ? 0.88 : isMidEngine ? 0.87 : isPorsche ? 0.90 : isMuscle ? 1.02 : 0.95,
    rearDeckZ: spec.cabinProfile[3][0] * LONG_STRETCH,
    rearDeckY: isBedouin ? (isPickup ? 0.96 : 1.08) : is458 ? 0.91 : isMidEngine ? 0.91 : isPorsche ? 0.92 : isMuscle ? 1.00 : 0.94,
    tailTopY: isBedouin ? (isPickup ? 0.94 : 1.04) : is458 ? 0.85 : isMidEngine ? 0.84 : isPorsche ? 0.85 : isMuscle ? 0.93 : 0.88,
    tailBotY: isBedouin ? 0.44 : isMidEngine ? 0.40 : 0.36,
    isMidEngine,
    is458,
    isMuscle,
    isPorsche,
    isBedouin,
    isPickup,
  };
}

function sampleSplineY(pts: [number, number][], z: number): number {
  if (z <= pts[0][0]) return pts[0][1];
  if (z >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, y0] = pts[i];
    const [z1, y1] = pts[i + 1];
    if (z >= z0 && z <= z1) {
      const t = (z - z0) / (z1 - z0 || 1);
      const s = t * t * (3 - 2 * t);
      return y0 + (y1 - y0) * s;
    }
  }
  return pts[0][1];
}

function getBodyWidthAtZ(z: number, p: CarProportions): number {
  const len = p.zRear - p.zFront;
  const u = THREE.MathUtils.clamp((z - p.zFront) / len, 0, 1);

  // Realistic automotive planform taper at bumper corners
  let noseFactor = 1.0;
  if (u < 0.14) {
    const t = u / 0.14;
    noseFactor = 0.80 + 0.20 * Math.sin((t * Math.PI) / 2);
  }
  let tailFactor = 1.0;
  if (u > 0.86) {
    const t = (1 - u) / 0.14;
    tailFactor = 0.86 + 0.14 * Math.sin((t * Math.PI) / 2);
  }

  // Sculpted widebody haunches over axles + aerodynamic door waist undercut
  const fDist = Math.abs(z - p.wf);
  const rDist = Math.abs(z - p.wr);
  const fSpread = p.archR * 1.48;
  const rSpread = p.archR * 1.62;
  const fHaunch = fDist < fSpread ? (0.5 + 0.5 * Math.cos((fDist / fSpread) * Math.PI)) * 0.072 : 0;
  const rHaunch = rDist < rSpread ? (0.5 + 0.5 * Math.cos((rDist / rSpread) * Math.PI)) * 0.115 : 0;
  const doorMid = z > p.wf + p.archR * 0.58 && z < p.wr - p.archR * 0.58;
  const waistTuck = doorMid
    ? -(p.isMidEngine ? 0.042 : 0.022) *
      Math.sin(((z - (p.wf + p.archR * 0.58)) / (p.wr - p.wf - p.archR * 1.16)) * Math.PI)
    : 0;

  return p.halfW * noseFactor * tailFactor + fHaunch + rHaunch + waistTuck;
}

/**
 * Computes longitudinal bumper wrap-around curve offset so front & rear bumpers
 * curve cleanly around the grille and tail fascia.
 */
function getBumperWrapZ(z: number, xAbsNorm: number, p: CarProportions): number {
  const len = p.zRear - p.zFront;
  const u = THREE.MathUtils.clamp((z - p.zFront) / len, 0, 1);
  if (u < 0.18) {
    const k = 1 - u / 0.18;
    const cornerCurve = Math.max(0, xAbsNorm - 0.22) / 0.78;
    return k * (0.045 * xAbsNorm + 0.22 * Math.pow(cornerCurve, 1.85));
  }
  if (u > 0.84) {
    const k = (u - 0.84) / 0.16;
    const cornerCurve = Math.max(0, xAbsNorm - 0.28) / 0.72;
    return -k * (0.025 * xAbsNorm + 0.17 * Math.pow(cornerCurve, 1.85));
  }
  return 0;
}

function buildAdaptiveZStations(p: CarProportions, lowPoly = false): number[] {
  const zs: number[] = [];
  const pushSeg = (z0: number, z1: number, steps: number, cosine = false) => {
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const u = cosine ? 0.5 - 0.5 * Math.cos(t * Math.PI) : t;
      zs.push(z0 + (z1 - z0) * u);
    }
  };

  const fStart = p.wf - p.archR;
  const fEnd = p.wf + p.archR;
  const rStart = p.wr - p.archR;
  const rEnd = p.wr + p.archR;

  pushSeg(p.zFront, fStart, lowPoly ? 13 : 20, true);
  pushSeg(fStart, fEnd, lowPoly ? 24 : 36, true);
  pushSeg(fEnd, rStart, lowPoly ? 16 : 26, false);
  pushSeg(rStart, rEnd, lowPoly ? 24 : 36, true);
  pushSeg(rEnd, p.zRear, lowPoly ? 13 : 20, true);
  zs.push(p.zRear);
  return zs;
}

/**
 * Builds a high-detail continuous sculpted automotive chassis shell with:
 * - Crisp shoulder character crease + deep lower rocker undercut
 * - Real flanged wheel-arch lip flares & clean semi-circular wheelhouse cutouts
 * - Machined flat-beveled front/rear bumper caps (eliminating pillowed cartoon shading)
 * - Sculpted hood twin ribs & raised front/rear fender crowns
 */
function createContinuousCarBodyGeo(spec: CarSpec, p: CarProportions, lowPoly = false): THREE.BufferGeometry {
  const zs = buildAdaptiveZStations(p, lowPoly);
  const topProfilePts: [number, number][] = [
    [p.zFront, p.noseTopY],
    [p.zFront + (p.wf - p.zFront) * 0.55, p.noseTopY + (p.hoodEndY - p.noseTopY) * 0.42],
    [p.wf + 0.1, p.noseTopY + (p.hoodEndY - p.noseTopY) * 0.78],
    [p.hoodEndZ, p.hoodEndY],
    [(p.hoodEndZ + p.rearDeckZ) * 0.5, p.beltY],
    [p.rearDeckZ, p.rearDeckY],
    [p.zRear, p.tailTopY],
  ];

  // 33-point ultra-smooth automotive cross-section ring (15 per flank + floor/crown/floor)
  const ringCount = 33;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushRing = (ringPts: [number, number, number][], uVal: number) => {
    for (let ir = 0; ir < ringCount; ir++) {
      const pt = ringPts[ir];
      positions.push(pt[0], pt[1], pt[2]);
      uvs.push(ir / (ringCount - 1), uVal);
    }
  };

  const makeRingForZ = (zBase: number, scaleXY = 1.0, zOffset = 0, insetCenter = 0): [number, number, number][] => {
    const wMax = getBodyWidthAtZ(zBase, p) * scaleXY;
    const yTop = sampleSplineY(topProfilePts, zBase);

    let yArch = 0;
    let inArch = false;
    const df = Math.abs(zBase - p.wf);
    const dr = Math.abs(zBase - p.wr);
    if (df < p.archR) {
      yArch = p.wheelR + Math.sqrt(Math.max(0, p.archR * p.archR - df * df));
      inArch = true;
    } else if (dr < p.archR) {
      yArch = p.wheelR + Math.sqrt(Math.max(0, p.archR * p.archR - dr * dr));
      inArch = true;
    }

    const sillFloorY = p.isBedouin ? 0.34 : 0.20;
    const baseSill =
      zBase < p.wf - p.archR
        ? THREE.MathUtils.lerp(p.noseBotY, sillFloorY, (zBase - p.zFront) / Math.max(0.1, p.wf - p.archR - p.zFront))
        : zBase > p.wr + p.archR
        ? THREE.MathUtils.lerp(sillFloorY + 0.01, p.tailBotY, (zBase - (p.wr + p.archR)) / Math.max(0.1, p.zRear - (p.wr + p.archR)))
        : sillFloorY - 0.01;

    const ySideBot = inArch ? Math.max(baseSill, yArch) : baseSill;
    const H = Math.max(0.08, yTop - ySideBot);

    // Smooth rolled wheel-arch fender flare lip
    const fLip = df < p.archR * 1.22 ? Math.pow(Math.max(0, Math.cos((df / (p.archR * 1.22)) * (Math.PI * 0.5))), 1.35) * 0.044 : 0;
    const rLip = dr < p.archR * 1.22 ? Math.pow(Math.max(0, Math.cos((dr / (p.archR * 1.22)) * (Math.PI * 0.5))), 1.35) * 0.05 : 0;
    const archFlare = fLip + rLip;

    // Aerodynamic side door intake scallop
    const inDoor = !p.isBedouin && zBase > p.wf + p.archR * 0.72 && zBase < p.wr - p.archR * 0.72;
    const doorPhase = inDoor
      ? Math.sin(((zBase - (p.wf + p.archR * 0.72)) / (p.wr - p.wf - p.archR * 1.44)) * Math.PI)
      : 0;
    const doorScallop = (p.isMidEngine ? 0.088 : p.isPorsche ? 0.042 : 0.036) * doorPhase;

    // Sculpted raised fender peaks + subtle twin hood ribs + pickup open cargo bed recess
    const isHood = zBase < p.hoodEndZ - 0.04;
    const inCabinOpen = zBase > p.hoodEndZ + 0.08 && zBase < p.rearDeckZ - 0.08;
    const inPickupBed = p.isPickup && zBase > p.rearDeckZ + 0.14 && zBase < p.zRear - 0.16;
    const frontFenderPeak =
      Math.exp(-Math.pow((zBase - p.wf) / 0.64, 2)) *
      (p.isBedouin ? 0.032 : p.is458 ? 0.11 : p.isPorsche ? 0.088 : p.isMidEngine ? 0.068 : 0.048);
    const rearFenderPeak =
      Math.exp(-Math.pow((zBase - p.wr) / 0.68, 2)) *
      (p.isBedouin ? 0.028 : p.is458 ? 0.095 : p.isPorsche ? 0.082 : p.isMidEngine ? 0.072 : 0.056);
    const fenderArchY = frontFenderPeak + rearFenderPeak;

    const hoodDrop = isHood
      ? spec.hoodScoop
        ? 0.014
        : p.isBedouin
        ? -0.012
        : p.is458
        ? -0.072
        : p.isPorsche
        ? -0.06
        : p.isMidEngine
        ? -0.052
        : -0.02
      : 0;
    const hoodRib = isHood && !spec.hoodScoop ? (p.is458 ? 0.016 : 0.01) : 0;
    const centerCrown = isHood && spec.hoodScoop ? 0.046 : isHood ? hoodDrop * 0.62 : 0.014;
    const innerDeckY = inCabinOpen ? (p.isBedouin ? 0.56 : 0.41) : inPickupBed ? 0.64 : yTop + hoodDrop + 0.008;
    const centerDeckY = inCabinOpen ? (p.isBedouin ? 0.54 : 0.39) : inPickupBed ? 0.62 : yTop + centerCrown;

    // Sculpted taut automotive side cross-section: crisp lower rocker kick-out, taut door plane, sharp upper shoulder crease
    const creaseSharp = p.isBedouin ? 0.012 : 0.022;
    const halfProfile: [number, number, number][] = [
      [wMax * 0.72 + archFlare * 0.22, ySideBot, 0.68],
      [wMax * 0.88 + archFlare * 0.78, ySideBot + H * 0.015, 0.84],
      [wMax * 0.955 + archFlare * 1.08, ySideBot + H * 0.055, 0.92],
      [wMax * 0.982 + archFlare * 1.12 - doorScallop * 0.55, ySideBot + H * 0.145, 0.95],
      [wMax * 0.976 + archFlare * 0.88 - doorScallop * 0.94, ySideBot + H * 0.27, 0.96],
      [wMax * 0.986 + archFlare * 0.72 - doorScallop * 1.02, ySideBot + H * 0.43, 0.97],
      [wMax * 1.004 + archFlare * 0.62 - doorScallop * 0.78, ySideBot + H * 0.60, 0.99],
      [wMax * 1.018 + creaseSharp + archFlare * 0.52 - doorScallop * 0.30, ySideBot + H * 0.75, 1.0],
      [wMax * 0.985 + archFlare * 0.32 - doorScallop * 0.05, ySideBot + H * 0.84, 0.95],
      [wMax * 0.928 + archFlare * 0.16, yTop - 0.028 + fenderArchY * 0.66, 0.89],
      [wMax * 0.858 + archFlare * 0.08, yTop - 0.004 + fenderArchY * 0.95, 0.82],
      [wMax * 0.772 + archFlare * 0.03, yTop + fenderArchY * 1.02, 0.74],
      [wMax * 0.64, yTop + fenderArchY * 0.45 + hoodRib * 1.35, 0.61],
      [wMax * 0.47, innerDeckY + hoodRib * 0.85, 0.45],
      [inCabinOpen ? Math.min(wMax * 0.38, p.cabinHalfW * 0.78) : wMax * 0.28, innerDeckY, 0.28],
    ];

    const ringPts: [number, number, number][] = [];
    const midY = (baseSill + yTop) * 0.5;
    const yFloor = scaleXY < 1 ? THREE.MathUtils.lerp(midY, baseSill, scaleXY) : baseSill;
    const yCenter = scaleXY < 1 ? THREE.MathUtils.lerp(midY, centerDeckY, scaleXY) : centerDeckY;

    ringPts.push([0, yFloor, zBase + zOffset + insetCenter]);
    for (let k = 0; k < halfProfile.length; k++) {
      const [px, py, xNorm] = halfProfile[k];
      const yScaled = scaleXY < 1 ? THREE.MathUtils.lerp(midY, py, scaleXY) : py;
      ringPts.push([-px, yScaled, zBase + getBumperWrapZ(zBase, xNorm, p) + zOffset]);
    }
    ringPts.push([0, yCenter, zBase + zOffset + insetCenter]);
    for (let k = halfProfile.length - 1; k >= 0; k--) {
      const [px, py, xNorm] = halfProfile[k];
      const yScaled = scaleXY < 1 ? THREE.MathUtils.lerp(midY, py, scaleXY) : py;
      ringPts.push([px, yScaled, zBase + getBumperWrapZ(zBase, xNorm, p) + zOffset]);
    }
    ringPts.push([0, yFloor, zBase + zOffset + insetCenter]);
    return ringPts;
  };

  // Crisp chiseled automotive bumper fascia bevel (tight chamfer instead of pillowed cartoon roundness!)
  pushRing(makeRingForZ(p.zFront, 0.62, 0.008, 0.0), 0);
  pushRing(makeRingForZ(p.zFront, 0.88, -0.006, 0.0), 0.004);
  pushRing(makeRingForZ(p.zFront, 0.96, -0.012, 0.0), 0.008);
  pushRing(makeRingForZ(p.zFront, 0.988, -0.008, 0.0), 0.012);
  pushRing(makeRingForZ(p.zFront, 0.998, -0.002, 0.0), 0.016);

  for (let iz = 0; iz < zs.length; iz++) {
    const zBase = zs[iz];
    const u = (zBase - p.zFront) / (p.zRear - p.zFront);
    pushRing(makeRingForZ(zBase, 1.0, 0, 0), u);
  }

  // Crisp chiseled rear bumper fascia bevel
  pushRing(makeRingForZ(p.zRear, 0.998, 0.002, 0.0), 0.984);
  pushRing(makeRingForZ(p.zRear, 0.988, 0.008, 0.0), 0.988);
  pushRing(makeRingForZ(p.zRear, 0.96, 0.012, 0.0), 0.992);
  pushRing(makeRingForZ(p.zRear, 0.86, 0.006, 0.0), 0.996);
  pushRing(makeRingForZ(p.zRear, 0.60, -0.008, 0.0), 1.0);

  const totalRings = zs.length + 10;
  for (let iz = 0; iz < totalRings - 1; iz++) {
    for (let ir = 0; ir < ringCount - 1; ir++) {
      const a = iz * ringCount + ir;
      const b = a + ringCount;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return toCreasedNormals(geo, THREE.MathUtils.degToRad(32));
}

/**
 * Builds ONE unified curved automotive Greenhouse mesh where glass panes are physically
 * recessed inward (~1.6cm) relative to the sculpted A/B/C pillars and roof rails!
 */
function createUnifiedGreenhouseGeo(spec: CarSpec, p: CarProportions): THREE.BufferGeometry {
  const roofLift = p.isBedouin ? 1.02 : p.isMidEngine || p.isPorsche ? 1.0 : 1.035;
  const z0 = spec.cabinProfile[0][0] * LONG_STRETCH;
  const y0 = Math.min(spec.cabinProfile[0][1], p.hoodEndY) - 0.032;
  const z1 = spec.cabinProfile[1][0] * LONG_STRETCH;
  const y1 = spec.cabinProfile[1][1] * roofLift;
  const z2 = spec.cabinProfile[2][0] * LONG_STRETCH;
  const y2 = spec.cabinProfile[2][1] * roofLift;
  const z3 = spec.cabinProfile[3][0] * LONG_STRETCH;
  const y3 = Math.min(spec.cabinProfile[3][1], p.rearDeckY) - 0.032;

  const baseY = Math.min(y0, y3) - 0.015;
  const roofCenterY = Math.max(y1, y2) + 0.024;
  const roofMidZ = (z1 + z2) * 0.5;

  const zStations: number[] = [];
  for (let i = 0; i <= 8; i++) zStations.push(THREE.MathUtils.lerp(z0, z1, i / 8));
  for (let i = 1; i <= 10; i++) zStations.push(THREE.MathUtils.lerp(z1, z2, i / 10));
  for (let i = 1; i <= 8; i++) zStations.push(THREE.MathUtils.lerp(z2, z3, i / 8));

  const cabProfilePts: [number, number][] = [
    [z0, baseY],
    [z1, y1],
    [roofMidZ, roofCenterY + 0.016],
    [z2, y2],
    [z3, baseY],
  ];

  // 19 smooth points across cabin for zero pillar/windshield faceting
  const ringCount = 19;
  const positions: number[] = [];
  const uvs: number[] = [];
  const paintTris: number[] = [];
  const trimTris: number[] = [];
  const glassTris: number[] = [];

  for (let iz = 0; iz < zStations.length; iz++) {
    const z = zStations[iz];
    const u = (z - z0) / (z3 - z0 || 1);
    const yTop = sampleSplineY(cabProfilePts, z);
    const h = Math.max(0.03, yTop - baseY);

    const planTaper =
      1 -
      (u < 0.28
        ? Math.pow((0.28 - u) / 0.28, 1.5) * 0.14
        : u > 0.68
        ? Math.pow((u - 0.68) / 0.32, 1.5) * 0.22
        : 0);
    const maxW = Math.min(p.cabinHalfW * planTaper, getBodyWidthAtZ(z, p) * 0.83);

    const wrapZ = (xNorm: number) =>
      iz < 8
        ? (1 - iz / 8) * 0.145 * xNorm * xNorm
        : iz > 18
        ? -((iz - 18) / 8) * 0.115 * xNorm * xNorm
        : 0;

    // Crisp physical glass inset on side windows & windshield center for authentic framed depth
    const isFrontGlassCenter = iz >= 2 && iz <= 6;
    const isSideGlassStation = iz >= 8 && iz <= 18 && iz !== 13;
    const sideGlassInset = isSideGlassStation ? 0.022 : 0.0;
    const windInset = isFrontGlassCenter ? 0.016 : 0.0;

    const leftSide: [number, number, number][] = [
      [maxW * 1.0, baseY - 0.022, 1.0],
      [maxW * 0.945 - sideGlassInset * 0.65, baseY + h * 0.22, 0.95],
      [maxW * 0.88 - sideGlassInset, baseY + h * 0.44, 0.89],
      [maxW * 0.82 - sideGlassInset, baseY + h * 0.66, 0.83],
      [maxW * 0.755 - sideGlassInset * 0.7, baseY + h * 0.86, 0.77],
      [maxW * 0.702, yTop - 0.008, 0.70],
      [maxW * 0.56, yTop + 0.004 - windInset * 0.3, 0.56],
      [maxW * 0.38, yTop + 0.012 - windInset * 0.7, 0.38],
      [maxW * 0.19, yTop + 0.018 - windInset, 0.19],
    ];

    const ring: [number, number, number][] = [];
    for (let k = 0; k < leftSide.length; k++) {
      const [px, py, xn] = leftSide[k];
      ring.push([-px, py, z + wrapZ(xn)]);
    }
    ring.push([0, yTop + 0.021 - windInset, z]);
    for (let k = leftSide.length - 1; k >= 0; k--) {
      const [px, py, xn] = leftSide[k];
      ring.push([px, py, z + wrapZ(xn)]);
    }

    for (let ir = 0; ir < ringCount; ir++) {
      const pt = ring[ir];
      positions.push(pt[0], pt[1], pt[2]);
      uvs.push(ir / (ringCount - 1), u);
    }
  }

  for (let iz = 0; iz < zStations.length - 1; iz++) {
    const isWindshield = iz < 8;
    const isRoof = iz >= 8 && iz < 18;
    const isRear = iz >= 18;
    const isBPillar = iz === 13;

    for (let ir = 0; ir < ringCount - 1; ir++) {
      const a = iz * ringCount + ir;
      const b = a + ringCount;
      const c = b + 1;
      const d = a + 1;

      const isSideGlass = ir <= 3 || ir >= 14;
      const isUpperSide = ir === 4 || ir === 13;
      const isRoofRail = ir === 5 || ir === 12;
      const isCenterPanel = ir >= 6 && ir <= 11;

      let target = glassTris;
      if (isRoof) {
        if (isCenterPanel) target = paintTris;
        else if (isRoofRail || isBPillar) target = trimTris;
        else target = glassTris;
      } else if (isWindshield) {
        if (isRoofRail || isUpperSide) {
          target = trimTris;
        } else if (isSideGlass && iz <= 1) {
          target = trimTris;
        } else {
          target = glassTris;
        }
      } else if (isRear) {
        if (isRoofRail || isUpperSide || isSideGlass) {
          target = paintTris;
        } else {
          target = glassTris;
        }
      }

      target.push(a, b, d, b, c, d);
    }
  }

  const allIndices = [...paintTris, ...trimTris, ...glassTris];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(allIndices);

  const nPaint = paintTris.length;
  const nTrim = trimTris.length;
  const nGlass = glassTris.length;
  geo.addGroup(0, nPaint, 0);
  geo.addGroup(nPaint, nTrim, 1);
  geo.addGroup(nPaint + nTrim, nGlass, 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a smooth curved horizontal strip/mesh hugging the front or rear bumper arc.
 */
function createCurvedBumperPatchGeo(
  width: number,
  height: number,
  arcDepth: number,
  segs = 14
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let ix = 0; ix <= segs; ix++) {
    const t = ix / segs;
    const xNorm = t * 2 - 1;
    const x = xNorm * (width * 0.5);
    const cornerCurve = Math.max(0, Math.abs(xNorm) - 0.25) / 0.75;
    const z = arcDepth * (0.18 * Math.abs(xNorm) + 0.82 * Math.pow(cornerCurve, 1.9));
    positions.push(x, -height * 0.5, z);
    positions.push(x, height * 0.5, z);
    uvs.push(t, 0, t, 1);
  }

  for (let ix = 0; ix < segs; ix++) {
    const a = ix * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Beveled rounded rectangular prism so small automotive trim pieces, winglets, frames,
 * handles, and cockpit details never show sharp razor 90-degree edges.
 */
function createRoundedBoxGeo(
  w: number,
  h: number,
  d: number,
  r = 0.008,
  bevelSegs = 2
): THREE.BufferGeometry {
  const rad = Math.min(r, w * 0.42, h * 0.42);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hw + rad, -hh);
  s.lineTo(hw - rad, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rad);
  s.lineTo(hw, hh - rad);
  s.quadraticCurveTo(hw, hh, hw - rad, hh);
  s.lineTo(-hw + rad, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rad);
  s.lineTo(-hw, -hh + rad);
  s.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);
  const bev = Math.min(rad * 0.72, d * 0.34);
  const coreD = Math.max(0.002, d - bev * 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: coreD,
    bevelEnabled: bev > 0.0005,
    bevelThickness: bev,
    bevelSize: Math.min(rad * 0.35, 0.008),
    bevelSegments: bevelSegs,
    curveSegments: 5,
  });
  geo.translate(0, 0, -coreD * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createRoundedStadiumPlaneGeo(w: number, h: number, r = 0.014, segs = 6): THREE.BufferGeometry {
  const rad = Math.min(r, w * 0.45, h * 0.45);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hw + rad, -hh);
  s.lineTo(hw - rad, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rad);
  s.lineTo(hw, hh - rad);
  s.quadraticCurveTo(hw, hh, hw - rad, hh);
  s.lineTo(-hw + rad, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rad);
  s.lineTo(-hw, -hh + rad);
  s.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);
  return new THREE.ShapeGeometry(s, segs);
}

function createAirfoilWingBlade(span: number, chord: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-chord * 0.5, 0.009);
  s.quadraticCurveTo(-chord * 0.14, 0.036, chord * 0.5, 0.02);
  s.quadraticCurveTo(chord * 0.53, 0.01, chord * 0.5, 0.001);
  s.quadraticCurveTo(-chord * 0.14, -0.013, -chord * 0.5, 0.009);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: span,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 4,
    curveSegments: 14,
  });
  geo.translate(0, 0, -span / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createRoundedTireGeo(outerR: number, width: number, radialSegs = 80): THREE.BufferGeometry {
  const hw = width * 0.5;
  const innerR = outerR * 0.712;
  // 21-point silky smooth tire shoulder/sidewall profile preserving exact LatheGeometry UV bands
  const pts = [
    new THREE.Vector2(innerR, -hw * 0.89),
    new THREE.Vector2(outerR * 0.742, -hw * 0.992),
    new THREE.Vector2(outerR * 0.772, -hw * 1.032),
    new THREE.Vector2(outerR * 0.825, -hw * 1.036),
    new THREE.Vector2(outerR * 0.885, -hw * 1.018),
    new THREE.Vector2(outerR * 0.935, -hw * 0.972),
    new THREE.Vector2(outerR * 0.968, -hw * 0.90),
    new THREE.Vector2(outerR * 0.986, -hw * 0.805),
    new THREE.Vector2(outerR * 0.996, -hw * 0.70),
    new THREE.Vector2(outerR * 1.001, -hw * 0.52),
    new THREE.Vector2(outerR * 1.003, -hw * 0.24),
    new THREE.Vector2(outerR * 1.004, 0),
    new THREE.Vector2(outerR * 1.003, hw * 0.24),
    new THREE.Vector2(outerR * 1.001, hw * 0.52),
    new THREE.Vector2(outerR * 0.996, hw * 0.70),
    new THREE.Vector2(outerR * 0.986, hw * 0.805),
    new THREE.Vector2(outerR * 0.968, hw * 0.90),
    new THREE.Vector2(outerR * 0.935, hw * 0.972),
    new THREE.Vector2(outerR * 0.885, hw * 1.018),
    new THREE.Vector2(outerR * 0.825, hw * 1.036),
    new THREE.Vector2(outerR * 0.772, hw * 1.032),
    new THREE.Vector2(outerR * 0.742, hw * 0.992),
    new THREE.Vector2(innerR, hw * 0.89),
  ];
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createSidewallOverlayGeo(outerR: number, tireW: number, side: -1 | 1, radialSegs = 80): THREE.BufferGeometry {
  const hw = tireW * 0.5;
  const rings: [number, number][] = [
    [outerR * 0.722, side * (hw * 0.905 + 0.004)],
    [outerR * 0.77, side * (hw * 1.032 + 0.004)],
    [outerR * 0.885, side * (hw * 1.018 + 0.004)],
    [outerR * 0.96, side * (hw * 0.922 + 0.004)],
  ];
  const stride = radialSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const rMax = outerR * 0.99;

  for (let ir = 0; ir < rings.length; ir++) {
    const [rad, xOff] = rings[ir];
    for (let i = 0; i <= radialSegs; i++) {
      const ang = (i / radialSegs) * Math.PI * 2;
      const y = Math.sin(ang) * rad;
      const z = Math.cos(ang) * rad;
      positions.push(xOff, y, z);
      uvs.push(0.5 + (z * side) / (rMax * 2), 0.5 + y / (rMax * 2));
    }
  }

  for (let ir = 0; ir < rings.length - 1; ir++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = ir * stride + i;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      if (side > 0) {
        indices.push(a, d, b, d, c, b);
      } else {
        indices.push(a, b, d, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createAeroMirrorCapGeo(side: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.088 * side, -0.026);
  s.quadraticCurveTo(0, -0.044, 0.098 * side, -0.017);
  s.quadraticCurveTo(0.118 * side, 0.016, 0.086 * side, 0.038);
  s.quadraticCurveTo(-0.01, 0.047, -0.092 * side, 0.024);
  s.quadraticCurveTo(-0.104 * side, 0.0, -0.088 * side, -0.026);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.086,
    bevelEnabled: true,
    bevelThickness: 0.026,
    bevelSize: 0.018,
    bevelSegments: 5,
    curveSegments: 16,
  });
  geo.translate(0, 0, -0.043);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedRimSpokeGeo(len: number, wBase: number, wTip: number, thickness: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-wBase * 0.48, 0);
  s.quadraticCurveTo(0, -wBase * 0.14, wBase * 0.48, 0);
  s.quadraticCurveTo(wTip * 0.72, len * 0.48, wTip * 0.5, len * 0.96);
  s.quadraticCurveTo(0, len * 1.03, -wTip * 0.5, len * 0.96);
  s.quadraticCurveTo(-wTip * 0.72, len * 0.48, -wBase * 0.48, 0);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.0055,
    bevelSegments: 4,
    curveSegments: 10,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createYSpokeGeo(len: number, wBase: number, thickness: number, branchSpread = 0.24): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const stemTop = len * 0.36;
  const hw = wBase * 0.46;
  const tipOff = len * branchSpread;
  const armW = wBase * 0.34;
  s.moveTo(-hw, 0);
  s.lineTo(-hw * 0.85, stemTop);
  s.quadraticCurveTo(-tipOff * 0.55, len * 0.68, -tipOff - armW * 0.5, len * 0.98);
  s.lineTo(-tipOff + armW * 0.55, len * 0.99);
  s.quadraticCurveTo(-tipOff * 0.32, len * 0.64, 0, stemTop + 0.018);
  s.quadraticCurveTo(tipOff * 0.32, len * 0.64, tipOff - armW * 0.55, len * 0.99);
  s.lineTo(tipOff + armW * 0.5, len * 0.98);
  s.quadraticCurveTo(tipOff * 0.55, len * 0.68, hw * 0.85, stemTop);
  s.lineTo(hw, 0);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.0045,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createTurbineSpokeGeo(len: number, wBase: number, wTip: number, thickness: number, sideSign: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const sweep = len * 0.22 * sideSign;
  s.moveTo(-wBase * 0.45, 0);
  s.quadraticCurveTo(sweep * 0.32 - wBase * 0.3, len * 0.45, sweep - wTip * 0.55, len * 0.96);
  s.lineTo(sweep + wTip * 0.45, len * 0.98);
  s.quadraticCurveTo(sweep * 0.55 + wBase * 0.3, len * 0.46, wBase * 0.45, 0);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.004,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createBremboCaliperGeo(radius: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const rIn = radius * 0.44;
  const rOut = radius * 0.67;
  const a0 = -0.36;
  const a1 = 0.42;
  s.absarc(0, 0, rOut, a0, a1, false);
  const rMid = (rIn + rOut) * 0.5;
  s.quadraticCurveTo(Math.cos(a1 + 0.06) * rMid, Math.sin(a1 + 0.06) * rMid, Math.cos(a1) * rIn, Math.sin(a1) * rIn);
  s.absarc(0, 0, rIn, a1, a0, true);
  s.quadraticCurveTo(Math.cos(a0 - 0.06) * rMid, Math.sin(a0 - 0.06) * rMid, Math.cos(a0) * rOut, Math.sin(a0) * rOut);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.007,
    bevelSegments: 4,
    curveSegments: 18,
  });
  geo.translate(0, 0, -0.034);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export const CAR_SCALE = 1.0;

export function buildDetailedCar(
  spec: CarSpec,
  assets: SharedCarAssets,
  opts: {
    colorHex?: string;
    detailedInterior?: boolean;
    withLights?: boolean;
    dashboardCluster?: DynamicDashboardCluster;
    rimFinish?: 'silver' | 'black' | 'gold';
    policeLivery?: boolean;
    taxiLivery?: boolean;
    lightweightPaint?: boolean;
    upgrades?: CarUpgrades;
  } = {}
): BuiltCar {
  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const mergeCarGeos = (items: [THREE.BufferGeometry, THREE.Matrix4][]): THREE.BufferGeometry => {
    let vertCount = 0;
    const seenSources = new Set<THREE.BufferGeometry>();
    const prepared = items.map(([geo, mat]) => {
      seenSources.add(geo);
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      g.applyMatrix4(mat);
      if (!g.attributes.normal) g.computeVertexNormals();
      vertCount += g.attributes.position.count;
      return g;
    });
    const pos = new Float32Array(vertCount * 3);
    const norm = new Float32Array(vertCount * 3);
    const uv = new Float32Array(vertCount * 2);
    let offset = 0;
    for (const g of prepared) {
      const c = g.attributes.position.count;
      pos.set(g.attributes.position.array, offset * 3);
      if (g.attributes.normal) norm.set(g.attributes.normal.array, offset * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, offset * 2);
      offset += c;
      g.dispose();
    }
    seenSources.forEach((sg) => sg.dispose());
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.computeBoundingSphere();
    return out;
  };

  const _bPos = new THREE.Vector3();
  const _bQuat = new THREE.Quaternion();
  const _bEuler = new THREE.Euler();
  const _bScale = new THREE.Vector3();
  const composeMat = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
    new THREE.Matrix4().compose(
      _bPos.set(x, y, z),
      _bQuat.setFromEuler(_bEuler.set(rx, ry, rz)),
      _bScale.set(sx, sy, sz)
    );

  const staticBatches = new Map<
    THREE.Material,
    { items: [THREE.BufferGeometry, THREE.Matrix4][]; cast: boolean }
  >();
  const queueStatic = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    cast = false,
    sx = 1,
    sy = sx,
    sz = sx
  ) => {
    let entry = staticBatches.get(mat);
    if (!entry) {
      entry = { items: [], cast };
      staticBatches.set(mat, entry);
    }
    if (cast) entry.cast = true;
    entry.items.push([geo, composeMat(x, y, z, rx, ry, rz, sx, sy, sz)]);
  };

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.scale.setScalar(CAR_SCALE);

  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  const p = getCarProportions(spec);
  const paintColor = opts.policeLivery
    ? '#f4f7fb'
    : opts.taxiLivery
    ? '#f8fafc'
    : opts.colorHex || spec.defaultColor;

  const upg = opts.upgrades ?? DEFAULT_CAR_UPGRADES;
  const hasTrackAero = !opts.policeLivery && !opts.taxiLivery && upg.aeroKit !== 'stock';
  const hasWideGtAero = !opts.policeLivery && !opts.taxiLivery && upg.aeroKit === 'wide_gt';

  const baseMetalness = opts.policeLivery ? 0.48 : opts.taxiLivery ? 0.38 : 0.56;
  const baseRoughness = opts.lightweightPaint ? 0.16 : 0.135;
  const baseEnvInt = opts.lightweightPaint ? 1.72 : 1.98;
  const paintMat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial = opts.lightweightPaint
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: paintColor,
          metalness: baseMetalness,
          roughness: baseRoughness,
          envMapIntensity: baseEnvInt,
        })
      )
    : trackMat(
        new THREE.MeshPhysicalMaterial({
          color: paintColor,
          metalness: baseMetalness,
          roughness: baseRoughness,
          clearcoat: 1.0,
          clearcoatRoughness: 0.036,
          normalMap: assets.paintFlakeNormal,
          normalScale: new THREE.Vector2(0.052, 0.052),
          envMapIntensity: baseEnvInt,
        })
      );

  const sm = assets.sharedMats;
  const carbonMat = sm.carbonMat;
  const grilleMat = sm.grilleMat;
  const intercoolerMat = sm.intercoolerMat;
  const darkTrimMat = sm.darkTrimMat;
  const wheelWellMat = sm.wheelWellMat;
  const chromeMat = sm.chromeMat;
  const mirrorGlassMat = sm.mirrorGlassMat;

  const baseGlassOpacity =
    upg.windowTint === 'clear' ? 0.24 : upg.windowTint === 'limo' ? 0.78 : 0.48;
  const glassMat = opts.detailedInterior
    ? trackMat(
        new THREE.MeshPhysicalMaterial({
          color: upg.windowTint === 'limo' ? 0x040911 : 0x091728,
          metalness: 0.34,
          roughness: 0.035,
          clearcoat: 1.0,
          clearcoatRoughness: 0.025,
          envMapIntensity: 2.25,
          transparent: true,
          opacity: baseGlassOpacity,
          depthWrite: false,
        })
      )
    : sm.glassOpaqueMat;

  // Custom Egyptian License Plate texture for hero car
  const customPlateStr = (upg.customPlate || '').trim().toUpperCase();
  const useCustomPlate = opts.detailedInterior && customPlateStr.length > 0 && customPlateStr !== 'FARES 01';
  const activePlateMat = useCustomPlate
    ? (() => {
        const tex = createCustomPlateTexture(customPlateStr, 8);
        disposables.push(tex);
        return trackMat(
          new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3, metalness: 0.22 })
        );
      })()
    : sm.plateMat;

  const clearLensMat = sm.clearLensMat;

  const tailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x420000,
      emissive: 0xff181c,
      emissiveIntensity: 2.2,
      roughness: 0.1,
    })
  );

  const opticsPalette =
    upg.headlightTint === 'ice_blue'
      ? { led: 0xdcf5ff, drl: 0x8be4ff, beam: 0x88dcff, spot: 0xbcecff, halo: 0x6fd4ff }
      : upg.headlightTint === 'amber_gt'
      ? { led: 0xffe49e, drl: 0xffbe2e, beam: 0xffd166, spot: 0xffcb4d, halo: 0xffb703 }
      : { led: 0xfff8eb, drl: 0xc8f4ff, beam: 0xfff2d6, spot: 0xfff1d4, halo: 0xfff3d8 };

  const headLedMat =
    upg.headlightTint !== 'xenon'
      ? trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: opticsPalette.led,
            emissiveIntensity: 3.2,
            roughness: 0.04,
          })
        )
      : sm.headLedMat;
  const drlMat =
    upg.headlightTint !== 'xenon'
      ? trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xf4fbff,
            emissive: opticsPalette.drl,
            emissiveIntensity: 2.35,
          })
        )
      : sm.drlMat;
  const headHaloMat =
    upg.headlightTint !== 'xenon'
      ? trackMat(
          new THREE.SpriteMaterial({
            map: assets.softGlowTex,
            color: opticsPalette.halo,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            opacity: 0.28,
          })
        )
      : sm.headHaloMat;
  const amberMarkerMat = sm.amberMarkerMat;
  const titaniumBlueMat = sm.titaniumBlueMat;

  const isHeroCar = Boolean(opts.detailedInterior);
  const addMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    _cast = true
  ) => {
    if (!Array.isArray(mat)) {
      queueStatic(geo, mat, x, y, z, rx, ry, rz, false);
      return null;
    }
    const m = new THREE.Mesh(trackGeo(geo), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = false;
    m.receiveShadow = false;
    bodyTiltGroup.add(m);
    return m;
  };

  // 1. Unified Smooth Curved Body Shell + Sealed Dark Underbody Floor Tray
  addMesh(createContinuousCarBodyGeo(spec, p, !isHeroCar), paintMat, 0, 0, 0, 0, 0, 0, true);
  queueStatic(
    new THREE.BoxGeometry(p.halfW * 1.38, 0.05, (p.zRear - p.zFront) * 0.86),
    wheelWellMat,
    0,
    p.isBedouin ? 0.35 : 0.205,
    (p.zFront + p.zRear) * 0.5,
    0,
    0,
    0,
    false
  );

  // 2. Unified Multi-Material Curved Greenhouse (Windshield + Glass + Pillars + Roof)
  const useCarbonRoof = !p.is458 && (p.isMidEngine || spec.id === 'porsche_gt3rs' || spec.id === 'bmw_m4');
  const cabinMesh = addMesh(
    createUnifiedGreenhouseGeo(spec, p),
    [useCarbonRoof ? carbonMat : paintMat, darkTrimMat, glassMat],
    0,
    0,
    0,
    0,
    0,
    0,
    true
  );
  if (cabinMesh) cabinMesh.renderOrder = 2;

  // Panoramic dark smoked glass sunroof insert + twin aerodynamic roof vortex fins / NACA roof scoop
  if (!p.isBedouin && !opts.policeLivery && !opts.taxiLivery) {
    const rfLift = p.isMidEngine || p.isPorsche ? 1.0 : 1.035;
    const rz1 = spec.cabinProfile[1][0] * LONG_STRETCH;
    const rz2 = spec.cabinProfile[2][0] * LONG_STRETCH;
    const ry1 = spec.cabinProfile[1][1] * rfLift;
    const ry2 = spec.cabinProfile[2][1] * rfLift;
    const roofZ = (rz1 + rz2) * 0.5;
    const roofY = Math.max(ry1, ry2) + 0.024;
    const roofSpan = Math.max(0.42, (rz2 - rz1) * 0.62);
    const roofW = p.cabinHalfW * 0.92;
    if (!p.isMidEngine && spec.id !== 'porsche_gt3rs') {
      queueStatic(createRoundedBoxGeo(roofW, 0.012, roofSpan, 0.016, 2), darkTrimMat, 0, roofY, roofZ);
      queueStatic(createRoundedBoxGeo(roofW * 0.92, 0.014, roofSpan * 0.90, 0.014, 2), glassMat, 0, roofY + 0.004, roofZ);
    }
    // Crisp matte-black / carbon roof vortex generator fins along rear roofline
    for (const fx of [-0.32, -0.16, 0.16, 0.32]) {
      queueStatic(
        createRoundedBoxGeo(0.012, 0.024, 0.072, 0.004, 2),
        carbonMat,
        p.cabinHalfW * fx,
        ry2 + 0.012,
        rz2 - 0.06,
        0.12,
        0,
        0
      );
    }
  }

  // Ceramic dark windshield sun-strip frit band along upper windshield header
  {
    const fLift = p.isBedouin ? 1.02 : p.isMidEngine || p.isPorsche ? 1.0 : 1.035;
    const wz0 = spec.cabinProfile[0][0] * LONG_STRETCH;
    const wy0 = Math.min(spec.cabinProfile[0][1], p.hoodEndY) - 0.02;
    const wz1 = spec.cabinProfile[1][0] * LONG_STRETCH;
    const wy1 = spec.cabinProfile[1][1] * fLift;
    const wsAngle = Math.atan2(wy1 - wy0, wz1 - wz0);
    queueStatic(
      createRoundedBoxGeo(p.cabinHalfW * 1.18, 0.008, 0.095, 0.003, 1),
      darkTrimMat,
      0,
      THREE.MathUtils.lerp(wy0, wy1, 0.86),
      THREE.MathUtils.lerp(wz0, wz1, 0.86) + 0.006,
      wsAngle,
      0,
      0
    );
  }

  const scuderiaYellowMat = sm.scuderiaYellowMat;

  // 3. Recessed Inner Wheel-Well Cavities + Wheel-Arch Trim Lips + Side Skirts
  for (const s of [-1, 1]) {
    for (const zPos of [p.wf, p.wr]) {
      const flankW = getBodyWidthAtZ(zPos, p);
      queueStatic(
        new THREE.CylinderGeometry(p.archR - 0.014, p.archR - 0.014, 0.48, 24, 1, false, 0, Math.PI),
        wheelWellMat,
        s * (flankW - 0.24),
        p.wheelR,
        zPos,
        Math.PI / 2,
        0,
        Math.PI / 2
      );

      // Subtle dark inner arch flange ring framing the wheel cutout crisply
      queueStatic(
        new THREE.TorusGeometry(p.archR - 0.008, 0.014, isHeroCar ? 10 : 6, isHeroCar ? 32 : 18, Math.PI * 1.02),
        darkTrimMat,
        s * (flankW + 0.025),
        p.wheelR,
        zPos,
        0,
        Math.PI / 2,
        0
      );
    }

    // Window-sill dark rubber weatherstrip beltline + upper DLO trim molding framing side glass
    const beltZ0 = spec.cabinProfile[0][0] * LONG_STRETCH + 0.12;
    const beltZ1 = spec.cabinProfile[3][0] * LONG_STRETCH - 0.16;
    const roofPeakL = p.isBedouin ? 1.02 : p.isMidEngine || p.isPorsche ? 1.0 : 1.035;
    const rZ1 = spec.cabinProfile[1][0] * LONG_STRETCH;
    const rY1 = spec.cabinProfile[1][1] * roofPeakL - 0.025;
    const rZ2 = spec.cabinProfile[2][0] * LONG_STRETCH;
    const rY2 = spec.cabinProfile[2][1] * roofPeakL - 0.025;
    const beltCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * Math.min(p.cabinHalfW * 0.94, getBodyWidthAtZ(beltZ0, p) * 0.84), p.hoodEndY - 0.01, beltZ0),
      new THREE.Vector3(s * Math.min(p.cabinHalfW * 0.98, getBodyWidthAtZ((beltZ0 + beltZ1) * 0.5, p) * 0.83), p.beltY - 0.01, (beltZ0 + beltZ1) * 0.5),
      new THREE.Vector3(s * Math.min(p.cabinHalfW * 0.88, getBodyWidthAtZ(beltZ1, p) * 0.82), p.rearDeckY - 0.01, beltZ1),
    ]);
    addMesh(new THREE.TubeGeometry(beltCurve, 12, 0.012, 6, false), darkTrimMat, 0, 0, 0, 0, 0, 0, false);

    const dloUpperCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * Math.min(p.cabinHalfW * 0.93, getBodyWidthAtZ(beltZ0, p) * 0.83), p.hoodEndY + 0.01, beltZ0 + 0.04),
      new THREE.Vector3(s * Math.min(p.cabinHalfW * 0.78, getBodyWidthAtZ(rZ1, p) * 0.74), rY1, rZ1),
      new THREE.Vector3(s * Math.min(p.cabinHalfW * 0.76, getBodyWidthAtZ(rZ2, p) * 0.72), rY2, rZ2),
      new THREE.Vector3(s * Math.min(p.cabinHalfW * 0.87, getBodyWidthAtZ(beltZ1, p) * 0.81), p.rearDeckY + 0.01, beltZ1 - 0.04),
    ]);
    const dloMat = spec.id === 'bmw_m4' || spec.id === 'mercedes_amg_gt' || spec.id === 'audi_r8' ? chromeMat : darkTrimMat;
    addMesh(new THREE.TubeGeometry(dloUpperCurve, 16, 0.010, 6, false), dloMat, 0, 0, 0, 0, 0, 0, false);

    if (!p.isBedouin) {
      // Sleek sculpted aerodynamic side skirt blade cleanly between front & rear arches
      const skStart = p.wf + p.archR + 0.04;
      const skEnd = p.wr - p.archR - 0.04;
      const skLen = Math.max(1.2, skEnd - skStart);
      const skZ = (skStart + skEnd) * 0.5;
      const skX = getBodyWidthAtZ(skZ, p) * (p.is458 ? 0.94 : 0.99);
      const skirtGeo = createAirfoilWingBlade(skLen, p.is458 ? 0.08 : 0.13);
      skirtGeo.rotateY(Math.PI / 2);
      addMesh(skirtGeo, p.is458 ? paintMat : carbonMat, s * skX, 0.20, skZ, 0, 0, 0, true);
      // Brushed metallic sill tread accent trim above side skirt blade
      queueStatic(
        createRoundedBoxGeo(0.014, 0.016, skLen * 0.88, 0.005, 2),
        chromeMat,
        s * (skX + 0.012),
        0.228,
        skZ
      );
      if (!p.is458) {
        // Rear rocker vertical carbon aero winglet flick ahead of rear wheel arch
        queueStatic(
          createRoundedBoxGeo(0.022, 0.13, 0.22, 0.012, 2),
          carbonMat,
          s * (skX + 0.048),
          0.25,
          skEnd - 0.12,
          0,
          s * 0.08,
          -s * 0.12
        );
      }
    }

    // Sculpted Aerodynamic Side Mirror Assembly (cap + stalk + recessed reflective glass + LED blinker)
    const mirrorZ = spec.cabinProfile[0][0] * LONG_STRETCH + 0.24;
    const mirrorX = s * (getBodyWidthAtZ(mirrorZ, p) * 0.92);
    const stalkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(mirrorX - s * 0.03, p.beltY - 0.01, mirrorZ),
      new THREE.Vector3(mirrorX + s * 0.055, p.beltY + 0.035, mirrorZ + 0.02),
      new THREE.Vector3(mirrorX + s * 0.13, p.beltY + 0.065, mirrorZ + 0.04),
    ]);
    addMesh(
      new THREE.TubeGeometry(stalkCurve, 8, 0.014, 8, false),
      darkTrimMat,
      0,
      0,
      0,
      0,
      0,
      0,
      false
    );

    const mirrorCenterX = mirrorX + s * 0.155;
    const mirrorCenterY = p.beltY + 0.072;
    const mirrorCenterZ = mirrorZ + 0.045;
    queueStatic(
      createAeroMirrorCapGeo(s),
      p.is458 ? paintMat : spec.wingStyle === 'gt3_wing' ? carbonMat : paintMat,
      mirrorCenterX,
      mirrorCenterY,
      mirrorCenterZ,
      0,
      -s * 0.16,
      0,
      true
    );
    queueStatic(
      createRoundedStadiumPlaneGeo(0.148, 0.054, 0.018, 6),
      mirrorGlassMat,
      mirrorCenterX,
      mirrorCenterY,
      mirrorCenterZ + 0.068,
      0,
      -s * 0.16,
      0
    );
    queueStatic(
      createRoundedBoxGeo(0.084, 0.009, 0.016, 0.004, 2),
      amberMarkerMat,
      mirrorCenterX + s * 0.036,
      mirrorCenterY,
      mirrorCenterZ - 0.042,
      0,
      -s * 0.16,
      0
    );

    // Flush Sculpted Beveled Door Handle + Chrome Keyhole Trim + Recessed Finger Pocket + Precision Panel Shutlines
    const handleZ = (p.wf + p.wr) * 0.56;
    const handleX = s * (getBodyWidthAtZ(handleZ, p) * 0.975);
    queueStatic(
      createRoundedBoxGeo(0.022, 0.036, 0.165, 0.012, 2),
      wheelWellMat,
      handleX - s * 0.006,
      p.beltY - 0.09,
      handleZ
    );
    queueStatic(
      createRoundedBoxGeo(0.028, 0.024, 0.172, 0.010, 3),
      p.is458 ? paintMat : darkTrimMat,
      handleX + s * 0.008,
      p.beltY - 0.09,
      handleZ
    );
    queueStatic(
      createRoundedBoxGeo(0.030, 0.010, 0.042, 0.003, 1),
      chromeMat,
      handleX + s * 0.010,
      p.beltY - 0.09,
      handleZ + 0.058
    );

    // Vertical Door Cutlines & Lower Rocker Seam
    const seamFrontZ = p.wf + p.archR + 0.12;
    const seamRearZ = p.wr - p.archR - 0.14;
    for (const seamZ of [seamFrontZ, seamRearZ]) {
      const seamX = s * (getBodyWidthAtZ(seamZ, p) * 0.996);
      const seamCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(seamX * 0.975, 0.23, seamZ),
        new THREE.Vector3(seamX * 1.008, (0.23 + p.beltY) * 0.52, seamZ),
        new THREE.Vector3(seamX * 0.955, p.beltY - 0.025, seamZ),
      ]);
      addMesh(new THREE.TubeGeometry(seamCurve, 8, 0.0042, 5, false), wheelWellMat, 0, 0, 0, 0, 0, 0, false);
    }
    const rockerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * getBodyWidthAtZ(seamFrontZ, p) * 0.972, 0.24, seamFrontZ),
      new THREE.Vector3(s * getBodyWidthAtZ((seamFrontZ + seamRearZ) * 0.5, p) * 0.976, 0.235, (seamFrontZ + seamRearZ) * 0.5),
      new THREE.Vector3(s * getBodyWidthAtZ(seamRearZ, p) * 0.972, 0.24, seamRearZ),
    ]);
    addMesh(new THREE.TubeGeometry(rockerCurve, 10, 0.0042, 5, false), wheelWellMat, 0, 0, 0, 0, 0, 0, false);

    // Hood / Frunk Lateral Shutline Seams
    const hoodSeamCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * getBodyWidthAtZ(p.zFront + 0.16, p) * 0.52, p.noseTopY + 0.012, p.zFront + 0.16),
      new THREE.Vector3(s * getBodyWidthAtZ(p.wf, p) * 0.62, p.hoodEndY - 0.12, p.wf),
      new THREE.Vector3(s * getBodyWidthAtZ(p.hoodEndZ, p) * 0.66, p.hoodEndY - 0.01, p.hoodEndZ - 0.02),
    ]);
    addMesh(new THREE.TubeGeometry(hoodSeamCurve, 10, 0.0038, 5, false), wheelWellMat, 0, 0, 0, 0, 0, 0, false);

    // Front & Rear Bumper Fascia Parting Seams
    const frontPartZ = p.wf - p.archR - 0.06;
    const frontPartX = s * (getBodyWidthAtZ(frontPartZ, p) * 0.985);
    const frontPartCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(frontPartX * 0.97, p.noseBotY + 0.04, frontPartZ),
      new THREE.Vector3(frontPartX * 0.99, p.noseTopY + 0.02, frontPartZ + 0.04),
    ]);
    addMesh(new THREE.TubeGeometry(frontPartCurve, 6, 0.0038, 5, false), wheelWellMat, 0, 0, 0, 0, 0, 0, false);

    if (p.is458) {
      // Signature 458 Black Triangle Intake Scoop tucked behind side window
      const intakeShape = new THREE.Shape();
      intakeShape.moveTo(0, 0);
      intakeShape.lineTo(0.42, 0.06);
      intakeShape.lineTo(0.32, 0.24);
      intakeShape.closePath();
      const intakeGeo = new THREE.ExtrudeGeometry(intakeShape, { depth: 0.03, bevelEnabled: false });
      intakeGeo.rotateY(s > 0 ? -Math.PI / 2 : Math.PI / 2);
      const qZ = spec.cabinProfile[2][0] * LONG_STRETCH - 0.08;
      const qX = s * Math.min(p.cabinHalfW * 0.88, getBodyWidthAtZ(qZ, p) * 0.80);
      addMesh(intakeGeo, wheelWellMat, qX, p.beltY + 0.02, qZ, 0, s * 0.12, 0, false);

      // Yellow Scuderia Ferrari Fender Shield behind front wheel arch with dark border
      const shZ = p.wf + p.archR + 0.16;
      const shX = s * (getBodyWidthAtZ(shZ, p) * 0.99);
      queueStatic(
        new THREE.CircleGeometry(0.058, 3),
        darkTrimMat,
        shX - s * 0.002,
        p.beltY - 0.14,
        shZ,
        0,
        s > 0 ? Math.PI / 2 : -Math.PI / 2,
        Math.PI / 2
      );
      queueStatic(
        new THREE.CircleGeometry(0.048, 3),
        scuderiaYellowMat,
        shX,
        p.beltY - 0.14,
        shZ,
        0,
        s > 0 ? Math.PI / 2 : -Math.PI / 2,
        Math.PI / 2
      );
    } else {
      // Recessed Side Fender / Mid-Engine Intake Pocket + Honeycomb Mesh + Sharp Carbon Extractor Blades
      const ventZ = p.isMidEngine ? p.wr - p.archR - 0.36 : p.wf + p.archR + 0.25;
      const ventX = s * (getBodyWidthAtZ(ventZ, p) * 0.978);
      queueStatic(
        createRoundedBoxGeo(0.024, 0.22, 0.15, 0.012, 2),
        wheelWellMat,
        ventX - s * 0.006,
        0.56,
        ventZ,
        0,
        s * 0.06,
        0
      );
      queueStatic(
        new THREE.PlaneGeometry(0.13, 0.19),
        grilleMat,
        ventX + s * 0.008,
        0.56,
        ventZ,
        0,
        s > 0 ? Math.PI / 2 : -Math.PI / 2,
        0
      );
      for (let vi = 0; vi < 3; vi++) {
        queueStatic(
          createRoundedBoxGeo(0.022, 0.014, 0.16, 0.004, 2),
          carbonMat,
          ventX + s * 0.012,
          0.495 + vi * 0.065,
          ventZ,
          -0.24,
          s * 0.08,
          0
        );
      }

      // Signature Audi R8 exposed carbon-fiber sideblades tucked behind side doors
      if (spec.sideBlades) {
        const sbZ = p.wr - p.archR - 0.26;
        const sbX = s * (getBodyWidthAtZ(sbZ, p) * 0.988);
        queueStatic(
          createRoundedBoxGeo(0.024, 0.54, 0.30, 0.012, 2),
          carbonMat,
          sbX,
          0.74,
          sbZ,
          0.16,
          0,
          -s * 0.06
        );
      }

      // Porsche GT3 RS top front-fender wheel-arch louver vents
      if (spec.id === 'porsche_gt3rs') {
        for (let lv = 0; lv < 4; lv++) {
          queueStatic(
            createRoundedBoxGeo(0.14, 0.012, 0.032, 0.003, 1),
            darkTrimMat,
            s * (getBodyWidthAtZ(p.wf, p) * 0.80),
            p.noseTopY + 0.24 - lv * 0.012,
            p.wf - 0.08 + lv * 0.055,
            0.22,
            0,
            s * 0.12
          );
        }
      }

      // Rear Quarter Bumper Vertical Air-Curtain Extractor Slats (behind rear tires)
      if (!p.isBedouin) {
        const rvZ = p.zRear - 0.14;
        const rvX = s * (getBodyWidthAtZ(rvZ, p) * 0.97);
        queueStatic(createRoundedBoxGeo(0.022, 0.16, 0.085, 0.008, 2), wheelWellMat, rvX, 0.48, rvZ, 0, -s * 0.14, 0);
        for (let ri = -1; ri <= 1; ri++) {
          queueStatic(createRoundedBoxGeo(0.026, 0.012, 0.072, 0.003, 1), carbonMat, rvX + s * 0.004, 0.48 + ri * 0.042, rvZ, 0, -s * 0.14, 0);
        }
      }

      // Front Bumper Carbon Dive-Plane Aero Canards (stock track models OR aeroKit upgrades)
      if (
        hasTrackAero ||
        spec.wingStyle === 'gt_swan' ||
        spec.wingStyle === 'gt3_wing' ||
        spec.wingStyle === 'active_wedge'
      ) {
        const cZ = p.zFront + 0.26;
        const cX = s * (getBodyWidthAtZ(cZ, p) * 0.95);
        const canardGeo = createAirfoilWingBlade(hasWideGtAero ? 0.24 : 0.18, hasWideGtAero ? 0.10 : 0.08);
        addMesh(canardGeo, carbonMat, cX, p.noseBotY + 0.14, cZ, 0, s * 0.25, -s * 0.22, false);
        if (hasWideGtAero) {
          addMesh(createAirfoilWingBlade(0.18, 0.08), carbonMat, cX, p.noseBotY + 0.24, cZ + 0.08, 0, s * 0.22, -s * 0.18, false);
        }
      }

      // Wide GT Carbon Widebody Fender Arch Flares over all 4 wheels
      if (hasWideGtAero) {
        for (const zPos of [p.wf, p.wr]) {
          const archW = getBodyWidthAtZ(zPos, p);
          queueStatic(
            new THREE.TorusGeometry(p.archR + 0.015, 0.045, 8, 22, Math.PI * 1.06),
            carbonMat,
            s * (archW + 0.036),
            p.wheelR + 0.01,
            zPos,
            0,
            Math.PI / 2,
            0,
            true
          );
        }
      }
    }

    // Amber Front Fender Side-Marker Reflector Strip with dark bezel
    const smZ = p.wf - p.archR * 0.85;
    const smX = s * (getBodyWidthAtZ(smZ, p) * 0.99);
    queueStatic(new THREE.BoxGeometry(0.012, 0.028, 0.128), darkTrimMat, smX - s * 0.004, p.noseBotY + 0.16, smZ);
    queueStatic(new THREE.CylinderGeometry(0.011, 0.011, 0.115, 8), amberMarkerMat, smX, p.noseBotY + 0.16, smZ, Math.PI / 2, 0, 0);
  }

  // Brushed Aluminum Fuel Filler Cap + Flush Inner Disc on Right Rear Quarter Fender
  const fuelZ = p.wr + 0.2;
  const fuelX = getBodyWidthAtZ(fuelZ, p) * 0.88;
  queueStatic(new THREE.TorusGeometry(0.054, 0.009, 8, 20), darkTrimMat, fuelX - 0.003, p.rearDeckY - 0.06, fuelZ, -0.35, Math.PI / 2 - 0.22, 0);
  queueStatic(new THREE.CylinderGeometry(0.046, 0.046, 0.008, 18), chromeMat, fuelX, p.rearDeckY - 0.06, fuelZ, -0.35, Math.PI / 2 - 0.22, 0);

  // Recessed Wiper Cowl Plenum + Articulated Windshield Wipers + Shark-Fin Antenna + 3rd Brake Light
  const wz0 = spec.cabinProfile[0][0] * LONG_STRETCH;
  const wy0 = spec.cabinProfile[0][1];
  const roofLift = p.isBedouin ? 1.02 : p.isMidEngine || p.isPorsche ? 1.0 : 1.035;
  const wz2 = spec.cabinProfile[2][0] * LONG_STRETCH;
  const wy2 = spec.cabinProfile[2][1] * roofLift;

  const cowlStrip = createCurvedBumperPatchGeo(p.cabinHalfW * 1.65, 0.065, 0.08, 12);
  cowlStrip.rotateX(-Math.PI / 2 + 0.12);
  addMesh(cowlStrip, darkTrimMat, 0, wy0 - 0.008, wz0 - 0.015, 0, 0, 0, false);

  for (const wxOff of [-p.cabinHalfW * 0.42, p.cabinHalfW * 0.22]) {
    queueStatic(new THREE.CylinderGeometry(0.014, 0.016, 0.022, 10), darkTrimMat, wxOff - 0.18, wy0 + 0.01, wz0 + 0.03);
    const wiperCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(wxOff - 0.18, wy0 + 0.016, wz0 + 0.04),
      new THREE.Vector3(wxOff, wy0 + 0.034, wz0 + 0.085),
      new THREE.Vector3(wxOff + 0.23, wy0 + 0.018, wz0 + 0.065),
    ]);
    addMesh(new THREE.TubeGeometry(wiperCurve, 8, 0.008, 6, false), darkTrimMat, 0, 0, 0, 0, 0, 0, false);
    queueStatic(new THREE.BoxGeometry(0.32, 0.007, 0.012), wheelWellMat, wxOff + 0.06, wy0 + 0.026, wz0 + 0.075, 0, 0, -0.06);
  }
  if (!p.isMidEngine) {
    queueStatic(
      new THREE.ConeGeometry(0.028, 0.14, 4),
      darkTrimMat,
      0,
      Math.max(spec.cabinProfile[1][1] * roofLift, wy2) + 0.03,
      wz2 - 0.18,
      0,
      0,
      0,
      false,
      0.45,
      0.55,
      1.7
    );
  }
  queueStatic(new THREE.BoxGeometry(0.38, 0.024, 0.026), darkTrimMat, 0, wy2 - 0.025, wz2 + 0.085);
  queueStatic(new THREE.CylinderGeometry(0.01, 0.01, 0.35, 8), tailMat, 0, wy2 - 0.025, wz2 + 0.094, 0, 0, Math.PI / 2);

  // Sculpted Carbon Hood Vent Louvers + Recessed Heat Extractors for non-458 supercars/coupes
  if (!spec.hoodScoop && !p.is458) {
    for (const s of [-1, 1]) {
      queueStatic(
        new THREE.BoxGeometry(0.24, 0.012, 0.34),
        wheelWellMat,
        s * p.halfW * 0.32,
        p.hoodEndY - 0.092,
        (p.zFront + p.hoodEndZ) * 0.5 + 0.07,
        0.18,
        s * 0.18,
        0
      );
      for (let li = 0; li < 2; li++) {
        const lz = (p.zFront + p.hoodEndZ) * 0.5 + li * 0.16;
        addMesh(
          new THREE.CylinderGeometry(0.008, 0.008, 0.22, 6),
          carbonMat,
          s * p.halfW * 0.32,
          p.hoodEndY - 0.088 + li * 0.028,
          lz,
          0,
          s * 0.18,
          Math.PI / 2,
          false
        );
      }
    }
  }

  // Clean roof shark-fin antenna (removed duplicate overlapping boxy wipers!)
  {
    const roofLiftFin = p.isBedouin ? 1.02 : p.isMidEngine || p.isPorsche ? 1.0 : 1.035;
    const finZ = spec.cabinProfile[2][0] * LONG_STRETCH - 0.08;
    const finY = spec.cabinProfile[2][1] * roofLiftFin + 0.056;
    const finShape = new THREE.Shape();
    finShape.moveTo(-0.085, -0.02);
    finShape.quadraticCurveTo(0.02, 0.048, 0.09, 0.068);
    finShape.lineTo(0.09, -0.02);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.026,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 3,
      curveSegments: 10,
    });
    finGeo.translate(0, 0, -0.013);
    finGeo.rotateY(Math.PI / 2);
    queueStatic(finGeo, darkTrimMat, 0, finY, finZ, 0, 0, 0, isHeroCar);
  }

  // 4. Deeply Recessed 3D Front Fascia, Finned Intercooler, Brand Grilles & Sculpted Emblems
  const frontW = getBodyWidthAtZ(p.zFront + 0.12, p);
  const grilleY = p.noseBotY + (p.noseTopY - p.noseBotY) * 0.36;

  // Twin windshield washer nozzles on hood cowl + multi-fin metallic intercooler radiator behind grille
  for (const s of [-1, 1]) {
    queueStatic(createRoundedBoxGeo(0.028, 0.012, 0.024, 0.003, 1), darkTrimMat, s * 0.28, wy0 + 0.005, wz0 - 0.08);
  }
  const radiatorCore = createCurvedBumperPatchGeo(frontW * 1.34, 0.15, 0.11, 12);
  addMesh(radiatorCore, intercoolerMat, 0, p.is458 ? p.noseBotY + 0.11 : grilleY, p.zFront + 0.016, 0, 0, 0, false);
  for (const barY of [-0.048, -0.024, 0.0, 0.024, 0.048]) {
    queueStatic(
      new THREE.BoxGeometry(frontW * 1.24, 0.006, 0.026),
      chromeMat,
      0,
      (p.is458 ? p.noseBotY + 0.11 : grilleY) + barY,
      p.zFront - 0.005
    );
  }
  // Vertical aluminum intercooler end-tanks
  for (const s of [-1, 1]) {
    queueStatic(
      createRoundedBoxGeo(0.045, 0.15, 0.04, 0.008, 2),
      chromeMat,
      s * frontW * 0.62,
      p.is458 ? p.noseBotY + 0.11 : grilleY,
      p.zFront + 0.01
    );
  }

  // Front Bumper Tow-Hook Cover Cap (passenger side)
  queueStatic(new THREE.RingGeometry(0.02, 0.026, 16), wheelWellMat, frontW * 0.44, p.noseBotY + 0.19, p.zFront - 0.01, 0, Math.PI - 0.18, 0);

  if (p.is458) {
    // Wide smiling Ferrari 458 single-piece black lower mouth grille + sleek carbon chin lip
    const mouthPatch = createCurvedBumperPatchGeo(frontW * 1.56, 0.19, 0.15, 16);
    addMesh(mouthPatch, grilleMat, 0, p.noseBotY + 0.11, p.zFront - 0.036, 0, 0, 0, false);

    const chinShape = new THREE.Shape();
    chinShape.moveTo(-frontW * 0.88, -0.02);
    chinShape.quadraticCurveTo(0, -0.14, frontW * 0.88, -0.02);
    chinShape.lineTo(frontW * 0.94, 0.22);
    chinShape.lineTo(-frontW * 0.94, 0.22);
    chinShape.closePath();
    const chinGeo = new THREE.ExtrudeGeometry(chinShape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 2 });
    chinGeo.rotateX(Math.PI / 2);
    addMesh(chinGeo, carbonMat, 0, p.noseBotY - 0.005, p.zFront + 0.11, 0, 0, 0, true);

    // Central vertical dark bumper nose divider + twin signature 458 curved aero winglets
    addMesh(new THREE.BoxGeometry(0.075, 0.17, 0.08), darkTrimMat, 0, p.noseBotY + 0.11, p.zFront - 0.02, 0, 0, 0, false);
    for (const s of [-1, 1]) {
      const winglet = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * frontW * 0.72, p.noseBotY + 0.14, p.zFront + 0.06),
        new THREE.Vector3(s * frontW * 0.44, p.noseBotY + 0.09, p.zFront - 0.01),
        new THREE.Vector3(s * frontW * 0.22, p.noseBotY + 0.075, p.zFront - 0.03),
      ]);
      addMesh(new THREE.TubeGeometry(winglet, 10, 0.014, 6, false), darkTrimMat, 0, 0, 0, 0, 0, 0, false);
    }

    // Chrome Prancing Horse Grille Crest + Framed Nose Crest
    queueStatic(new THREE.CylinderGeometry(0.032, 0.032, 0.014, 14), chromeMat, 0, p.noseBotY + 0.12, p.zFront - 0.055, Math.PI / 2, 0, 0);
    queueStatic(new THREE.CylinderGeometry(0.026, 0.026, 0.008, 16), darkTrimMat, 0, p.noseTopY + 0.008, p.zFront + 0.04, Math.PI / 2 - 0.25, 0, 0);
    queueStatic(new THREE.CylinderGeometry(0.02, 0.02, 0.01, 14), scuderiaYellowMat, 0, p.noseTopY + 0.01, p.zFront + 0.038, Math.PI / 2 - 0.25, 0, 0);
  } else {
    if (!p.isBedouin) {
      const splShape = new THREE.Shape();
      splShape.moveTo(-frontW * 0.9, -0.05);
      splShape.quadraticCurveTo(0, -0.18, frontW * 0.9, -0.05);
      splShape.lineTo(frontW * 0.98, 0.24);
      splShape.lineTo(-frontW * 0.98, 0.24);
      splShape.closePath();
      const splGeo = new THREE.ExtrudeGeometry(splShape, {
        depth: 0.028,
        bevelEnabled: true,
        bevelThickness: 0.009,
        bevelSize: 0.012,
        bevelSegments: 2,
      });
      splGeo.rotateX(Math.PI / 2);
      addMesh(splGeo, carbonMat, 0, p.noseBotY, p.zFront + 0.12, 0, 0, 0, true);

      // Carbon Front Splitter Endplate Vertical Aero Fins + Bumper Aero Flicks (rounded beveled!)
      for (const s of [-1, 1]) {
        queueStatic(
          createRoundedBoxGeo(0.022, 0.11, 0.24, 0.014, 3),
          carbonMat,
          s * frontW * 0.96,
          p.noseBotY + 0.042,
          p.zFront + 0.08,
          0,
          s * 0.06,
          -s * 0.08
        );
        queueStatic(
          createRoundedBoxGeo(0.016, 0.075, 0.16, 0.01, 2),
          carbonMat,
          s * frontW * 0.92,
          p.noseBotY + 0.18,
          p.zFront + 0.18,
          0.16,
          s * 0.18,
          0
        );
      }
    }

    // Anodized Billet Splitter Support Tie-Rods + Extended GT Track Splitter Blade
    if (hasTrackAero) {
      queueStatic(
        new THREE.BoxGeometry(frontW * (hasWideGtAero ? 2.08 : 1.98), 0.022, hasWideGtAero ? 0.24 : 0.16),
        carbonMat,
        0,
        p.noseBotY - 0.018,
        p.zFront - (hasWideGtAero ? 0.09 : 0.05),
        0,
        0,
        0,
        true
      );
    }
    if (
      hasTrackAero ||
      spec.wingStyle === 'gt_swan' ||
      spec.wingStyle === 'gt3_wing' ||
      spec.wingStyle === 'active_wedge'
    ) {
      for (const s of [-1, 1]) {
        queueStatic(
          new THREE.CylinderGeometry(0.0085, 0.0085, 0.16, 8),
          chromeMat,
          s * frontW * 0.34,
          p.noseBotY + 0.065,
          p.zFront - 0.045,
          0.32,
          0,
          s * 0.14
        );
      }
    }

    // Dark recessed housing cavity behind front radiator grille
    const grilleHousing = createCurvedBumperPatchGeo(frontW * 1.54, 0.195, 0.15, 14);
    addMesh(grilleHousing, wheelWellMat, 0, grilleY, p.zFront - 0.018, 0, 0, 0, false);

    const grillePatch = createCurvedBumperPatchGeo(frontW * 1.48, 0.17, 0.14, 14);
    addMesh(grillePatch, grilleMat, 0, grilleY, p.zFront - 0.032, 0, 0, 0, false);

    for (const s of [-1, 1]) {
      const ductBezel = createCurvedBumperPatchGeo(frontW * 0.40, 0.165, 0.065, 8);
      addMesh(ductBezel, darkTrimMat, s * frontW * 0.56, grilleY + 0.01, p.zFront + 0.032, 0, -s * 0.22, 0, false);
      const ductPatch = createCurvedBumperPatchGeo(frontW * 0.36, 0.14, 0.06, 8);
      addMesh(ductPatch, grilleMat, s * frontW * 0.56, grilleY + 0.01, p.zFront + 0.025, 0, -s * 0.22, 0, false);
    }

    // Framed Brand Nose Crest + Front License Plate Holder
    queueStatic(new THREE.CylinderGeometry(0.028, 0.028, 0.009, 16), darkTrimMat, 0, p.noseTopY + 0.005, p.zFront + 0.03, Math.PI / 2 - 0.22, 0, 0);
    queueStatic(new THREE.CylinderGeometry(0.022, 0.022, 0.011, 16), chromeMat, 0, p.noseTopY + 0.007, p.zFront + 0.028, Math.PI / 2 - 0.22, 0, 0);
  }

  // Front Bumper License Plate + Frame (offset on panamericana/wide-mouth grills, centered on others)
  {
    const frontPlateY = p.is458 ? p.noseBotY + 0.13 : grilleY + 0.02;
    const frontPlateZ = p.zFront - 0.048;
    queueStatic(createRoundedBoxGeo(0.425, 0.108, 0.018, 0.01, 2), darkTrimMat, 0, frontPlateY, frontPlateZ + 0.006);
    const fPlateMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.39, 0.088)), activePlateMat);
    fPlateMesh.position.set(0, frontPlateY, frontPlateZ - 0.004);
    fPlateMesh.rotation.y = Math.PI;
    bodyTiltGroup.add(fPlateMesh);
  }

  // Sculpted Brand-Specific Grilles, 3D Emblems & Aero Intake Vanes
  if (spec.panamericanaGrille || spec.id === 'mercedes_g63') {
    const gSpan = frontW * 0.56;
    const barCount = 6;
    queueStatic(createRoundedBoxGeo(gSpan * 2.15, 0.22, 0.035, 0.018, 2), darkTrimMat, 0, grilleY + 0.055, p.zFront - 0.01);
    for (let i = -barCount; i <= barCount; i++) {
      const gx = (i / barCount) * gSpan;
      const gz = p.zFront - 0.024 + 0.10 * Math.pow(Math.abs(gx / Math.max(0.5, frontW * 0.8)), 2.0);
      addMesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.18, 8), chromeMat, gx, grilleY + 0.055, gz, 0, 0, 0, false);
    }
    // Iconic 3-Pointed Mercedes Star emblem centered on grille
    const starY = grilleY + 0.06;
    const starZ = p.zFront - 0.042;
    queueStatic(new THREE.TorusGeometry(0.068, 0.009, 8, 24), chromeMat, 0, starY, starZ);
    queueStatic(new THREE.CylinderGeometry(0.064, 0.064, 0.008, 20), wheelWellMat, 0, starY, starZ + 0.006, Math.PI / 2, 0, 0);
    for (const ang of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
      queueStatic(new THREE.BoxGeometry(0.012, 0.062, 0.012), chromeMat, Math.sin(ang) * 0.03, starY + Math.cos(ang) * 0.03, starZ - 0.004, 0, 0, -ang);
    }
  } else if (spec.kidneyGrille) {
    // BMW Twin M-Performance Kidney Grilles + Horizontal M Slats + M Tri-Color Stripe + BMW Roundel
    for (const s of [-1, 1]) {
      const kx = s * frontW * 0.23;
      const ky = grilleY + 0.085;
      const kz = p.zFront - 0.028;
      queueStatic(createRoundedBoxGeo(frontW * 0.38, 0.24, 0.032, 0.028, 3), chromeMat, kx, ky, kz, 0, s * 0.14, 0);
      queueStatic(createRoundedBoxGeo(frontW * 0.34, 0.20, 0.036, 0.022, 2), wheelWellMat, kx, ky, kz + 0.004, 0, s * 0.14, 0);
      for (let si = -2; si <= 2; si++) {
        queueStatic(createRoundedBoxGeo(frontW * 0.30, 0.011, 0.022, 0.003, 1), darkTrimMat, kx, ky + si * 0.034, kz - 0.012, 0, s * 0.14, 0);
      }
      // Signature M-Sport blue & red kidney slat accents on left kidney
      if (s < 0) {
        queueStatic(new THREE.BoxGeometry(0.016, 0.085, 0.016), sm.policeBlueMat, kx + 0.06, ky + 0.02, kz - 0.024);
        queueStatic(new THREE.BoxGeometry(0.016, 0.085, 0.016), tailMat, kx + 0.085, ky + 0.02, kz - 0.024);
      }
    }
    // BMW Roundel Nose Badge
    queueStatic(new THREE.CylinderGeometry(0.034, 0.034, 0.01, 18), chromeMat, 0, p.noseTopY + 0.012, p.zFront + 0.024, Math.PI / 2 - 0.24, 0, 0);
    queueStatic(new THREE.CylinderGeometry(0.024, 0.024, 0.012, 16), sm.policeBlueMat, 0, p.noseTopY + 0.013, p.zFront + 0.022, Math.PI / 2 - 0.24, 0, 0);
  } else if (spec.id === 'audi_r8') {
    // Audi Hexagonal Singleframe Grille + 4 Interlocking Chrome Audi Rings
    queueStatic(createRoundedBoxGeo(frontW * 0.96, 0.22, 0.026, 0.03, 2), darkTrimMat, 0, grilleY + 0.04, p.zFront - 0.028);
    for (let ri = -1.5; ri <= 1.5; ri += 1) {
      queueStatic(new THREE.TorusGeometry(0.024, 0.0055, 8, 18), chromeMat, ri * 0.036, p.noseTopY + 0.018, p.zFront + 0.022, -0.22, 0, 0);
      queueStatic(new THREE.TorusGeometry(0.022, 0.005, 8, 18), chromeMat, ri * 0.032, p.tailTopY - 0.038, p.zRear + 0.032);
    }
  } else if (spec.id === 'lambo_svj') {
    // Lamborghini Aventador SVJ Aggressive Y-Vane Nose Splitters & Hexagonal Intake Blades
    for (const s of [-1, 1]) {
      queueStatic(createRoundedBoxGeo(frontW * 0.44, 0.018, 0.14, 0.006, 2), darkTrimMat, s * frontW * 0.46, grilleY + 0.04, p.zFront - 0.025, 0, -s * 0.24, s * 0.22);
      queueStatic(createRoundedBoxGeo(0.018, 0.15, 0.12, 0.006, 2), darkTrimMat, s * frontW * 0.34, grilleY + 0.01, p.zFront - 0.025, 0.18, 0, -s * 0.32);
    }
    queueStatic(new THREE.CylinderGeometry(0.03, 0.022, 0.01, 4), sm.policeGoldMat, 0, p.noseTopY + 0.012, p.zFront + 0.025, Math.PI / 2 - 0.22, 0, Math.PI / 4);
  } else if (spec.id === 'nissan_gtr') {
    // Nissan GT-R Chrome V-Motion Bezel + Crimson GT-R Grille Badge
    for (const s of [-1, 1]) {
      queueStatic(createRoundedBoxGeo(0.024, 0.20, 0.035, 0.006, 2), chromeMat, s * frontW * 0.30, grilleY + 0.05, p.zFront - 0.03, 0, s * 0.14, -s * 0.28);
    }
    queueStatic(createRoundedBoxGeo(0.072, 0.044, 0.016, 0.006, 2), tailMat, frontW * 0.18, grilleY + 0.07, p.zFront - 0.042);
  } else if (spec.id === 'porsche_gt3rs' || spec.id === 'porsche_cayenne_gt') {
    // Porsche Twin Hood NACA Brake-Cooling Ducts + Gold Shield Crest
    for (const s of [-1, 1]) {
      queueStatic(createRoundedBoxGeo(0.11, 0.014, 0.22, 0.012, 2), wheelWellMat, s * frontW * 0.26, p.noseTopY + 0.12, p.zFront + 0.44, 0.24, s * 0.08, 0);
    }
    queueStatic(new THREE.CylinderGeometry(0.028, 0.02, 0.01, 4), sm.policeGoldMat, 0, p.noseTopY + 0.015, p.zFront + 0.026, Math.PI / 2 - 0.24, 0, Math.PI / 4);
  }

  // Sculpted Muscle Shaker Hood Scoop with Intake Mesh + Visible V8/V10 Mid-Engine Bay
  if (spec.hoodScoop) {
    const scoopZ = (p.hoodEndZ + p.zFront) * 0.52;
    queueStatic(new THREE.CylinderGeometry(0.18, 0.28, 0.9, 16), darkTrimMat, 0, p.hoodEndY - 0.02, scoopZ, Math.PI / 2, 0, 0, false, 1.35, 1.0, 0.36);
    queueStatic(new THREE.PlaneGeometry(0.32, 0.075), grilleMat, 0, p.hoodEndY + 0.015, scoopZ - 0.445, 0, Math.PI, 0);

    for (const s of [-1, 1]) {
      queueStatic(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 12), chromeMat, s * frontW * 0.44, p.noseTopY + 0.065, p.zFront + 0.28);
    }
  }
  if (p.isMidEngine) {
    const bayZ = (p.rearDeckZ + p.zRear) * 0.48;
    const bayWell = createCurvedBumperPatchGeo(p.halfW * 0.88, 0.62, 0.03, 10);
    bayWell.rotateX(-Math.PI / 2);
    addMesh(bayWell, wheelWellMat, 0, p.rearDeckY - 0.025, bayZ, 0, 0, 0, false);

    // Twin V8/V10 Valve Cover Plenums + 8 Velocity Stack Intake Runners + Carbon X-Strut Brace
    const plenumMat = spec.id === 'ferrari_sf90' || p.is458 ? tailMat : chromeMat;
    for (const sx of [-p.halfW * 0.22, p.halfW * 0.22]) {
      addMesh(new THREE.BoxGeometry(0.13, 0.075, 0.52), plenumMat, sx, p.rearDeckY - 0.002, bayZ, 0, 0, 0, false);
      for (let ri = -1.5; ri <= 1.5; ri += 1) {
        addMesh(
          new THREE.CylinderGeometry(0.02, 0.024, 0.14, 10),
          chromeMat,
          sx * 0.56,
          p.rearDeckY + 0.01,
          bayZ + ri * 0.12,
          0,
          0,
          Math.sign(sx) * 0.55,
          false
        );
      }
    }
    for (const diag of [-1, 1]) {
      queueStatic(new THREE.CylinderGeometry(0.012, 0.012, 0.72, 8), carbonMat, 0, p.rearDeckY + 0.04, bayZ, Math.PI / 2, 0, diag * 0.62);
    }

    // Clear Tinted Glass Rear Engine Hatch + Flanking Heat-Extractor Louvers
    const bayGlass = createCurvedBumperPatchGeo(p.halfW * 0.86, 0.58, 0.03, 10);
    bayGlass.rotateX(-Math.PI / 2);
    addMesh(bayGlass, clearLensMat, 0, p.rearDeckY + 0.048, bayZ, 0, 0, 0, false);

    for (const s of [-1, 1]) {
      for (let li = 0; li < 4; li++) {
        queueStatic(
          new THREE.BoxGeometry(0.24, 0.012, 0.055),
          darkTrimMat,
          s * p.halfW * 0.58,
          p.rearDeckY + 0.02 - li * 0.012,
          bayZ - 0.18 + li * 0.12,
          -0.22,
          s * 0.08,
          0
        );
      }
    }
  }

  // 5. Recessed Deep-Bucket Multi-Projector Headlights with Brand-Signature LED DRL Optics
  const hlY = p.noseBotY + (p.noseTopY - p.noseBotY) * 0.68;
  if (spec.headlightStyle === 'ferrari_458') {
    for (const s of [-1, 1]) {
      const hlPath = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * frontW * 0.62, p.noseTopY - 0.03, p.zFront + 0.14),
        new THREE.Vector3(s * frontW * 0.72, p.noseTopY + 0.08, THREE.MathUtils.lerp(p.zFront, p.wf, 0.42)),
        new THREE.Vector3(s * frontW * 0.81, p.noseTopY + 0.19, THREE.MathUtils.lerp(p.zFront, p.wf, 0.78)),
        new THREE.Vector3(s * frontW * 0.84, p.noseTopY + 0.27, p.wf + 0.04),
      ]);
      addMesh(new THREE.TubeGeometry(hlPath, isHeroCar ? 22 : 14, 0.058, isHeroCar ? 12 : 8, false), wheelWellMat, 0, 0, 0, 0, 0, 0, false);
      addMesh(new THREE.TubeGeometry(hlPath, isHeroCar ? 22 : 14, 0.042, isHeroCar ? 10 : 7, false), chromeMat, 0, 0.002, -0.002, 0, 0, 0, false);
      addMesh(new THREE.TubeGeometry(hlPath, isHeroCar ? 22 : 14, 0.064, isHeroCar ? 12 : 8, false), clearLensMat, 0, 0.008, -0.008, 0, 0, 0, false);

      // Crisp bright white LED pearl strip sweeping up the outer boomerang edge + amber turn tip
      for (let li = 0; li < 10; li++) {
        const pt = hlPath.getPoint(0.14 + (li / 9) * 0.82);
        queueStatic(
          new THREE.SphereGeometry(0.016, 8, 8),
          li >= 8 ? amberMarkerMat : headLedMat,
          pt.x + s * 0.014,
          pt.y + 0.025,
          pt.z - 0.015
        );
      }

      // Main inner bi-xenon projector lens + chrome bezel + convex glass dome at base of headlight
      const pBase = hlPath.getPoint(0.22);
      queueStatic(new THREE.TorusGeometry(0.048, 0.01, 8, 18), chromeMat, pBase.x, pBase.y + 0.012, pBase.z - 0.02, 0, -s * 0.25, 0);
      queueStatic(
        new THREE.CylinderGeometry(0.038, 0.042, 0.05, 16),
        headLedMat,
        pBase.x,
        pBase.y + 0.012,
        pBase.z - 0.015,
        Math.PI / 2 - 0.16,
        0,
        s * 0.22
      );
      queueStatic(new THREE.SphereGeometry(0.042, 12, 10), clearLensMat, pBase.x, pBase.y + 0.014, pBase.z - 0.034);
    }
  } else {
    for (const s of [-1, 1]) {
      const xIn = s * frontW * 0.44;
      const xMid = s * frontW * 0.64;
      const xOut = s * frontW * 0.86;

      const zIn = p.zFront + getBumperWrapZ(p.zFront + 0.06, 0.44, p) - 0.01;
      const zMid = p.zFront + getBumperWrapZ(p.zFront + 0.06, 0.64, p) + 0.02;
      const zOut = p.zFront + getBumperWrapZ(p.zFront + 0.06, 0.86, p) + 0.085;

      // Deep sculpted black housing shroud + upper eyelid bezel + clear fairing cover
      const hlCenterX = (xIn + xOut) * 0.5;
      const hlCenterZ = (zIn + zOut) * 0.5;
      const hlYaw = -s * 0.22;
      const housingW = Math.abs(xOut - xIn) + 0.08;
      const housingH = p.isPorsche ? 0.16 : 0.12;
      queueStatic(createRoundedBoxGeo(housingW, housingH, 0.085, 0.025, 2), wheelWellMat, hlCenterX, hlY + 0.014, hlCenterZ + 0.02, 0, hlYaw, 0);
      queueStatic(createRoundedBoxGeo(housingW * 0.96, housingH * 0.92, 0.045, 0.022, 2), clearLensMat, hlCenterX, hlY + 0.014, hlCenterZ - 0.016, 0, hlYaw, 0);

      // Upper sculpted dark/carbon eyebrow trim + outer amber crystal turn bar
      const browCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(xIn, hlY + 0.048, zIn - 0.008),
        new THREE.Vector3(xMid, hlY + 0.062, zMid - 0.006),
        new THREE.Vector3(xOut, hlY + 0.094, zOut - 0.002),
      ]);
      addMesh(new THREE.TubeGeometry(browCurve, 10, 0.011, 6, false), darkTrimMat, 0, 0, 0, 0, 0, 0, false);
      queueStatic(new THREE.BoxGeometry(0.056, 0.014, 0.022), amberMarkerMat, xOut, hlY + 0.014, zOut - 0.008, 0, -s * 0.42, 0);

      if (spec.headlightStyle === 'y_led') {
        // Lamborghini Y-shaped LED DRL blade + recessed triple crystal cubes
        const yStem = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xIn, hlY + 0.006, zIn - 0.008),
          new THREE.Vector3(xMid, hlY + 0.016, zMid - 0.008),
        ]);
        addMesh(new THREE.TubeGeometry(yStem, 8, 0.012, 6, false), drlMat, 0, 0, 0, 0, 0, 0, false);
        for (const dy of [-0.032, 0.038]) {
          const yBranch = new THREE.CatmullRomCurve3([
            new THREE.Vector3(xMid, hlY + 0.016, zMid - 0.008),
            new THREE.Vector3(xOut, hlY + 0.02 + dy, zOut - 0.008),
          ]);
          addMesh(new THREE.TubeGeometry(yBranch, 8, 0.011, 6, false), drlMat, 0, 0, 0, 0, 0, 0, false);
        }
        for (const k of [0.28, 0.56, 0.80]) {
          queueStatic(createRoundedBoxGeo(0.038, 0.028, 0.032, 0.006, 2), headLedMat, THREE.MathUtils.lerp(xIn, xOut, k), hlY + 0.024, THREE.MathUtils.lerp(zIn, zOut, k) - 0.004, 0, hlYaw, 0);
        }
      } else if (spec.headlightStyle === 'bmw_angel') {
        // Twin BMW Hexagonal Angel-Eye LED Halos + Blue Laser Accent Strip
        for (const k of [0.32, 0.72]) {
          const px = THREE.MathUtils.lerp(xIn, xOut, k);
          const pz = THREE.MathUtils.lerp(zIn, zOut, k);
          queueStatic(new THREE.TorusGeometry(0.044, 0.0085, 8, 6), drlMat, px, hlY + 0.014, pz - 0.010, 0, hlYaw, Math.PI / 6);
          queueStatic(new THREE.CylinderGeometry(0.026, 0.028, 0.04, 14), headLedMat, px, hlY + 0.014, pz - 0.004, Math.PI / 2 - 0.14, 0, -hlYaw);
        }
        queueStatic(new THREE.BoxGeometry(0.11, 0.008, 0.014), sm.policeBlueMat, xMid, hlY + 0.052, zMid - 0.010, 0, hlYaw, 0);
      } else if (spec.headlightStyle === 'round_porsche') {
        // Iconic Porsche 911 Oval Crystal Lens + 4-Point Quad LED Matrix Dots
        const px = xMid;
        const py = hlY + 0.045;
        const pz = zMid;
        queueStatic(new THREE.TorusGeometry(0.072, 0.011, 8, 20), chromeMat, px, py, pz - 0.008, 0, hlYaw, 0);
        queueStatic(new THREE.CylinderGeometry(0.054, 0.058, 0.045, 18), headLedMat, px, py, pz - 0.002, Math.PI / 2 - 0.15, 0, -hlYaw);
        for (const [ox, oy] of [[-0.045, 0.04], [0.045, 0.04], [-0.045, -0.04], [0.045, -0.04]]) {
          queueStatic(new THREE.SphereGeometry(0.011, 8, 8), drlMat, px + ox, py + oy, pz - 0.018);
        }
        queueStatic(new THREE.SphereGeometry(0.068, 12, 10), clearLensMat, px, py, pz - 0.022);
      } else if (spec.headlightStyle === 'dodge_quad') {
        // Dodge Challenger / Bedouin 4x4 Quad Circular Halo DRLs + Deep Projector Bowls
        for (const k of [0.30, 0.72]) {
          const px = THREE.MathUtils.lerp(xIn, xOut, k);
          const pz = THREE.MathUtils.lerp(zIn, zOut, k);
          queueStatic(new THREE.CylinderGeometry(0.046, 0.048, 0.036, 16), chromeMat, px, hlY + 0.012, pz + 0.002, Math.PI / 2, 0, -hlYaw);
          queueStatic(new THREE.TorusGeometry(0.042, 0.0075, 8, 18), drlMat, px, hlY + 0.012, pz - 0.014, 0, hlYaw, 0);
          queueStatic(new THREE.CylinderGeometry(0.028, 0.03, 0.038, 14), headLedMat, px, hlY + 0.012, pz - 0.006, Math.PI / 2, 0, -hlYaw);
        }
      } else if (spec.headlightStyle === 'gtr_slash') {
        // GT-R Signature Jagged Lightning-Bolt DRL + Triple Matrix Cube Projectors
        const bolt = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xIn, hlY - 0.025, zIn - 0.008),
          new THREE.Vector3(xMid, hlY - 0.004, zMid - 0.008),
          new THREE.Vector3(xMid + s * 0.02, hlY + 0.024, zMid - 0.006),
          new THREE.Vector3(xOut, hlY + 0.064, zOut - 0.008),
        ]);
        addMesh(new THREE.TubeGeometry(bolt, 12, 0.012, 6, false), drlMat, 0, 0, 0, 0, 0, 0, false);
        for (const k of [0.28, 0.56, 0.82]) {
          queueStatic(createRoundedBoxGeo(0.036, 0.026, 0.032, 0.005, 2), headLedMat, THREE.MathUtils.lerp(xIn, xOut, k), hlY + 0.022, THREE.MathUtils.lerp(zIn, zOut, k) - 0.005, 0, hlYaw, 0);
        }
      } else {
        // Precision Multi-Beam Matrix LED Blade + Twin Projectors (Mercedes / Audi / McLaren / Supra / SF90)
        const drlCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xIn, hlY - 0.020, zIn - 0.006),
          new THREE.Vector3(xMid, hlY + 0.002, zMid - 0.006),
          new THREE.Vector3(xOut, hlY + 0.048, zOut - 0.006),
        ]);
        addMesh(new THREE.TubeGeometry(drlCurve, 12, 0.013, 8, false), drlMat, 0, 0, 0, 0, 0, 0, false);
        if (spec.headlightStyle === 'merc_angry' || spec.headlightStyle === 'sleek_blade' || spec.headlightStyle === 'mclaren_eye') {
          const upperBlade = new THREE.CatmullRomCurve3([
            new THREE.Vector3(xIn, hlY + 0.034, zIn - 0.008),
            new THREE.Vector3(xMid, hlY + 0.044, zMid - 0.008),
            new THREE.Vector3(xOut, hlY + 0.078, zOut - 0.006),
          ]);
          addMesh(new THREE.TubeGeometry(upperBlade, 10, 0.009, 6, false), drlMat, 0, 0, 0, 0, 0, 0, false);
        }
        for (const k of [0.34, 0.70]) {
          const px = THREE.MathUtils.lerp(xIn, xOut, k);
          const pz = THREE.MathUtils.lerp(zIn, zOut, k);
          queueStatic(new THREE.TorusGeometry(0.036, 0.008, 8, 16), chromeMat, px, hlY + 0.015, pz - 0.010, 0, hlYaw, 0);
          queueStatic(createRoundedBoxGeo(0.044, 0.032, 0.036, 0.008, 2), headLedMat, px, hlY + 0.015, pz - 0.004, 0, hlYaw, 0);
        }
      }
    }
  }

  // 6. Recessed Rear Taillight Fascia, Brand-Signature 3D OLED Taillights, Reverse Lenses, Diffuser & Plate Frame
  const rearW = getBodyWidthAtZ(p.zRear - 0.08, p);
  const tlY = p.tailTopY - 0.085;

  const tailPanelPatch = createCurvedBumperPatchGeo(rearW * 1.66, 0.125, -0.14, 16);
  addMesh(tailPanelPatch, wheelWellMat, 0, tlY, p.zRear + 0.016, 0, 0, 0, false);

  if (spec.taillightStyle === 'single_rings') {
    for (const s of [-1, 1]) {
      const tz = p.zRear + getBumperWrapZ(p.zRear - 0.05, 0.68, p) + 0.032;
      queueStatic(new THREE.CylinderGeometry(0.098, 0.104, 0.042, 22), darkTrimMat, s * rearW * 0.68, tlY, tz - 0.012, Math.PI / 2, 0, -s * 0.18);
      queueStatic(new THREE.TorusGeometry(0.086, 0.008, 8, 22), chromeMat, s * rearW * 0.68, tlY, tz + 0.004, 0, s * 0.18, 0);
      queueStatic(new THREE.TorusGeometry(0.08, 0.018, 10, 22), tailMat, s * rearW * 0.68, tlY, tz + 0.009, 0, s * 0.18, 0);
      queueStatic(new THREE.CircleGeometry(0.022, 12), chromeMat, s * rearW * 0.68, tlY, tz + 0.012, 0, s * 0.18, 0);
      queueStatic(new THREE.SphereGeometry(0.094, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), clearLensMat, s * rearW * 0.68, tlY, tz + 0.004, Math.PI / 2, 0, -s * 0.18);
    }
  } else if (spec.taillightStyle === 'y_bar') {
    // Lamborghini SVJ Triple Glowing Y-Shaped Rear OLED Blades
    for (const s of [-1, 1]) {
      for (let yi = 0; yi < 3; yi++) {
        const frac = 0.44 + yi * 0.17;
        const tx = s * rearW * frac;
        const tz = p.zRear + getBumperWrapZ(p.zRear - 0.05, frac, p) + 0.026;
        queueStatic(createRoundedBoxGeo(0.072, 0.013, 0.018, 0.003, 1), tailMat, tx, tlY, tz, 0, s * 0.22, 0);
        queueStatic(createRoundedBoxGeo(0.052, 0.012, 0.018, 0.003, 1), tailMat, tx + s * 0.036, tlY + 0.022, tz - 0.003, 0, s * 0.22, s * 0.55);
        queueStatic(createRoundedBoxGeo(0.052, 0.012, 0.018, 0.003, 1), tailMat, tx + s * 0.036, tlY - 0.022, tz - 0.003, 0, s * 0.22, -s * 0.55);
      }
    }
  } else if (spec.taillightStyle === 'dodge_racetrack') {
    // Dodge Challenger Full-Width Glowing Racetrack Perimeter Ring
    const topPts: THREE.Vector3[] = [];
    const botPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const xNorm = (i / 12) * 2 - 1;
      const x = xNorm * rearW * 0.84;
      const z = p.zRear + getBumperWrapZ(p.zRear - 0.05, Math.abs(xNorm) * 0.84, p) + 0.026;
      topPts.push(new THREE.Vector3(x, tlY + 0.028, z));
      botPts.push(new THREE.Vector3(x, tlY - 0.028, z));
    }
    addMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(topPts), 24, 0.013, 8, false), tailMat, 0, 0, 0, 0, 0, 0, false);
    addMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(botPts), 24, 0.013, 8, false), tailMat, 0, 0, 0, 0, 0, 0, false);
    for (const s of [-1, 1]) {
      const sideZ = p.zRear + getBumperWrapZ(p.zRear - 0.05, 0.84, p) + 0.024;
      queueStatic(new THREE.CylinderGeometry(0.013, 0.013, 0.056, 8), tailMat, s * rearW * 0.84, tlY, sideZ);
    }
  } else if (spec.taillightStyle === 'full_bar' || spec.taillightStyle === 'slit_bar') {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const xNorm = (i / 12) * 2 - 1;
      const x = xNorm * rearW * 0.84;
      const z = p.zRear + getBumperWrapZ(p.zRear - 0.05, Math.abs(xNorm) * 0.84, p) + 0.025;
      pts.push(new THREE.Vector3(x, tlY, z));
    }
    const barCurve = new THREE.CatmullRomCurve3(pts);
    addMesh(new THREE.TubeGeometry(barCurve, isHeroCar ? 32 : 20, 0.018, isHeroCar ? 12 : 8, false), tailMat, 0, 0, 0, 0, 0, 0, false);
    addMesh(new THREE.TubeGeometry(barCurve, isHeroCar ? 32 : 20, 0.028, isHeroCar ? 12 : 8, false), clearLensMat, 0, 0, 0.004, 0, 0, 0, false);
    // Crystalline vertical OLED fin ticks on Porsche / AMG GT / Audi tail clusters
    for (const s of [-1, 1]) {
      for (let ti = 0; ti < 4; ti++) {
        const frac = 0.52 + ti * 0.09;
        const tz = p.zRear + getBumperWrapZ(p.zRear - 0.05, frac, p) + 0.029;
        queueStatic(createRoundedBoxGeo(0.014, 0.036, 0.014, 0.003, 1), tailMat, s * rearW * frac, tlY + 0.016, tz, 0, s * 0.2, 0);
      }
      queueStatic(createRoundedBoxGeo(0.09, 0.015, 0.018, 0.004, 2), chromeMat, s * rearW * 0.56, tlY - 0.026, p.zRear + 0.022);
    }
  } else if (spec.taillightStyle === 'quad_rings' || spec.taillightStyle === 'gtr_rings') {
    for (const s of [-1, 1]) {
      for (const frac of [0.46, 0.72]) {
        const tz = p.zRear + getBumperWrapZ(p.zRear - 0.05, frac, p) + 0.028;
        queueStatic(new THREE.TorusGeometry(0.068, 0.007, 10, isHeroCar ? 28 : 18), chromeMat, s * rearW * frac, tlY, tz - 0.004, 0, s * frac * 0.22, 0);
        queueStatic(new THREE.TorusGeometry(0.062, 0.016, 12, isHeroCar ? 28 : 18), tailMat, s * rearW * frac, tlY, tz, 0, s * frac * 0.22, 0);
        queueStatic(new THREE.SphereGeometry(0.072, isHeroCar ? 18 : 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), clearLensMat, s * rearW * frac, tlY, tz - 0.002, Math.PI / 2, 0, -s * frac * 0.22);
      }
    }
  } else {
    // BMW L-Blades / Supra Curved / McLaren Twin Arc Taillights
    for (const s of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * rearW * 0.36, tlY - 0.012, p.zRear + getBumperWrapZ(p.zRear - 0.05, 0.36, p) + 0.025),
        new THREE.Vector3(s * rearW * 0.62, tlY - 0.002, p.zRear + getBumperWrapZ(p.zRear - 0.05, 0.62, p) + 0.027),
        new THREE.Vector3(s * rearW * 0.86, tlY + 0.028, p.zRear + getBumperWrapZ(p.zRear - 0.05, 0.86, p) + 0.019),
      ]);
      addMesh(new THREE.TubeGeometry(curve, 14, 0.017, 8, false), tailMat, 0, 0, 0, 0, 0, 0, false);
      const upperCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * rearW * 0.44, tlY + 0.018, p.zRear + getBumperWrapZ(p.zRear - 0.05, 0.44, p) + 0.025),
        new THREE.Vector3(s * rearW * 0.78, tlY + 0.034, p.zRear + getBumperWrapZ(p.zRear - 0.05, 0.78, p) + 0.021),
      ]);
      addMesh(new THREE.TubeGeometry(upperCurve, 10, 0.011, 6, false), tailMat, 0, 0, 0, 0, 0, 0, false);
      queueStatic(new THREE.BoxGeometry(0.09, 0.014, 0.016), chromeMat, s * rearW * 0.48, tlY - 0.026, p.zRear + 0.024);
    }
  }

  // Crisp White LED Reverse Light Bars & Lower Rear Bumper Safety Reflector Strips
  for (const s of [-1, 1]) {
    queueStatic(new THREE.BoxGeometry(0.088, 0.014, 0.016), headLedMat, s * rearW * 0.34, tlY - 0.036, p.zRear + 0.026);
    queueStatic(
      new THREE.BoxGeometry(0.14, 0.018, 0.016),
      tailMat,
      s * rearW * 0.72,
      0.38,
      p.zRear + getBumperWrapZ(p.zRear - 0.05, 0.72, p) + 0.015,
      0,
      s * 0.24,
      0
    );
  }

  // Deep Dark Recessed Diffuser Cavity + Curved Lower Carbon Diffuser + Swept Aero Strakes + Rear Control Arms
  if (!p.isBedouin) {
    const diffCavity = createCurvedBumperPatchGeo(rearW * 1.62, 0.16, -0.14, 14);
    addMesh(diffCavity, wheelWellMat, 0, 0.295, p.zRear - 0.018, 0.15, 0, 0, false);
    const diffPatch = createCurvedBumperPatchGeo(rearW * 1.56, 0.14, -0.14, 14);
    addMesh(diffPatch, p.is458 ? darkTrimMat : carbonMat, 0, 0.29, p.zRear - 0.005, 0.15, 0, 0, false);
    const finShape = new THREE.Shape();
    finShape.moveTo(-0.10, -0.05);
    finShape.quadraticCurveTo(0.02, -0.065, 0.11, -0.052);
    finShape.quadraticCurveTo(0.118, 0.0, 0.082, 0.055);
    finShape.quadraticCurveTo(-0.02, 0.066, -0.105, 0.055);
    finShape.closePath();
    const finBaseGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 2,
      curveSegments: 6,
    });
    finBaseGeo.translate(0, 0, -0.009);
    finBaseGeo.rotateY(-Math.PI / 2);
    for (let i = -3; i <= 3; i++) {
      const x = i * (rearW * 0.22);
      const fz = p.zRear - 0.04 + getBumperWrapZ(p.zRear - 0.05, Math.min(0.88, Math.abs(x / rearW)), p);
      addMesh(finBaseGeo.clone(), p.is458 ? darkTrimMat : carbonMat, x, 0.28, fz, 0, 0, 0, false);
    }
    finBaseGeo.dispose();

    // Visible brushed aluminum rear lower suspension arms & toe links tucked under rear chassis
    for (const s of [-1, 1]) {
      queueStatic(new THREE.CylinderGeometry(0.011, 0.011, rearW * 0.72, 8), chromeMat, s * rearW * 0.42, 0.23, p.wr - 0.05, 0, 0, Math.PI / 2 - s * 0.08);
    }
  }

  // FARES 01 Rear License Plate + Recessed Frame + Mounting Bolts + LED Lamps + Chrome Brand Crest
  const rearPlateY = p.isBedouin ? 0.64 : 0.53;
  queueStatic(createRoundedBoxGeo(0.475, 0.136, 0.016, 0.01, 2), darkTrimMat, 0, rearPlateY, p.zRear + 0.025);

  const plateMat = activePlateMat;
  const plateMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.44, 0.11)), plateMat);
  plateMesh.position.set(0, rearPlateY, p.zRear + 0.034);
  bodyTiltGroup.add(plateMesh);

  for (const bx of [-0.18, 0.18]) {
    for (const by of [rearPlateY - 0.035, rearPlateY + 0.035]) {
      queueStatic(new THREE.CylinderGeometry(0.0055, 0.0055, 0.006, 8), chromeMat, bx, by, p.zRear + 0.036, Math.PI / 2, 0, 0);
    }
    queueStatic(new THREE.BoxGeometry(0.032, 0.008, 0.012), headLedMat, bx * 0.55, rearPlateY + 0.072, p.zRear + 0.03);
  }

  queueStatic(new THREE.CylinderGeometry(0.048, 0.048, 0.01, 18), darkTrimMat, 0, p.tailTopY - 0.04, p.zRear + 0.022, Math.PI / 2, 0, 0);
  queueStatic(new THREE.CylinderGeometry(0.04, 0.04, 0.014, 16), chromeMat, 0, p.tailTopY - 0.04, p.zRear + 0.026, Math.PI / 2, 0, 0);
  if (!p.isBedouin) {
    // Central F1-style rear diffuser rain/fog LED housing
    queueStatic(createRoundedBoxGeo(0.072, 0.092, 0.032, 0.012, 2), darkTrimMat, 0, 0.26, p.zRear + 0.005);
    queueStatic(new THREE.BoxGeometry(0.046, 0.064, 0.018), tailMat, 0, 0.26, p.zRear + 0.022);
  }

  // Hollow-bore Double-Wall Chamfered Burnt-Titanium / Chrome Exhaust Tips + Stainless Bezel Collars
  const exhaustPositions = spec.tripleExhaust
    ? [-rearW * 0.11, 0, rearW * 0.11]
    : spec.centerExhaust
    ? [-rearW * 0.16, rearW * 0.16]
    : spec.quadExhaust
    ? [-rearW * 0.64, -rearW * 0.48, rearW * 0.48, rearW * 0.64]
    : [-rearW * 0.54, rearW * 0.54];
  const exhaustY = p.isBedouin ? 0.45 : 0.34;
  for (const ex of exhaustPositions) {
    const ez = p.zRear + getBumperWrapZ(p.zRear - 0.05, Math.min(0.8, Math.abs(ex / rearW)), p) - 0.02;
    const exSegs = isHeroCar ? 24 : 16;
    queueStatic(new THREE.TorusGeometry(0.066, 0.009, 10, exSegs), darkTrimMat, ex, exhaustY, ez + 0.024);
    queueStatic(new THREE.CylinderGeometry(0.058, 0.064, 0.19, exSegs), chromeMat, ex, exhaustY, ez, Math.PI / 2, 0, 0);
    queueStatic(new THREE.TorusGeometry(0.052, 0.0095, 10, exSegs), p.is458 || p.isBedouin ? chromeMat : titaniumBlueMat, ex, exhaustY, ez + 0.096);
    queueStatic(new THREE.CylinderGeometry(0.044, 0.044, 0.052, exSegs), wheelWellMat, ex, exhaustY, ez + 0.075, Math.PI / 2, 0, 0);
  }

  // Subtle Optical Light Halos (compact & realistic, zero giant glowing orbs)
  for (const s of [-1, 1]) {
    const hs = new THREE.Sprite(headHaloMat);
    hs.scale.setScalar(0.48);
    hs.position.set(s * frontW * 0.62, hlY, p.zFront - 0.05);
    bodyTiltGroup.add(hs);

    const ts = new THREE.Sprite(sm.tailHaloMat);
    ts.scale.setScalar(0.48);
    ts.position.set(s * rearW * 0.58, tlY, p.zRear + 0.06);
    bodyTiltGroup.add(ts);
  }

  // 7. Airfoil Active Rear Wing (+ Aero Body Kit Upgrades)
  let activeWing: THREE.Object3D | null = null;
  const effectiveWingStyle =
    hasWideGtAero
      ? 'gt3_wing'
      : hasTrackAero && (spec.wingStyle === 'none' || spec.wingStyle === 'ducktail' || spec.wingStyle === 'muscle_lip')
      ? 'gt_swan'
      : spec.wingStyle;

  if (effectiveWingStyle === 'gt_swan' || effectiveWingStyle === 'gt3_wing') {
    const wy = effectiveWingStyle === 'gt3_wing' ? p.rearDeckY + 0.44 : p.rearDeckY + 0.29;
    const wz = p.zRear - 0.18;
    const wingSpan = p.halfW * (hasWideGtAero ? 2.12 : 1.92);
    const wingPivot = new THREE.Group();
    wingPivot.position.set(0, wy, wz);
    const blade = new THREE.Mesh(trackGeo(createAirfoilWingBlade(wingSpan, hasWideGtAero ? 0.36 : 0.32)), carbonMat);
    blade.castShadow = false;
    wingPivot.add(blade);
    if (hasWideGtAero) {
      const upperGurney = new THREE.Mesh(trackGeo(createAirfoilWingBlade(wingSpan * 0.94, 0.16)), carbonMat);
      upperGurney.position.set(0, 0.11, 0.08);
      upperGurney.rotation.x = -0.18;
      wingPivot.add(upperGurney);
    }
    for (const s of [-1, 1]) {
      const endShape = new THREE.Shape();
      endShape.moveTo(-0.20, -0.055);
      endShape.quadraticCurveTo(0.02, -0.065, 0.21, -0.036);
      endShape.quadraticCurveTo(0.225, 0.05, 0.195, 0.135);
      endShape.quadraticCurveTo(0.0, 0.125, -0.195, 0.075);
      endShape.quadraticCurveTo(-0.225, 0.01, -0.20, -0.055);
      endShape.closePath();
      const endGeo = new THREE.ExtrudeGeometry(endShape, {
        depth: 0.018,
        bevelEnabled: true,
        bevelSize: 0.006,
        bevelThickness: 0.006,
        bevelSegments: 4,
        curveSegments: 10,
      });
      endGeo.rotateY(-Math.PI / 2);
      const ep = new THREE.Mesh(trackGeo(endGeo), carbonMat);
      ep.position.set(s * wingSpan * 0.5, 0, 0);
      wingPivot.add(ep);

      const uprightX = s * rearW * 0.46;
      const uprightCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(uprightX, p.rearDeckY - 0.04, wz - 0.04),
        new THREE.Vector3(uprightX, (p.rearDeckY + wy) * 0.52, wz - 0.08),
        new THREE.Vector3(uprightX, wy + 0.02, wz),
      ]);
      addMesh(new THREE.TubeGeometry(uprightCurve, 8, 0.024, 8, false), carbonMat, 0, 0, 0, 0, 0, 0, true);
    }
    bodyTiltGroup.add(wingPivot);
    activeWing = wingPivot;
  } else if (effectiveWingStyle === 'active_wedge') {
    const wy = p.rearDeckY + 0.09;
    const wz = p.zRear - 0.18;
    const wingPivot = new THREE.Group();
    wingPivot.position.set(0, wy, wz);
    const blade = new THREE.Mesh(trackGeo(createAirfoilWingBlade(rearW * 1.56, 0.25)), carbonMat);
    blade.castShadow = false;
    wingPivot.add(blade);
    bodyTiltGroup.add(wingPivot);
    activeWing = wingPivot;
  } else if (effectiveWingStyle === 'ducktail' || effectiveWingStyle === 'muscle_lip') {
    const lipGeo = createAirfoilWingBlade(rearW * 1.48, 0.15);
    addMesh(lipGeo, carbonMat, 0, p.tailTopY + 0.02, p.zRear - 0.08, -0.35, 0, 0, true);
  }

  // Track/Wide-GT Rear Underbody Carbon Diffuser Strake Blades
  if (hasTrackAero) {
    for (const dx of [-rearW * 0.55, -rearW * 0.28, 0, rearW * 0.28, rearW * 0.55]) {
      queueStatic(new THREE.BoxGeometry(0.02, 0.12, 0.34), carbonMat, dx, 0.25, p.zRear + 0.04, 0, 0, 0, false);
    }
  }

  // 7B. Egyptian Highway Police Patrol Livery, Tactical Push-Bar & Dual Red/Blue LED Lightbar + Halos
  let policeLights: BuiltCar['policeLights'] | undefined;
  if (opts.policeLivery) {
    const policeNavyMat = sm.policeNavyMat;
    const policeGoldMat = sm.policeGoldMat;
    const policeRedMat = trackMat(sm.policeRedMat.clone());
    const policeBlueMat = trackMat(sm.policeBlueMat.clone());
    const policeCrestMat = sm.policeCrestMat;

    // Twin navy-blue & gold door/fender patrol stripes + Egyptian Police Door Crest Plaques
    const doorMidZ = (p.wf + p.wr) * 0.5;
    const doorLen = Math.max(0.8, p.wr - p.wf - p.archR * 1.55);
    const doorY = p.beltY - 0.19;
    for (const s of [-1, 1]) {
      const flankX = s * (getBodyWidthAtZ(doorMidZ, p) * 0.995);
      queueStatic(new THREE.BoxGeometry(0.022, 0.16, doorLen), policeNavyMat, flankX, doorY, doorMidZ, 0, 0, 0, false);
      queueStatic(new THREE.BoxGeometry(0.026, 0.026, doorLen + 0.04), policeGoldMat, flankX + s * 0.002, doorY + 0.095, doorMidZ, 0, 0, 0, false);
      queueStatic(new THREE.BoxGeometry(0.028, 0.24, 0.92), policeCrestMat, flankX + s * 0.006, doorY + 0.04, doorMidZ, 0, 0, 0, false);
    }

    // Front Tactical Steel Interceptor Push-Bar (Bullbar) + Auxiliary Pursuit LED Pods + A-Pillar Searchlights
    const pbZ = p.zFront - 0.11;
    for (const sx of [-0.36, 0.36]) {
      queueStatic(createRoundedBoxGeo(0.068, 0.44, 0.12, 0.008, 2), darkTrimMat, sx, 0.44, pbZ, 0, 0, 0, true);
      queueStatic(new THREE.CylinderGeometry(0.056, 0.062, 0.055, 14), darkTrimMat, sx * 0.56, 0.66, pbZ - 0.015, Math.PI / 2, 0, 0, false);
      queueStatic(new THREE.CylinderGeometry(0.044, 0.044, 0.014, 14), headLedMat, sx * 0.56, 0.66, pbZ - 0.046, Math.PI / 2, 0, 0, false);
    }
    queueStatic(createRoundedBoxGeo(0.84, 0.056, 0.068, 0.008, 2), darkTrimMat, 0, 0.62, pbZ - 0.03, 0, 0, 0, false);
    queueStatic(createRoundedBoxGeo(0.84, 0.056, 0.068, 0.008, 2), chromeMat, 0, 0.34, pbZ - 0.03, 0, 0, 0, false);
    // A-pillar tactical LED searchlight pods
    const apZ = spec.cabinProfile[0][0] * LONG_STRETCH + 0.14;
    for (const s of [-1, 1]) {
      const apX = s * (getBodyWidthAtZ(apZ, p) * 0.86);
      queueStatic(new THREE.CylinderGeometry(0.016, 0.018, 0.14, 8), chromeMat, apX, p.beltY + 0.08, apZ, 0, 0, -s * 0.52, false);
      queueStatic(new THREE.CylinderGeometry(0.052, 0.064, 0.085, 14), darkTrimMat, apX + s * 0.06, p.beltY + 0.12, apZ - 0.02, Math.PI / 2, 0, 0, true);
      queueStatic(new THREE.CylinderGeometry(0.044, 0.044, 0.016, 14), headLedMat, apX + s * 0.06, p.beltY + 0.12, apZ - 0.064, Math.PI / 2, 0, 0, false);
    }

    // Twin Trunk Police Communications Whip Antennas
    for (const sx of [-0.52, 0.52]) {
      queueStatic(
        new THREE.CylinderGeometry(0.007, 0.012, 0.85, 6),
        darkTrimMat,
        sx,
        p.rearDeckY + 0.42,
        p.zRear - 0.18,
        -0.14,
        0,
        0,
        false
      );
    }

    // Hood tactical patrol chevron / center stripe
    const hoodMidZ = (p.zFront + p.hoodEndZ) * 0.54;
    const hoodMidY = (p.noseTopY + p.hoodEndY) * 0.5 + 0.025;
    const hoodSlope = Math.atan2(p.hoodEndY - p.noseTopY, p.hoodEndZ - p.zFront);
    queueStatic(
      new THREE.BoxGeometry(p.halfW * 0.62, 0.016, Math.max(0.7, p.hoodEndZ - p.zFront - 0.36)),
      policeNavyMat,
      0,
      hoodMidY,
      hoodMidZ,
      -hoodSlope,
      0,
      0,
      false
    );

    // Aerodynamic Rooftop Dual-LED Emergency Lightbar + Additive Strobe Halos + Wig-Wag Headlight Flashers
    const barLift = p.isMidEngine || p.isPorsche ? 1.0 : 1.035;
    const barY = Math.max(spec.cabinProfile[1][1], spec.cabinProfile[2][1]) * barLift + 0.058;
    const barZ = (spec.cabinProfile[1][0] + spec.cabinProfile[2][0]) * LONG_STRETCH * 0.48;
    const barW = p.cabinHalfW * 1.14;

    queueStatic(new THREE.BoxGeometry(barW, 0.02, 0.17), darkTrimMat, 0, barY - 0.02, barZ, 0, 0, 0, true);
    for (const sx of [-barW * 0.42, barW * 0.42]) {
      queueStatic(new THREE.BoxGeometry(0.04, 0.042, 0.13), darkTrimMat, sx, barY - 0.036, barZ, 0, 0, 0, false);
    }
    const redPod = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(barW * 0.44, 0.042, 0.145)), policeRedMat);
    redPod.position.set(-barW * 0.26, barY + 0.008, barZ);
    bodyTiltGroup.add(redPod);

    const bluePod = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(barW * 0.44, 0.042, 0.145)), policeBlueMat);
    bluePod.position.set(barW * 0.26, barY + 0.008, barZ);
    bodyTiltGroup.add(bluePod);

    const redHaloMat = trackMat(
      new THREE.SpriteMaterial({
        map: assets.softGlowTex,
        color: 0xff2233,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const blueHaloMat = trackMat(
      new THREE.SpriteMaterial({
        map: assets.softGlowTex,
        color: 0x2288ff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const redHalo = new THREE.Sprite(redHaloMat);
    redHalo.position.set(-barW * 0.28, barY + 0.048, barZ);
    redHalo.scale.set(1.15, 0.95, 1);
    bodyTiltGroup.add(redHalo);

    const blueHalo = new THREE.Sprite(blueHaloMat);
    blueHalo.position.set(barW * 0.28, barY + 0.048, barZ);
    blueHalo.scale.set(1.15, 0.95, 1);
    bodyTiltGroup.add(blueHalo);

    const wwLMat = trackMat(
      new THREE.SpriteMaterial({
        map: assets.softGlowTex,
        color: 0xd8f4ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const wwRMat = trackMat(
      new THREE.SpriteMaterial({
        map: assets.softGlowTex,
        color: 0xd8f4ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const wigwagL = new THREE.Sprite(wwLMat);
    wigwagL.position.set(-p.halfW * 0.65, 0.52, p.zFront - 0.12);
    wigwagL.scale.set(0.95, 0.8, 1);
    bodyTiltGroup.add(wigwagL);

    const wigwagR = new THREE.Sprite(wwRMat);
    wigwagR.position.set(p.halfW * 0.65, 0.52, p.zFront - 0.12);
    wigwagR.scale.set(0.95, 0.8, 1);
    bodyTiltGroup.add(wigwagR);

    policeLights = {
      red: policeRedMat,
      blue: policeBlueMat,
      redHalo,
      blueHalo,
      wigwagL,
      wigwagR,
    };

    queueStatic(new THREE.BoxGeometry(barW * 0.12, 0.046, 0.15), chromeMat, 0, barY + 0.008, barZ, 0, 0, 0, false);
    queueStatic(new THREE.BoxGeometry(barW * 0.98, 0.054, 0.172), clearLensMat, 0, barY + 0.01, barZ, 0, 0, 0, false);
    // Rear-window deck LED traffic advisor strip
    queueStatic(createRoundedBoxGeo(barW * 0.72, 0.026, 0.042, 0.004, 1), darkTrimMat, 0, p.rearDeckY + 0.06, spec.cabinProfile[3][0] * LONG_STRETCH - 0.12, 0, 0, 0, false);
    queueStatic(new THREE.BoxGeometry(barW * 0.30, 0.016, 0.016), policeRedMat, -barW * 0.18, p.rearDeckY + 0.06, spec.cabinProfile[3][0] * LONG_STRETCH - 0.095, 0, 0, 0, false);
    queueStatic(new THREE.BoxGeometry(barW * 0.30, 0.016, 0.016), policeBlueMat, barW * 0.18, p.rearDeckY + 0.06, spec.cabinProfile[3][0] * LONG_STRETCH - 0.095, 0, 0, 0, false);
  } else if (opts.taxiLivery) {
    // 7C. Authentic Cairo White & Black Taxi (تاكسي أبيض وأسود) with checkered beltline & illuminated roof TAXI sign
    const taxiBlackMat = sm.darkTrimMat;
    const taxiBeaconMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xffb703,
        emissiveIntensity: 1.45,
        roughness: 0.18,
      })
    );
    const doorMidZ = (p.wf + p.wr) * 0.5;
    const doorLen = Math.max(0.85, p.wr - p.wf - p.archR * 1.35);
    const beltY = p.beltY - 0.17;
    for (const s of [-1, 1]) {
      const flankX = s * (getBodyWidthAtZ(doorMidZ, p) * 0.996);
      queueStatic(new THREE.BoxGeometry(0.024, 0.22, doorLen + 0.36), taxiBlackMat, flankX, beltY - 0.04, doorMidZ, 0, 0, 0, false);
      // Black-and-white checkered Cairo taxi squares along door waist
      for (let ck = -3; ck <= 3; ck++) {
        if ((ck + 3) % 2 === 0) {
          queueStatic(
            new THREE.BoxGeometry(0.026, 0.05, 0.11),
            taxiBlackMat,
            flankX + s * 0.002,
            beltY + 0.11,
            doorMidZ + ck * 0.125,
            0,
            0,
            0,
            false
          );
        }
      }
    }
    // Sculpted Roof TAXI dome light + curved endcaps + roof radio whip antenna + bumper rub strips
    const domeLift = p.isMidEngine || p.isPorsche ? 1.0 : 1.03;
    const domeY = Math.max(spec.cabinProfile[1][1], spec.cabinProfile[2][1]) * domeLift + 0.055;
    const domeZ = (spec.cabinProfile[1][0] + spec.cabinProfile[2][0]) * LONG_STRETCH * 0.48;
    queueStatic(createRoundedBoxGeo(0.48, 0.028, 0.20, 0.008, 2), taxiBlackMat, 0, domeY - 0.032, domeZ, 0, 0, 0, false);
    queueStatic(createRoundedBoxGeo(0.38, 0.088, 0.15, 0.014, 2), taxiBeaconMat, 0, domeY + 0.016, domeZ, 0, 0, 0, false);
    for (const sx of [-0.195, 0.195]) {
      queueStatic(createRoundedBoxGeo(0.024, 0.084, 0.145, 0.006, 2), taxiBlackMat, sx, domeY + 0.016, domeZ, 0, 0, 0, false);
    }
    queueStatic(new THREE.CylinderGeometry(0.004, 0.008, 0.44, 6), taxiBlackMat, 0, domeY + 0.20, domeZ + 0.34, -0.24, 0, 0, false);
    for (const s of [-1, 1]) {
      queueStatic(createRoundedBoxGeo(0.18, 0.038, 0.045, 0.008, 2), taxiBlackMat, s * frontW * 0.78, 0.48, p.zFront + 0.04, 0, -s * 0.35, 0, false);
      queueStatic(createRoundedBoxGeo(0.18, 0.038, 0.045, 0.008, 2), taxiBlackMat, s * rearW * 0.78, 0.48, p.zRear - 0.04, 0, s * 0.35, 0, false);
    }
  }

  // 7D. Bedouin Desert 4x4 Expedition Gear (Bullbar, Snorkel, Roof Rack, LED Bar, Sadu Carpet & Pickup Bed / SUV Spare)
  if (p.isBedouin) {
    const saduRedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x9e1f24, roughness: 0.72 }));
    const saduGoldMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd4a038, roughness: 0.62, metalness: 0.14 }));
    const jerryOliveMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b563b, roughness: 0.56, metalness: 0.25 }));

    // Heavy Matte-Black Steel Front Off-Road Bullbar + Braided Winch Drum + Twin Recovery D-Ring Shackles + Skid Plate + Twin Fog Pods
    const bbZ = p.zFront - 0.14;
    queueStatic(createRoundedBoxGeo(frontW * 1.72, 0.14, 0.16, 0.014, 2), darkTrimMat, 0, 0.49, bbZ, 0, 0, 0, true);
    queueStatic(new THREE.BoxGeometry(frontW * 0.92, 0.18, 0.05), chromeMat, 0, 0.33, p.zFront - 0.05, 0.42, 0, 0, false);
    queueStatic(createRoundedBoxGeo(0.28, 0.09, 0.08, 0.008, 2), chromeMat, 0, 0.50, bbZ - 0.07, 0, 0, 0, false);
    queueStatic(new THREE.CylinderGeometry(0.052, 0.052, 0.22, 14), sm.rotorMat, 0, 0.56, bbZ - 0.02, 0, 0, Math.PI / 2, false);
    for (const s of [-1, 1]) {
      queueStatic(new THREE.TorusGeometry(0.036, 0.011, 8, 14), saduRedMat, s * 0.28, 0.43, bbZ - 0.085, 0, Math.PI / 2, 0, false);
      queueStatic(new THREE.CylinderGeometry(0.028, 0.028, 0.36, 10), darkTrimMat, s * 0.38, 0.70, bbZ + 0.01, 0, 0, 0, true);
      queueStatic(new THREE.CylinderGeometry(0.024, 0.024, 0.30, 10), darkTrimMat, s * frontW * 0.76, 0.66, bbZ + 0.03, 0, 0, s * 0.12, true);
      queueStatic(new THREE.CylinderGeometry(0.068, 0.074, 0.07, 14), amberMarkerMat, s * 0.24, 0.65, bbZ - 0.03, Math.PI / 2, 0, 0, false);
      queueStatic(new THREE.CylinderGeometry(0.074, 0.078, 0.05, 14), darkTrimMat, s * 0.24, 0.65, bbZ, Math.PI / 2, 0, 0, false);
    }
    queueStatic(new THREE.CylinderGeometry(0.026, 0.026, frontW * 1.56, 10), darkTrimMat, 0, 0.85, bbZ + 0.01, 0, 0, Math.PI / 2, true);
    for (const gx of [-0.14, 0, 0.14]) {
      queueStatic(new THREE.BoxGeometry(0.032, 0.016, 0.014), amberMarkerMat, gx, (p.noseBotY + p.noseTopY) * 0.5 + 0.14, p.zFront - 0.058, 0, 0, 0, false);
    }

    // Off-road Steel Rear Bumper + Mudflaps + Wide Fender Arch Flares
    queueStatic(new THREE.BoxGeometry(rearW * 1.76, 0.13, 0.14), darkTrimMat, 0, 0.46, p.zRear + 0.05, 0, 0, 0, true);
    for (const s of [-1, 1]) {
      queueStatic(new THREE.BoxGeometry(0.26, 0.24, 0.02), wheelWellMat, s * (rearW * 0.76), 0.30, p.zRear - 0.12, 0.12, 0, 0, false);
      // Heavy Steel Side Rock-Slider Steps between axles
      const skStart = p.wf + p.archR + 0.06;
      const skEnd = p.wr - p.archR - 0.06;
      const skLen = Math.max(1.1, skEnd - skStart);
      const skZ = (skStart + skEnd) * 0.5;
      const skX = getBodyWidthAtZ(skZ, p) * 0.99;
      queueStatic(new THREE.BoxGeometry(0.14, 0.055, skLen), darkTrimMat, s * (skX + 0.02), 0.33, skZ, 0, 0, 0, true);

      // Wide Rugged Matte-Black Off-Road Wheel Arch Flares
      for (const zPos of [p.wf, p.wr]) {
        const archW = getBodyWidthAtZ(zPos, p);
        queueStatic(
          new THREE.TorusGeometry(p.archR + 0.008, 0.048, 8, 22, Math.PI * 1.04),
          darkTrimMat,
          s * (archW + 0.028),
          p.wheelR + 0.01,
          zPos,
          0,
          Math.PI / 2,
          0,
          true
        );
      }

      // Traditional Tricolor Bedouin Sadu Side Stripe along body flank
      const stripeZ = (p.wf + p.wr) * 0.48;
      const stripeLen = Math.max(1.2, p.wr - p.wf - 0.55);
      const stripeX = s * (getBodyWidthAtZ(stripeZ, p) * 1.002);
      queueStatic(new THREE.BoxGeometry(0.018, 0.036, stripeLen), saduRedMat, stripeX, p.beltY - 0.16, stripeZ, 0, 0, 0, false);
      queueStatic(new THREE.BoxGeometry(0.018, 0.022, stripeLen), saduGoldMat, stripeX, p.beltY - 0.195, stripeZ, 0, 0, 0, false);
      queueStatic(new THREE.BoxGeometry(0.018, 0.018, stripeLen), darkTrimMat, stripeX, p.beltY - 0.22, stripeZ, 0, 0, 0, false);
    }

    // Right A-Pillar Desert Safari Snorkel + Air Ram Head
    const snZ0 = p.wf + 0.05;
    const snZ1 = spec.cabinProfile[0][0] * LONG_STRETCH + 0.14;
    const snX = getBodyWidthAtZ(snZ0, p) * 0.97;
    queueStatic(new THREE.CylinderGeometry(0.042, 0.046, 0.72, 10), darkTrimMat, snX, p.hoodEndY - 0.18, (snZ0 + snZ1) * 0.5, Math.PI / 2 - 0.14, 0, 0, true);
    queueStatic(new THREE.CylinderGeometry(0.042, 0.042, 0.62, 10), darkTrimMat, snX - 0.08, p.hoodEndY + 0.30, snZ1 + 0.14, -0.45, 0, 0, true);
    queueStatic(new THREE.BoxGeometry(0.11, 0.10, 0.16), darkTrimMat, snX - 0.10, p.hoodEndY + 0.60, snZ1 + 0.26, 0, 0, 0, true);

    // Rooftop Steel Expedition Basket Rack + Desert LED Lightbar + Rolled Sadu Carpet + Fuel Jerrycans
    const rackLift = 1.02;
    const rackY = Math.max(spec.cabinProfile[1][1], spec.cabinProfile[2][1]) * rackLift + 0.055;
    const rackZ0 = spec.cabinProfile[1][0] * LONG_STRETCH + 0.06;
    const rackZ1 = spec.cabinProfile[2][0] * LONG_STRETCH - 0.06;
    const rackZ = (rackZ0 + rackZ1) * 0.5;
    const rackLen = Math.max(0.75, rackZ1 - rackZ0);
    const rackW = p.cabinHalfW * 1.38;

    queueStatic(new THREE.BoxGeometry(rackW, 0.025, rackLen), darkTrimMat, 0, rackY, rackZ, 0, 0, 0, true);
    for (const s of [-1, 1]) {
      queueStatic(new THREE.BoxGeometry(0.032, 0.075, rackLen), darkTrimMat, s * rackW * 0.49, rackY + 0.04, rackZ, 0, 0, 0, true);
    }
    queueStatic(new THREE.BoxGeometry(rackW, 0.075, 0.032), darkTrimMat, 0, rackY + 0.04, rackZ - rackLen * 0.49, 0, 0, 0, true);
    queueStatic(new THREE.BoxGeometry(rackW, 0.075, 0.032), darkTrimMat, 0, rackY + 0.04, rackZ + rackLen * 0.49, 0, 0, 0, true);

    // 4-Pod Desert Roof LED Lightbar
    queueStatic(new THREE.BoxGeometry(rackW * 0.86, 0.055, 0.075), darkTrimMat, 0, rackY + 0.085, rackZ0 - 0.05, 0, 0, 0, true);
    for (let li = -1.5; li <= 1.5; li += 1) {
      queueStatic(new THREE.BoxGeometry(0.16, 0.038, 0.024), headLedMat, li * 0.22, rackY + 0.085, rackZ0 - 0.088, 0, 0, 0, false);
    }

    // Rolled Traditional Bedouin Sadu Rug + Olive Jerrycan on Roof Rack
    queueStatic(new THREE.CylinderGeometry(0.095, 0.095, rackLen * 0.78, 12), saduRedMat, -rackW * 0.24, rackY + 0.11, rackZ + 0.04, Math.PI / 2, 0, 0, true);
    queueStatic(new THREE.CylinderGeometry(0.098, 0.098, 0.14, 12), saduGoldMat, -rackW * 0.24, rackY + 0.11, rackZ + 0.04, Math.PI / 2, 0, 0, false);
    queueStatic(new THREE.BoxGeometry(0.24, 0.14, 0.34), jerryOliveMat, rackW * 0.22, rackY + 0.09, rackZ + 0.04, 0, 0, 0, true);

    if (p.isPickup) {
      // Shas Pickup Bed: Dark Recessed Bedliner + Heavy Cab Rollbar + Angled Bed Spare Off-Road Tire
      const bedZ0 = p.rearDeckZ + 0.12;
      const bedZ1 = p.zRear - 0.12;
      const bedMidZ = (bedZ0 + bedZ1) * 0.5;
      const bedLen = Math.max(0.8, bedZ1 - bedZ0);
      queueStatic(new THREE.BoxGeometry(p.halfW * 1.44, 0.06, bedLen), wheelWellMat, 0, 0.63, bedMidZ, 0, 0, 0, false);

      // Steel Bed Rollbar behind cab
      for (const s of [-1, 1]) {
        queueStatic(new THREE.CylinderGeometry(0.042, 0.045, 0.66, 10), darkTrimMat, s * p.halfW * 0.66, p.rearDeckY + 0.32, bedZ0 + 0.10, 0, 0, 0, true);
        queueStatic(new THREE.CylinderGeometry(0.036, 0.038, 0.84, 10), darkTrimMat, s * p.halfW * 0.66, p.rearDeckY + 0.22, bedZ0 + 0.44, -0.78, 0, 0, true);
      }
      queueStatic(new THREE.CylinderGeometry(0.042, 0.042, p.halfW * 1.36, 10), darkTrimMat, 0, p.rearDeckY + 0.64, bedZ0 + 0.10, 0, 0, Math.PI / 2, true);

      // Full-Size Off-Road Spare Wheel Mounted in Pickup Bed
      queueStatic(new THREE.CylinderGeometry(0.41, 0.41, 0.28, 22), sm.tireMat, 0, 0.90, bedMidZ + 0.12, -0.42, 0, 0, true);
      queueStatic(new THREE.CylinderGeometry(0.24, 0.24, 0.295, 16), sm.rimMats.silver, 0, 0.90, bedMidZ + 0.12, -0.42, 0, 0, false);
    } else {
      // Patrol Safari SUV: Tailgate-Mounted Full-Size Spare Wheel + Rear Roof Ladder
      queueStatic(new THREE.CylinderGeometry(0.42, 0.42, 0.29, 24), sm.tireMat, -0.18, 0.98, p.zRear + 0.17, Math.PI / 2, 0, 0, true);
      queueStatic(new THREE.CylinderGeometry(0.24, 0.24, 0.31, 16), sm.rimMats.silver, -0.18, 0.98, p.zRear + 0.17, Math.PI / 2, 0, 0, false);
      // Rear Right Steel Ladder
      for (const lx of [0.36, 0.56]) {
        queueStatic(new THREE.CylinderGeometry(0.016, 0.016, 0.88, 8), darkTrimMat, lx, 1.24, p.zRear - 0.02, -0.14, 0, 0, true);
      }
      for (let ri = 0; ri < 4; ri++) {
        queueStatic(new THREE.CylinderGeometry(0.012, 0.012, 0.21, 8), darkTrimMat, 0.46, 0.92 + ri * 0.21, p.zRear + 0.03 - ri * 0.03, 0, 0, Math.PI / 2, false);
      }
    }
  }

  // 8. Hyper-Detailed 3D Supercar Cockpit (Dashboard, Turbine Vents, Carbon/Tan Wheel, Gated Shifter & Gloved Driver Hands)
  const steeringWheel = new THREE.Group();
  const cockpitAnchor = new THREE.Object3D();
  const cockpitHandsGroup = new THREE.Group();
  cockpitHandsGroup.visible = false;
  const wheelHandGroup = new THREE.Group();
  wheelHandGroup.visible = false;

  const [cz0, , cz1, , cz3] = [
    spec.cabinProfile[0][0] * LONG_STRETCH,
    spec.cabinProfile[0][1],
    spec.cabinProfile[1][0] * LONG_STRETCH,
    spec.cabinProfile[2][0] * LONG_STRETCH,
    spec.cabinProfile[3][0] * LONG_STRETCH,
  ];
  const roofLiftInt = p.isBedouin ? 1.02 : p.isMidEngine || p.isPorsche ? 1.0 : 1.035;
  const yRoofFront = spec.cabinProfile[1][1] * roofLiftInt;
  const driverX = -p.cabinHalfW * 0.42;
  const eyeY = yRoofFront - 0.185;
  const eyeZ = cz1 + 0.26;
  const yWheel = Math.max(p.beltY - 0.005, eyeY - 0.135);
  const wheelZ = cz1 - 0.11;
  const dashCowlZ = THREE.MathUtils.lerp(cz0, cz1, 0.52);

  cockpitAnchor.position.set(driverX * 0.96, eyeY + 0.05, eyeZ);
  bodyTiltGroup.add(cockpitAnchor);

  if (opts.detailedInterior) {

    const leatherDarkMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: assets.leatherDarkTex,
        normalMap: assets.leatherNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        color: 0xffffff,
        roughness: 0.56,
        metalness: 0.12,
        envMapIntensity: 1.35,
      })
    );
    const leatherTanMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: assets.leatherTanTex,
        normalMap: assets.leatherNormal,
        normalScale: new THREE.Vector2(0.95, 0.95),
        color: 0xffffff,
        roughness: 0.50,
        metalness: 0.08,
        envMapIntensity: 1.3,
      })
    );
    const gloveOrangeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe66418,
        roughness: 0.46,
        metalness: 0.1,
      })
    );
    const accentStitchMat = trackMat(new THREE.MeshStandardMaterial({ color: paintColor, roughness: 0.45, metalness: 0.2 }));
    const brushedMetalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcdd5df,
        roughness: 0.20,
        metalness: 0.92,
        envMapIntensity: 2.0,
      })
    );

    const addIntBox = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
      queueStatic(new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz, false);

    // Cabin Floor Tub, Center Tunnel & Contoured Racing Bucket Seats
    const seatZ = (cz0 + cz3) * 0.48 + 0.16;
    addIntBox(p.cabinHalfW * 1.65, 0.06, 1.35, darkTrimMat, 0, 0.41, seatZ - 0.06);
    addIntBox(0.24, 0.24, 1.15, leatherDarkMat, 0, 0.56, seatZ - 0.18);

    for (const sx of [driverX, -driverX]) {
      addIntBox(0.42, 0.09, 0.44, leatherDarkMat, sx, 0.49, seatZ, -0.08);
      addIntBox(0.41, 0.54, 0.09, leatherDarkMat, sx, 0.78, seatZ + 0.22, -0.18);
      addIntBox(0.24, 0.16, 0.08, accentStitchMat, sx, 1.04, seatZ + 0.28, -0.12);
    }

    // Sculpted Multi-Tier Supercar Dashboard (Full-Width Upper Leather Pad + Carbon Fascia + Forward Cowl)
    const dashW = p.cabinHalfW * 1.56;
    const dashLen = Math.max(0.24, dashCowlZ - cz0 + 0.12);
    addIntBox(dashW, 0.075, dashLen, leatherDarkMat, 0, yWheel + 0.025, (cz0 + dashCowlZ) * 0.5 + 0.04, 0.08);
    addIntBox(dashW * 0.96, 0.14, 0.18, leatherDarkMat, 0, yWheel - 0.055, dashCowlZ + 0.01);
    // Crisp horizontal carbon dashboard trim fascia (passenger side & driver transition)
    addIntBox(dashW * 0.94, 0.048, 0.042, carbonMat, 0, yWheel - 0.082, dashCowlZ + 0.095, -0.08);
    addIntBox(dashW * 0.94, 0.01, 0.044, brushedMetalMat, 0, yWheel - 0.056, dashCowlZ + 0.098, -0.08);

    // Sculpted Driver Instrument Binnacle Eyebrow Hood framing digital cluster
    addIntBox(0.35, 0.034, 0.20, leatherDarkMat, driverX, yWheel + 0.10, dashCowlZ + 0.04, -0.06);
    addIntBox(0.026, 0.115, 0.18, leatherDarkMat, driverX - 0.165, yWheel + 0.048, dashCowlZ + 0.04, 0, 0, 0.16);
    addIntBox(0.026, 0.115, 0.18, leatherDarkMat, driverX + 0.165, yWheel + 0.048, dashCowlZ + 0.04, 0, 0, -0.16);
    addIntBox(dashW * 0.34, 0.016, 0.12, carbonMat, p.cabinHalfW * 0.34, yWheel + 0.062, dashCowlZ - 0.02, 0.05);

    if (opts.dashboardCluster) {
      const clusterMat = trackMat(new THREE.MeshBasicMaterial({ map: opts.dashboardCluster.texture }));
      const clusterPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.30, 0.10)), clusterMat);
      clusterPlane.position.set(driverX, yWheel + 0.03, dashCowlZ + 0.085);
      clusterPlane.rotation.x = -0.12;
      bodyTiltGroup.add(clusterPlane);
    }

    // Circular Turbine AC Air Vents (1 Left of Steering Wheel + Twin Center Console Vents!)
    const addTurbineVent = (vx: number, vy: number, vz: number, ry: number) => {
      queueStatic(new THREE.CylinderGeometry(0.044, 0.048, 0.085, 20), darkTrimMat, vx, vy, vz - 0.02, Math.PI / 2, ry, 0);
      queueStatic(new THREE.TorusGeometry(0.042, 0.006, 10, 22), brushedMetalMat, vx, vy, vz + 0.022, 0, ry, 0);
      queueStatic(new THREE.TorusGeometry(0.035, 0.0032, 8, 22), gloveOrangeMat, vx, vy, vz + 0.025, 0, ry, 0);
      queueStatic(new THREE.CircleGeometry(0.037, 18), wheelWellMat, vx, vy, vz + 0.016, 0, ry, 0);
      for (let bi = 0; bi < 6; bi++) {
        const ang = (bi * Math.PI) / 3;
        queueStatic(new THREE.BoxGeometry(0.064, 0.004, 0.014), darkTrimMat, vx, vy, vz + 0.02, 0, ry, ang);
      }
      queueStatic(new THREE.CylinderGeometry(0.005, 0.013, 0.018, 12), brushedMetalMat, vx, vy, vz + 0.024, Math.PI / 2, ry, 0);
    };
    addTurbineVent(driverX - 0.21, yWheel + 0.01, dashCowlZ + 0.082, 0.16);
    addTurbineVent(driverX + 0.23, yWheel + 0.005, dashCowlZ + 0.088, -0.1);
    addTurbineVent(driverX + 0.345, yWheel + 0.005, dashCowlZ + 0.088, -0.14);

    // Steering Column Stalk & Multifunction Steering Wheel (Carbon Top/Bottom + Tan Perforated Leather Side Grips + Paddles)
    const colLen = Math.max(0.14, wheelZ - dashCowlZ + 0.04);
    queueStatic(
      new THREE.CylinderGeometry(0.032, 0.038, colLen, 12),
      darkTrimMat,
      driverX,
      yWheel - 0.024,
      (dashCowlZ + wheelZ) * 0.5,
      Math.PI / 2 - 0.2,
      0,
      0
    );

    steeringWheel.position.set(driverX, yWheel, wheelZ);
    steeringWheel.rotation.x = -0.21;

    const wheelR = 0.138;
    const tubeR = 0.0185;
    const topArc = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelR, tubeR, 16, 32, Math.PI * 0.44)), carbonMat);
    topArc.rotation.z = Math.PI * 0.28;
    steeringWheel.add(topArc);

    const botArc = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelR, tubeR, 16, 32, Math.PI * 0.44)), carbonMat);
    botArc.rotation.z = -Math.PI * 0.72;
    steeringWheel.add(botArc);

    const leftGripArc = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelR, tubeR * 1.07, 16, 32, Math.PI * 0.58)), leatherTanMat);
    leftGripArc.rotation.z = Math.PI * 0.71;
    steeringWheel.add(leftGripArc);

    const rightGripArc = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelR, tubeR * 1.07, 16, 32, Math.PI * 0.58)), leatherTanMat);
    rightGripArc.rotation.z = -Math.PI * 0.29;
    steeringWheel.add(rightGripArc);

    const topBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.036, 0.04)), gloveOrangeMat);
    topBand.position.set(0, wheelR, 0);
    steeringWheel.add(topBand);

    const hub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.045, 0.05, 0.032, 20)), leatherDarkMat);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.008;
    steeringWheel.add(hub);

    const hubRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.045, 0.0045, 8, 22)), brushedMetalMat);
    hubRing.position.z = 0.024;
    steeringWheel.add(hubRing);

    const spokeLeft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.086, 0.036, 0.018)), darkTrimMat);
    spokeLeft.position.set(-0.082, -0.008, 0.004);
    steeringWheel.add(spokeLeft);

    const spokeRight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.086, 0.036, 0.018)), darkTrimMat);
    spokeRight.position.set(0.082, -0.008, 0.004);
    steeringWheel.add(spokeRight);

    const spokeBottom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.092, 0.018)), darkTrimMat);
    spokeBottom.position.set(0, -0.082, 0.004);
    steeringWheel.add(spokeBottom);

    for (const sx of [-1, 1]) {
      const btnPod = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 10)), brushedMetalMat);
      btnPod.rotation.x = Math.PI / 2;
      btnPod.position.set(sx * 0.07, -0.006, 0.015);
      steeringWheel.add(btnPod);
    }
    const startBtn = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 12)), tailMat);
    startBtn.rotation.x = Math.PI / 2;
    startBtn.position.set(0.035, -0.046, 0.014);
    steeringWheel.add(startBtn);

    for (const sx of [-1, 1]) {
      const paddle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.09, 0.007)), brushedMetalMat);
      paddle.position.set(sx * 0.086, 0.018, -0.032);
      paddle.rotation.z = -sx * 0.14;
      steeringWheel.add(paddle);
    }

    // Left 3D Racing-Gloved Hand & Forearm attached directly to steeringWheel (rotates naturally on steer!)
    {
      const lArm = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.036, 0.25, 12)), leatherDarkMat);
      lArm.position.set(-0.20, -0.14, 0.085);
      lArm.rotation.set(0.55, 0.25, -0.46);
      wheelHandGroup.add(lArm);

      const lCuffStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.13, 0.024)), gloveOrangeMat);
      lCuffStripe.position.set(-0.184, -0.105, 0.055);
      lCuffStripe.rotation.set(0.55, 0.25, -0.46);
      wheelHandGroup.add(lCuffStripe);

      const lPalm = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.033, 12, 10)), leatherDarkMat);
      lPalm.scale.set(0.88, 1.15, 0.88);
      lPalm.position.set(-0.142, -0.012, 0.008);
      wheelHandGroup.add(lPalm);

      const lKnuckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.044, 0.022)), gloveOrangeMat);
      lKnuckle.position.set(-0.156, 0.008, 0.024);
      lKnuckle.rotation.z = -0.15;
      wheelHandGroup.add(lKnuckle);

      for (let fi = 0; fi < 4; fi++) {
        const finger = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0075, 0.0085, 0.038, 8)), leatherDarkMat);
        finger.position.set(-0.122, -0.03 + fi * 0.018, -0.014);
        finger.rotation.x = Math.PI / 2;
        finger.rotation.z = 0.35;
        wheelHandGroup.add(finger);
      }
      const lThumb = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.008, 0.0095, 0.036, 8)), gloveOrangeMat);
      lThumb.position.set(-0.124, 0.032, 0.018);
      lThumb.rotation.z = -0.55;
      wheelHandGroup.add(lThumb);

      steeringWheel.add(wheelHandGroup);
    }

    bodyTiltGroup.add(steeringWheel);

    // Gated Aluminum & Carbon Center Console Gear Shifter (Lower-Right Frame!)
    const shifterX = Math.min(0.055, driverX + 0.35);
    const shifterZ = wheelZ + 0.02;
    const shifterY = yWheel - 0.14;

    addIntBox(0.24, 0.06, 0.38, leatherDarkMat, shifterX * 0.65, shifterY - 0.035, shifterZ - 0.02, 0.22);
    addIntBox(0.16, 0.014, 0.18, carbonMat, shifterX, shifterY + 0.004, shifterZ, 0.12);
    addIntBox(0.095, 0.008, 0.115, brushedMetalMat, shifterX, shifterY + 0.013, shifterZ, 0.12);
    for (const gx of [-0.024, 0, 0.024]) {
      addIntBox(0.006, 0.006, 0.082, wheelWellMat, shifterX + gx, shifterY + 0.017, shifterZ, 0.12);
    }
    addIntBox(0.056, 0.006, 0.007, wheelWellMat, shifterX, shifterY + 0.017, shifterZ, 0.12);
    queueStatic(new THREE.CylinderGeometry(0.008, 0.011, 0.085, 10), brushedMetalMat, shifterX, shifterY + 0.052, shifterZ - 0.01, -0.14, 0, 0);
    queueStatic(new THREE.SphereGeometry(0.024, 14, 12), leatherDarkMat, shifterX, shifterY + 0.094, shifterZ - 0.018);
    queueStatic(new THREE.CylinderGeometry(0.016, 0.018, 0.012, 12), brushedMetalMat, shifterX, shifterY + 0.112, shifterZ - 0.02, -0.14, 0, 0);

    // Right 3D Racing-Gloved Hand & Forearm gripping Center Console Gear Shifter
    {
      const rArm = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.029, 0.037, 0.28, 12)), leatherDarkMat);
      rArm.position.set(shifterX + 0.135, shifterY + 0.025, shifterZ + 0.145);
      rArm.rotation.set(0.68, -0.45, 0.44);
      cockpitHandsGroup.add(rArm);

      const rStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.15, 0.026)), gloveOrangeMat);
      rStripe.position.set(shifterX + 0.115, shifterY + 0.055, shifterZ + 0.115);
      rStripe.rotation.set(0.68, -0.45, 0.44);
      cockpitHandsGroup.add(rStripe);

      const rPalm = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.035, 12, 10)), leatherDarkMat);
      rPalm.scale.set(1.05, 0.85, 1.15);
      rPalm.position.set(shifterX + 0.012, shifterY + 0.105, shifterZ - 0.008);
      cockpitHandsGroup.add(rPalm);

      const rKnuckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.016, 0.028)), gloveOrangeMat);
      rKnuckle.position.set(shifterX + 0.008, shifterY + 0.128, shifterZ - 0.022);
      cockpitHandsGroup.add(rKnuckle);

      for (let fi = 0; fi < 4; fi++) {
        const rf = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0075, 0.0085, 0.036, 8)), leatherDarkMat);
        rf.position.set(shifterX - 0.022 + fi * 0.014, shifterY + 0.095, shifterZ - 0.036);
        rf.rotation.x = 0.55;
        cockpitHandsGroup.add(rf);
      }
      bodyTiltGroup.add(cockpitHandsGroup);
    }

    // Left Driver Door Sill Trim, Armrest & Inner A-Pillar Frame + Upper Sun-Visor & Framed Rearview Mirror
    const leftDoorX = -p.cabinHalfW * 0.82;
    addIntBox(0.06, 0.09, 0.72, leatherDarkMat, leftDoorX, p.beltY - 0.04, (dashCowlZ + seatZ) * 0.5);
    addIntBox(0.04, 0.028, 0.55, carbonMat, leftDoorX + 0.015, p.beltY + 0.005, (dashCowlZ + seatZ) * 0.5);

    for (const s of [-1, 1]) {
      const aBotX = s * Math.min(p.cabinHalfW * 0.80, getBodyWidthAtZ(cz0, p) * 0.70);
      const aTopX = s * Math.min(p.cabinHalfW * 0.68, getBodyWidthAtZ(cz1, p) * 0.62);
      const pillarCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(aBotX, p.beltY - 0.02, cz0 + 0.04),
        new THREE.Vector3((aBotX + aTopX) * 0.5, (p.beltY + yRoofFront) * 0.51, (cz0 + cz1) * 0.5 + 0.02),
        new THREE.Vector3(aTopX, yRoofFront - 0.015, cz1 + 0.02),
      ]);
      addMesh(new THREE.TubeGeometry(pillarCurve, 10, 0.026, 8, false), leatherDarkMat, 0, 0, 0, 0, 0, 0, false);
    }

    // Upper Roof Visor Header & Framed Interior Rear-View Mirror (Upper-Right Windshield)
    addIntBox(p.cabinHalfW * 1.32, 0.045, 0.18, leatherDarkMat, 0, yRoofFront - 0.018, cz1 + 0.06, 0.08);
    const rvX = 0.04;
    const rvY = yRoofFront - 0.072;
    const rvZ = cz1 - 0.025;
    queueStatic(new THREE.CylinderGeometry(0.01, 0.012, 0.055, 8), darkTrimMat, rvX, rvY + 0.036, rvZ - 0.01, -0.35, 0, 0);
    queueStatic(new THREE.BoxGeometry(0.22, 0.058, 0.022), darkTrimMat, rvX, rvY, rvZ, -0.05, -0.18, 0);
    queueStatic(new THREE.PlaneGeometry(0.20, 0.044), mirrorGlassMat, rvX - 0.002, rvY, rvZ + 0.013, -0.05, -0.18, 0);
  } else {
    // Sculpted interior silhouette tub + bolstered bucket seats + steering wheel + GT3 roll-cage visible through clear glass
    const seatZ = (cz0 + cz3) * 0.48 + 0.16;
    queueStatic(new THREE.BoxGeometry(p.cabinHalfW * 1.56, 0.08, 1.32), wheelWellMat, 0, 0.42, seatZ - 0.05, 0, 0, 0, false);
    queueStatic(new THREE.BoxGeometry(p.cabinHalfW * 1.48, 0.14, 0.34), darkTrimMat, 0, yWheel - 0.04, (cz0 + cz1) * 0.52, 0.06, 0, 0, false);
    queueStatic(new THREE.TorusGeometry(0.132, 0.019, 8, 18), darkTrimMat, driverX, yWheel, wheelZ, -0.21, 0, 0, false);
    for (const sx of [driverX, -driverX]) {
      queueStatic(createRoundedBoxGeo(0.42, 0.54, 0.10, 0.02, 2), wheelWellMat, sx, 0.76, seatZ + 0.20, -0.18, 0, 0, false);
      queueStatic(createRoundedBoxGeo(0.22, 0.16, 0.08, 0.02, 2), darkTrimMat, sx, 1.02, seatZ + 0.26, -0.12, 0, 0, false);
    }
    if (spec.wingStyle === 'gt3_wing' || hasWideGtAero) {
      const cageZ = seatZ + 0.38;
      const cageMat = spec.id === 'porsche_gt3rs' ? paintMat : darkTrimMat;
      queueStatic(new THREE.CylinderGeometry(0.018, 0.018, 0.92, 8), cageMat, 0, 0.88, cageZ, 0.2, 0, 0.68, false);
      queueStatic(new THREE.CylinderGeometry(0.018, 0.018, 0.92, 8), cageMat, 0, 0.88, cageZ, 0.2, 0, -0.68, false);
      queueStatic(new THREE.CylinderGeometry(0.02, 0.02, p.cabinHalfW * 1.15, 8), cageMat, 0, 1.06, cageZ - 0.08, 0, 0, Math.PI / 2, false);
    }
  }

  // Flush all queued static body/trim/lighting/interior batches into 1 merged mesh per material!
  staticBatches.forEach(({ items }, mat) => {
    if (!items.length) return;
    const mergedGeo = trackGeo(mergeCarGeos(items));
    const mesh = new THREE.Mesh(mergedGeo, mat);
    const isTransparentGlass = mat === clearLensMat || mat === glassMat || mat === sm.glassOpaqueMat;
    mesh.castShadow = !isTransparentGlass;
    mesh.receiveShadow = true;
    if (mat === clearLensMat) mesh.renderOrder = 3;
    bodyTiltGroup.add(mesh);
  });

  // 9. Flush Wide-Stance Rounded Tires + Concave Forged Rims + Extruded Brembo Calipers (Batched!)
  const rimFinishKey = opts.rimFinish || 'silver';
  const rimMat = sm.rimMats[rimFinishKey];
  const tireMat = sm.tireMat;
  const sidewallMat = sm.sidewallMat;
  const rotorMat = isHeroCar
    ? trackMat(
        new THREE.MeshStandardMaterial({
          map: assets.rotorTex,
          normalMap: assets.rotorNormal,
          normalScale: new THREE.Vector2(1.1, 1.1),
          color: 0xffffff,
          roughness: 0.18,
          metalness: 0.96,
          envMapIntensity: 2.25,
          emissive: 0xff3b00,
          emissiveIntensity: 0,
        })
      )
    : sm.rotorMat;
  const activeCaliperHex = (upg.caliperColor && upg.caliperColor.trim()) || spec.caliperColor;
  let caliperMat = sm.caliperMats.get(activeCaliperHex);
  if (!caliperMat) {
    caliperMat = new THREE.MeshStandardMaterial({
      color: activeCaliperHex,
      roughness: 0.16,
      metalness: 0.54,
      envMapIntensity: 1.85,
    });
    sm.caliperMats.set(activeCaliperHex, caliperMat);
  }

  const wr = p.wheelR;
  const tireRadSegs = p.isBedouin ? (isHeroCar ? 64 : 30) : isHeroCar ? 80 : 32;
  const rimRadSegs = isHeroCar ? 56 : 22;
  const wheels: WheelAssembly[] = [];

  for (const sx of [-1, 1] as const) {
    for (const isFront of [true, false]) {
      const zPos = isFront ? p.wf : p.wr;
      const flankW = getBodyWidthAtZ(zPos, p);
      const tireW = p.isBedouin ? 0.31 : isFront ? 0.27 : 0.32;
      const xPos = sx * (flankW - tireW * 0.44 + (hasWideGtAero ? 0.052 : 0));

      const steerPivot = new THREE.Group();
      steerPivot.position.set(xPos, wr, zPos);

      const suspPivot = new THREE.Group();
      steerPivot.add(suspPivot);

      const spinGroup = new THREE.Group();
      suspPivot.add(spinGroup);

      const tireMesh = new THREE.Mesh(trackGeo(createRoundedTireGeo(wr, tireW, tireRadSegs)), tireMat);
      tireMesh.castShadow = true;
      tireMesh.receiveShadow = true;
      spinGroup.add(tireMesh);

      if (isHeroCar) {
        const sidewallMesh = new THREE.Mesh(
          trackGeo(createSidewallOverlayGeo(wr, tireW, sx, tireRadSegs)),
          sidewallMat
        );
        spinGroup.add(sidewallMesh);
      }

      // Batch wheel dark trim (inner barrel + ventilated rotor edge + stepped bead seat)
      const wheelDarkItems: [THREE.BufferGeometry, THREE.Matrix4][] = [
        [new THREE.CylinderGeometry(wr * 0.722, wr * 0.722, tireW * 0.92, rimRadSegs, 1, true), composeMat(0, 0, 0, 0, 0, Math.PI / 2)],
        [new THREE.CylinderGeometry(wr * 0.29, wr * 0.31, 0.05, 20), composeMat(sx * (tireW * 0.13), 0, 0, 0, 0, Math.PI / 2)],
        [new THREE.TorusGeometry(wr * 0.60, 0.011, 6, rimRadSegs), composeMat(sx * (tireW * 0.11), 0, 0, 0, Math.PI / 2, 0)],
      ];
      spinGroup.add(new THREE.Mesh(trackGeo(mergeCarGeos(wheelDarkItems)), darkTrimMat));

      const wheelRimItems: [THREE.BufferGeometry, THREE.Matrix4][] = [
        [new THREE.TorusGeometry(wr * 0.71, 0.021, 12, rimRadSegs), composeMat(sx * (tireW * 0.455), 0, 0, 0, Math.PI / 2, 0)],
        [new THREE.TorusGeometry(wr * 0.65, 0.013, 8, rimRadSegs), composeMat(sx * (tireW * 0.36), 0, 0, 0, Math.PI / 2, 0)],
        [new THREE.CylinderGeometry(0.088, 0.112, 0.048, 22), composeMat(sx * (tireW * 0.25), 0, 0, 0, 0, Math.PI / 2)],
      ];

      // Brand-distinct forged wheel designs: Y-Spoke (Lambo/Audi/BMW), Turbine (AMG/McLaren), Multi-Mesh (GT3/BBS), Deep-Dish (Muscle), Five-Spoke (Ferrari)
      const isYSpoke = spec.rimStyle === 'y_spoke';
      const isTurbine = spec.rimStyle === 'turbine';
      const isMultiMesh = spec.rimStyle === 'multi_mesh';
      const isDeepMuscle = spec.rimStyle === 'deep_muscle';
      const spokeCount = isYSpoke ? 5 : isTurbine ? 9 : isMultiMesh ? 10 : isDeepMuscle ? 5 : 5;

      const spokeGeo = isYSpoke
        ? createYSpokeGeo(wr * 0.68, 0.036, 0.022, 0.25)
        : isTurbine
        ? createTurbineSpokeGeo(wr * 0.68, 0.040, 0.024, 0.021, -1)
        : isMultiMesh
        ? createSculptedRimSpokeGeo(wr * 0.68, 0.026, 0.014, 0.020)
        : createSculptedRimSpokeGeo(
            wr * 0.68,
            isDeepMuscle ? 0.068 : 0.038,
            isDeepMuscle ? 0.034 : 0.022,
            0.024
          );

      const useTwinSpoke = p.is458 && spec.rimStyle === 'five_spoke';
      const twinSpread = 0.088;
      const spokeX = isDeepMuscle ? sx * (tireW * 0.23) : sx * (tireW * 0.295);
      for (let k = 0; k < spokeCount; k++) {
        const ang = (k * Math.PI * 2) / spokeCount;
        const dishTilt = -sx * (isDeepMuscle ? (isFront ? 0.22 : 0.28) : isFront ? 0.16 : 0.22);
        if (useTwinSpoke) {
          for (const dAng of [-twinSpread, twinSpread]) {
            wheelRimItems.push([spokeGeo, composeMat(spokeX, 0, 0, -(ang + dAng), 0, dishTilt)]);
          }
        } else if (isMultiMesh) {
          for (const dAng of [-0.075, 0.075]) {
            wheelRimItems.push([spokeGeo, composeMat(spokeX, 0, 0, -(ang + dAng), 0, dishTilt)]);
          }
        } else {
          wheelRimItems.push([spokeGeo, composeMat(spokeX, 0, 0, -ang, 0, dishTilt)]);
        }
      }
      if (isDeepMuscle) {
        // Stepped deep outer barrel dish ring
        wheelRimItems.push([
          new THREE.CylinderGeometry(wr * 0.70, wr * 0.70, tireW * 0.26, rimRadSegs, 1, true),
          composeMat(sx * (tireW * 0.34), 0, 0, 0, 0, Math.PI / 2),
        ]);
      }
      const rimMesh = new THREE.Mesh(trackGeo(mergeCarGeos(wheelRimItems)), rimMat);
      rimMesh.castShadow = true;
      rimMesh.receiveShadow = true;
      spinGroup.add(rimMesh);

      const wheelChromeItems: [THREE.BufferGeometry, THREE.Matrix4][] = [
        [new THREE.TorusGeometry(wr * 0.722, 0.0068, 8, rimRadSegs), composeMat(sx * (tireW * 0.472), 0, 0, 0, Math.PI / 2, 0)],
        [new THREE.TorusGeometry(0.052, 0.006, 8, 20), composeMat(sx * (tireW * 0.284), 0, 0, 0, Math.PI / 2, 0)],
        // Forged 6-hex billet centerlock nut
        [new THREE.CylinderGeometry(0.028, 0.032, 0.018, 6), composeMat(sx * (tireW * 0.302), 0, 0, 0, 0, Math.PI / 2)],
      ];
      const lugGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.034, 8);
      for (let lb = 0; lb < 5; lb++) {
        const lAng = (lb * Math.PI * 2) / 5;
        wheelChromeItems.push([
          lugGeo,
          composeMat(sx * (tireW * 0.284), Math.sin(lAng) * 0.078, Math.cos(lAng) * 0.078, 0, 0, Math.PI / 2),
        ]);
        if (isHeroCar) {
          // Radial 2-piece floating brake rotor hat mounting bolts
          wheelChromeItems.push([
            new THREE.CylinderGeometry(0.0055, 0.0055, 0.028, 6),
            composeMat(sx * (tireW * 0.118), Math.sin(lAng + 0.31) * (wr * 0.24), Math.cos(lAng + 0.31) * (wr * 0.24), 0, 0, Math.PI / 2),
          ]);
        }
      }
      if (isDeepMuscle || p.isBedouin) {
        // Forged beadlock / 3-piece split-rim perimeter bolts
        const boltCount = p.isBedouin ? 14 : 10;
        const boltR = p.isBedouin ? wr * 0.708 : wr * 0.675;
        const boltX = sx * (tireW * (p.isBedouin ? 0.476 : 0.445));
        for (let bi = 0; bi < boltCount; bi++) {
          const bAng = (bi * Math.PI * 2) / boltCount;
          wheelChromeItems.push([
            new THREE.CylinderGeometry(0.007, 0.007, 0.014, 6),
            composeMat(boltX, Math.sin(bAng) * boltR, Math.cos(bAng) * boltR, 0, 0, Math.PI / 2),
          ]);
        }
      }
      if (isHeroCar) {
        wheelChromeItems.push([
          new THREE.CylinderGeometry(0.0055, 0.0065, 0.025, 8),
          composeMat(sx * (tireW * 0.405), wr * 0.635, 0, 0, 0, sx * 0.32),
        ]);
      }
      spinGroup.add(new THREE.Mesh(trackGeo(mergeCarGeos(wheelChromeItems)), chromeMat));

      if (p.isBedouin) {
        const beadRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wr * 0.708, 0.024, 8, rimRadSegs)), darkTrimMat);
        beadRing.rotation.y = Math.PI / 2;
        beadRing.position.x = sx * (tireW * 0.464);
        spinGroup.add(beadRing);
      }

      if (isHeroCar) {
        const lugPocketRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.078, 0.012, 8, 22)), wheelWellMat);
        lugPocketRing.rotation.y = Math.PI / 2;
        lugPocketRing.position.x = sx * (tireW * 0.268);
        spinGroup.add(lugPocketRing);
      }

      const centerCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.046, 0.058, 0.046, 18)), caliperMat);
      centerCap.rotation.z = Math.PI / 2;
      centerCap.position.x = sx * (tireW * 0.274);
      spinGroup.add(centerCap);

      const rotorRadius = p.isBedouin ? wr * 0.56 : isHeroCar ? wr * 0.63 : wr * 0.60;
      const rotor = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(rotorRadius, rotorRadius, 0.026, isHeroCar ? 32 : 20)), rotorMat);
      rotor.rotation.z = Math.PI / 2;
      rotor.position.x = sx * (tireW * 0.11);
      spinGroup.add(rotor);

      // High-speed radial motion-blur rim disc (fades in naturally above ~48 km/h to eliminate strobe)
      const blurMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: assets.wheelBlurTex,
          color: opts.rimFinish === 'black' ? 0x3b414c : opts.rimFinish === 'gold' ? 0xebbf5a : 0xf2f6fc,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const blurDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(wr * 0.71, isHeroCar ? 32 : 16)), blurMat);
      blurDisc.rotation.y = sx * (Math.PI / 2);
      blurDisc.position.x = sx * (tireW * 0.355);
      blurDisc.visible = false;
      spinGroup.add(blurDisc);

      // Stationary 6-Piston Monoblock Brembo Caliper + Brake Pad Bridge + Engraved Badge Bar attached to suspension hub
      const caliper = new THREE.Mesh(trackGeo(createBremboCaliperGeo(wr)), caliperMat);
      caliper.rotation.x = isFront ? -0.38 : Math.PI + 0.38;
      caliper.position.set(sx * (tireW * 0.135), 0, 0);
      suspPivot.add(caliper);

      if (isHeroCar) {
        const caliperLogoBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, wr * 0.12, wr * 0.032)), chromeMat);
        caliperLogoBar.position.set(sx * (tireW * 0.188), isFront ? wr * 0.18 : -wr * 0.18, isFront ? wr * 0.44 : -wr * 0.44);
        caliperLogoBar.rotation.x = isFront ? -0.38 : Math.PI + 0.38;
        suspPivot.add(caliperLogoBar);

        const padBridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.078, wr * 0.05, wr * 0.16)), chromeMat);
        padBridge.position.set(sx * (tireW * 0.135), isFront ? wr * 0.22 : -wr * 0.22, isFront ? wr * 0.50 : -wr * 0.50);
        padBridge.rotation.x = isFront ? -0.38 : Math.PI + 0.38;
        suspPivot.add(padBridge);

        // Inner wheel-hub dust shield & coilover suspension strut visible inside wheel well
        const dustShield = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(wr * 0.62, 24)), wheelWellMat);
        dustShield.rotation.y = sx * (Math.PI / 2);
        dustShield.position.set(sx * (tireW * 0.04), 0, 0);
        suspPivot.add(dustShield);

        const strutTube = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.022, wr * 0.92, 10)), chromeMat);
        strutTube.position.set(-sx * (tireW * 0.18), wr * 0.48, 0);
        strutTube.rotation.z = sx * 0.14;
        suspPivot.add(strutTube);

        for (let ci = 0; ci < 4; ci++) {
          const coilRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.036, 0.009, 6, 14)), caliperMat);
          coilRing.rotation.x = Math.PI / 2;
          coilRing.position.set(-sx * (tireW * 0.19) - sx * ci * 0.008, wr * 0.36 + ci * 0.052, 0);
          suspPivot.add(coilRing);
        }
      }

      root.add(steerPivot);
      wheels.push({
        steerPivot,
        suspPivot,
        spinGroup,
        blurDisc,
        blurMat,
        baseY: wr,
        xLocal: xPos,
        zLocal: zPos,
        isFront,
        side: sx,
      });
    }
  }

  // 10. Dual-Stage Exhaust Nitro Flames, Backfire Pops, Grounded Contact Shadow & Dynamic Lights
  const flames: THREE.Mesh[] = [];
  const backfireFlashes: THREE.Mesh[] = [];
  const flameOuterMat = sm.flameOuterMat;
  const flameInnerMat = sm.flameInnerMat;
  const backfireMat = sm.backfireMat;
  const flameList = spec.tripleExhaust
    ? [-rearW * 0.11, 0, rearW * 0.11]
    : spec.centerExhaust
    ? [-rearW * 0.16, rearW * 0.16]
    : [-rearW * 0.54, rearW * 0.54];
  if (isHeroCar) {
    for (const fx of flameList) {
      const outer = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.095, 1.18, 12)), flameOuterMat);
      outer.rotation.x = Math.PI / 2;
      outer.position.set(fx, 0.34, p.zRear + 0.60);
      outer.visible = false;
      bodyTiltGroup.add(outer);
      flames.push(outer);

      const inner = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.048, 0.78, 10)), flameInnerMat);
      inner.rotation.x = Math.PI / 2;
      inner.position.set(fx, 0.34, p.zRear + 0.40);
      inner.visible = false;
      bodyTiltGroup.add(inner);
      flames.push(inner);

      const shockRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.042, 0.011, 6, 14)), flameInnerMat);
      shockRing.position.set(fx, 0.34, p.zRear + 0.28);
      shockRing.visible = false;
      bodyTiltGroup.add(shockRing);
      flames.push(shockRing);

      const pop = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.078, 0.56, 8)), backfireMat);
      pop.rotation.x = Math.PI / 2;
      pop.position.set(fx, 0.34, p.zRear + 0.30);
      pop.visible = false;
      bodyTiltGroup.add(pop);
      backfireFlashes.push(pop);
    }
  }

  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(p.halfW * 2.34, (p.zRear - p.zFront) * 1.12)),
    sm.shadowPlaneMat
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.104;
  root.add(shadowPlane);

  const underglowHex =
    upg.underglowColor === 'red'
      ? 0xff2244
      : upg.underglowColor === 'gold'
        ? 0xffb822
        : upg.underglowColor === 'purple'
          ? 0xb444ff
          : upg.underglowColor === 'green'
            ? 0x18f078
            : upg.underglowColor === 'cyan'
              ? 0x22d8ff
              : 0x2aa6ff;
  const underglow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(p.halfW * 3.2, (p.zRear - p.zFront) * 1.25)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: assets.softGlowTex,
        color: underglowHex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    )
  );
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.108;
  root.add(underglow);

  const headSpots: THREE.SpotLight[] = [];
  const headBeams: THREE.Mesh[] = [];
  const headGroundPools: THREE.Mesh[] = [];
  const headBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: assets.volBeamTex,
      color: opticsPalette.beam,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const headGroundMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: assets.softGlowTex,
      color: opticsPalette.beam,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const tailPointLight: THREE.PointLight | null = null;
  let tailGroundGlow: THREE.Mesh | null = null;
  const exhaustPointLight: THREE.PointLight | null = null;

  if (opts.withLights) {
    for (const s of [-1, 1]) {
      const beamGeo = trackGeo(new THREE.CylinderGeometry(0.10, 1.35, 12, 14, 1, true));
      beamGeo.translate(0, -6, 0);
      beamGeo.rotateX(-Math.PI / 2 + 0.055);
      const beam = new THREE.Mesh(beamGeo, headBeamMat);
      beam.position.set(s * (frontW * 0.6), 0.56, p.zFront - 0.06);
      bodyTiltGroup.add(beam);
      headBeams.push(beam);

      const pool = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.4, 10.2)), headGroundMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(s * (frontW * 0.54), 0.112, p.zFront - 5.2);
      pool.visible = false;
      root.add(pool);
      headGroundPools.push(pool);
    }

    tailGroundGlow = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(p.halfW * 2.8, 2.85)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: assets.softGlowTex,
          color: 0xff1e24,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        })
      )
    );
    tailGroundGlow.rotation.x = -Math.PI / 2;
    tailGroundGlow.position.set(0, 0.114, p.zRear + 0.95);
    root.add(tailGroundGlow);
  }

  let currentWetness = 0;
  let currentDust = 0;
  const basePaintColorObj = paintMat.color.clone();
  const dustColorObj = new THREE.Color(0xc2a478);
  const applySurfaceSheen = () => {
    const w = THREE.MathUtils.clamp(currentWetness, 0, 1);
    const d = THREE.MathUtils.clamp(currentDust, 0, 1) * (1 - w * 0.85);
    paintMat.color.copy(basePaintColorObj).lerp(dustColorObj, d * 0.26);
    paintMat.roughness = baseRoughness - w * 0.06 + d * 0.34;
    if (paintMat instanceof THREE.MeshPhysicalMaterial) {
      paintMat.clearcoat = 1.0 - d * 0.62;
      paintMat.clearcoatRoughness = 0.036 - w * 0.018 + d * 0.32;
    }
  };

  const model = spec.modelUrl
    ? attachCarModel(
        spec,
        bodyTiltGroup,
        root,
        wheels,
        opts.colorHex ?? spec.defaultColor,
        assets.tireTex.anisotropy || 8
      )
    : null;
  if (model) disposables.push(model);

  return {
    group: root,
    bodyTiltGroup,
    paintMaterial: paintMat,
    tailMaterial: tailMat,
    rotorMaterial: rotorMat,
    activeWing,
    steeringWheel,
    wheels,
    flames,
    backfireFlashes,
    headBeams,
    headGroundPools,
    headSpots,
    tailPointLight,
    tailGroundGlow,
    exhaustPointLight,
    underglow,
    cockpitAnchor,
    policeLights,
    setPaintColor: (hex: string) => {
      basePaintColorObj.set(hex);
      model?.setPaintColor(hex);
      applySurfaceSheen();
    },
    setEnvMap: (env: THREE.Texture | null) => {
      const enabled = Boolean(env);
      paintMat.envMapIntensity = enabled ? baseEnvInt : 0;
      if (glassMat !== sm.glassOpaqueMat) {
        glassMat.envMapIntensity = enabled ? 2.25 : 0;
      }
    },
    setNightBeamIntensity: (factor: number) => {
      headBeamMat.opacity = factor * 0.14;
      headBeams.forEach((b) => {
        b.visible = factor > 0.02;
      });
      headGroundMat.opacity = factor * 0.24;
      headGroundPools.forEach((gp) => {
        gp.visible = factor > 0.02;
      });
    },
    setInteriorView: (active: boolean) => {
      model?.setInteriorView(active);
      glassMat.opacity = active ? 0.05 : opts.detailedInterior ? baseGlassOpacity : 0.68;
      cockpitHandsGroup.visible = active;
      wheelHandGroup.visible = active;
    },
    setRainWetness: (wetness: number) => {
      const clamped = THREE.MathUtils.clamp(wetness, 0, 1);
      if (Math.abs(clamped - currentWetness) > 0.01) {
        currentWetness = clamped;
        applySurfaceSheen();
      }
    },
    setDust: (dust: number) => {
      const clamped = THREE.MathUtils.clamp(dust, 0, 1);
      if (Math.abs(clamped - currentDust) > 0.015) {
        currentDust = clamped;
        applySurfaceSheen();
      }
    },
    setTailGlow: (glow: number) => {
      model?.setTailGlow(glow);
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
