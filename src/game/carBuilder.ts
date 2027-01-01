import * as THREE from 'three';
import { attachCarModel } from './carModel';
import {
  createBrakeRotorNormalMap,
  createBrakeRotorTexture,
  createCarbonNormalMap,
  createCarbonTexture,
  createCockpitLeatherTextures,
  createContactShadowTexture,
  createHoneycombGrilleTexture,
  createLicensePlateTexture,
  createMetallicFlakeNormalMap,
  createPoliceDoorCrestTexture,
  createSmokePuffTexture,
  createSoftGlowTexture,
  createTireRoughnessMap,
  createTireRubberGrainNormalMap,
  createTireSidewallTexture,
  createTireTreadNormalMap,
  createTireTreadTexture,
  createVolumetricBeamTexture,
  createWheelBlurTexture,
  DynamicDashboardCluster,
} from './textures';
import { CarSpec, CarUpgrades, DEFAULT_CAR_UPGRADES } from './types';

export const CAR_SCALE = 1.62;
export const LONG_STRETCH = 1.0;

export interface WheelAssembly {
  steerPivot: THREE.Group;
  suspPivot: THREE.Group;
  spinGroup: THREE.Group;
  blurDisc: THREE.Mesh;
  blurMat: THREE.MeshBasicMaterial;
  baseY: number;
  xLocal: number;
  zLocal: number;
  actualRadius?: number;
  tireContactLift?: number;
  /** Free radial distance (car-local units) between the tire tread and the arch roof, measured at load time. */
  archGap?: number;
  contactPatch?: THREE.Mesh;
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
  shadowPlane?: THREE.Mesh;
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
  setBrakeHeat?: (heat: number, color: THREE.Color) => void;
  dispose: () => void;
}

export interface SharedCarMaterials {
  darkTrimMat: THREE.MeshStandardMaterial;
  clearLensMat: THREE.MeshPhysicalMaterial;
  policeRedMat: THREE.MeshStandardMaterial;
  policeBlueMat: THREE.MeshStandardMaterial;
  rotorMat: THREE.MeshStandardMaterial;
  flameOuterMat: THREE.MeshBasicMaterial;
  flameInnerMat: THREE.MeshBasicMaterial;
  backfireMat: THREE.MeshBasicMaterial;
  shadowPlaneMat: THREE.MeshBasicMaterial;
}

export interface SharedCarAssets {
  tireTex: THREE.CanvasTexture;
  tireNormal: THREE.DataTexture;
  tireGrainNormal: THREE.DataTexture;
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
  const tireGrainNormal = createTireRubberGrainNormalMap(anisotropy);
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
    darkTrimMat: new THREE.MeshStandardMaterial({
      color: 0x0e1116,
      roughness: 0.62,
      metalness: 0.08,
      envMapIntensity: 0.36,
    }),
    clearLensMat: new THREE.MeshPhysicalMaterial({
      color: 0xe6f2ff,
      metalness: 0.02,
      roughness: 0.018,
      clearcoat: 1.0,
      clearcoatRoughness: 0.012,
      ior: 1.52,
      reflectivity: 0.78,
      specularIntensity: 0.78,
      envMapIntensity: 0.72,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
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
    rotorMat: new THREE.MeshStandardMaterial({
      map: rotorTex,
      normalMap: rotorNormal,
      normalScale: new THREE.Vector2(1.85, 1.85),
      color: 0xdce2ea,
      roughness: 0.30,
      metalness: 0.85,
      envMapIntensity: 0.68,
      emissive: 0xff3b00,
      emissiveIntensity: 0,
    }),
    flameOuterMat: new THREE.MeshBasicMaterial({
      color: 0xff6a1a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    flameInnerMat: new THREE.MeshBasicMaterial({
      color: 0xfff2c2,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    backfireMat: new THREE.MeshBasicMaterial({
      color: 0xffa52b,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    shadowPlaneMat: new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  };

  return {
    tireTex,
    tireNormal,
    tireGrainNormal,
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
    assets.tireGrainNormal,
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
  const enabled = Boolean(env);
  for (const mat of [m.clearLensMat, m.rotorMat]) {
    if (mat.userData.baseEnvInt === undefined) {
      mat.userData.baseEnvInt = mat.envMapIntensity;
    }
    mat.envMapIntensity = enabled ? (mat.userData.baseEnvInt as number) : 0;
  }
}

export function disposeSharedCarAssets(assets: SharedCarAssets) {
  const m = assets.sharedMats;
  m.darkTrimMat.dispose();
  m.clearLensMat.dispose();
  m.policeRedMat.dispose();
  m.policeBlueMat.dispose();
  m.rotorMat.dispose();
  m.flameOuterMat.dispose();
  m.flameInnerMat.dispose();
  m.backfireMat.dispose();
  m.shadowPlaneMat.dispose();

  assets.tireTex.dispose();
  assets.tireNormal.dispose();
  assets.tireGrainNormal.dispose();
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

/**
 * Builds the GLB-only vehicle rig:
 * - Zero procedural car body, greenhouse, interior, or wheel meshes.
 * - Attaches the real .glb model from public/cars/ directly with calibrated lighting,
 *   exhaust flames, ground contact shadow, police beacons (when needed), and wheel pivots.
 */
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
    onReady?: (group: THREE.Group) => void;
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

  const sm = assets.sharedMats;
  const upg = opts.upgrades ?? DEFAULT_CAR_UPGRADES;
  const isHeroCar = Boolean(opts.detailedInterior || opts.withLights);
  const halfW = spec.width * 0.56;
  const zFront = Math.min(...spec.bodyProfile.map((p) => p[0]));
  const zRear = Math.max(...spec.bodyProfile.map((p) => p[0]));
  const wf = spec.wheelBaseFront;
  const wr = spec.wheelBaseRear;
  const wheelR = spec.wheelRadius;

  const root = new THREE.Group();
  // Uniform scale preserves exact body-to-wheel proportions and prevents oval tire distortion during steering.
  root.scale.setScalar(CAR_SCALE);
  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  // Camera anchor and rich procedural cockpit used ONLY on the player's hero car in interior view.
  // Non-player / distant cars skip interior geometry to minimize mobile draw calls & memory.
  const cockpitAnchor = new THREE.Object3D();
  const cabinFrontZ = Math.min(...spec.cabinProfile.map((p) => p[0]));
  const cabinRearZ = Math.max(...spec.cabinProfile.map((p) => p[0]));
  const cabinTopY = Math.max(...spec.cabinProfile.map((p) => p[1]));
  const cowlZ = cabinFrontZ + 0.14;
  const cowlY = Math.max(0.95, spec.cabinProfile[0][1] + 0.22);
  const cabinW = Math.max(1.22, spec.cabinWidth * 0.82);
  const cabinFloorY = Math.max(0.48, spec.wheelRadius + 0.12);
  const seatY = cabinFloorY + 0.22;
  const driverX = -Math.min(0.34, cabinW * 0.22);
  const driverZ = THREE.MathUtils.clamp(
    cowlZ + Math.max(0.92, (cabinRearZ - cabinFrontZ) * 0.34),
    cabinFrontZ + 0.78,
    cabinRearZ - 0.28
  );
  const cockpitGroup = new THREE.Group();
  cockpitGroup.name = 'ProceduralInteriorCockpit';
  cockpitGroup.visible = false;
  bodyTiltGroup.add(cockpitGroup);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(driverX, cowlY - 0.25, cowlZ + 0.68);
  steeringWheel.rotation.x = -0.26;
  cockpitGroup.add(steeringWheel);

  if (opts.detailedInterior) {
    const interiorMat = (color: number, roughness = 0.72, metalness = 0.04) =>
      trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
    const dashMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x181c24,
        map: assets.leatherDarkTex,
        normalMap: assets.leatherNormal,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughness: 0.72,
        metalness: 0.04,
      })
    );
    const leatherMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1d2027,
        map: assets.leatherDarkTex,
        normalMap: assets.leatherNormal,
        normalScale: new THREE.Vector2(0.78, 0.78),
        roughness: 0.78,
        metalness: 0.03,
      })
    );
    const seamMat = interiorMat(0x3a414d, 0.70, 0.02);
    const metalMat = interiorMat(0x8894a2, 0.28, 0.80);
    const mirrorGlassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xcfe4f8,
        metalness: 0.92,
        roughness: 0.08,
        clearcoat: 0.45,
        envMapIntensity: 0.76,
      })
    );
    const dashTex = opts.dashboardCluster?.texture ?? null;
    const screenMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: dashTex ? 0x0b1118 : 0x102b3d,
        map: dashTex,
        emissiveMap: dashTex,
        emissive: dashTex ? 0xffffff : 0x124260,
        emissiveIntensity: dashTex ? 1.15 : 0.45,
        roughness: 0.25,
        metalness: 0.12,
      })
    );

    const dash = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabinW * 0.96, 0.20, 0.38)),
      dashMat
    );
    dash.position.set(0, cowlY - 0.28, cowlZ + 0.48);
    cockpitGroup.add(dash);

    const dashHood = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabinW * 0.46, 0.04, 0.18)),
      dashMat
    );
    dashHood.position.set(driverX * 0.55, cowlY - 0.13, cowlZ + 0.38);
    cockpitGroup.add(dashHood);

    const instrumentPanel = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(cabinW * 0.40, 0.115)),
      screenMat
    );
    instrumentPanel.position.set(driverX * 0.55, cowlY - 0.195, cowlZ + 0.34);
    instrumentPanel.rotation.x = -0.14;
    cockpitGroup.add(instrumentPanel);

    const centerScreen = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.22, 0.12, 0.02)),
      interiorMat(0x0c2438, 0.2, 0.15)
    );
    centerScreen.position.set(0.08, cowlY - 0.20, cowlZ + 0.33);
    cockpitGroup.add(centerScreen);

    const centerConsole = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.17, Math.max(0.58, driverZ - cowlZ - 0.18))),
      dashMat
    );
    centerConsole.position.set(0.12, cabinFloorY + 0.17, (cowlZ + driverZ) * 0.5);
    cockpitGroup.add(centerConsole);

    // Bucket sports seats with bolsters and headrests
    for (const side of [-1, 1] as const) {
      const sx = side * cabinW * 0.235;
      const seatBase = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(cabinW * 0.34, 0.16, 0.48)),
        leatherMat
      );
      seatBase.position.set(sx, seatY, driverZ + 0.18);
      const seatBack = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(cabinW * 0.32, 0.64, 0.16)),
        leatherMat
      );
      seatBack.position.set(sx, seatY + 0.34, driverZ + 0.43);
      seatBack.rotation.x = -0.09;
      const headrest = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(cabinW * 0.18, 0.19, 0.14)),
        seamMat
      );
      headrest.position.set(sx, seatY + 0.77, driverZ + 0.45);
      cockpitGroup.add(seatBase, seatBack, headrest);
    }

    // Steering wheel rim + center hub + spoke + red 12-o'clock marker (rotates with steeringWheel)
    const rimMesh = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.185, 0.025, 10, 28)),
      leatherMat
    );
    const topStripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.014, 0.034, 0.02)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.4 }))
    );
    topStripe.position.set(0, 0.185, 0.0);
    const steeringHub = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.065, 16)),
      dashMat
    );
    steeringHub.rotation.x = Math.PI / 2;
    const spokeBar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.32, 0.032, 0.024)),
      metalMat
    );
    const spokeLower = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.034, 0.16, 0.024)),
      metalMat
    );
    spokeLower.position.set(0, -0.08, 0);
    steeringWheel.add(rimMesh, topStripe, steeringHub, spokeBar, spokeLower);

    // Side wing mirrors & interior rearview mirror for cockpit immersion
    const rearMirrorBody = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.22, 0.055, 0.03)),
      dashMat
    );
    rearMirrorBody.position.set(0.02, Math.min(cabinTopY - 0.14, cowlY + 0.16), cowlZ + 0.42);
    const rearMirrorGlass = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(0.20, 0.044)),
      mirrorGlassMat
    );
    rearMirrorGlass.position.set(0.02, Math.min(cabinTopY - 0.14, cowlY + 0.16), cowlZ + 0.438);
    cockpitGroup.add(rearMirrorBody, rearMirrorGlass);

    for (const side of [-1, 1] as const) {
      const door = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.075, 0.34, Math.max(0.85, cabinRearZ - cabinFrontZ - 0.45))),
        dashMat
      );
      door.position.set(side * cabinW * 0.47, cabinFloorY + 0.42, (cabinFrontZ + cabinRearZ) * 0.5);
      const sideHousing = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.16, 0.095, 0.08)),
        dashMat
      );
      sideHousing.position.set(side * (halfW * 0.98), cowlY - 0.08, cowlZ + 0.36);
      const sideGlass = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(0.135, 0.074)),
        mirrorGlassMat
      );
      sideGlass.position.set(side * (halfW * 0.98), cowlY - 0.08, cowlZ + 0.405);
      cockpitGroup.add(door, sideHousing, sideGlass);
    }
  }

  // Place the interior camera at the driver's eye point, looking forward through the windshield.
  cockpitAnchor.position.set(driverX, Math.min(cabinTopY - 0.22, seatY + 0.72), driverZ - 0.06);
  cockpitAnchor.name = 'CockpitCameraAnchor';
  cockpitAnchor.userData.seatY = seatY;
  bodyTiltGroup.add(cockpitAnchor);

  // 4 physical WheelAssembly rigs populated by GLB wheel nodes in attachCarModel
  const sharedBlurGeo = trackGeo(new THREE.PlaneGeometry(2, 2));
  const sharedTirePatchGeo = trackGeo(new THREE.PlaneGeometry(0.66, 0.92));
  sharedTirePatchGeo.rotateX(-Math.PI / 2);
  const wheelPatchMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: assets.contactShadowTex,
      transparent: true,
      opacity: 0.80,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const wheels: WheelAssembly[] = [];
  // Keep render-wheel indices aligned with VehiclePhysicsSolver's wheel layout:
  // front-left, front-right, rear-left, rear-right. The previous side-first
  // iteration produced front-left, rear-left, front-right, rear-right, so
  // Ackermann steering and per-wheel suspension/spin could be applied to the
  // wrong visible wheels.
  for (const isFront of [true, false]) {
    for (const side of [-1, 1] as const) {
      const zLocal = isFront ? wf : wr;
      const xLocal = side * (halfW - 0.16);

      const steerPivot = new THREE.Group();
      steerPivot.position.set(xLocal, wheelR, zLocal);

      const suspPivot = new THREE.Group();
      steerPivot.add(suspPivot);

      const spinGroup = new THREE.Group();
      suspPivot.add(spinGroup);

      const blurMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: assets.wheelBlurTex,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const blurDisc = new THREE.Mesh(sharedBlurGeo, blurMat);
      blurDisc.rotation.y = side * (Math.PI / 2);
      blurDisc.position.set(side * 0.12, 0, 0);
      blurDisc.scale.setScalar(wheelR * 0.7);
      blurDisc.visible = false;
      spinGroup.add(blurDisc);

      // Grounded tire contact patch AO ellipse directly beneath each wheel
      const contactPatch = new THREE.Mesh(sharedTirePatchGeo, wheelPatchMat);
      contactPatch.position.set(0, -wheelR + 0.012, 0);
      contactPatch.renderOrder = 2;
      steerPivot.add(contactPatch);

      root.add(steerPivot);
      wheels.push({
        steerPivot,
        suspPivot,
        spinGroup,
        blurDisc,
        blurMat,
        baseY: wheelR,
        xLocal,
        zLocal,
        actualRadius: wheelR,
        contactPatch,
        isFront,
        side,
      });
    }
  }

  // Optional rooftop emergency strobe lightbar for police interceptors
  let policeLights: BuiltCar['policeLights'] | undefined;
  if (opts.policeLivery) {
    const policeRedMat = trackMat(sm.policeRedMat.clone());
    const policeBlueMat = trackMat(sm.policeBlueMat.clone());
    const barY = Math.max(spec.cabinProfile[1][1], spec.cabinProfile[2][1]) + 0.055;
    const barZ = (spec.cabinProfile[1][0] + spec.cabinProfile[2][0]) * 0.5;
    const barW = Math.min(1.18, spec.cabinWidth * 0.84);

    const barBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(barW, 0.024, 0.16)),
      sm.darkTrimMat
    );
    barBase.position.set(0, barY - 0.015, barZ);
    bodyTiltGroup.add(barBase);

    const redPod = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(barW * 0.44, 0.042, 0.14)),
      policeRedMat
    );
    redPod.position.set(-barW * 0.25, barY + 0.01, barZ);
    bodyTiltGroup.add(redPod);

    const bluePod = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(barW * 0.44, 0.042, 0.14)),
      policeBlueMat
    );
    bluePod.position.set(barW * 0.25, barY + 0.01, barZ);
    bodyTiltGroup.add(bluePod);

    const redHalo = new THREE.Sprite(
      trackMat(
        new THREE.SpriteMaterial({
          map: assets.softGlowTex,
          color: 0xff2233,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    redHalo.position.set(-barW * 0.27, barY + 0.05, barZ);
    redHalo.scale.set(1.15, 0.95, 1);
    bodyTiltGroup.add(redHalo);

    const blueHalo = new THREE.Sprite(
      trackMat(
        new THREE.SpriteMaterial({
          map: assets.softGlowTex,
          color: 0x2288ff,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    blueHalo.position.set(barW * 0.27, barY + 0.05, barZ);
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
    wigwagL.position.set(-halfW * 0.62, 0.56, zFront - 0.08);
    wigwagL.scale.set(0.95, 0.8, 1);
    bodyTiltGroup.add(wigwagL);

    const wigwagR = new THREE.Sprite(wwRMat);
    wigwagR.position.set(halfW * 0.62, 0.56, zFront - 0.08);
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
  }

  // Nitro exhaust flames & backfire flashes (hero / race cars)
  const flames: THREE.Mesh[] = [];
  const backfireFlashes: THREE.Mesh[] = [];
  const flameOffsets = spec.tripleExhaust
    ? [-halfW * 0.14, 0, halfW * 0.14]
    : spec.centerExhaust
      ? [-halfW * 0.18, halfW * 0.18]
      : [-halfW * 0.54, halfW * 0.54];
  if (isHeroCar) {
    for (const fx of flameOffsets) {
      const outer = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.105, 0.96, 18, 3, true)),
        sm.flameOuterMat
      );
      outer.rotation.x = Math.PI / 2;
      outer.position.set(fx, 0.34, zRear + 0.52);
      outer.visible = false;
      bodyTiltGroup.add(outer);
      flames.push(outer);

      const inner = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.052, 0.66, 16, 3, true)),
        sm.flameInnerMat
      );
      inner.rotation.x = Math.PI / 2;
      inner.position.set(fx, 0.34, zRear + 0.34);
      inner.visible = false;
      bodyTiltGroup.add(inner);
      flames.push(inner);

      const pop = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.082, 0.48, 14, 2, true)),
        sm.backfireMat
      );
      pop.rotation.x = Math.PI / 2;
      pop.position.set(fx, 0.34, zRear + 0.26);
      pop.visible = false;
      bodyTiltGroup.add(pop);
      backfireFlashes.push(pop);
    }
  }

  // Ground contact shadow + underglow (height dynamically tracks exact road layer in engine.ts)
  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(halfW * 2.48, (zRear - zFront) * 1.2)),
    sm.shadowPlaneMat
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.135;
  shadowPlane.renderOrder = 1;
  shadowPlane.userData.contactShadow = true;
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
    trackGeo(new THREE.PlaneGeometry(halfW * 3.1, (zRear - zFront) * 1.24)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: assets.softGlowTex,
        color: underglowHex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    )
  );
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.14;
  underglow.renderOrder = 2;
  underglow.visible = isHeroCar;
  root.add(underglow);

  // Forward-only headlights placed strictly ahead of the front bumper (-Z nose).
  // Both SpotLights and soft ground projection pools lie exclusively ahead of frontNoseZ so zero light spills behind the car.
  const headSpots: THREE.SpotLight[] = [];
  const headBeams: THREE.Mesh[] = [];
  const headGroundPools: THREE.Mesh[] = [];
  const targetLen = spec.targetLengthM ?? Math.abs(spec.wheelBaseRear - spec.wheelBaseFront) + 1.8;
  const frontNoseZ = Math.min(zFront, -targetLen * 0.5);
  const beamHex =
    upg.headlightTint === 'ice_blue'
      ? 0xb8e4ff
      : upg.headlightTint === 'amber_gt'
        ? 0xffc668
        : 0xf4f8ff;
  const beamColor = new THREE.Color(beamHex);
  const headBeamMat = trackMat(new THREE.MeshStandardMaterial({
    color: beamHex, emissive: beamHex, emissiveIntensity: 0,
    metalness: 0, roughness: 0.14,
  }));
  const headGroundMat = trackMat(new THREE.MeshBasicMaterial({
    map: assets.volBeamTex,
    color: beamHex,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  const headVolMat = trackMat(new THREE.MeshBasicMaterial({
    map: assets.volBeamTex,
    color: beamHex,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const headPoolGeo = opts.withLights
    ? trackGeo(new THREE.PlaneGeometry(7.8, 44).rotateX(-Math.PI / 2))
    : null;
  // Open-ended tapered volumetric light shaft stretching ahead of each headlamp lens
  const headConeGeo = opts.withLights
    ? (() => {
        const g = new THREE.CylinderGeometry(0.18, 2.35, 19.5, 16, 1, true);
        g.rotateX(Math.PI / 2);
        g.translate(0, 0, -9.75);
        return trackGeo(g);
      })()
    : null;
  for (const side of [-1, 1]) {
    const lampX = side * halfW * 0.64;
    const lampY = Math.max(0.58, spec.wheelRadius + 0.22);
    const lampZ = frontNoseZ - 0.05;
    // No box "lens" mesh in front of the lamps any more: the car model's own headlamps glow instead.

    if (opts.withLights) {
      // Realistic low-beam profile: broad road coverage, controlled falloff, and a down-aimed reach.
      // Keep the beam local to the player car to avoid excessive mobile GPU lighting cost.
      const spot = new THREE.SpotLight(beamHex, 0, 112, 0.56, 0.74, 1.62);
      spot.position.set(lampX, lampY + 0.06, lampZ - 0.16);
      spot.castShadow = false;
      spot.target.position.set(lampX * 0.72, -0.72, lampZ - 42);
      root.add(spot, spot.target);
      headSpots.push(spot);

      if (headPoolGeo) {
        const pool = new THREE.Mesh(headPoolGeo, headGroundMat);
        // Wide overlapping dual beam pools illuminate both lanes & curbs naturally ahead of the car.
        pool.position.set(lampX * 0.72, 0.095, lampZ - 21.8);
        pool.rotation.y = side * -0.055;
        pool.visible = false;
        pool.renderOrder = 2;
        root.add(pool);
        headGroundPools.push(pool);
      }

      if (headConeGeo) {
        const cone = new THREE.Mesh(headConeGeo, headVolMat);
        cone.position.set(lampX, lampY + 0.02, lampZ - 0.14);
        cone.rotation.x = -0.045; // pitched slightly down onto the tarmac
        cone.rotation.y = side * -0.04;
        cone.visible = false;
        cone.renderOrder = 3;
        root.add(cone);
        headBeams.push(cone);
      }
    }
  }
  const tailGroundGlow: THREE.Mesh | null = null;

  // Telemetry material handles forwarded cleanly to the GLB controller
  const paintMaterial = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: opts.colorHex ?? spec.defaultColor,
      metalness: 0.24,
      roughness: 0.22,
      clearcoat: 0.84,
      clearcoatRoughness: 0.06,
      reflectivity: 0.65,
      envMapIntensity: opts.lightweightPaint ? 0.44 : 0.58,
    })
  );
  const tailMaterial = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b0000 }));
  const rotorMaterial = trackMat(sm.rotorMat.clone());

  const model = attachCarModel(
    spec,
    bodyTiltGroup,
    root,
    wheels,
    opts.colorHex ?? spec.defaultColor,
    assets.tireTex.anisotropy || 8,
    Boolean(opts.lightweightPaint),
    assets,
    opts.rimFinish ?? 'silver',
    isHeroCar
      ? (readyRoot: THREE.Group) => {
          readyRoot.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) o.frustumCulled = false;
          });
          opts.onReady?.(readyRoot);
        }
      : opts.onReady,
    isHeroCar ? rotorMaterial : undefined,
    isHeroCar ? upg.windowTint : undefined,
    isHeroCar ? (upg.caliperColor || undefined) : undefined
  );
  disposables.push(model);

  let currentWetness = 0;
  let currentBeamAmount = -1;
  let currentDust = 0;

  return {
    group: root,
    bodyTiltGroup,
    paintMaterial,
    tailMaterial,
    rotorMaterial,
    activeWing: null,
    steeringWheel,
    wheels,
    flames,
    backfireFlashes,
    headBeams,
    headGroundPools,
    headSpots,
    tailPointLight: null,
    tailGroundGlow,
    exhaustPointLight: null,
    underglow,
    shadowPlane,
    cockpitAnchor,
    policeLights,
    setPaintColor: (hex: string) => {
      paintMaterial.color.set(hex);
      model.setPaintColor(hex);
    },
    setEnvMap: (env: THREE.Texture | null) => {
      model.setEnvMap(Boolean(env));
    },
    setNightBeamIntensity: (factor: number) => {
      const amount = THREE.MathUtils.clamp(factor, 0, 1);
      if (Math.abs(amount - currentBeamAmount) < 0.005) return;
      currentBeamAmount = amount;
      for (const spot of headSpots) {
        spot.intensity = amount * 145;
        spot.visible = amount > 0.02;
      }
      headBeamMat.emissiveIntensity = amount * 2.8;
      headBeamMat.color.setRGB(
        beamColor.r * (0.86 + amount * 0.14),
        beamColor.g * (0.86 + amount * 0.14),
        beamColor.b * (0.86 + amount * 0.14)
      );
      headGroundMat.opacity = amount * 0.50;
      headVolMat.opacity = amount * 0.055;
      const showPools = amount > 0.04;
      for (const pool of headGroundPools) pool.visible = showPools;
      for (const cone of headBeams) cone.visible = showPools;
    },
    setInteriorView: (active: boolean) => {
      cockpitGroup.visible = active && Boolean(opts.detailedInterior) && !model.hasOwnInterior?.();
      model.setInteriorView(active);
    },
    setRainWetness: (wetness: number) => {
      const clamped = THREE.MathUtils.clamp(wetness, 0, 1);
      if (Math.abs(clamped - currentWetness) > 0.01) {
        currentWetness = clamped;
        model.setSurfaceState(currentWetness, currentDust);
      }
    },
    setDust: (dust: number) => {
      const clamped = THREE.MathUtils.clamp(dust, 0, 1);
      if (Math.abs(clamped - currentDust) > 0.015) {
        currentDust = clamped;
        model.setSurfaceState(currentWetness, currentDust);
      }
    },
    setTailGlow: (glow: number) => {
      model.setTailGlow(glow);
    },
    setBrakeHeat: (heat: number, color: THREE.Color) => {
      model.setBrakeHeat(heat, color);
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
