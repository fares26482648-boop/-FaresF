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

export const CAR_SCALE = 1.0;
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
      color: 0x0b0d12,
      roughness: 0.44,
      metalness: 0.32,
      envMapIntensity: 0.55,
    }),
    clearLensMat: new THREE.MeshPhysicalMaterial({
      color: 0xecf8ff,
      metalness: 0.14,
      roughness: 0.03,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 0.95,
      transparent: true,
      opacity: 0.32,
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
      normalScale: new THREE.Vector2(1.45, 1.45),
      color: 0xffffff,
      roughness: 0.13,
      metalness: 0.98,
      envMapIntensity: 1.15,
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
  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  // Camera anchor and a lightweight procedural cockpit used only in interior view.
  // The imported GLB exterior remains untouched and the cockpit is hidden in all exterior views.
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

  const interiorMat = (color: number, roughness = 0.72, metalness = 0.04) =>
    trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  const dashMat = interiorMat(0x171b22, 0.58);
  const leatherMat = interiorMat(0x17191d, 0.82);
  const seamMat = interiorMat(0x343a43, 0.72);
  const metalMat = interiorMat(0x747e89, 0.32, 0.72);
  const screenMat = interiorMat(0x102b3d, 0.28, 0.18);
  const dash = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(cabinW * 0.94, 0.19, 0.34)),
    dashMat
  );
  dash.position.set(0, cowlY - 0.28, cowlZ + 0.48);
  cockpitGroup.add(dash);

  const instrumentPanel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(cabinW * 0.42, 0.105, 0.025)),
    screenMat
  );
  instrumentPanel.position.set(0, cowlY - 0.20, cowlZ + 0.285);
  cockpitGroup.add(instrumentPanel);

  const centerConsole = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.16, Math.max(0.58, driverZ - cowlZ - 0.2))),
    dashMat
  );
  centerConsole.position.set(0.12, cabinFloorY + 0.17, (cowlZ + driverZ) * 0.5);
  cockpitGroup.add(centerConsole);

  // Two front seats, with separate cushions, backs and headrests.
  for (const side of [-1, 1] as const) {
    const sx = side * cabinW * 0.235;
    const seatBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabinW * 0.34, 0.16, 0.48)),
      leatherMat
    );
    seatBase.position.set(sx, seatY, driverZ + 0.18);
    const seatBack = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabinW * 0.32, 0.62, 0.16)),
      leatherMat
    );
    seatBack.position.set(sx, seatY + 0.34, driverZ + 0.43);
    seatBack.rotation.x = -0.08;
    const headrest = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabinW * 0.18, 0.19, 0.14)),
      seamMat
    );
    headrest.position.set(sx, seatY + 0.76, driverZ + 0.45);
    cockpitGroup.add(seatBase, seatBack, headrest);
  }

  const cockpitSteeringWheel = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.19, 0.026, 10, 28)),
    metalMat
  );
  cockpitSteeringWheel.position.set(driverX, cowlY - 0.27, cowlZ + 0.70);
  cockpitSteeringWheel.rotation.y = 0;
  cockpitGroup.add(cockpitSteeringWheel);
  const steeringHub = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.07, 16)),
    dashMat
  );
  steeringHub.rotation.x = Math.PI / 2;
  steeringHub.position.copy(cockpitSteeringWheel.position);
  cockpitGroup.add(steeringHub);

  // Door-top trims and inner door cards stay within the cabin width.
  for (const side of [-1, 1] as const) {
    const door = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.075, 0.34, Math.max(0.85, cabinRearZ - cabinFrontZ - 0.45))),
      dashMat
    );
    door.position.set(side * cabinW * 0.47, cabinFloorY + 0.42, (cabinFrontZ + cabinRearZ) * 0.5);
    cockpitGroup.add(door);
  }

  // Place the interior camera at the driver's eye point, looking forward through the windshield.
  cockpitAnchor.position.set(driverX, Math.min(cabinTopY - 0.22, seatY + 0.72), driverZ - 0.04);
  bodyTiltGroup.add(cockpitAnchor);

  // 4 physical WheelAssembly rigs populated by GLB wheel nodes in attachCarModel
  const sharedBlurGeo = trackGeo(new THREE.PlaneGeometry(2, 2));
  const sharedTirePatchGeo = trackGeo(new THREE.PlaneGeometry(0.66, 0.92));
  sharedTirePatchGeo.rotateX(-Math.PI / 2);
  const wheelPatchMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: assets.contactShadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const wheels: WheelAssembly[] = [];
  for (const side of [-1, 1] as const) {
    for (const isFront of [true, false]) {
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
    trackGeo(new THREE.PlaneGeometry(halfW * 2.38, (zRear - zFront) * 1.16)),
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
  root.add(underglow);

  // Night headlight volumetric beams & ground light pools
  const beamColor =
    upg.headlightTint === 'ice_blue'
      ? 0x7fd8ff
      : upg.headlightTint === 'amber_gt'
        ? 0xffc84a
        : 0xfff8e6;
  const headSpots: THREE.SpotLight[] = [];
  const headBeams: THREE.Mesh[] = [];
  const headGroundPools: THREE.Mesh[] = [];
  const headBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: assets.volBeamTex,
      color: beamColor,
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
      color: beamColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  let tailGroundGlow: THREE.Mesh | null = null;

  if (opts.withLights) {
    for (const s of [-1, 1]) {
      const beamGeo = trackGeo(new THREE.CylinderGeometry(0.1, 1.35, 12, 14, 1, true));
      beamGeo.translate(0, -6, 0);
      beamGeo.rotateX(-Math.PI / 2 + 0.055);
      const beam = new THREE.Mesh(beamGeo, headBeamMat);
      beam.position.set(s * (halfW * 0.62), 0.58, zFront + 0.05);
      bodyTiltGroup.add(beam);
      headBeams.push(beam);

      const pool = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.4, 10.2)), headGroundMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(s * (halfW * 0.56), 0.145, zFront - 5.2);
      pool.renderOrder = 3;
      pool.visible = false;
      root.add(pool);
      headGroundPools.push(pool);
    }

    tailGroundGlow = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(halfW * 2.8, 2.85)),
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
    tailGroundGlow.position.set(0, 0.148, zRear + 0.9);
    tailGroundGlow.renderOrder = 3;
    root.add(tailGroundGlow);
  }

  // Telemetry material handles forwarded cleanly to the GLB controller
  const paintMaterial = trackMat(
    new THREE.MeshStandardMaterial({ color: opts.colorHex ?? spec.defaultColor })
  );
  const tailMaterial = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b0000 }));
  const rotorMaterial = trackMat(sm.rotorMat.clone());
  const steeringWheel = new THREE.Group();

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
    opts.onReady
  );
  disposables.push(model);

  let currentWetness = 0;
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
      headBeamMat.opacity = factor * 0.19;
      headBeams.forEach((b) => {
        b.visible = factor > 0.02;
      });
      headGroundMat.opacity = factor * 0.17;
      headGroundPools.forEach((gp) => {
        gp.visible = factor > 0.02;
      });
    },
    setInteriorView: (active: boolean) => {
      cockpitGroup.visible = active;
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
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
