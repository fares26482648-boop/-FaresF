import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { applyCarUpgrades, CARS_CATALOG } from './carsCatalog';
import {
  CarSpec,
  CarUpgrades,
  CameraMode,
  ControlInputs,
  DEFAULT_CAR_UPGRADES,
  GhostSample,
  GraphicsSettings,
  HudState,
  MissionResultSummary,
  PhotoFilterId,
  RaceDifficulty,
  RaceResultSummary,
  RaceStatus,
} from './types';
import {
  computeRaceRewardEgp,
  DIFFICULTY_CONFIGS,
  GOVERNORATE_MISSIONS,
  MissionDef,
  RACE_TRACKS,
  RaceTrackDef,
} from './racesAndMissions';
import {
  DynamicDashboardCluster,
  setMaxTextureSize,
  setTextureDetailScale,
} from './textures';
import {
  buildDetailedCar,
  BuiltCar,
  CAR_SCALE,
  createSharedCarAssets,
  disposeSharedCarAssets,
  LONG_STRETCH,
  setSharedCarEnvMap,
  setSharedCarTextureAnisotropy,
  WheelAssembly,
} from './carBuilder';
import { SkyCloudSystem } from './skySystem';
import { createSkyPlaneSystem, SkyPlaneSystem } from './skyPlane';
import { COIN_VALUE_EGP, createCoinTrail } from './coins';
import {
  type TrackWorld,
  buildTrackWorld,
} from './trackWorld';
import { DEFAULT_RACE_MAP_ID, type RaceMapId } from './raceMaps';
import { MonsterSystem, type MonsterFrame } from './monster';
import { TrafficSystem } from './traffic';
import {
  getCarTargetLength,
  preloadCarModels,
  setGlbTextureCap,
  prioritizeCarModel,
  waitForCarModelReady,
} from './carModel';
import { createTimeOfDayEnvironments, type EnvTimeMode, HorizonRidge } from './detail';
import { syncCarEnvironment } from './carEnv';
import { SkidMarkSystem } from './skidMarks';
import { RainGroundSystem } from './rainSystem';
import { dentCar, resetCarDamage } from './damage';
import { RacingAudioEngine } from './audio';
import { preloadWorldModels } from './worldModels';
import type { RemoteRacerPose } from './multiplayer';

const CAMERA_LABELS = ['كاميرا مطاردة', 'كاميرا قريبة', 'كاميرا داخلية'];

interface RemoteRacerEntry {
  car: BuiltCar;
  label: THREE.Sprite;
  labelTex: THREE.CanvasTexture;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetHeading: number;
  /** Estimated velocity (m/s) used to dead-reckon between 5 Hz network packets. */
  velX: number;
  velZ: number;
  recvAtMs: number;
  hasSyncedTelemetry: boolean;
  carId: string;
  colorHex: string;
  name: string;
}

function makeNameTagSprite(name: string): { sprite: THREE.Sprite; tex: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = 'rgba(6, 14, 24, 0.9)';
    g.strokeStyle = 'rgba(56, 189, 248, 0.95)';
    g.lineWidth = 4;
    g.beginPath();
    g.roundRect(12, 10, 232, 44, 14);
    g.fill();
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = 'bold 24px Cairo, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name.slice(0, 16), 128, 33);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(4.1, 1.02, 1);
  sprite.position.y = 2.85;
  sprite.renderOrder = 20;
  return { sprite, tex };
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// Put car meshes on a separate render layer so world lights do not illuminate them.
// This preserves the original car geometry and materials without editing either car model.
function cacheCarDimensions(car: BuiltCar) {
  const savedRotY = car.group.rotation.y;
  car.group.rotation.y = 0;
  car.group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(car.bodyTiltGroup);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    box.getSize(size);
    const localMaxY = box.max.y - car.group.position.y;
    // Keep realistic bounds so detached particle/helper nodes never skew camera height
    if (Number.isFinite(localMaxY) && localMaxY > 0.8 && localMaxY < 6.0) {
      car.group.userData._camRoofH = localMaxY;
    }
    if (Number.isFinite(size.z) && size.z > 1.8 && size.z < 24.0) {
      car.group.userData._camBodyLen = size.z;
    }
    if (Number.isFinite(size.x) && size.x > 1.0 && size.x < 6.0) {
      car.group.userData._camBodyW = size.x;
    }
  }
  car.group.rotation.y = savedRotY;
  car.group.updateMatrixWorld(true);
}

function buildCarWithoutSceneLighting(
  spec: CarSpec,
  assets: Parameters<typeof buildDetailedCar>[1],
  opts: Parameters<typeof buildDetailedCar>[2] = {}
): BuiltCar {
  let car: BuiltCar | undefined;
  car = buildDetailedCar(spec, assets, {
    ...opts,
    onReady: (group) => {
      group.traverse((object) => object.layers.set(1));
      if (car) cacheCarDimensions(car);
      opts.onReady?.(group);
    },
  });
  car.group.traverse((object) => object.layers.set(1));
  cacheCarDimensions(car);

  return car;
}

// Full day/night cycle: 12 real-time minutes per in-game day, starting in daylight.
const DAY_CYCLE_SECONDS = 720;
const DAY_CYCLE_START_PHASE = 0.32;

interface GearboxProfile {
  ratios: readonly number[];
  shiftCutSec: number;
  rotatingInertia: readonly number[];
  cda: number;
}

const SPORT_6SPD_RATIOS = [3.56, 2.28, 1.58, 1.20, 0.96, 0.80] as const;
const SPORT_6SPD_INERTIA = [0.24, 0.14, 0.09, 0.06, 0.04, 0.03] as const;
const HEAVY_5SPD_RATIOS = [3.92, 2.38, 1.54, 1.12, 0.88] as const;
const HEAVY_5SPD_INERTIA = [0.28, 0.16, 0.10, 0.06, 0.04] as const;
const TUKTUK_4SPD_RATIOS = [3.45, 2.15, 1.42, 1.00] as const;
const TUKTUK_4SPD_INERTIA = [0.22, 0.12, 0.07, 0.04] as const;
const EV_1SPD_RATIOS = [1.00] as const;
const EV_1SPD_INERTIA = [0.05] as const;

function getGearboxProfile(spec: CarSpec): GearboxProfile {
  if (spec.engineType === 'ev_metro') {
    return { ratios: EV_1SPD_RATIOS, shiftCutSec: 0, rotatingInertia: EV_1SPD_INERTIA, cda: 5.4 };
  }
  if (spec.wheelCount === 3 || spec.engineType === 'tuktuk_2s') {
    return { ratios: TUKTUK_4SPD_RATIOS, shiftCutSec: 0.14, rotatingInertia: TUKTUK_4SPD_INERTIA, cda: 0.92 };
  }
  if (spec.engineType === 'diesel_turbo') {
    const isHeavyBox = spec.massKg >= 3200;
    return {
      ratios: HEAVY_5SPD_RATIOS,
      shiftCutSec: isHeavyBox ? 0.165 : 0.135,
      rotatingInertia: HEAVY_5SPD_INERTIA,
      cda: isHeavyBox ? 2.25 : 1.65,
    };
  }
  const isDct =
    spec.engineType === 'v12' ||
    spec.engineType === 'v10' ||
    spec.engineType === 'v8_fp' ||
    spec.engineType === 'flat6' ||
    spec.engineType === 'v6_tt';
  const cda = spec.isBedouin4x4
    ? 1.18
    : spec.engineType === 'v8_fp' || spec.engineType === 'v12' || spec.engineType === 'v10'
      ? 0.64
      : spec.engineType === 'v6_tt' && spec.massKg < 1400
        ? 0.62
        : spec.engineType === 'v8_sc'
          ? 0.76
          : 0.68;
  return {
    ratios: SPORT_6SPD_RATIOS,
    shiftCutSec: isDct ? 0.068 : 0.108,
    rotatingInertia: SPORT_6SPD_INERTIA,
    cda,
  };
}

/**
 * Physically distinct normalized torque curve per engine architecture (rpmFrac in 0..1).
 * Peak sits around ~1.22–1.30 so every engine feels genuinely alive across its RPM band.
 */
function sampleTorqueCurve(engineType: CarSpec['engineType'], rpmFrac: number): number {
  const r = Math.max(0, Math.min(1, rpmFrac));
  switch (engineType) {
    case 'ev_metro':
      // Instant electric motor torque off 0 RPM, tapering naturally above 50% speed from back-EMF
      return 1.24 - 0.56 * Math.pow(Math.max(0, r - 0.18), 1.65);
    case 'diesel_turbo': {
      // Heavy low-end turbo-diesel surge peaking near ~34% RPM, breathing out early near redline
      const lowBuild = Math.min(1, r / 0.28);
      const peakShape = Math.exp(-Math.pow((r - 0.36) / 0.42, 2));
      return 0.52 + 0.24 * lowBuild + 0.54 * peakShape;
    }
    case 'v8_sc': {
      // Broad muscular V8 torque from low-mid RPM peaking hard around ~56% RPM
      const wave = Math.exp(-Math.pow((r - 0.56) / 0.52, 2));
      return 0.74 + 0.50 * wave;
    }
    case 'v12':
    case 'v10':
    case 'v8_fp':
    case 'flat6': {
      // High-revving race/exotic curve: softer low-end, explosive top-end surge peaking ~80% RPM
      const build = Math.pow(r, 0.85);
      const scream = Math.exp(-Math.pow((r - 0.80) / 0.38, 2));
      return 0.62 + 0.26 * build + 0.44 * scream;
    }
    case 'v6_tt':
    case 'i6_tt': {
      // Turbo spool lag below 25% RPM, crisp mid-band boost plateau 42–78%, gentle redline taper
      const spool = Math.min(1, Math.max(0, (r - 0.10) / 0.30));
      const plateau = Math.exp(-Math.pow((r - 0.60) / 0.46, 2));
      return 0.62 + 0.18 * spool + 0.44 * plateau;
    }
    case 'tuktuk_2s':
    default: {
      // Small nimble engine peaking around ~56% RPM and tapering sharply near top RPM
      const bell = Math.exp(-Math.pow((r - 0.56) / 0.36, 2));
      return 0.66 + 0.52 * bell;
    }
  }
}

const CLARITY_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uSharpness: { value: 0.56 },
    uContrast: { value: 1.045 },
    uSaturation: { value: 1.07 },
    uVignette: { value: 0.0 },
    uGolden: { value: 0.0 },
    uNight: { value: 0.0 },
    uSpeed: { value: 0.0 },
    uSunPos: { value: new THREE.Vector2(0.5, 0.72) },
    uSunVis: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uSharpness;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform float uGolden;
    uniform float uNight;
    uniform float uSpeed;
    uniform vec2 uSunPos;
    uniform float uSunVis;
    varying vec2 vUv;
    void main() {
      vec2 px = 1.0 / max(uResolution, vec2(1.0));
      // Zero blur, zero chromatic fringe: razor-sharp pixel-accurate frame at every speed.
      vec3 c  = texture2D(tDiffuse, vUv).rgb;
      vec3 n  = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
      vec3 s  = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
      vec3 e  = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb;
      vec3 w  = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;
      vec3 ne = texture2D(tDiffuse, vUv + vec2(px.x, px.y)).rgb;
      vec3 nw = texture2D(tDiffuse, vUv + vec2(-px.x, px.y)).rgb;
      vec3 se = texture2D(tDiffuse, vUv + vec2(px.x, -px.y)).rgb;
      vec3 sw = texture2D(tDiffuse, vUv + vec2(-px.x, -px.y)).rgb;

      vec3 mn = min(c, min(min(n, s), min(e, w)));
      vec3 mx = max(c, max(max(n, s), max(e, w)));
      vec3 span = mx - mn;
      float maxSpan = max(span.r, max(span.g, span.b));

      // 8-neighbor AMD CAS-style contrast-adaptive sharpening:
      // lifts tiny car emblems, shut lines, grilles, rims & distant lane markings with zero ringing or halos.
      float detailFloor = smoothstep(0.008, 0.055, maxSpan);
      float edgeGuard = 1.0 - smoothstep(0.32, 0.80, maxSpan);
      vec3 avgCross = (n + s + e + w) * 0.25;
      vec3 avgDiag = (ne + nw + se + sw) * 0.25;
      vec3 localAvg = mix(avgCross, avgDiag, 0.30);
      vec3 sharpened = c + (c - localAvg) * (uSharpness * detailFloor * (0.48 + 0.52 * edgeGuard));
      vec3 col = clamp(sharpened, mn, mx);

      // Clean filmic contrast + natural color purity (vibrance protects already-vivid paints)
      col = (col - 0.5) * uContrast + 0.5;
      col = max(col, vec3(0.0));
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float curSat = maxC - minC;
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      float vibAmt = (1.0 - smoothstep(0.05, 0.80, curSat)) * 0.10;
      col = mix(vec3(lum), col, uSaturation + vibAmt);
      col = max(col, vec3(0.0));
      // Subtle shadow-toe rolloff lifts dark wheel arches & cabin interiors without washing out contrast
      col += (1.0 - smoothstep(0.0, 0.18, lum)) * 0.012;

      float shadowMask = 1.0 - smoothstep(0.04, 0.54, lum);
      float hiMask = smoothstep(0.46, 0.96, lum);
      // Pure natural daylight balance with zero muddy yellow or washed-out blue haze
      vec3 dayShadow = vec3(0.980, 0.994, 1.020);
      vec3 dayHi = vec3(1.016, 1.008, 0.990);
      vec3 goldHi = vec3(1.070, 1.012, 0.930);
      vec3 goldSh = vec3(0.950, 0.955, 1.048);
      vec3 nightSh = vec3(0.905, 0.970, 1.105);
      vec3 nightHi = vec3(1.042, 1.008, 0.980);
      float dayW = max(0.0, 1.0 - uGolden - uNight);
      col *= mix(vec3(1.0), dayShadow, shadowMask * 0.28 * dayW);
      col *= mix(vec3(1.0), dayHi, hiMask * 0.24 * dayW);
      col *= mix(vec3(1.0), goldSh, shadowMask * uGolden * 0.44);
      col *= mix(vec3(1.0), goldHi, hiMask * uGolden * 0.48);
      col *= mix(vec3(1.0), nightSh, shadowMask * uNight * 0.52);
      col *= mix(vec3(1.0), nightHi, hiMask * uNight * 0.34);

      // Zero halation glow bleed, zero bloom wash, zero speed darkening vignette
      if (uSunVis > 0.01 && uGolden > 0.04) {
        vec2 sd = (vUv - uSunPos) * vec2(1.35, 1.0);
        float sDist = length(sd);
        float sAngle = atan(sd.y, sd.x);
        float rays = 0.72 + 0.28 * sin(sAngle * 7.0 + uGolden * 2.0) * cos(sAngle * 4.0);
        float scatter = exp(-sDist * 2.8) * rays * uSunVis * uGolden * 0.14;
        col += vec3(1.0, 0.70, 0.34) * scatter;
      }

      // Clean highlight rolloff keeps paint metallics, chrome & clouds crisp without blown-out glare
      col = col / (vec3(1.0) + max(vec3(0.0), col - vec3(0.86)) * 0.44);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

interface RivalEntity {
  spec: CarSpec;
  car: BuiltCar;
  x0: number;
  baseSpeed: number;
  v: number;
  vxOff: number;
  spin: number;
  heading: number;
  steer: number;
  pitch: number;
  roll: number;
  wpIndex: number;
  laneOffset: number;
  nitroTimer: number;
  nitroCooldown: number;
  distAlongTrack: number;
}

export class FaresRacingEngine {
  private container: HTMLElement;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private minimapCtx: CanvasRenderingContext2D | null = null;
  private minimapBase: HTMLCanvasElement;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private cam: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private anisotropy: number;

  private hemiLight: THREE.HemisphereLight;
  private carEnvLevel = 0.65;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight | null = null;
  private envTex: THREE.Texture | null = null;
  private envTexByMode: Record<EnvTimeMode, THREE.Texture> | null = null;
  private activeEnvMode: EnvTimeMode = 'day';
  private composer: EffectComposer | null = null;
  private clarityPass: ShaderPass | null = null;
  private useComposer = false;
  private currentShadowMapSize = 0;
  private skySystem!: SkyCloudSystem;
  private skyPlane: SkyPlaneSystem | null = null;

  private city!: TrackWorld;
  private nightBlendNow = 0;
  private mapLoadToken = 0;
  private skidMarks!: SkidMarkSystem;
  private carAssets!: ReturnType<typeof createSharedCarAssets>;
  private dashCluster!: DynamicDashboardCluster;
  private audio = new RacingAudioEngine();
  private fxSparks: THREE.Sprite[] = [];
  private fxSmoke: THREE.Sprite[] = [];
  private fxExhaust: THREE.Sprite[] = [];
  private fxWake: THREE.Sprite[] = [];
  private rainLines: THREE.LineSegments | null = null;
  private rainGeo: THREE.BufferGeometry | null = null;
  private rainMat: THREE.LineBasicMaterial | null = null;
  private rainPosAttr: THREE.BufferAttribute | null = null;
  private rainSeeds: Float32Array | null = null;
  private rainGround: RainGroundSystem | null = null;
  private lightningFlash = 0;
  private static readonly IS_PHONE_HINT =
    typeof window !== 'undefined' &&
    Boolean(
      (window.matchMedia('(pointer: coarse)').matches &&
        (Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 820 ||
          Math.max(window.innerWidth || 0, window.innerHeight || 0) <= 1400)) ||
        (navigator.maxTouchPoints > 0 &&
          Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 820)
    );
  private readonly rainCount = FaresRacingEngine.IS_PHONE_HINT ? 220 : 1350;
  private rainIntensity = 0;
  private horizon: HorizonRidge | null = null;
  private roadWetness = 0.0;
  private sandPoints: THREE.Points | null = null;
  private sandGeo: THREE.BufferGeometry | null = null;
  private sandMat: THREE.PointsMaterial | null = null;
  private sandPosAttr: THREE.BufferAttribute | null = null;
  private sandSeeds: Float32Array | null = null;
  private readonly sandCount = FaresRacingEngine.IS_PHONE_HINT ? 48 : 260;
  private sandIntensity = 0;
  private sandClumpMesh: THREE.InstancedMesh | null = null;
  private sandClumpGeo: THREE.BufferGeometry | null = null;
  private sandClumpMat: THREE.MeshStandardMaterial | null = null;
  private readonly sandClumpCount = FaresRacingEngine.IS_PHONE_HINT ? 24 : 160;
  private sandClumpPos = new Float32Array(this.sandClumpCount * 3);
  private sandClumpVel = new Float32Array(this.sandClumpCount * 3);
  private sandClumpLife = new Float32Array(this.sandClumpCount);
  private sandClumpScale = new Float32Array(this.sandClumpCount);
  private sandClumpCursor = 0;
  private sandClumpDummy = new THREE.Object3D();
  private sandSprayTimer = 0;
  private weatherLabelAr = 'صحو';
  private smokeTimer = 0;
  private exhaustSmokeTimer = 0;
  private hoodSmokeTimer = 0;
  private wakeTimer = 0;
  private headlightsOverride: boolean | null = null;

  private playerSpec: CarSpec = CARS_CATALOG[0];
  private playerEffectiveSpec: CarSpec = CARS_CATALOG[0];
  private playerUpgrades: CarUpgrades = { ...DEFAULT_CAR_UPGRADES };
  private playerRearTipDist = 2.75;
  private playerColor: string = CARS_CATALOG[0].defaultColor;
  private playerRimFinish: 'silver' | 'black' | 'gold' = 'silver';
  private playerCar!: BuiltCar;

  private rivals: RivalEntity[] = [];
  private pendingRivalIdx = 0;
  private lastCityLightNight = -1;
  // Throttle CPU-only roadside visibility/wetness maintenance on mobile; rendering stays full fidelity.
  private cityMaintenanceTimer = 0;
  private lastCityLightGold = -1;
  private thunderCooldown = 9;
  private speedBumpCooldown = 0;
  private gateCooldowns = new Map<string, number>();

  // Ghost Time Attack replay state
  private ghostGroup: THREE.Group | null = null;
  private ghostMat: THREE.MeshBasicMaterial | null = null;
  private ghostReplays: Record<string, GhostSample[]> = {};
  private ghostRecord: GhostSample[] = [];
  private ghostSampleTimer = 0;
  private onSaveGhost?: (trackId: string, samples: GhostSample[]) => void;

  // Live 3D Showroom Camera state (active while Lobby or Garage is open)
  private showroomMode = false;
  private showroomYaw = 0.72;
  private showroomPitch = 0.24;
  private showroomDist = 4.9;
  private showroomViewCache = {
    viewW: 0,
    viewH: 0,
    coverW: -1,
    coverH: -1,
    specId: '',
    targetLen: 0,
    targetW: 0,
    roofH: 0,
    groupCount: -1,
    fitDist: 8.5,
    lastDomCheckFrame: -999,
  };

  // Live Online Multiplayer state
  private multiplayerActive = false;
  private adminVpnAllowed = false;
  private adminVpnEnabled = true;
  private vpnPaid = false;
  private roomBetEgp = 1;
  private roomShowcaseActive = false;
  private remoteRacers = new Map<string, RemoteRacerEntry>();
  /** Mischievous challengeable traffic (straight road map only). */
  private traffic: TrafficSystem | null = null;
  private onMultiplayerFinish?: (finishTimeMs: number) => void;
  private lobbyPreviewKey = '';
  private lobbyPreviewCarSpecId = '';
  private lobbyPreviewRim: 'silver' | 'black' | 'gold' = 'silver';
  private showroomPreviewSpec: CarSpec | null = null;

  private settings: GraphicsSettings;
  private inputs: ControlInputs = {
    gas: false,
    brake: false,
    left: false,
    right: false,
    hb: false,
    nitro: false,
    speedBoost: false,
    wheelAngle: 0,
    wheelDragging: false,
  };

  // Physics & Game state
  private raceStatus: RaceStatus = 'free';
  private activeTrack: RaceTrackDef = RACE_TRACKS[0];
  private raceDifficulty: RaceDifficulty = 'medium';
  private playerWpIndex = 1;
  private lastCountdownInt = 4;
  private lastRacePos = 0;
  private cd = 0;
  private raceTimer = 0;
  private finTimer = 0;
  private bestRaceTime: number | null = null;
  private wheelSensitivity = 1.0;

  // Governorate Mission state
  private activeMission: MissionDef | null = null;
  private missionCpIndex = 1;
  private missionTimeLeft = 0;
  private completedMissionIds = new Set<string>();

  // Callbacks for Economy / UI Modals
  private onRaceComplete?: (result: RaceResultSummary) => void;
  private onMissionComplete?: (result: MissionResultSummary) => void;
  private onEarnEgp?: (amount: number, reasonAr: string) => void;
  private onXpGain?: (amount: number) => void;
  private onDriftBest?: (score: number) => void;
  private onRadarBest?: (kmh: number) => void;

  // Player Progression, Car Condition, Drift Scoring, Tunnel & Photo Mode
  private carHealth = 100;
  private playerDented = false;
  private damagePull = 0;
  private impactShake = 0;
  private fxDebris: { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; life: number }[] = [];
  private debrisAssets: { geo: THREE.BoxGeometry; paint: THREE.MeshStandardMaterial; plastic: THREE.MeshStandardMaterial; glass: THREE.MeshStandardMaterial } | null = null;
  private lastDentAt = 0;
  private readonly dentContact = new THREE.Vector3();
  private readonly dentInto = new THREE.Vector3();
  private carDust = 0;
  private driftScore = 0;
  private driftMultiplier = 1;
  private driftBankTimer = 0;
  private driftBest = 0;
  private xp = 0;
  private radarBestKmh = 0;
  private inTunnel = false;
  private tunnelEchoSmooth = 0;
  private photoMode = false;
  private photoFilter: PhotoFilterId = 'none';
  private photoYaw = 0.68;
  private photoPitch = 0.24;
  private photoDist = 7.4;

  // 3D Police Chase Helicopter (wanted level >= 2)
  private heliGroup: THREE.Group | null = null;
  private heliMainRotor: THREE.Object3D | null = null;
  private heliTailRotor: THREE.Object3D | null = null;
  private heliSpotCone: THREE.Mesh | null = null;
  private heliGroundPool: THREE.Mesh | null = null;
  private heliBeaconR: THREE.MeshBasicMaterial | null = null;
  private heliBeaconB: THREE.MeshBasicMaterial | null = null;
  private heliActive = false;
  private heliOrbitAngle = 0;
  private _cSandFog = new THREE.Color(0xd8a866);
  private _cDawnFog = new THREE.Color(0xe8bd98);
  private _cRainSun = new THREE.Color(0xb8cbe0);
  private _cSandSun = new THREE.Color(0xf2bc79);

  // 3D Glowing Checkpoint Beacon (shared for Races & Missions)
  private beaconGroup: THREE.Group;
  private beaconRing: THREE.Mesh;
  private beaconPillar: THREE.Mesh;
  private beaconMatPillar: THREE.MeshBasicMaterial;
  private beaconMatRing: THREE.MeshBasicMaterial;

  // 3D Festival Race Archways (Next Checkpoint Gate & Checkered Finish Gantry + Start Light Pods)
  private raceArchGroup: THREE.Group | null = null;
  private raceArchMat: THREE.MeshBasicMaterial | null = null;
  private finishArchGroup: THREE.Group | null = null;
  private finishArchTex: THREE.CanvasTexture | null = null;
  private startLightMats: THREE.MeshBasicMaterial[] = [];

  // Kinetic 3D Nitro Afterburner Flame Cones (reused across car swaps)
  private nitroFlameGroup: THREE.Group | null = null;
  private nitroFlameCones: THREE.Mesh[] = [];
  private nitroFlameMat: THREE.ShaderMaterial | null = null;
  private nitroLight: THREE.PointLight | null = null;

  // Kinetic 3D High-Speed Wind Streaks (zero-GC pooled LineSegments)
  private windLines: THREE.LineSegments | null = null;
  private windGeo: THREE.BufferGeometry | null = null;
  private windPosAttr: THREE.BufferAttribute | null = null;
  private windMat: THREE.LineBasicMaterial | null = null;
  private windSeeds: Float32Array = new Float32Array(0);
  private readonly windCount = FaresRacingEngine.IS_PHONE_HINT ? 10 : 46;

  // Near-miss combo tracking
  private lastNearMissAt = -5;
  private nearMissStreak = 0;

  // Reusable HUD array to reduce GC
  private _rivalsPosScratch: { x: number; z: number }[] = [];
  private _rivalsPosPool: { x: number; z: number }[] = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];

  private vx = 0;
  private vz = 0;
  private heading = 0;
  private steer = 0;
  private nitro = 100;
  private fuel = 100;
  private lowFuelWarnAt = -12;
  private outOfFuelWarnAt = -12;
  private lastRefuelToastAt = -10;
  private checkpointCooldowns = new Map<number, number>();
  private wantedLevel = 0;
  private pursuitTimer = 0;
  private pursuitCount = 0;
  private radarSpeedKmh = 0;
  private radarFlash = 0;
  private lastCrashPursuitAt = -20;
  private dayPhase = DAY_CYCLE_START_PHASE; // يبدأ اللعب نهارًا ثم يتغير الوقت تدريجيًا
  private dayCycleNightBlend = 0;
  private dayCycleGoldenBlend = 0;
  private cruiseActive = false;
  private cruiseTargetMs = 0;
  private pitch = 0;
  private pitchVel = 0;
  private roll = 0;
  private rollVel = 0;
  private heave = 0;
  private heaveVel = 0;
  private visualRideY = 0;
  private dunePitch = 0;
  private duneRoll = 0;
  private prevRideBaseY = 0;
  private roadCalib = 0;
  private rayBudget = 0;
  private groundTrim = 0;
  private groundTrimTimer = 0;
  private readonly trimBox = new THREE.Box3();
  private readonly trimVec = new THREE.Vector3();
  private readonly wheelRadiusCache = new WeakMap<THREE.Object3D, { childCount: number; radius: number }>();
  private roadCalibFrame = 0;
  private brakeHeat = 0;
  private brakeSteamTimer = 0;
  private slipstreamBoost = 0;
  private suspOffsets = [0, 0, 0, 0, 0, 0, 0, 0];
  private suspVels = [0, 0, 0, 0, 0, 0, 0, 0];
  private wheelSpinVel = [0, 0, 0, 0, 0, 0, 0, 0];
  private wheelAngles = [0, 0, 0, 0, 0, 0, 0, 0];
  private wheelSteerAngles = [0, 0, 0, 0, 0, 0, 0, 0];
  private wheelSurfaceMu = [1.22, 1.22, 1.22, 1.22, 1.22, 1.22, 1.22, 1.22];
  private wheelSurfaceCrr = [0.014, 0.014, 0.014, 0.014, 0.014, 0.014, 0.014, 0.014];
  private wheelSurfaceIsSand = [0, 0, 0, 0, 0, 0, 0, 0];
  private wheelGroundForward = [0, 0, 0, 0, 0, 0, 0, 0];
  private wheelSlipRatio = [0, 0, 0, 0, 0, 0, 0, 0];
  private wheelPatchLoads = [0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25];
  private tireTemp = 0.25;
  private tirePressureBar = 2.35;
  private tirePressureOptBar = 2.35;
  private throttleSmooth = 0;
  private brakePedal = 0;
  private currentGearNum = 1;
  private camSlopePitch = 0;
  private camPitchFiltered = 0;
  private steerInputFiltered = 0;
  /** 0..1 strength of the yaw-response assist that makes steering follow the wheel angle quickly. */
  // Strength of the grip-limited yaw-response assist. Measured: >=3 lets every car reach its tyre-grip lateral G at full
  // lock (0.78 left Aston/Jeep ~25% short, 6 gives no further gain). Per-substep gain is clamped below.
  private steerAssist = 3.0;
  private rearBumpTimer = 0;
  private rearBumpJolt = 0;
  private camHeading = 0;
  private rpm = 900;
  private vf = 0;
  private prevAccel = 0;
  private prevGear: string | number = 1;
  private prevGas = false;
  private prevNitro = false;
  private shiftCutTimer = 0;
  private downshiftBlip = 0;
  private lastCrackleAt = -9;
  private airHeight = 0;
  private airVelY = 0;
  private airPitchVel = 0;
  private airRollVel = 0;
  private prevGroundPitch = 0;
  private prevGroundRoll = 0;
  private frontLandKick = 0;
  private rearLandKick = 0;
  private airPeakHeight = 0;
  private landGroundPitch = 0;
  private landGroundRoll = 0;
  private landKick = 0;
  private groundVySmooth = 0;
  private aeroSquat = 0;
  private wheelLoadScale = 1;
  private camHeaveLag = 0;
  private camHeaveVel = 0;
  private camBumpOffset = 0;
  private camBumpVel = 0;
  private camBumpPitch = 0;
  private camBumpPitchVel = 0;
  private monster: MonsterSystem | null = null;
  private monsterCarry: MonsterFrame['carry'] = null;
  private thrown: { yaw: number; pitch: number; roll: number; sy: number; sp: number; sr: number; bounces: number; settle: number } | null = null;
  private wasAirborne = false;
  private backfireTimer = 0;
  private shiftKick = 0;
  private impactFlash = 0;
  private angularVel = 0;
  private yawRate = 0;
  private reverseHoldTimer = 0;
  private shake = 0;
  private camLean = 0;
  private lastHitTime = -9;
  private lastImpactSoundTime = -9;
  private lastVibrateAt = -9;
  private lastGamepadCamPressed = false;
  private wetSprayTimer = 0;
  private lastScrapeTime = -9;
  private camMode: CameraMode = 0;
  private coins: ReturnType<typeof createCoinTrail> | null = null;
  private snapCam = true;
  private toastText = '';
  private toastUntil = 0;

  private lastFrameMs = performance.now();
  private lastRenderMs = performance.now();
  private elapsedSec = 0;
  private frameCounter = 0;
  private smoothDt = 1 / 60;
  private fpsEma = 60;
  private qualityDrops = 0;
  private adaptiveLevel: 0 | 1 | 2 = 0;
  private rainGroundActive = false;
  private readonly rainSurfaceSampler = (rx: number, rz: number, base: number) => this.roadSurfaceAt(rx, rz, base);
  private adaptiveCheckTimer = 0;
  private adaptiveGoodTimer = 0;
  private dynamicResScale = 1.0;
  private dynamicResTimer = 0;
  private dynamicResGoodTimer = 0;
  private camTransition = 0;
  private contextLost = false;
  private frameId = 0;
  private destroyed = false;
  private onHudUpdate: (hud: HudState) => void;
  private onContextLostChange?: (lost: boolean) => void;
  private lastHudEmit = 0;
  private lastMinimapDraw = 0;
  private lastClockMin = -1;
  private lastClockLabel = '00:00';
  private mobFastFrameStreak = 0;
  private mobSkipNext = false;
  private mobPrevTickMs = 0;
  private static readonly RIVAL_MAP_COLORS = ['#14a8ff', '#ffc22e', '#9a5cff', '#ffffff'] as const;
  private static readonly WALL_SPINE_FACTORS = [0.62, 0, -0.62] as const;
  private static readonly WALL_CORNER_SIDES = [-1, 1] as const;
  private camApexLead = 0;
  private camLongOffset = 0;
  private camLatSway = 0;
  private prevSteerForRoll = 0;
  private static readonly FRIEND_MAP_COLORS = ['#38bdf8', '#fbbf24', '#34d399', '#e879f9'] as const;

  // Reusable math vectors & scratch objects (zero GC in loop)
  private _v3a = new THREE.Vector3();
  private _v3b = new THREE.Vector3();
  private _v3CamLook = new THREE.Vector3();
  /** Chase-camera position / look point stored relative to the car, so speed never changes the car's size on screen. */
  private _camRelPos = new THREE.Vector3();
  private _camRelLook = new THREE.Vector3();
  private _v2Buf = new THREE.Vector2();
  private _sunDir = new THREE.Vector3(240, 240, -210).normalize();
  private _q1 = new THREE.Quaternion();
  private _cDayHemiSky = new THREE.Color(0x73c4ff);
  private _cDayHemiGnd = new THREE.Color(0x6f573d);
  private _cDaySun = new THREE.Color(0xfff8e6);
  private _cGoldHemiSky = new THREE.Color(0xff8b59);
  private _cGoldHemiGnd = new THREE.Color(0x432b34);
  private _cGoldSun = new THREE.Color(0xff8d2e);
  private _cNightHemiSky = new THREE.Color(0x2456ad);
  private _cNightHemiGnd = new THREE.Color(0x091020);
  private _cNightSun = new THREE.Color(0x9ecaff);
  private _cRotorCool = new THREE.Color(0xff2a0a);
  private _cRotorHot = new THREE.Color(0xff8e2b);
  private seenBuildings = new Set<object>();
  private safePx = 0;
  private safePz = 0;
  private contactShadowMesh: THREE.Mesh | null = null;
  private contactShadowTex: THREE.CanvasTexture | null = null;
  private contactShadowMat: THREE.MeshBasicMaterial | null = null;
  private brakeGlowMesh: THREE.Mesh | null = null;
  private brakeGlowTex: THREE.CanvasTexture | null = null;
  private brakeGlowMat: THREE.MeshBasicMaterial | null = null;
  private lastDayCyclePhase = -1;
  private lastDayCycleWeather = -1;
  private lastSyncedCarEnvTex: THREE.Texture | null = null;
  private lastSyncedCarEnvLevel = -1;
  private adaptiveSlowSec = 0;
  private adaptiveFastSec = 0;
  private adaptiveCooldownSec = 0;
  private lastShadowUpdateFrame = -1;

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.onContextLostChange?.(true);
  };

  private onContextRestored = () => {
    this.contextLost = false;
    this.onContextLostChange?.(false);
    if (!this.destroyed) {
      try {
        if (this.composer) {
          this.composer.dispose();
          this.composer = null;
          this.clarityPass = null;
        }
        this.applyRendererQuality();
        if (this.skySystem) {
          this.updateDayNightCycle(this.dayPhase, true);
        }
      } catch {
        // Fallback smoothly even if GPU resets mid-init
      }
      this.lastFrameMs = performance.now();
      if (this.isSoftwareGl) this.afterDraw(this.tick);
      else this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public static async create(
    container: HTMLElement,
    initialCarId: string,
    initialColor: string | undefined,
    initialSettings: GraphicsSettings,
    bestRaceTime: number | null,
    onHudUpdate: (hud: HudState) => void,
    initialRimFinish: 'silver' | 'black' | 'gold' = 'silver',
    onProgress?: (pct: number, stageAr: string) => void,
    isAborted?: () => boolean,
    initialUpgrades: CarUpgrades = DEFAULT_CAR_UPGRADES
  ): Promise<FaresRacingEngine> {
    const engine = new FaresRacingEngine(
      container,
      initialSettings,
      bestRaceTime,
      onHudUpdate,
      initialRimFinish,
      initialUpgrades
    );
    try {
      await engine.initAsync(initialCarId, initialColor, onProgress, isAborted);
      return engine;
    } catch (error) {
      // Release the WebGL context and partially-created world when startup fails.
      try {
        engine.dispose();
      } catch (disposeError) {
        console.warn('Failed to clean up the partially initialized 3D engine:', disposeError);
      }
      throw error;
    }
  }

  private constructor(
    container: HTMLElement,
    initialSettings: GraphicsSettings,
    bestRaceTime: number | null,
    onHudUpdate: (hud: HudState) => void,
    initialRimFinish: 'silver' | 'black' | 'gold' = 'silver',
    initialUpgrades: CarUpgrades = DEFAULT_CAR_UPGRADES
  ) {
    this.container = container;
    this.playerRimFinish = initialRimFinish;
    this.playerUpgrades = { ...initialUpgrades };
    this.settings = { ...initialSettings };
    this.bestRaceTime = bestRaceTime;
    this.onHudUpdate = onHudUpdate;

    try {
      this.renderer = new THREE.WebGLRenderer({
        // Disable expensive hardware MSAA on phones to eliminate GPU tile-resolve lag and overheating.
        antialias: !FaresRacingEngine.IS_PHONE_HINT,
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: false,
      });
    } catch {
      try {
        this.renderer = new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'default',
        });
      } catch {
        this.renderer = new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'low-power',
          precision: 'mediump',
        });
      }
    }

    // Detect software WebGL directly from the active context without allocating/losing a throwaway context
    this.isSoftwareGl = (() => {
      try {
        const gl = this.renderer.getContext();
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    const viewW = Math.max(1, container.clientWidth || window.innerWidth || 800);
    const viewH = Math.max(1, container.clientHeight || window.innerHeight || 600);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.isMobileViewport() ? 1.10 : 1.05;
    this.renderer.shadowMap.enabled = false;
    this.applyRendererQuality();
    this.renderer.setSize(viewW, viewH);
    container.appendChild(this.renderer.domElement);
    // Rely on ACESFilmicToneMapping + optional WebGL composer instead of a CSS filter
    // pass so the browser never runs an extra full-screen compositor blur/grade every frame.
    this.renderer.domElement.style.filter = '';

    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);

    this.scene = new THREE.Scene();
    (window as any).__faresDir = this;
    const aspect = viewW / viewH;
    // Raising near plane from 0.25 -> 0.42 nearly doubles depth precision at far road distances
    this.cam = new THREE.PerspectiveCamera(62, aspect, 0.28, 13500);
    this.cam.layers.enable(1); // Render cars on their unlit layer while keeping the world visible.
    this.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());

    // Crisp lighting rig: Hemisphere + Sun Directional + subtle cool sky rim light on desktop
    this.hemiLight = new THREE.HemisphereLight(0x82caff, 0x75634e, 1.18);
    this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xfff8e8, 3.05);
    this.sunLight.castShadow = false;
    this.scene.add(this.sunLight, this.sunLight.target);
    if (!this.isSoftwareGl) {
      this.rimLight = new THREE.DirectionalLight(0x8ecfff, 0.82);
      this.scene.add(this.rimLight, this.rimLight.target);
    }

    // Optional clarity pass (active on High/Ultra desktop)
    this.setupComposer(viewW, viewH);
    this.applyRendererQuality();

    this.minimapBase = document.createElement('canvas');
    this.minimapBase.width = 240;
    this.minimapBase.height = 240;

    // 3D Glowing Waypoint Beacon (used for Races & Governorate Missions)
    this.beaconGroup = new THREE.Group();
    this.beaconMatPillar = new THREE.MeshBasicMaterial({
      color: 0xffd24a,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.beaconPillar = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 5.2, 95, 16, 1, true),
      this.beaconMatPillar
    );
    this.beaconPillar.position.y = 47.5;
    this.beaconMatRing = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(8.5, 12.0, 28),
      this.beaconMatRing
    );
    this.beaconRing.rotation.x = -Math.PI / 2;
    this.beaconRing.position.y = 0.45;
    this.beaconGroup.add(this.beaconPillar, this.beaconRing);
    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);
  }

  private async initAsync(
    initialCarId: string,
    initialColor: string | undefined,
    onProgress?: (pct: number, stageAr: string) => void,
    isAborted?: () => boolean
  ) {
    const yieldFrame = () =>
      new Promise<void>((resolve) => {
        if (typeof document !== 'undefined' && document.hidden) {
          setTimeout(resolve, 0);
        } else {
          requestAnimationFrame(() => setTimeout(resolve, 0));
        }
      });

    let lastReportedPct = 0;
    const reportProgress = (pct: number, stageAr: string) => {
      const clamped = Math.max(lastReportedPct, Math.min(100, Math.round(pct)));
      lastReportedPct = clamped;
      onProgress?.(clamped, stageAr);
    };

    reportProgress(10, 'جاري تهيئة الإضاءة والسماء التلقائية...');
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    // Bake matched Day / Golden Hour / Night Neon HDR environments once so car paint, chrome & glass
    // reflect the real time-of-day sky & city glow on both desktop and mobile.
    if (!this.isSoftwareGl) {
      try {
        this.envTexByMode = createTimeOfDayEnvironments(this.renderer);
        this.activeEnvMode = 'day';
        this.envTex = this.envTexByMode.day;
        this.scene.environment =
          this.settings.reflections && !this.isMobileViewport() ? this.envTex : null;
      } catch {
        this.envTexByMode = null;
        this.envTex = null;
        this.scene.environment = null;
      }
    } else {
      this.envTexByMode = null;
      this.envTex = null;
      this.scene.environment = null;
    }

    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    const mobile = this.isMobileViewport();
    const lowEnd = this.isLowEndDevice();
    const maxGpuTex = this.renderer.capabilities.maxTextureSize || 1024;
    const tq = this.settings.textureQuality;
    const qInit = this.settings.quality;
    setMaxTextureSize(
      mobile
        ? Math.min(maxGpuTex, lowEnd ? 512 : 1024)
        : Math.min(maxGpuTex, tq === 'low' ? 1024 : tq === 'medium' ? 1536 : 2048)
    );
    setGlbTextureCap(mobile ? (lowEnd ? 1024 : 2048) : 0);
    // Keep procedural textures crisp (1.0) on all real GPUs to prevent blurry lines, dials, and tarmac.
    const texScale = this.isSoftwareGl ? 0.5 : 1.0;
    setTextureDetailScale(texScale);

    const foundSpec = CARS_CATALOG.find((c) => c.id === initialCarId) || CARS_CATALOG[0];
    const initAniso = this.getEffectiveAnisotropy();

    const immediateUrls = Array.from(
      new Set(
        [
          foundSpec.modelUrl || '',
        ].filter(Boolean)
      )
    );
    const immediateSet = new Set(immediateUrls);
    const deferredUrls = Array.from(
      new Set(
        [
          ...CARS_CATALOG.map((c) => c.modelUrl || ''),
          'cars/airplane_jet_lowpoly.glb',
        ].filter((u) => Boolean(u) && !immediateSet.has(u))
      )
    );
    // On mobile phones, load only the player's active car up front so downloading & parsing
    // ~17 MB of unused garage GLBs never causes main-thread stutters or VRAM pressure mid-drive.
    // Other cars still load seamlessly on demand the moment the player picks them in the garage.
    preloadCarModels(immediateUrls, mobile ? [] : deferredUrls);
    void preloadWorldModels(['hiace']);
    this.audio.warmMonsterVoice();

    this.carAssets = createSharedCarAssets(initAniso);
    this.dashCluster = new DynamicDashboardCluster(initAniso);
    this.scene.background = new THREE.Color(0x9bd3ff);
    // Subtle aerial perspective fog keeps the foreground crisp while adding real depth to distant skylines & mountains
    this.scene.fog = new THREE.Fog(0x8cc2eb, 480, 6200);
    this.skySystem = new SkyCloudSystem(this.scene, this.dayPhase);
    this.skySystem.setQuality(!this.isSoftwareGl && !mobile && !lowEnd && (qInit === 'high' || qInit === 'ultra' || qInit === 'extreme'), !mobile && !lowEnd);
    this.skyPlane = mobile || lowEnd ? null : createSkyPlaneSystem(this.scene, initAniso);
    this.updateDayNightCycle(this.dayPhase, true);

    reportProgress(24, 'جاري تحميل خريطة السباق...');
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    this.city = await buildTrackWorld(this.scene, DEFAULT_RACE_MAP_ID, reportProgress);
    this.city.setDrawDistance(this.getEffectiveDrawDistance());
    this.city.setTextureAnisotropy(initAniso);
    this.rebuildAmbientTraffic();
    this.horizon = new HorizonRidge(this.scene);
    reportProgress(80, `تم تحميل ${this.city.nameAr}، جاري تجهيز العالم...`);
    if (this.destroyed || isAborted?.()) return;
    this.city.prewarm(0, 0);
    reportProgress(83, `تم تجهيز ${this.city.nameAr} بنجاح...`);
    await yieldFrame();
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    this.skidMarks = new SkidMarkSystem(this.scene, initAniso);

    // Pooled 3D Collision Sparks (64) + Turbulent Tire Smoke (96) + Exhaust (44) + Wake (48)
    for (let i = 0; i < (mobile ? 20 : 64); i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.carAssets.softGlowTex,
          color: i % 3 === 0 ? 0xffffff : i % 2 === 0 ? 0xff9e2c : 0xffe27a,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sp.visible = false;
      sp.userData = { life: 0, vel: new THREE.Vector3() };
      this.scene.add(sp);
      this.fxSparks.push(sp);
    }

    for (let i = 0; i < (mobile ? 24 : 96); i++) {
      const sm = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.carAssets.smokePuffTex,
          color: 0xd8dee6,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      sm.visible = false;
      sm.userData = { life: 0, vel: new THREE.Vector3(), baseScale: 1.5, rotSpeed: 0, maxOpacity: 0.44 };
      this.scene.add(sm);
      this.fxSmoke.push(sm);
    }

    for (let i = 0; i < (mobile ? 12 : 44); i++) {
      const ex = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.carAssets.smokePuffTex,
          color: 0xcbd4df,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      ex.visible = false;
      ex.userData = { life: 0, vel: new THREE.Vector3(), baseScale: 0.36, rotSpeed: 0, maxOpacity: 0.28 };
      this.scene.add(ex);
      this.fxExhaust.push(ex);
    }

    for (let i = 0; i < (mobile ? 12 : 48); i++) {
      const wk = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.carAssets.smokePuffTex,
          color: 0x9aa3ad,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      wk.visible = false;
      wk.userData = { life: 0, vel: new THREE.Vector3(), baseScale: 0.75 };
      this.scene.add(wk);
      this.fxWake.push(wk);
    }

    // Pooled 3D Weather Rain Streaks (Zero-GC in-place BufferAttribute update)
    this.rainSeeds = new Float32Array(this.rainCount * 4);
    const rainPositions = new Float32Array(this.rainCount * 6);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainSeeds[i * 4 + 0] = (Math.random() - 0.5) * 44;
      this.rainSeeds[i * 4 + 1] = Math.random() * 22;
      this.rainSeeds[i * 4 + 2] = (Math.random() - 0.5) * 44;
      this.rainSeeds[i * 4 + 3] = 0.85 + Math.random() * 0.4;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainPosAttr = new THREE.BufferAttribute(rainPositions, 3);
    this.rainPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.rainGeo.setAttribute('position', this.rainPosAttr);
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xd6e8ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);
    this.rainGround = new RainGroundSystem(this.scene, FaresRacingEngine.IS_PHONE_HINT, initAniso);

    // Pooled 3D Desert Sandstorm Blowing Particle Cloud (Zero-GC in-place BufferAttribute update)
    this.sandSeeds = new Float32Array(this.sandCount * 4);
    const sandPositions = new Float32Array(this.sandCount * 3);
    for (let i = 0; i < this.sandCount; i++) {
      this.sandSeeds[i * 4 + 0] = (Math.random() - 0.5) * 48;
      this.sandSeeds[i * 4 + 1] = Math.random() * 14;
      this.sandSeeds[i * 4 + 2] = (Math.random() - 0.5) * 48;
      this.sandSeeds[i * 4 + 3] = 0.75 + Math.random() * 0.55;
    }
    this.sandGeo = new THREE.BufferGeometry();
    this.sandPosAttr = new THREE.BufferAttribute(sandPositions, 3);
    this.sandPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.sandGeo.setAttribute('position', this.sandPosAttr);
    this.sandMat = new THREE.PointsMaterial({
      color: 0xe3bd82,
      map: this.carAssets.smokePuffTex,
      size: 1.45,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sandPoints = new THREE.Points(this.sandGeo, this.sandMat);
    this.sandPoints.frustumCulled = false;
    this.sandPoints.visible = false;
    this.scene.add(this.sandPoints);

    // Pooled 3D Ballistic Desert Sand Clumps & Rooster-Tail Spray (Zero-GC InstancedMesh)
    this.sandClumpGeo = new THREE.DodecahedronGeometry(0.11, 0);
    this.sandClumpMat = new THREE.MeshStandardMaterial({
      color: 0xe3b56b,
      roughness: 0.92,
      metalness: 0.02,
    });
    this.sandClumpMesh = new THREE.InstancedMesh(this.sandClumpGeo, this.sandClumpMat, this.sandClumpCount);
    this.sandClumpMesh.frustumCulled = false;
    this.sandClumpDummy.scale.set(0, 0, 0);
    this.sandClumpDummy.updateMatrix();
    for (let i = 0; i < this.sandClumpCount; i++) {
      this.sandClumpMesh.setMatrixAt(i, this.sandClumpDummy.matrix);
    }
    this.sandClumpMesh.instanceMatrix.needsUpdate = true;
    this.sandClumpMesh.visible = false;
    this.scene.add(this.sandClumpMesh);

    // 3D Police Chase Helicopter (spawns overhead at Wanted Level >= 2)
    const heliGrp = new THREE.Group();
    const hBodyMat = new THREE.MeshStandardMaterial({ color: 0x0f1f38, roughness: 0.34, metalness: 0.6 });
    const hWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.42, metalness: 0.25 });
    const hGlassMat = new THREE.MeshStandardMaterial({ color: 0x071220, roughness: 0.08, metalness: 0.85 });
    const hRotorMat = new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.5, metalness: 0.65 });
    const fuselage = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.55, 5.2), hBodyMat);
    heliGrp.add(fuselage);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.36, 4.9), hWhiteMat);
    stripe.position.y = -0.15;
    heliGrp.add(stripe);
    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(1.06, 12, 10), hGlassMat);
    cockpit.scale.set(0.95, 0.72, 1.15);
    cockpit.position.set(0, -0.05, -2.2);
    heliGrp.add(cockpit);
    const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 5.8), hBodyMat);
    tailBoom.position.set(0, 0.25, 4.9);
    heliGrp.add(tailBoom);
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.9, 1.1), hWhiteMat);
    tailFin.position.set(0, 0.95, 7.6);
    heliGrp.add(tailFin);
    for (const sx of [-1.05, 1.05]) {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.4, 8), hRotorMat);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(sx, -1.25, -0.4);
      heliGrp.add(skid);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.14), hRotorMat);
      strut.position.set(sx * 0.78, -0.95, -1.0);
      heliGrp.add(strut);
    }
    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 1.25, -0.2);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.08, 0.36), hRotorMat);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 10.8), hRotorMat);
    mainRotor.add(blade1, blade2);
    heliGrp.add(mainRotor);
    const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.22), hRotorMat);
    tailRotor.position.set(0.24, 1.15, 7.8);
    heliGrp.add(tailRotor);
    const hBeaconRMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
    const hBeaconBMat = new THREE.MeshBasicMaterial({ color: 0x2299ff });
    const hBeaconR = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), hBeaconRMat);
    hBeaconR.position.set(-0.95, -0.82, 0.6);
    const hBeaconB = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), hBeaconBMat);
    hBeaconB.position.set(0.95, -0.82, 0.6);
    heliGrp.add(hBeaconR, hBeaconB);
    const spotConeGeo = new THREE.ConeGeometry(7.2, 34, 16, 1, true);
    spotConeGeo.translate(0, -17, 0);
    const spotCone = new THREE.Mesh(
      spotConeGeo,
      new THREE.MeshBasicMaterial({
        color: 0xeaf6ff,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    spotCone.position.set(0, -0.8, -1.6);
    heliGrp.add(spotCone);
    heliGrp.visible = false;
    this.scene.add(heliGrp);
    this.heliGroup = heliGrp;
    this.heliMainRotor = mainRotor;
    this.heliTailRotor = tailRotor;
    this.heliSpotCone = spotCone;
    this.heliBeaconR = hBeaconRMat;
    this.heliBeaconB = hBeaconBMat;
    const hGroundPool = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 16),
      new THREE.MeshBasicMaterial({
        map: this.carAssets.softGlowTex,
        color: 0xeef8ff,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    hGroundPool.rotation.x = -Math.PI / 2;
    hGroundPool.visible = false;
    this.scene.add(hGroundPool);
    this.heliGroundPool = hGroundPool;

    // Translucent Neon Cyan Ghost Car for Time Attack Replays
    const ghostGrp = new THREE.Group();
    const gMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const gBody = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.72, 4.55), gMat);
    gBody.position.y = 0.62;
    const gCab = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.56, 2.15), gMat);
    gCab.position.set(0, 1.18, 0.12);
    ghostGrp.add(gBody, gCab);
    ghostGrp.visible = false;
    this.scene.add(ghostGrp);
    this.ghostGroup = ghostGrp;
    this.ghostMat = gMat;

    // 3D Race Checkpoint Archway (wide 42m glowing neon gantry over wide boulevards)
    const archGrp = new THREE.Group();
    const archPillarMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.7 });
    const archGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
    });
    const archPillarGeo = new THREE.BoxGeometry(1.3, 12.2, 1.3);
    const archBarGeo = new THREE.BoxGeometry(43.2, 1.45, 1.3);
    const leftP = new THREE.Mesh(archPillarGeo, archPillarMat);
    leftP.position.set(-21.0, 6.1, 0);
    const rightP = new THREE.Mesh(archPillarGeo, archPillarMat);
    rightP.position.set(21.0, 6.1, 0);
    const topBar = new THREE.Mesh(archBarGeo, archGlowMat);
    topBar.position.set(0, 11.8, 0);
    const leftStrip = new THREE.Mesh(new THREE.BoxGeometry(0.36, 11.2, 1.32), archGlowMat);
    leftStrip.position.set(-20.2, 5.6, 0);
    const rightStrip = new THREE.Mesh(new THREE.BoxGeometry(0.36, 11.2, 1.32), archGlowMat);
    rightStrip.position.set(20.2, 5.6, 0);
    archGrp.add(leftP, rightP, topBar, leftStrip, rightStrip);
    archGrp.visible = false;
    this.scene.add(archGrp);
    this.raceArchGroup = archGrp;
    this.raceArchMat = archGlowMat;

    // 3D Checkered Start/Finish Gantry (wide 43m span + 5 animated start countdown light pods)
    const finCanvas = document.createElement('canvas');
    finCanvas.width = 256;
    finCanvas.height = 64;
    const fctx = finCanvas.getContext('2d');
    if (fctx) {
      for (let cy = 0; cy < 4; cy++) {
        for (let cx = 0; cx < 16; cx++) {
          fctx.fillStyle = (cx + cy) % 2 === 0 ? '#ffffff' : '#0b0f19';
          fctx.fillRect(cx * 16, cy * 16, 16, 16);
        }
      }
    }
    const finTex = new THREE.CanvasTexture(finCanvas);
    finTex.colorSpace = THREE.SRGBColorSpace;
    const finGrp = new THREE.Group();
    const fLeft = new THREE.Mesh(archPillarGeo, archPillarMat);
    fLeft.position.set(-21.5, 6.1, 0);
    const fRight = new THREE.Mesh(archPillarGeo, archPillarMat);
    fRight.position.set(21.5, 6.1, 0);
    const fBanner = new THREE.Mesh(
      new THREE.BoxGeometry(43.2, 2.7, 1.05),
      new THREE.MeshBasicMaterial({ map: finTex })
    );
    fBanner.position.set(0, 12.1, 0);
    const fGoldStrip = new THREE.Mesh(
      new THREE.BoxGeometry(43.8, 0.42, 1.32),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    fGoldStrip.position.set(0, 10.55, 0);
    const fGroundLine = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 3.0),
      new THREE.MeshBasicMaterial({ map: finTex, side: THREE.DoubleSide })
    );
    fGroundLine.rotation.x = -Math.PI / 2;
    fGroundLine.position.y = 0.09;
    const podHousing = new THREE.Mesh(new THREE.BoxGeometry(10.8, 1.35, 0.85), archPillarMat);
    podHousing.position.set(0, 9.5, 0);
    this.startLightMats = [];
    const lightPodGeo = new THREE.SphereGeometry(0.44, 12, 10);
    for (let li = 0; li < 5; li++) {
      const lMat = new THREE.MeshBasicMaterial({ color: 0x260808 });
      const lMesh = new THREE.Mesh(lightPodGeo, lMat);
      lMesh.position.set((li - 2) * 2.05, 9.5, 0.45);
      finGrp.add(lMesh);
      this.startLightMats.push(lMat);
    }
    finGrp.add(fLeft, fRight, fBanner, fGoldStrip, fGroundLine, podHousing);
    finGrp.visible = false;
    this.scene.add(finGrp);
    this.finishArchGroup = finGrp;
    this.finishArchTex = finTex;

    // Volumetric GLSL Plasma Afterburner Flames (soft core-to-wisp fade, zero hard cone edges)
    const flameGrp = new THREE.Group();
    const flameMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1.0 },
        uNitro: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        uniform float uNitro;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          // vUv.y: 0 = exhaust lip (base), 1 = flame tip
          float base = clamp(1.0 - vUv.y, 0.0, 1.0);
          float viewDot = abs(dot(normalize(vNormalV), normalize(vViewPos)));
          float edgeFade = pow(viewDot, 1.35);
          float wave = 0.78 + 0.22 * sin(vUv.y * 22.0 - uTime * 54.0 + vUv.x * 12.566);
          float tipFade = smoothstep(0.0, 0.20, vUv.y) * smoothstep(1.0, 0.14, vUv.y);
          float alpha = tipFade * edgeFade * wave * uIntensity * 0.88;
          vec3 coreCol = mix(vec3(1.0, 0.76, 0.32), vec3(0.76, 0.94, 1.0), uNitro);
          vec3 midCol  = mix(vec3(1.0, 0.42, 0.08), vec3(0.28, 0.68, 1.0), uNitro * 0.68);
          vec3 tipCol  = vec3(1.0, 0.28, 0.04);
          vec3 col = mix(tipCol, midCol, smoothstep(0.10, 0.55, base));
          col = mix(col, coreCol, smoothstep(0.55, 0.95, base));
          gl_FragColor = vec4(col * (1.25 + base * 0.75), alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const coneGeo = new THREE.CylinderGeometry(0.015, 0.145, 1.38, 20, 8, true);
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 0, 0.64);
    const coneL = new THREE.Mesh(coneGeo, flameMat);
    const coneR = new THREE.Mesh(coneGeo, flameMat);
    flameGrp.add(coneL, coneR);
    flameGrp.visible = false;
    this.scene.add(flameGrp);
    this.nitroFlameGroup = flameGrp;
    this.nitroFlameCones = [coneL, coneR];
    this.nitroFlameMat = flameMat;
    if (!this.isSoftwareGl) {
      const nl = new THREE.PointLight(0xff8e2a, 0, 9.5, 2);
      nl.castShadow = false;
      this.scene.add(nl);
      this.nitroLight = nl;
    }

    // Kinetic 3D High-Speed Wind Streaks (zero-GC buffer update at >115 km/h or Nitro)
    this.windSeeds = new Float32Array(this.windCount * 3);
    const windPos = new Float32Array(this.windCount * 6);
    for (let i = 0; i < this.windCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.windSeeds[i * 3 + 0] = side * (2.6 + Math.random() * 8.5);
      this.windSeeds[i * 3 + 1] = 0.6 + Math.random() * 5.2;
      this.windSeeds[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }
    this.windGeo = new THREE.BufferGeometry();
    this.windPosAttr = new THREE.BufferAttribute(windPos, 3);
    this.windPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.windGeo.setAttribute('position', this.windPosAttr);
    this.windMat = new THREE.LineBasicMaterial({
      color: 0xcbeeff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.windLines = new THREE.LineSegments(this.windGeo, this.windMat);
    this.windLines.frustumCulled = false;
    this.windLines.visible = false;
    this.scene.add(this.windLines);

    this.buildMinimapBase();

    reportProgress(86, 'جاري تجهيز سيارتك...');
    if (foundSpec.modelUrl) {
      // Give the selected vehicle enough time to finish downloading before entering the drive scene.
      // This greatly reduces the chance of spawning the procedural placeholder body.
      await waitForCarModelReady(foundSpec.modelUrl, mobile ? 10000 : 9000);
    }
    reportProgress(91, 'جاري تركيب مجسم السيارة والصوت...');
    if (this.destroyed || isAborted?.()) return;

    this.playerSpec = foundSpec;
    this.playerEffectiveSpec = applyCarUpgrades(foundSpec, this.playerUpgrades);
    this.playerRearTipDist =
      (Math.max(...foundSpec.bodyProfile.map((pt) => pt[0])) * LONG_STRETCH + 0.04) * CAR_SCALE;
    this.playerColor = initialColor || foundSpec.defaultColor;
    this.playerCar = buildCarWithoutSceneLighting(this.playerSpec, this.carAssets, {
      colorHex: this.playerColor,
      detailedInterior: true,
      withLights: true,
      lightweightPaint: this.isLowEndDevice(),
      dashboardCluster: this.dashCluster,
      rimFinish: this.playerRimFinish,
      upgrades: this.playerUpgrades,
      onReady: this.compileObjectShadersAsync,
    });
    this.playerCar.group.position.set(0, 0, 0);
    // Soft grounded radial contact shadow decal (0.01 ms GPU) for phones where real shadow maps are off.
    if (!this.contactShadowMesh) {
      const shCanvas = document.createElement('canvas');
      shCanvas.width = 128;
      shCanvas.height = 256;
      const sg = shCanvas.getContext('2d');
      if (sg) {
        sg.clearRect(0, 0, 128, 256);
        // Deep elongated chassis underbody AO pool
        const grad = sg.createRadialGradient(64, 128, 12, 64, 128, 60);
        grad.addColorStop(0.0, 'rgba(0,0,0,0.88)');
        grad.addColorStop(0.48, 'rgba(0,0,0,0.58)');
        grad.addColorStop(0.80, 'rgba(0,0,0,0.18)');
        grad.addColorStop(1.0, 'rgba(0,0,0,0)');
        sg.save();
        sg.translate(64, 128);
        sg.scale(0.96, 1.98);
        sg.translate(-64, -128);
        sg.fillStyle = grad;
        sg.fillRect(0, 0, 128, 256);
        sg.restore();
        // Crisp 4-tire contact-patch occlusion pools so wheels look physically heavy & welded to asphalt
        const wheelSpots = [
          [24, 58],
          [104, 58],
          [24, 198],
          [104, 198],
        ];
        for (const [wx, wy] of wheelSpots) {
          const wg = sg.createRadialGradient(wx, wy, 3, wx, wy, 20);
          wg.addColorStop(0.0, 'rgba(0,0,0,0.92)');
          wg.addColorStop(0.55, 'rgba(0,0,0,0.44)');
          wg.addColorStop(1.0, 'rgba(0,0,0,0)');
          sg.fillStyle = wg;
          sg.beginPath();
          sg.ellipse(wx, wy, 15, 22, 0, 0, Math.PI * 2);
          sg.fill();
        }
      }
      this.contactShadowTex = new THREE.CanvasTexture(shCanvas);
      this.contactShadowMat = new THREE.MeshBasicMaterial({
        map: this.contactShadowTex,
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const csGeo = new THREE.PlaneGeometry(1, 1);
      csGeo.rotateX(-Math.PI / 2);
      this.contactShadowMesh = new THREE.Mesh(csGeo, this.contactShadowMat);
      this.contactShadowMesh.renderOrder = 1;
      // Keep a soft ambient-occlusion pool under the car at all times so tires look welded to the tarmac.
      this.contactShadowMesh.visible = true;
      this.scene.add(this.contactShadowMesh);
    }
    if (!this.brakeGlowMesh) {
      const bgCanvas = document.createElement('canvas');
      bgCanvas.width = 256;
      bgCanvas.height = 256;
      const bCtx = bgCanvas.getContext('2d');
      if (bCtx) {
        for (const cx of [78, 178]) {
          const rg = bCtx.createRadialGradient(cx, 118, 6, cx, 118, 86);
          rg.addColorStop(0.0, 'rgba(255,36,28,0.88)');
          rg.addColorStop(0.42, 'rgba(220,20,16,0.34)');
          rg.addColorStop(1.0, 'rgba(180,0,0,0)');
          bCtx.fillStyle = rg;
          bCtx.fillRect(0, 0, 256, 256);
        }
      }
      this.brakeGlowTex = new THREE.CanvasTexture(bgCanvas);
      this.brakeGlowTex.colorSpace = THREE.SRGBColorSpace;
      this.brakeGlowMat = new THREE.MeshBasicMaterial({
        map: this.brakeGlowTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const bgGeo = new THREE.PlaneGeometry(1, 1);
      bgGeo.rotateX(-Math.PI / 2);
      this.brakeGlowMesh = new THREE.Mesh(bgGeo, this.brakeGlowMat);
      this.brakeGlowMesh.renderOrder = 2;
      this.brakeGlowMesh.visible = false;
      this.scene.add(this.brakeGlowMesh);
    }
    this.updateDayNightCycle(this.dayPhase, true);
    this.scene.add(this.playerCar.group);
    this.startFreeDrive();
    this.audio.setEngineType(this.playerSpec.engineType);
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    this.pendingRivalIdx = 0;

    reportProgress(95, 'جاري تجهيز الرسوميات والمؤثرات...');
    this.cam.position.set(0, 2.28, 5.85);
    this.cam.lookAt(0, 0.96, -6.5);
    this.skySystem.update(0, this.cam.position);
    this.updateDayNightCycle(this.dayPhase);
    this.sunLight.position.set(this._sunDir.x * 420, Math.max(85, this._sunDir.y * 420), this._sunDir.z * 420);
    this.sunLight.target.position.set(0, 0, 0);

    const rendererAny = this.renderer as unknown as {
      compileAsync?: (object: THREE.Object3D, camera: THREE.Camera, targetScene?: THREE.Scene | null) => Promise<THREE.Object3D>;
    };
    if (!this.isSoftwareGl && !this.destroyed) {
      if (typeof rendererAny.compileAsync === 'function') {
        try {
          await Promise.race([
            rendererAny.compileAsync(this.scene, this.cam),
            new Promise<void>((res) => setTimeout(res, lowEnd ? 1100 : mobile ? 1400 : 1800)),
          ]);
        } catch {
          // Fallback smoothly if compileAsync is unsupported
        }
      } else {
        try {
          this.renderer.compile(this.scene, this.cam);
        } catch {
          // Ignore compile warnings on older drivers
        }
      }
    }
    if (this.destroyed || isAborted?.()) return;

    reportProgress(100, 'جاهز للانطلاق!');
    this.lastFrameMs = performance.now();
    this.frameId = requestAnimationFrame(this.tick);
  }

  private compileObjectShadersAsync = (obj: THREE.Object3D) => {
    if (this.destroyed || this.contextLost) return;
    const rendererAny = this.renderer as unknown as {
      compileAsync?: (object: THREE.Object3D, camera: THREE.Camera, targetScene?: THREE.Scene | null) => Promise<THREE.Object3D>;
    };
    if (typeof rendererAny.compileAsync === 'function') {
      void rendererAny.compileAsync(obj, this.cam, this.scene).catch(() => undefined);
    }
  };

  private buildSingleRival(idx: number) {
    const findCar = (id: string) => CARS_CATALOG.find((c) => c.id === id) || CARS_CATALOG[0];
    const rivalCarIds = [
      'aston_martin_vantage_gte_2018',
      'lotus_exige_cup_380_2017',
      'chevrolet_camaro_1le',
      'renault_megane_grand_tour_2009',
    ];
    const rivalRims: ('silver' | 'black' | 'gold')[] = ['gold', 'black', 'silver', 'gold'];
    const spec = findCar(rivalCarIds[idx] || 'aston_martin_vantage_gte_2018');
    const car = buildCarWithoutSceneLighting(spec, this.carAssets, {
      colorHex: spec.defaultColor,
      detailedInterior: false,
      withLights: false,
      lightweightPaint: true,
      rimFinish: rivalRims[idx] || 'silver',
      onReady: this.compileObjectShadersAsync,
    });
    car.group.visible = false;
    this.scene.add(car.group);
    const laneX = [-10.5, -3.6, 3.6, 10.5][idx] ?? 0;
    this.rivals.push({
      spec,
      car,
      x0: laneX,
      baseSpeed: [46, 49, 52, 55][idx] ?? 50,
      v: 0,
      vxOff: 0,
      spin: 0,
      heading: 0,
      steer: 0,
      pitch: 0,
      roll: 0,
      wpIndex: 1,
      laneOffset: laneX,
      nitroTimer: 0,
      nitroCooldown: 4 + idx * 1.5,
      distAlongTrack: 0,
    });
  }

  private ensureRivalsBuilt() {
    const rivalLimit = this.isMobileViewport() ? 2 : 4;
    while (this.pendingRivalIdx < rivalLimit) {
      this.buildSingleRival(this.pendingRivalIdx++);
    }
  }

  private processBackgroundBuildQueue(rawDt: number) {
    if (rawDt > 0.022 || this.frameCounter % (this.isMobileViewport() ? 10 : 3) !== 0) return;
    if (this.pendingRivalIdx < (this.isMobileViewport() ? 2 : 4)) {
      this.buildSingleRival(this.pendingRivalIdx++);
    }
  }

  private buildMinimapBase() {
    const MM = 240;
    const mb = this.minimapBase.getContext('2d')!;
    const { minX, maxX, minZ, maxZ } = this.city.bounds;
    const worldW = maxX - minX;
    const worldH = maxZ - minZ;
    const mmScaleX = MM / worldW;
    const mmScaleZ = MM / worldH;
    const toMMX = (x: number) => (x - minX) * mmScaleX;
    const toMMZ = (z: number) => (z - minZ) * mmScaleZ;

    mb.fillStyle = '#29343e';
    mb.fillRect(0, 0, MM, MM);
    mb.strokeStyle = 'rgba(148, 163, 184, 0.7)';
    mb.lineWidth = 1;
    mb.strokeRect(0.5, 0.5, MM - 1, MM - 1);
    mb.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    mb.lineWidth = 2.2;
    mb.beginPath();
    this.city.waypoints.forEach((point, index) => {
      if (index === 0) mb.moveTo(toMMX(point.x), toMMZ(point.z));
      else mb.lineTo(toMMX(point.x), toMMZ(point.z));
    });
    mb.closePath();
    mb.stroke();
    mb.fillStyle = '#ffd24a';
    const start = this.city.waypoints[0];
    mb.fillRect(toMMX(start.x) - 2, toMMZ(start.z) - 2, 4, 4);
  }

  private getEffectiveAnisotropy(): number {
    if (this.isSoftwareGl) return 1;
    // Maximum hardware grazing-angle anisotropic filtering on every device and map.
    return this.anisotropy;
  }

  private mobileViewportCache: { value: boolean; at: number } | null = null;
  private lowEndDeviceCache: boolean | null = null;

  private isLowEndDevice(): boolean {
    if (typeof navigator === 'undefined') return false;
    if (this.lowEndDeviceCache !== null) return this.lowEndDeviceCache;
    const deviceMemory = Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0);
    const cores = navigator.hardwareConcurrency || 8;
    // Do not wrongly flag 4-core iPhones or mid-range Android phones with ample RAM as ultra-weak.
    this.lowEndDeviceCache =
      (deviceMemory > 0 && deviceMemory <= 2) ||
      (cores > 0 && cores <= 2) ||
      (cores > 0 && cores <= 4 && deviceMemory > 0 && deviceMemory <= 3);
    return this.lowEndDeviceCache;
  }

  /** Cached for 1.5 s: it used to run matchMedia several times per frame. */
  private isMobileViewport(): boolean {
    if (typeof window === 'undefined') return false;
    const now = performance.now();
    if (this.mobileViewportCache && now - this.mobileViewportCache.at < 1500) {
      return this.mobileViewportCache.value;
    }
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    const minDim = Math.min(window.innerWidth || 0, window.innerHeight || 0);
    const maxDim = Math.max(window.innerWidth || 0, window.innerHeight || 0);
    // Catch ALL phones in portrait AND landscape (including large 960–1100px+ phones like iPhone Pro Max / Ultra).
    const compactTouchScreen =
      (isCoarse && (minDim <= 820 || maxDim <= 1400)) ||
      (navigator.maxTouchPoints > 0 && minDim <= 820);
    const value = compactTouchScreen || this.isLowEndDevice();
    this.mobileViewportCache = { value, at: now };
    return value;
  }

  private setupComposer(viewW: number, viewH: number) {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.clarityPass = null;
    }
    this.useComposer = false;
    const q = this.settings.quality;
    if (this.isSoftwareGl || this.isMobileViewport() || q === 'low') {
      return;
    }
    try {
      const pr = this.renderer.getPixelRatio();
      const rtW = Math.max(1, Math.floor(viewW * pr));
      const rtH = Math.max(1, Math.floor(viewH * pr));
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const isGL2 = this.renderer.capabilities.isWebGL2;
      const canHalfFloat = isGL2 && Boolean(gl.getExtension('EXT_color_buffer_float'));
      const maxSamples = isGL2 ? Number(gl.getParameter(gl.MAX_SAMPLES) || 0) : 0;
      // 2x hardware MSAA balances crisp edges with dramatically lower GPU bandwidth than 4x HalfFloat MSAA.
      const targetSamples =
        this.adaptiveLevel >= 1 ? 0 : maxSamples >= 2 ? 2 : 0;
      const rt = new THREE.WebGLRenderTarget(rtW, rtH, {
        type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        samples: targetSamples,
      });
      const composer = new EffectComposer(this.renderer, rt);
      composer.setPixelRatio(pr);
      composer.setSize(viewW, viewH);
      composer.addPass(new RenderPass(this.scene, this.cam));
      composer.addPass(new OutputPass());
      const clarity = new ShaderPass(CLARITY_GRADE_SHADER);
      clarity.uniforms.uSharpness.value = q === 'extreme' ? 0.64 : q === 'ultra' ? 0.56 : q === 'high' ? 0.48 : 0.40;
      clarity.uniforms.uResolution.value.set(rtW, rtH);
      composer.addPass(clarity);
      this.composer = composer;
      this.clarityPass = clarity;
      this.useComposer = true;
    } catch {
      this.composer = null;
      this.clarityPass = null;
      this.useComposer = false;
    }
  }

  private renderSceneFrame() {
    const dirCam = (window as any).__faresCam;
    if (typeof dirCam === 'function') dirCam(this);
    if (this.useComposer && this.composer && this.clarityPass) {
      const size = this.renderer.getDrawingBufferSize(this._v2Buf);
      this.clarityPass.uniforms.uResolution.value.set(Math.max(1, size.x), Math.max(1, size.y));
      const goldenW = this.dayCycleGoldenBlend * (1 - this.dayCycleNightBlend);
      this.clarityPass.uniforms.uGolden.value = goldenW;
      this.clarityPass.uniforms.uNight.value = this.dayCycleNightBlend;
      // Zero speed-linked post-processing blur or darkening at any speed or nitro
      this.clarityPass.uniforms.uSpeed.value = 0;
      // Skip sun projection outside golden hour to save per-frame matrix work at midday & night
      if (goldenW > 0.04 && this.rainIntensity < 0.92) {
        const sunScreen = this._v3a.copy(this.cam.position).addScaledVector(this._sunDir, 2000).project(this.cam);
        const inFront = sunScreen.z < 1.0 && sunScreen.z > -1.0;
        const sunX = sunScreen.x * 0.5 + 0.5;
        const sunY = sunScreen.y * 0.5 + 0.5;
        this.clarityPass.uniforms.uSunPos.value.set(sunX, sunY);
        const edgeFade = inFront ? THREE.MathUtils.clamp(1.25 - Math.hypot(sunX - 0.5, sunY - 0.5) * 1.15, 0, 1) : 0;
        this.clarityPass.uniforms.uSunVis.value = edgeFade * (1 - this.rainIntensity * 0.85) * (1 - this.dayCycleNightBlend);
      } else {
        this.clarityPass.uniforms.uSunVis.value = 0;
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.cam);
    }
  }

  private getEffectiveDrawDistance(): 'short' | 'medium' | 'far' {
    if (this.isSoftwareGl || this.adaptiveLevel === 2) return 'short';
    if (this.isMobileViewport()) return this.isLowEndDevice() ? 'short' : 'medium';
    return this.settings.drawDistance;
  }

  private computeTargetPixelRatio(mobileViewport: boolean, viewWidth: number, viewHeight: number): number {
    if (this.isSoftwareGl) return 1;
    const q = this.settings.quality;
    const lowEnd = this.isLowEndDevice();
    const gl = this.renderer.getContext();
    const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const hardwarePixelRatioCap = Math.min(
      (maxViewport?.[0] || 4096) / Math.max(1, viewWidth),
      (maxViewport?.[1] || 4096) / Math.max(1, viewHeight)
    );
    // Crisp high-DPI clarity on healthy phones; smooth bandwidth relief only under sustained load.
    const mobilePixelCap = this.adaptiveLevel >= 2 ? 1.0 : this.adaptiveLevel === 1 ? 1.2 : lowEnd ? 1.25 : 1.65;
    const desktopPixelCap =
      this.adaptiveLevel >= 2
        ? 1.0
        : this.adaptiveLevel === 1
          ? 1.35
          : q === 'extreme'
            ? 1.85
            : q === 'ultra'
              ? 1.75
              : q === 'high'
                ? 1.65
                : q === 'medium'
                  ? 1.5
                  : 1.25;
    const pixelCap = mobileViewport ? mobilePixelCap : desktopPixelCap;
    const requestedPixelRatio = Math.max(1.0, Math.min(window.devicePixelRatio || 1, pixelCap));
    return Math.min(requestedPixelRatio, pixelCap, hardwarePixelRatioCap);
  }

  private applyDynamicPixelRatio() {
    if (!this.renderer || this.isSoftwareGl) return;
    const mobileViewport = this.isMobileViewport();
    const viewWidth = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
    const viewHeight = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
    const nextPr = this.computeTargetPixelRatio(mobileViewport, viewWidth, viewHeight);
    if (Math.abs(nextPr - this.renderer.getPixelRatio()) < 0.06) return;
    this.renderer.setPixelRatio(nextPr);
    if (this.useComposer && this.composer) {
      this.composer.setPixelRatio(nextPr);
      if (this.clarityPass) {
        this.clarityPass.uniforms.uResolution.value.set(
          Math.max(1, Math.floor(viewWidth * nextPr)),
          Math.max(1, Math.floor(viewHeight * nextPr))
        );
      }
    }
  }

  private applyRuntimeQualityState() {
    const q = this.settings.quality;
    const mobileViewport = this.isMobileViewport();
    const viewWidth = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
    const viewHeight = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
    const nextPr = this.computeTargetPixelRatio(mobileViewport, viewWidth, viewHeight);
    this.renderer.setPixelRatio(nextPr);

    // Use crisp grounded contactShadowMesh on low/medium/high phones; allow lightweight real-time shadows on capable flagship phones in Ultra/Extreme.
    const lowEnd = this.isLowEndDevice();
    const flagshipMobileShadows = mobileViewport && !lowEnd && (q === 'ultra' || q === 'extreme') && this.adaptiveLevel === 0;
    const wantShadows =
      !this.isSoftwareGl &&
      (!mobileViewport || flagshipMobileShadows) &&
      this.settings.shadows &&
      this.settings.shadowQuality !== 'off' &&
      this.adaptiveLevel < 2 &&
      Boolean(this.sunLight);
    this.renderer.shadowMap.enabled = wantShadows;
    this.renderer.shadowMap.type =
      mobileViewport || this.adaptiveLevel >= 1 || q === 'low' || q === 'medium'
        ? THREE.PCFShadowMap
        : THREE.PCFSoftShadowMap;
    this.syncShadowAutoUpdate();
    if (wantShadows) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (this.contactShadowMesh) {
      this.contactShadowMesh.visible = true;
    }
    if (this.sunLight) {
      this.sunLight.castShadow = wantShadows;
      if (wantShadows) {
        const maxTex = Number(this.renderer.capabilities.maxTextureSize || 2048);
        // Tight-frustum 2048px shadows are 4x faster than 4096px while staying razor-sharp on the car & nearby skyline.
        const targetMapSize =
          !mobileViewport && (q === 'extreme' || q === 'ultra' || q === 'high') && this.settings.shadowQuality === 'high' && this.adaptiveLevel === 0 && maxTex >= 2048
            ? 2048
            : 1024;
        const ortho = mobileViewport ? 24 : q === 'extreme' && targetMapSize >= 2048 ? 46 : q === 'ultra' && targetMapSize >= 2048 ? 42 : targetMapSize >= 2048 ? 34 : 28;
        const sc = this.sunLight.shadow.camera;
        if (sc.right !== ortho || sc.far !== 840) {
          sc.left = -ortho;
          sc.right = ortho;
          sc.top = ortho;
          sc.bottom = -ortho;
          sc.near = 36;
          sc.far = 840;
          sc.updateProjectionMatrix();
        }
        // Soft natural penumbra with crisp grounding for car contours and nearby buildings
        this.sunLight.shadow.radius = mobileViewport ? 1.5 : 2.1;
        this.sunLight.shadow.bias = -0.00024;
        this.sunLight.shadow.normalBias = 0.022;
        if (this.currentShadowMapSize !== targetMapSize) {
          this.currentShadowMapSize = targetMapSize;
          this.sunLight.shadow.mapSize.set(targetMapSize, targetMapSize);
          if (this.sunLight.shadow.map) {
            this.sunLight.shadow.map.dispose();
            this.sunLight.shadow.map = null;
          }
        }
      }
    }

    // Keep CAS sharpening, pure color grading & MSAA active across desktop Medium/High/Ultra/Extreme (even at adaptiveLevel 1).
    const shouldCompose =
      !this.isSoftwareGl &&
      !mobileViewport &&
      (q === 'medium' || q === 'high' || q === 'ultra' || q === 'extreme') &&
      this.adaptiveLevel <= 1;
    if (shouldCompose && !this.composer) {
      this.setupComposer(viewWidth, viewHeight);
    } else if (!shouldCompose) {
      this.useComposer = false;
    } else if (this.composer) {
      this.composer.setPixelRatio(nextPr);
      this.composer.setSize(viewWidth, viewHeight);
      if (this.clarityPass) {
        this.clarityPass.uniforms.uSharpness.value = q === 'extreme' ? 0.64 : q === 'ultra' ? 0.56 : q === 'high' ? 0.48 : 0.40;
        this.clarityPass.uniforms.uResolution.value.set(
          Math.max(1, Math.floor(viewWidth * nextPr)),
          Math.max(1, Math.floor(viewHeight * nextPr))
        );
      }
      this.useComposer = true;
    }
    this.renderer.domElement.style.filter = '';

    // Keep car-only metallic envMap on phones while disabling scene-wide PMREM IBL on buildings/roads/water
    const carEnv = this.settings.reflections ? this.envTex : null;
    if (this.scene && this.envTex) {
      this.scene.environment = mobileViewport ? null : carEnv;
    }
    if (this.carAssets) {
      setSharedCarEnvMap(this.carAssets, carEnv);
    }
    this.skySystem?.setQuality(!this.isSoftwareGl && !mobileViewport && !lowEnd && (q === 'high' || q === 'ultra' || q === 'extreme'), !mobileViewport && !lowEnd);

    const effDraw = this.getEffectiveDrawDistance();
    if (this.cam) {
      // Match camera far plane tightly to draw distance + fog so phones never waste fill-rate on unseen geometry.
      const targetFar = this.isMobileViewport()
        ? (lowEnd || this.adaptiveLevel >= 2 ? 2200 : this.adaptiveLevel === 1 ? 2600 : 3000)
        : (effDraw === 'short'
          ? 4400
          : effDraw === 'medium'
            ? 7800
            : this.settings.quality === 'extreme'
              ? 16000
              : this.settings.quality === 'ultra'
                ? 14000
                : 12000);
      if (Math.abs(this.cam.far - targetFar) > 10) {
        this.cam.far = targetFar;
        this.cam.updateProjectionMatrix();
      }
    }
    this.city?.setDrawDistance(effDraw);
  }

  private applyRendererQuality() {
    this.applyRuntimeQualityState();
  }

  private updateDayNightCycle(phase: number, forceCityUpdate = false) {
    if (!this.skySystem) return;
    const st = this.skySystem.setDayCycle(phase);
    const nb = st.nightBlend;
    this.nightBlendNow = nb;
    const gb = st.goldenBlend * (1 - nb);
    const db = Math.max(0, 1 - nb - gb);

    this.dayCycleNightBlend = nb;
    this.dayCycleGoldenBlend = st.goldenBlend;
    this._sunDir.copy(st.sunDir);

    const setMixed = (out: THREE.Color, cDay: THREE.Color, cGold: THREE.Color, cNight: THREE.Color) => {
      out.setRGB(
        cDay.r * db + cGold.r * gb + cNight.r * nb,
        cDay.g * db + cGold.g * gb + cNight.g * nb,
        cDay.b * db + cGold.b * gb + cNight.b * nb
      );
    };

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(st.fogColor);
      if (this.sandIntensity > 0.01) {
        this.scene.background.lerp(this._cSandFog, this.sandIntensity * 0.65);
      }
      const dawnMask = Math.max(0, 1 - Math.abs(phase - 0.28) / 0.07);
      if (dawnMask > 0.01) {
        this.scene.background.lerp(this._cDawnFog, dawnMask * 0.14);
      }
    }
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(st.fogColor);
      const dawnMask = Math.max(0, 1 - Math.abs(phase - 0.28) / 0.07);
      if (dawnMask > 0.01) {
        this.scene.fog.color.lerp(this._cDawnFog, dawnMask * 0.14);
      }
      if (this.sandIntensity > 0.01) {
        this.scene.fog.color.lerp(this._cSandFog, this.sandIntensity * 0.7);
      }
      if (this.rainIntensity > 0.01) {
        // Cool overcast storm horizon darkening so rainstorms look authentically drenched
        const r = this.scene.fog.color.r;
        const g = this.scene.fog.color.g;
        const b = this.scene.fog.color.b;
        const gray = r * 0.299 + g * 0.587 + b * 0.114;
        const k = Math.min(0.62, this.rainIntensity * 0.58);
        this.scene.fog.color.setRGB(
          r * (1 - k) + gray * 0.62 * k,
          g * (1 - k) + gray * 0.69 * k,
          b * (1 - k) + gray * 0.80 * k
        );
        if (this.scene.background instanceof THREE.Color) {
          this.scene.background.lerp(this.scene.fog.color, k * 0.85);
        }
      }
      const effDraw = this.getEffectiveDrawDistance();
      const drawFogMult = effDraw === 'short' ? 0.56 : effDraw === 'medium' ? 0.88 : 1.25;
      const farLimit = this.cam ? this.cam.far * 0.94 : 12000;
      const rawNear =
        (720 * db + 420 * gb + 320 * nb) *
        drawFogMult *
        (1 - this.rainIntensity * 0.48 - this.sandIntensity * 0.65);
      const rawFar =
        (5400 * db + 4100 * gb + 3200 * nb) *
        drawFogMult *
        (1 - this.rainIntensity * 0.34 - this.sandIntensity * 0.56);
      // Keep the car and ~300-550m of road razor-sharp while fading distant blocks and mountains with aerial depth.
      this.scene.fog.far = Math.max(850, Math.min(rawFar, farLimit));
      this.scene.fog.near = Math.max(180, Math.min(rawNear, this.scene.fog.far * 0.58));
    }

    setMixed(this.hemiLight.color, this._cDayHemiSky, this._cGoldHemiSky, this._cNightHemiSky);
    setMixed(this.hemiLight.groundColor, this._cDayHemiGnd, this._cGoldHemiGnd, this._cNightHemiGnd);
    const flashBoost = this.lightningFlash > 0.01 ? this.lightningFlash * (0.7 + 0.3 * Math.sin(this.lightningFlash * 28)) : 0;
    const overcastFill = 1 + this.rainIntensity * 0.16;
    this.hemiLight.intensity = (1.02 * db + 0.80 * gb + 0.50 * nb) * overcastFill + flashBoost * 1.1;

    setMixed(this.sunLight.color, this._cDaySun, this._cGoldSun, this._cNightSun);
    if (this.rainIntensity > 0.01) {
      this.sunLight.color.lerp(this._cRainSun, this.rainIntensity * 0.48);
    }
    if (this.sandIntensity > 0.01) {
      this.sunLight.color.lerp(this._cSandSun, this.sandIntensity * 0.55);
    }
    const weatherSunAtten = Math.max(0.38, 1 - this.rainIntensity * 0.52 - this.sandIntensity * 0.36);
    this.sunLight.intensity = (3.35 * db + 2.78 * gb + 0.54 * nb) * weatherSunAtten + flashBoost * 1.8;

    if (this.rimLight) {
      this.rimLight.intensity = (0.94 * db + 1.15 * gb + 0.78 * nb) * (1 + this.rainIntensity * 0.24);
      this.rimLight.color.setHex(
        nb > 0.5 ? 0x6cb0ff : this.rainIntensity > 0.35 ? 0xaad0f5 : gb > 0.4 ? 0xffac52 : 0x94d0ff
      );
    }
    if (this.renderer.shadowMap.enabled && !this.renderer.shadowMap.autoUpdate) {
      this.renderer.shadowMap.needsUpdate = true;
    }

    const isMobEnv = this.isMobileViewport();
    // Swap baked HDR sky/neon environment map automatically across Day / Golden Hour / Night
    if (this.envTexByMode) {
      const nextMode: EnvTimeMode = nb > 0.52 ? 'night' : gb > 0.34 ? 'golden' : 'day';
      if (nextMode !== this.activeEnvMode) {
        this.activeEnvMode = nextMode;
        this.envTex = this.envTexByMode[nextMode];
        if (this.settings.reflections && !isMobEnv) {
          this.scene.environment = this.envTex;
        } else if (isMobEnv) {
          this.scene.environment = null;
        }
        if (this.carAssets) {
          setSharedCarEnvMap(this.carAssets, this.settings.reflections ? this.envTex : null);
        }
      }
    }

    // Crisp showroom-glossy HDR reflections across metallic paint, chrome trim, alloy rims & tinted glass
    this.scene.environmentIntensity = 1.08 * db + 1.0 * gb + 0.78 * nb;
    this.carEnvLevel = this.scene.environmentIntensity * ((isMobEnv ? 1.38 : 1.32) + nb * 0.18 + gb * 0.10);
    {
      const env = (this.settings.reflections ? this.envTex : null) as THREE.Texture | null;
      if (
        forceCityUpdate ||
        this.lastSyncedCarEnvTex !== env ||
        Math.abs(this.carEnvLevel - this.lastSyncedCarEnvLevel) > 0.015
      ) {
        this.lastSyncedCarEnvTex = env;
        this.lastSyncedCarEnvLevel = this.carEnvLevel;
        syncCarEnvironment(this.playerCar?.group, env, this.carEnvLevel);
        for (const r of this.rivals) syncCarEnvironment(r.car.group, env, this.carEnvLevel);
        this.remoteRacers.forEach((entry) => syncCarEnvironment(entry.car.group, env, this.carEnvLevel));
        this.traffic?.cars.forEach((tc) => syncCarEnvironment(tc.car.group, env, this.carEnvLevel));
      }
    }
    const mobileExpBoost = isMobEnv ? 1.05 : 1.0;
    const qualityExposure = (this.settings.quality === 'extreme' ? 1.04 : this.settings.quality === 'ultra' ? 1.03 : this.settings.quality === 'high' ? 1.02 : 1.00) * mobileExpBoost;
    this.renderer.toneMappingExposure =
      qualityExposure * (1.02 * db + 1.04 * gb + 1.07 * nb);

    if (
      this.city &&
      (forceCityUpdate ||
        Math.abs(nb - this.lastCityLightNight) > 0.004 ||
        Math.abs(st.goldenBlend - this.lastCityLightGold) > 0.004)
    ) {
      this.lastCityLightNight = nb;
      this.lastCityLightGold = st.goldenBlend;
      this.city.setDayNightState(nb, st.goldenBlend);
    }

    const autoBeam = THREE.MathUtils.clamp(
      nb * 1.0 + st.goldenBlend * 0.42 + this.rainIntensity * 0.48 + this.sandIntensity * 0.45,
      0,
      1
    );
    const beamFactor =
      this.headlightsOverride === false
        ? 0
        : this.headlightsOverride === true
          ? Math.max(autoBeam, 0.9)
          : autoBeam;
    this.playerCar?.setNightBeamIntensity(beamFactor);
  }

  public updateSettings(next: GraphicsSettings) {
    const texChanged = next.textureQuality !== this.settings.textureQuality;
    this.settings = { ...next };
    if (!next.adaptiveQuality) {
      this.adaptiveLevel = 0;
    }
    this.applyRendererQuality();
    this.updateDayNightCycle(this.dayPhase, true);

    if (texChanged) {
      const aniso = this.getEffectiveAnisotropy();
      this.city?.setTextureAnisotropy(aniso);
      if (this.carAssets) {
        setSharedCarTextureAnisotropy(this.carAssets, aniso);
      }
    }
    this.onResize();
  }

  public selectCar(
    carId: string,
    colorHex?: string,
    rimFinish: 'silver' | 'black' | 'gold' = 'silver',
    upgrades: CarUpgrades = this.playerUpgrades
  ) {
    const spec = CARS_CATALOG.find((c) => c.id === carId) || CARS_CATALOG[0];
    const wasPreviewing = Boolean(this.lobbyPreviewKey);
    this.lobbyPreviewKey = '';
    this.lobbyPreviewCarSpecId = '';

    if (spec.modelUrl) {
      prioritizeCarModel(spec.modelUrl);
    }

    const upgradesEqual =
      this.playerUpgrades.engineStage === upgrades.engineStage &&
      this.playerUpgrades.handlingStage === upgrades.handlingStage &&
      this.playerUpgrades.nitroStage === upgrades.nitroStage &&
      (this.playerUpgrades.speedStage ?? 0) === (upgrades.speedStage ?? 0) &&
      (this.playerUpgrades.turboTier ?? 0) === (upgrades.turboTier ?? 0) &&
      this.playerUpgrades.aeroKit === upgrades.aeroKit &&
      this.playerUpgrades.underglowColor === upgrades.underglowColor &&
      this.playerUpgrades.headlightTint === upgrades.headlightTint;

    // Fast paint-only swap without rebuilding the 3D GLB car
    if (!wasPreviewing && this.playerSpec.id === spec.id && this.playerRimFinish === rimFinish && upgradesEqual && this.playerCar) {
      const nextColor = colorHex || spec.defaultColor;
      if (this.playerColor !== nextColor) {
        this.playerColor = nextColor;
        this.playerCar.setPaintColor(nextColor);
      }
      this.say(`تم تجهيز ${spec.arLabel}`, 1400);
      return;
    }

    const pos = this.playerCar.group.position.clone();
    const rotY = this.heading;

    this.scene.remove(this.playerCar.group);
    this.playerCar.dispose();

    this.playerSpec = spec;
    this.playerUpgrades = { ...upgrades };
    this.playerEffectiveSpec = applyCarUpgrades(spec, this.playerUpgrades);
    this.playerRearTipDist = Math.max(
      1.35,
      (Math.max(...spec.bodyProfile.map((pt) => pt[0])) * LONG_STRETCH + 0.04) * CAR_SCALE
    );
    this.showroomViewCache.viewW = -1;
    this.showroomViewCache.lastDomCheckFrame = -999;
    this.playerColor = colorHex || spec.defaultColor;
    this.playerRimFinish = rimFinish;
    this.prevAccel = 0;
    this.angularVel = 0;
    this.yawRate = 0;
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollVel = 0;
    this.heave = 0;
    this.heaveVel = 0;
    this.reverseHoldTimer = 0;
    this.prevGear = 1;
    this.prevNitro = false;
    this.shiftCutTimer = 0;
    this.downshiftBlip = 0;
    this.airHeight = 0;
    this.airVelY = 0;
    this.airPitchVel = 0;
    this.airRollVel = 0;
    this.prevGroundPitch = 0;
    this.prevGroundRoll = 0;
    this.frontLandKick = 0;
    this.rearLandKick = 0;
    this.airPeakHeight = 0;
    this.wasAirborne = false;
    this.roadCalib = 0;
    this.groundTrim = 0;
    this.groundTrimTimer = 0;
    this.backfireTimer = 0;
    this.brakeSteamTimer = 0;
    this.slipstreamBoost = 0;
    this.suspOffsets.fill(0);
    this.suspVels.fill(0);
    this.wheelSpinVel.fill(0);
    this.wheelAngles.fill(0);
    this.tireTemp = 0.25;
    this.throttleSmooth = 0;
    this.brakePedal = 0;
    this.currentGearNum = 1;
    this.camSlopePitch = 0;
    this.rearBumpTimer = 0;
    this.rearBumpJolt = 0;
    this.camBumpOffset = 0;
    this.camBumpVel = 0;
    this.camBumpPitch = 0;
    this.camBumpPitchVel = 0;

    this.playerCar = buildCarWithoutSceneLighting(spec, this.carAssets, {
      colorHex: this.playerColor,
      detailedInterior: true,
      withLights: true,
      lightweightPaint: this.isLowEndDevice(),
      dashboardCluster: this.dashCluster,
      rimFinish,
      upgrades: this.playerUpgrades,
      onReady: this.compileObjectShadersAsync,
    });
    this.playerCar.group.position.copy(pos);
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.playerCar.group.rotation.set(0, rotY, 0);
    this.updateDayNightCycle(this.dayPhase, true);
    this.playerCar.setInteriorView(this.camMode === 2);
    this.scene.add(this.playerCar.group);
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.audio.setEngineType(spec.engineType);
    this.audio.playEngineStart(spec.engineType);
    const hasTuned =
      this.playerUpgrades.engineStage > 0 ||
      this.playerUpgrades.handlingStage > 0 ||
      this.playerUpgrades.nitroStage > 0 ||
      (this.playerUpgrades.speedStage ?? 0) > 0 ||
      (this.playerUpgrades.turboTier ?? 0) > 0 ||
      this.playerUpgrades.aeroKit !== 'stock';
    this.say(
      hasTuned ? `تم تجهيز ${spec.arLabel} بالتعديلات (${this.playerEffectiveSpec.horsepower} حصان)` : `تم تجهيز ${spec.arLabel}`,
      2000
    );
  }

  /** Restore the player's selected owned vehicle after leaving a showroom preview. */
  public restoreOwnedPlayerCar(
    carId: string,
    colorHex?: string,
    rimFinish: 'silver' | 'black' | 'gold' = 'silver',
    upgrades: CarUpgrades = DEFAULT_CAR_UPGRADES
  ) {
    this.selectCar(carId, colorHex, rimFinish, upgrades);
    this.showroomPreviewSpec = null;
  }

  /** Display a catalog vehicle in the lobby/garage showroom preview. */
  public previewLobbyCar(
    carId: string,
    colorHex?: string,
    rimFinish: 'silver' | 'black' | 'gold' = 'silver'
  ) {
    this.selectCar(carId, colorHex, rimFinish, this.playerUpgrades);
    this.showroomPreviewSpec = CARS_CATALOG.find((car) => car.id === carId) || CARS_CATALOG[0];
  }

  public getMapPois(): {
    fuelStations: { x: number; z: number }[];
    checkpoints: { x: number; z: number; speedLimit: number }[];
  } {
    return {
      fuelStations: this.city?.fuelStations || [],
      checkpoints: this.city?.checkpoints || [],
    };
  }

  /** Enables the admin-only VPN speed mode (never available in online rooms). */
  public setAdminVpnAllowed(allowed: boolean) {
    this.adminVpnAllowed = allowed;
  }

  /** Bet of the current room; the paid boost only runs in rooms without a bet. */
  public setRoomBetEgp(bet: number) {
    this.roomBetEgp = Math.max(0, Number(bet) || 0);
  }

  /** Paid speed boost for normal players (free roam only, never in online rooms). */
  public setVpnPaid(active: boolean) {
    this.vpnPaid = active;
  }

  /** Admin's own on/off switch for VPN speed. */
  public setAdminVpnEnabled(enabled: boolean) {
    this.adminVpnEnabled = enabled;
  }

  public setInputs(partial: Partial<ControlInputs>) {
    Object.assign(this.inputs, partial);
  }

  public attachMinimap(canvas: HTMLCanvasElement | null) {
    this.minimapCanvas = canvas;
    this.minimapCtx = canvas ? canvas.getContext('2d') : null;
  }

  public cycleCamera() {
    this.camMode = ((this.camMode + 1) % 3) as CameraMode;
    this.snapCam = false;
    this.camTransition = 0.45;
    this.playerCar?.setInteriorView(this.camMode === 2);
    this.say(CAMERA_LABELS[this.camMode], 1400);
  }

  public toggleMute(): boolean {
    this.audio.init();
    this.audio.setMuted(!this.audio.muted);
    return this.audio.muted;
  }

  private getEffectiveLightsOn(): boolean {
    if (this.headlightsOverride !== null) return this.headlightsOverride;
    return this.dayCycleNightBlend > 0.2 || this.dayCycleGoldenBlend > 0.55;
  }

  public toggleHeadlights(): boolean {
    const next = !this.getEffectiveLightsOn();
    this.headlightsOverride = next;
    const nb = this.dayCycleNightBlend;
    const autoBeam = THREE.MathUtils.clamp(nb * 1.0 + this.dayCycleGoldenBlend * 0.42 + this.rainIntensity * 0.45, 0, 1);
    const beamFactor = next ? Math.max(autoBeam, 0.9) : 0;
    this.playerCar?.setNightBeamIntensity(beamFactor);
    this.say(next ? '💡 تم تشغيل كشافات السيارة' : '🌙 تم إطفاء كشافات السيارة', 1400);
    return next;
  }

  public initAudio() {
    this.audio.init();
  }

  public teleportTo(x: number, z: number, labelAr?: string, targetHeading = 0) {
    this.raceStatus = 'free';
    this.cruiseActive = false;
    if (this.playerCar) {
      this.playerCar.group.visible = true;
      if (this.playerCar.group.parent !== this.scene) {
        this.scene.add(this.playerCar.group);
      }
    }
    for (let i = 0; i < this.rivals.length; i++) {
      this.rivals[i].car.group.visible = false;
    }
    this.vx = 0;
    this.vz = 0;
    this.vf = 0;
    this.prevAccel = 0;
    this.angularVel = 0;
    this.yawRate = 0;
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollVel = 0;
    this.heave = 0;
    this.heaveVel = 0;
    this.airHeight = 0;
    this.airVelY = 0;
    this.airPitchVel = 0;
    this.airRollVel = 0;
    this.prevGroundPitch = 0;
    this.prevGroundRoll = 0;
    this.frontLandKick = 0;
    this.rearLandKick = 0;
    this.airPeakHeight = 0;
    this.wasAirborne = false;
    this.shiftCutTimer = 0;
    this.downshiftBlip = 0;
    this.prevNitro = false;
    this.roadCalib = 0;
    this.groundTrim = 0;
    this.groundTrimTimer = 0;
    const startY = this.roadElevationAt(x, z, 0);
    this.visualRideY = startY;
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.prevRideBaseY = startY;
    this.suspOffsets.fill(0);
    this.suspVels.fill(0);
    this.wheelSpinVel.fill(0);
    this.currentGearNum = 1;
    this.camSlopePitch = 0;
    this.groundVySmooth = 0;
    this.wheelLoadScale = 1;
    this.rearBumpTimer = 0;
    this.rearBumpJolt = 0;
    this.camBumpOffset = 0;
    this.camBumpVel = 0;
    this.camBumpPitch = 0;
    this.camBumpPitchVel = 0;
    this.steer = 0;
    this.steerInputFiltered = 0;
    this.camPitchFiltered = 0;
    this.wheelSteerAngles.fill(0);
    this.heading = targetHeading;
    this.camHeading = targetHeading;
    this.snapCam = true;
    this.safePx = x;
    this.safePz = z;
    this.skidMarks.clearAll();
    this.playerCar.group.position.set(x, startY, z);
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.playerCar.group.rotation.set(0, targetHeading, 0);
    this.playerCar.bodyTiltGroup.rotation.set(0, 0, 0);
    this.wantedLevel = 0;
    this.pursuitTimer = 0;
    this.pursuitCount = 0;
    this.radarSpeedKmh = 0;
    this.audio.updateSiren(false, 0);
    if (labelAr) {
      this.say(`📍 ${labelAr}`, 2200);
    }
  }

  public setCallbacks(
    onRaceComplete: (result: RaceResultSummary) => void,
    onMissionComplete: (result: MissionResultSummary) => void,
    onContextLostChange?: (lost: boolean) => void
  ) {
    this.onRaceComplete = onRaceComplete;
    this.onMissionComplete = onMissionComplete;
    this.onContextLostChange = onContextLostChange;
  }

  public setEconomyCallbacks(cb: {
    onEarnEgp?: (amount: number, reasonAr: string) => void;
    onXpGain?: (amount: number) => void;
    onDriftBest?: (score: number) => void;
    onRadarBest?: (kmh: number) => void;
  }) {
    this.onEarnEgp = cb.onEarnEgp;
    this.onXpGain = cb.onXpGain;
    this.onDriftBest = cb.onDriftBest;
    this.onRadarBest = cb.onRadarBest;
  }

  public setEconomyStats(xp: number, driftBest: number, radarBestKmh: number) {
    this.xp = Math.max(0, Math.round(xp));
    this.driftBest = Math.max(0, Math.round(driftBest));
    this.radarBestKmh = Math.max(0, Math.round(radarBestKmh));
  }

  public getRadioStation(): 0 | 1 | 2 | 3 {
    return this.audio.radioStation;
  }

  public setRadioStation(station: 0 | 1 | 2 | 3, silent = false) {
    this.audio.onRadioStatus = (msg) => this.say(msg, 2800);
    if (station > 0) {
      this.audio.init();
      if (!silent && this.audio.muted) {
        this.audio.setMuted(false);
      }
    }
    this.audio.setRadioStation(station, silent);
  }

  public honkHorn() {
    this.audio.init();
    this.audio.playHorn(true, this.playerSpec.hornType || 'sport');
    this.traffic?.playerHonk();
  }

  private syncShadowAutoUpdate() {
    if (!this.renderer) return;
    const isStaticView =
      this.photoMode ||
      (this.showroomMode && (!this.roomShowcaseActive || this.remoteRacers.size === 0));
    // Refresh shadow maps manually on phones or when adaptive load balancing is active (2x lower shadow GPU cost).
    this.renderer.shadowMap.autoUpdate =
      this.renderer.shadowMap.enabled && !isStaticView && !this.isMobileViewport() && this.adaptiveLevel === 0;
  }

  public setShowroomMode(active: boolean) {
    this.showroomMode = active;
    this.showroomViewCache.lastDomCheckFrame = -999;
    this.showroomViewCache.viewW = -1;
    if (active) {
      this.showroomYaw = this.heading + 0.65;
      this.showroomPitch = 0.16;
      this.showroomDist = 4.9;
    } else {
      this.cam.fov = 62;
      this.cam.clearViewOffset();
      this.cam.updateProjectionMatrix();
      this.snapCam = true;
    }
    this.syncShadowAutoUpdate();
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  public orbitShowroom(dyaw: number, dpitch: number, ddist = 0) {
    this.showroomYaw += dyaw;
    this.showroomPitch = THREE.MathUtils.clamp(this.showroomPitch + dpitch, 0.08, 0.9);
    this.showroomDist = THREE.MathUtils.clamp(this.showroomDist + ddist, 3.6, 14.5);
  }

  public setGhostReplays(replays: Record<string, GhostSample[]>, onSave?: (trackId: string, samples: GhostSample[]) => void) {
    this.ghostReplays = replays || {};
    this.onSaveGhost = onSave;
  }

  private getActiveCarBounds() {
    const spec = this.showroomMode && this.showroomPreviewSpec ? this.showroomPreviewSpec : this.playerSpec;
    const catalogRoofH = Math.max(...spec.cabinProfile.map((p) => p[1])) * CAR_SCALE;
    const measuredRoofH = (this.playerCar.group.userData._camRoofH as number | undefined) ?? 0;
    const roofH = Math.max(catalogRoofH, measuredRoofH);
    const catalogLen = getCarTargetLength(spec) * CAR_SCALE;
    const measuredLen = (this.playerCar.group.userData._camBodyLen as number | undefined) ?? 0;
    const len = Math.max(catalogLen, measuredLen);
    const catalogW = (spec.width || 1.9) * CAR_SCALE;
    const measuredW = (this.playerCar.group.userData._camBodyW as number | undefined) ?? 0;
    const width = Math.max(catalogW, measuredW);
    return { spec, len, width, roofH };
  }

  private getPhotoFitDist() {
    const { len, width, roofH } = this.getActiveCarBounds();
    const diag = Math.hypot(len, width);
    const tanV = Math.tan(THREE.MathUtils.degToRad(Math.max(20, this.cam.fov) * 0.5));
    const tanH = tanV * Math.max(0.4, this.cam.aspect);
    return Math.max(
      7.2,
      (diag * 0.62) / tanH + len * 0.35,
      (roofH * 1.15) / tanV + len * 0.25
    );
  }

  public setPhotoMode(active: boolean, filter?: PhotoFilterId) {
    this.photoMode = active;
    if (filter) this.photoFilter = filter;
    if (active) {
      this.photoYaw = this.heading + 0.65;
      this.photoPitch = 0.2;
      this.photoDist = this.getPhotoFitDist();
      this.say('📸 وضع التصوير — اسحب للتدوير', 1800);
    } else {
      this.snapCam = true;
    }
    this.syncShadowAutoUpdate();
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  public setPhotoFilter(filter: PhotoFilterId) {
    this.photoFilter = filter;
  }

  public orbitPhotoCam(dyaw: number, dpitch: number, ddist = 0) {
    this.photoYaw += dyaw;
    this.photoPitch = THREE.MathUtils.clamp(this.photoPitch + dpitch, 0.06, 1.15);
    const fit = this.getPhotoFitDist();
    this.photoDist = THREE.MathUtils.clamp(this.photoDist + ddist, Math.max(4.5, fit * 0.55), Math.max(24, fit * 2.4));
  }

  public capturePhotoDataUrl(): string | null {
    try {
      const target = this.playerCar.group.position;
      const { roofH } = this.getActiveCarBounds();
      const focusY = Math.max(0.78 * CAR_SCALE, roofH * 0.44);
      const cx = target.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;
      const cy = target.y + focusY + Math.sin(this.photoPitch) * this.photoDist;
      const cz = target.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;
      this.cam.position.set(cx, cy, cz);
      this.cam.lookAt(target.x, target.y + focusY, target.z);
      this.renderSceneFrame();
      return this.renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  public setCompletedMissions(ids: string[]) {
    this.completedMissionIds = new Set(ids);
  }

  public setWheelSensitivity(sens: number) {
    this.wheelSensitivity = THREE.MathUtils.clamp(sens, 0.5, 2.0);
  }

  public playPurchaseChime() {
    this.audio.init();
    this.audio.playPurchaseChime();
  }

  public startStreetRace() {
    void this.startRace(RACE_TRACKS[0].id, this.raceDifficulty);
  }

  public async setRaceMap(mapId: RaceMapId): Promise<void> {
    if (this.destroyed) throw new Error('محرك اللعبة غير متاح لتحميل الخريطة.');
    if (this.raceStatus !== 'free' && this.raceStatus !== 'fin') {
      throw new Error('أوقف السباق قبل تغيير الخريطة.');
    }
    if (this.city?.mapId === mapId) {
      if (this.playerCar) this.startFreeDrive();
      return;
    }
    const token = ++this.mapLoadToken;
    const nextWorld = await buildTrackWorld(this.scene, mapId);
    if (this.destroyed || token !== this.mapLoadToken) {
      nextWorld.dispose();
      throw new Error('تم إلغاء تحميل الخريطة بسبب اختيار خريطة أخرى.');
    }

    nextWorld.setDrawDistance(this.getEffectiveDrawDistance());
    nextWorld.setTextureAnisotropy(this.getEffectiveAnisotropy());
    const previousWorld = this.city;
    this.city = nextWorld;
    this.roadCalib = 0;
    this.groundTrim = 0;
    this.groundTrimTimer = 0;
    this.visualRideY = 0;
    this.prevRideBaseY = 0;
    previousWorld?.dispose();
    this.rebuildAmbientTraffic();
    this.buildMinimapBase();
    this.syncMonster();
    if (this.playerCar) this.startFreeDrive();
  }

  public isHongKongAssetMissing(): boolean {
    return Boolean(this.city?.mapId === 'hongkong' && this.city?.hongKongAssetMissing);
  }

  /** The spider monster hunts the player on the straight-road map only (free roam). */
  private syncMonster() {
    const wanted = this.city?.mapId === 'practice' && !this.destroyed;
    if (wanted && !this.monster) {
      const mon = new MonsterSystem(this.scene, {
        roar: (power, kind) => this.audio.playMonsterRoar(power, kind),
        stomp: (vol) => this.audio.playMonsterStomp(vol),
        proximity: (level) => this.audio.setMonsterProximity(level),
        crunch: (strength) => this.audio.playImpact(strength),
        whoosh: () => this.audio.playMonsterWhoosh(),
      });
      this.monster = mon;
      this.audio.warmMonsterVoice();
      mon.load().then(
        () => {
          if (this.monster === mon && this.playerCar) mon.reset(this.playerCar.group.position.x, this.playerCar.group.position.z, this.heading);
        },
        (error) => console.warn('Monster failed to load:', error)
      );
    } else if (!wanted && this.monster) {
      this.monster.dispose();
      this.monster = null;
      this.monsterCarry = null;
      this.thrown = null;
      this.audio.stopMonsterAudio();
    }
  }

  private updateMonster(dt: number, px: number, pz: number) {
    const mon = this.monster;
    if (!mon) return;
    if (this.multiplayerActive || this.raceStatus !== 'free' || this.roomShowcaseActive) {
      mon.group.visible = false;
      this.audio.setMonsterProximity(0);
      this.monsterCarry = null;
      return;
    }
    const frame = mon.update(dt, px, pz, this.vx, this.vz, this.visualRideY + this.airHeight, this.heading);
    if (frame.grabbed) this.say('🐺 الوحش: ركبتك يا مسابق!', 2400);
    this.monsterCarry = frame.carry;
    if (frame.throwEvent) {
      const t = frame.throwEvent;
      this.vx = t.vx;
      this.vz = t.vz;
      this.airVelY = t.vy;
      this.airHeight = t.height;
      this.wasAirborne = true;
      this.thrown = { yaw: t.yaw, pitch: t.pitch, roll: t.roll, sy: t.spinYaw, sp: t.spinPitch, sr: t.spinRoll, bounces: 0, settle: 0 };
      this.monsterCarry = null;
    }
  }

  /** Ambient traffic disabled: maps contain only the player's selected car. */
  private rebuildAmbientTraffic() {
    // Traffic exists only on the straight race road; every other map keeps just the player's car.
    this.traffic?.dispose();
    this.traffic = null;
    if (this.city?.mapId !== 'practice' || this.destroyed) return;
    this.traffic = new TrafficSystem({
      scene: this.scene,
      buildCar: (spec, colorHex) => {
        const car = buildCarWithoutSceneLighting(spec, this.carAssets, {
          colorHex,
          detailedInterior: false,
          withLights: false,
          lightweightPaint: true,
          onReady: this.compileObjectShadersAsync,
        });
        car.setEnvMap(this.scene.environment);
        return car;
      },
      seat: (car, dt) => this.seatCar(car, dt, false),
      roadY: (x, z) => this.roadElevationAt(x, z, 0),
      say: (msg, ms) => this.say(msg, ms),
      earn: (amount, reason) => this.onEarnEgp?.(amount, reason),
      xp: (amount) => this.onXpGain?.(amount),
      isMobile: () => this.isMobileViewport(),
      density: () => this.settings.trafficDensity,
    });
  }

  public startFreeDrive(): void {
    const start = this.city.waypoints[0];
    if (this.playerCar) {
      this.playerCar.group.visible = true;
    }
    this.monsterCarry = null;
    this.thrown = null;
    this.teleportTo(start.x, start.z, this.city.nameAr, this.city.startHeading);
    this.syncMonster();
    this.monster?.reset(start.x, start.z, this.city.startHeading);
  }

  public async startRace(_trackId: string, _difficulty: RaceDifficulty = 'medium'): Promise<void> {
    // Solo bot races are permanently disabled. Keep this stub for existing callers.
    this.startFreeDrive();
  }

  public async startMultiplayerRace(
    trackId: string,
    slotIndex: number,
    onFinish: (finishTimeMs: number) => void,
    distanceKm: number | null = null
  ): Promise<void> {
    const baseTrack = RACE_TRACKS.find((t) => t.id === trackId) || RACE_TRACKS[0];
    this.roomShowcaseActive = false;
    this.syncShadowAutoUpdate();
    if (this.city?.mapId !== baseTrack.mapId && (this.raceStatus === 'free' || this.raceStatus === 'fin')) {
      await this.setRaceMap(baseTrack.mapId);
    }
    // The room host can pick a shorter race: keep only the waypoints inside that distance.
    let roomWaypoints = this.city.waypoints;
    let roomDistanceLabel = this.city.distanceLabelAr;
    if (distanceKm && distanceKm > 0 && roomWaypoints.length > 2) {
      // Cut the route by real path length (not straight-line), so every racer gets exactly the same distance.
      const targetM = Math.min(distanceKm, 80) * 1000;
      let run = 0;
      let count = roomWaypoints.length;
      for (let i = 1; i < roomWaypoints.length; i++) {
        const a = roomWaypoints[i - 1];
        const b = roomWaypoints[i];
        run += Math.hypot(b.x - a.x, b.z - a.z);
        if (run >= targetM) {
          count = i + 1;
          break;
        }
      }
      count = Math.max(3, Math.min(roomWaypoints.length, count));
      roomWaypoints = roomWaypoints.slice(0, count);
      roomDistanceLabel = `${distanceKm} كم`;
    }
    const track: RaceTrackDef = {
      ...baseTrack,
      waypoints: roomWaypoints,
      startHeading: this.city.startHeading,
      distanceLabelAr: roomDistanceLabel,
    };
    this.audio.init();
    // Recompute the garage-tuned performance spec at room-race start. This avoids
    // a stale base-spec top-speed/acceleration cap after garage upgrades load.
    this.playerEffectiveSpec = applyCarUpgrades(this.playerSpec, this.playerUpgrades);
    this.multiplayerActive = true;
    this.onMultiplayerFinish = onFinish;
    this.activeTrack = track;
    this.activeMission = null;
    this.raceStatus = 'cd';
    this.lastCountdownInt = 4;
    this.lastRacePos = 0;
    this.playerWpIndex = 1;
    this.cruiseActive = false;
    this.cd = 3.99;
    this.raceTimer = 0;

    // Auto-start room radio track: ويجز — الحظ
    this.audio.setRadioStation(1);

    // Hide AI rivals during friends online betting races
    this.rivals.forEach((r) => {
      r.car.group.visible = false;
      r.car.flames.forEach((fl) => (fl.visible = false));
    });

    const startGrid = this.gridPoseForSlot(slotIndex);
    const startHdg = startGrid.heading;

    this.heading = startHdg;
    this.vx = 0;
    this.vz = 0;
    this.vf = 0;
    this.prevAccel = 0;
    this.angularVel = 0;
    this.yawRate = 0;
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollVel = 0;
    this.heave = 0;
    this.heaveVel = 0;
    this.airHeight = 0;
    this.airVelY = 0;
    this.airPitchVel = 0;
    this.airRollVel = 0;
    this.prevGroundPitch = 0;
    this.prevGroundRoll = 0;
    this.frontLandKick = 0;
    this.rearLandKick = 0;
    this.airPeakHeight = 0;
    this.wasAirborne = false;
    this.shiftCutTimer = 0;
    this.downshiftBlip = 0;
    this.prevNitro = false;
    this.reverseHoldTimer = 0;
    this.steer = 0;
    this.steerInputFiltered = 0;
    this.camPitchFiltered = 0;
    this.wheelSteerAngles.fill(0);
    this.nitro = 100;
    this.fuel = 100;
    const sx = startGrid.x;
    const sz = startGrid.z;
    this.safePx = sx;
    this.safePz = sz;
    this.skidMarks.clearAll();
    this.playerCar.group.visible = true;
    const gridY = this.roadElevationAt(sx, sz);
    this.visualRideY = gridY;
    this.playerCar.group.position.set(sx, gridY + this.groundTrim, sz);
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.suspOffsets.fill(0);
    this.suspVels.fill(0);
    this.wheelSpinVel.fill(0);
    this.tireTemp = 0.25;
    this.currentGearNum = 1;
    this.camSlopePitch = 0;
    this.groundVySmooth = 0;
    this.wheelLoadScale = 1;
    this.rearBumpTimer = 0;
    this.rearBumpJolt = 0;
    this.camBumpOffset = 0;
    this.camBumpVel = 0;
    this.camBumpPitch = 0;
    this.camBumpPitchVel = 0;
    this.playerCar.group.rotation.set(0, startHdg, 0);
    this.playerCar.bodyTiltGroup.rotation.set(0, 0, 0);
    this.camHeading = startHdg;
    this.snapCam = true;
    this.say(`🏆 ${track.nameAr} · 🎶 ويجز — الحظ`, 3200);
  }

  /** Shared starting grid: tight 2x4 formation supporting up to 8 cars in clear view. */
  private gridPoseForSlot(slotIndex: number): { x: number; z: number; heading: number } {
    const wps = this.city.waypoints;
    const startWp = wps[0];
    const nextWp = wps[1] || startWp;
    const heading = Math.atan2(-(nextWp.x - startWp.x), -(nextWp.z - startWp.z));
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    const lateralSlots = [-2.7, 2.7, -2.7, 2.7, -2.7, 2.7, -2.7, 2.7];
    const rowStagger = [0, 0, -6.8, -6.8, -13.6, -13.6, -20.4, -20.4];
    const slot = Math.max(0, Math.min(7, Math.round(slotIndex || 0)));
    return {
      x: startWp.x + rx * lateralSlots[slot] + fx * rowStagger[slot],
      z: startWp.z + rz * lateralSlots[slot] + fz * rowStagger[slot],
      heading,
    };
  }

  public stopMultiplayerRace() {
    this.multiplayerActive = false;
    this.roomShowcaseActive = false;
    this.syncShadowAutoUpdate();
    this.onMultiplayerFinish = undefined;
    if (this.raceStatus !== 'free') {
      this.raceStatus = 'free';
    }
    this.remoteRacers.forEach((entry) => {
      this.scene.remove(entry.car.group);
      entry.car.dispose();
      (entry.label.material as THREE.SpriteMaterial).dispose();
      entry.labelTex.dispose();
    });
    this.remoteRacers.clear();
  }

  /** Line up all room friends' cars right beside the player's car in the 3D waiting room. */
  public setRoomShowcaseOpponents(rawPoses: RemoteRacerPose[]) {
    if (this.multiplayerActive) return;
    if (rawPoses.length === 0) {
      if (this.roomShowcaseActive) {
        this.roomShowcaseActive = false;
        this.remoteRacers.forEach((entry) => {
          this.scene.remove(entry.car.group);
          entry.car.dispose();
          (entry.label.material as THREE.SpriteMaterial).dispose();
          entry.labelTex.dispose();
        });
        this.remoteRacers.clear();
        this.syncShadowAutoUpdate();
        if (this.renderer.shadowMap.enabled) this.renderer.shadowMap.needsUpdate = true;
      }
      return;
    }
    this.roomShowcaseActive = true;
    this.syncShadowAutoUpdate();
    const basePos = this.playerCar.group.position;
    const baseHdg = this.playerCar.group.rotation.y;
    const rx = Math.cos(baseHdg);
    const rz = -Math.sin(baseHdg);
    const fx = -Math.sin(baseHdg);
    const fz = -Math.cos(baseHdg);
    // Fan friends neatly beside and slightly behind the player's showroom car
    const offsets = [
      { lat: 3.3 * CAR_SCALE, fwd: -0.6 * CAR_SCALE },
      { lat: -3.3 * CAR_SCALE, fwd: -0.6 * CAR_SCALE },
      { lat: 6.5 * CAR_SCALE, fwd: -2.0 * CAR_SCALE },
      { lat: -6.5 * CAR_SCALE, fwd: -2.0 * CAR_SCALE },
      { lat: 3.3 * CAR_SCALE, fwd: -6.2 * CAR_SCALE },
      { lat: -3.3 * CAR_SCALE, fwd: -6.2 * CAR_SCALE },
      { lat: 0, fwd: -6.6 * CAR_SCALE },
    ];
    const showcasePoses: RemoteRacerPose[] = rawPoses.map((pose, idx) => {
      const off = offsets[idx % offsets.length];
      const wx = basePos.x + rx * off.lat + fx * off.fwd;
      const wz = basePos.z + rz * off.lat + fz * off.fwd;
      const wy = this.roadElevationAt(wx, wz, basePos.y);
      return {
        ...pose,
        x: wx,
        y: wy,
        z: wz,
        heading: baseHdg,
      };
    });
    this.setMultiplayerOpponents(showcasePoses, { allowClearAll: true, forceSnap: true });
  }

  public setMultiplayerOpponents(
    rawPoses: RemoteRacerPose[],
    opts?: { allowClearAll?: boolean; forceSnap?: boolean }
  ) {
    // Guard against transient empty Firestore snapshots wiping out active room cars.
    if (rawPoses.length === 0 && !opts?.allowClearAll && (this.multiplayerActive || this.roomShowcaseActive)) {
      return;
    }
    const aliveIds = new Set<string>();
    // Deduplicate overlapping slotIndex values so simultaneous joins never hide inside each other.
    const usedSlots = new Set<number>();
    const assignedSlotByUid = new Map<string, number>();
    for (const pose of rawPoses) {
      let desired = Number.isFinite(pose.slotIndex)
        ? Math.max(0, Math.min(7, Math.round(Number(pose.slotIndex))))
        : 0;
      if (usedSlots.has(desired)) {
        for (let s = 0; s < 8; s++) {
          if (!usedSlots.has(s)) {
            desired = s;
            break;
          }
        }
      }
      usedSlots.add(desired);
      assignedSlotByUid.set(pose.uid, desired);
    }

    const poses = rawPoses.map((pose) => {
      const safeSlot = assignedSlotByUid.get(pose.uid) ?? 0;
      const safeX = Number.isFinite(pose.x) ? pose.x : 0;
      const safeY = Number.isFinite(pose.y) ? pose.y : 0;
      const safeZ = Number.isFinite(pose.z) ? pose.z : 0;
      const safeHdg = Number.isFinite(pose.heading) ? wrapAngle(pose.heading) : 0;
      // A room player that has not streamed telemetry yet still holds the default
      // (0,0,0) pose: park the car on its own grid slot instead of mid-field.
      const isUnstreamed = safeX === 0 && safeY === 0 && safeZ === 0;
      if (isUnstreamed && this.city) {
        const grid = this.gridPoseForSlot(safeSlot);
        return {
          ...pose,
          slotIndex: safeSlot,
          x: grid.x,
          y: this.roadElevationAt(grid.x, grid.z, 0) + this.groundTrim,
          z: grid.z,
          heading: grid.heading,
          _synced: false,
        };
      }
      return {
        ...pose,
        slotIndex: safeSlot,
        x: safeX,
        y: safeY,
        z: safeZ,
        heading: safeHdg,
        _synced: !isUnstreamed,
      };
    });
    for (const pose of poses) {
      aliveIds.add(pose.uid);
      const existing = this.remoteRacers.get(pose.uid);
      if (existing && existing.carId === pose.carId && existing.colorHex === pose.colorHex) {
        const jumpDist = Math.hypot(
          pose.x - existing.car.group.position.x,
          pose.z - existing.car.group.position.z
        );
        const recvNow = performance.now();
        const moved = Math.hypot(pose.x - existing.targetX, pose.z - existing.targetZ);
        if (opts?.forceSnap || !pose._synced) {
          existing.velX = 0;
          existing.velZ = 0;
          existing.recvAtMs = recvNow;
        } else if (moved > 1e-3) {
          // New telemetry packet: estimate velocity from the packet delta and the reported speed/heading.
          const dtSec = (recvNow - existing.recvAtMs) / 1000;
          const spd = Math.max(0, Number(pose.speedKmh) || 0) / 3.6;
          const hdgV = { x: -Math.sin(pose.heading) * spd, z: -Math.cos(pose.heading) * spd };
          let nvx = hdgV.x;
          let nvz = hdgV.z;
          if (dtSec > 0.05 && dtSec < 1.0 && existing.hasSyncedTelemetry) {
            const dvx = (pose.x - existing.targetX) / dtSec;
            const dvz = (pose.z - existing.targetZ) / dtSec;
            nvx = nvx * 0.5 + dvx * 0.5;
            nvz = nvz * 0.5 + dvz * 0.5;
          }
          existing.velX = existing.velX * 0.35 + nvx * 0.65;
          existing.velZ = existing.velZ * 0.35 + nvz * 0.65;
          existing.recvAtMs = recvNow;
        }
        existing.targetX = pose.x;
        existing.targetY = pose.y;
        existing.targetZ = pose.z;
        existing.targetHeading = wrapAngle(pose.heading);
        // Snap immediately on first real telemetry packet, showcase layout, or large desync jump
        // so friends appear right next to you instead of gliding across the highway.
        if (opts?.forceSnap || (pose._synced && !existing.hasSyncedTelemetry) || jumpDist > 35) {
          existing.car.group.position.set(pose.x, pose.y, pose.z);
          existing.car.group.rotation.y = existing.targetHeading;
        }
        if (pose._synced) {
          existing.hasSyncedTelemetry = true;
        }
        if (existing.car.group.parent !== this.scene) {
          this.scene.add(existing.car.group);
        }
        existing.car.group.traverse((object) => object.layers.set(1));
        existing.label.layers.set(1);
        existing.car.group.visible = true;
        existing.label.visible = true;
        continue;
      }
      if (existing) {
        this.scene.remove(existing.car.group);
        existing.car.dispose();
        (existing.label.material as THREE.SpriteMaterial).dispose();
        existing.labelTex.dispose();
        this.remoteRacers.delete(pose.uid);
      }
      const spec = CARS_CATALOG.find((c) => c.id === pose.carId) || CARS_CATALOG[0];
      const car = buildCarWithoutSceneLighting(spec, this.carAssets, {
        colorHex: pose.colorHex || spec.defaultColor,
        detailedInterior: false,
        withLights: false,
        lightweightPaint: true,
        onReady: this.compileObjectShadersAsync,
      });
      car.setEnvMap(this.scene.environment);
      const { sprite, tex } = makeNameTagSprite(pose.name || 'صديق');
      car.group.add(sprite);
      car.group.traverse((object) => object.layers.set(1));
      sprite.layers.set(1);
      car.group.visible = true;
      sprite.visible = true;
      car.group.position.set(pose.x, pose.y, pose.z);
      car.group.rotation.y = wrapAngle(pose.heading);
      this.scene.add(car.group);
      this.remoteRacers.set(pose.uid, {
        car,
        label: sprite,
        labelTex: tex,
        targetX: pose.x,
        targetY: pose.y,
        targetZ: pose.z,
        targetHeading: wrapAngle(pose.heading),
        velX: 0,
        velZ: 0,
        recvAtMs: performance.now(),
        hasSyncedTelemetry: pose._synced,
        carId: pose.carId,
        colorHex: pose.colorHex,
        name: pose.name,
      });
    }
    for (const [uid, entry] of this.remoteRacers.entries()) {
      if (!aliveIds.has(uid)) {
        this.scene.remove(entry.car.group);
        entry.car.dispose();
        (entry.label.material as THREE.SpriteMaterial).dispose();
        entry.labelTex.dispose();
        this.remoteRacers.delete(uid);
      }
    }
  }

  public getLocalRaceTelemetry() {
    return {
      x: this.playerCar.group.position.x,
      y: this.playerCar.group.position.y,
      z: this.playerCar.group.position.z,
      heading: wrapAngle(this.heading),
      speedKmh: Math.round(Math.hypot(this.vx, this.vz) * 3.6),
      wpIndex: this.playerWpIndex,
    };
  }

  public startMission(missionId: string) {
    const mission = GOVERNORATE_MISSIONS.find((m) => m.id === missionId);
    if (!mission) return;
    this.audio.init();
    this.raceStatus = 'free';
    this.rivals.forEach((r) => (r.car.group.visible = false));
    this.activeMission = mission;
    this.missionCpIndex = mission.checkpoints.length > 1 ? 1 : 0;
    this.missionTimeLeft = mission.timeLimitSec;
    this.cruiseActive = false;

    const cp0 = mission.checkpoints[0];
    const cp1 = mission.checkpoints[this.missionCpIndex] || cp0;
    const hdg = Math.atan2(-(cp1.x - cp0.x), -(cp1.z - cp0.z));
    this.vx = 0;
    this.vz = 0;
    this.vf = 0;
    this.prevAccel = 0;
    this.angularVel = 0;
    this.yawRate = 0;
    this.pitch = 0;
    this.roll = 0;
    this.heave = 0;
    this.heaveVel = 0;
    this.airHeight = 0;
    this.airVelY = 0;
    this.airPitchVel = 0;
    this.airRollVel = 0;
    this.prevGroundPitch = 0;
    this.prevGroundRoll = 0;
    this.frontLandKick = 0;
    this.rearLandKick = 0;
    this.airPeakHeight = 0;
    this.wasAirborne = false;
    this.shiftCutTimer = 0;
    this.downshiftBlip = 0;
    this.prevNitro = false;
    this.steer = 0;
    this.steerInputFiltered = 0;
    this.camPitchFiltered = 0;
    this.wheelSteerAngles.fill(0);
    this.nitro = 100;
    this.fuel = 100;
    this.heading = hdg;
    this.camHeading = hdg;
    this.snapCam = true;
    this.safePx = cp0.x;
    this.safePz = cp0.z;
    this.skidMarks.clearAll();
    this.playerCar.group.position.set(cp0.x, 0, cp0.z);
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.suspOffsets.fill(0);
    this.suspVels.fill(0);
    this.wheelSpinVel.fill(0);
    this.currentGearNum = 1;
    this.camSlopePitch = 0;
    this.groundVySmooth = 0;
    this.wheelLoadScale = 1;
    this.rearBumpTimer = 0;
    this.rearBumpJolt = 0;
    this.camBumpOffset = 0;
    this.camBumpVel = 0;
    this.camBumpPitch = 0;
    this.camBumpPitchVel = 0;
    this.playerCar.group.rotation.set(0, hdg, 0);
    this.playerCar.bodyTiltGroup.rotation.set(0, 0, 0);
    this.wantedLevel = 0;
    this.pursuitTimer = 0;
    this.audio.updateSiren(false, 0);
    this.say(`🎯 مهمة: ${mission.titleAr}`, 3000);
  }

  public cancelMission() {
    if (this.activeMission) {
      this.activeMission = null;
      this.beaconGroup.visible = false;
      this.say('تم إلغاء المهمة', 1400);
    }
  }

  public repairCarNow() {
    if (!this.playerCar) return;
    this.carHealth = 100;
    this.repairPlayerCar();
    this.carDust = 0;
    this.playerCar.setDust(0);
    this.hoodSmokeTimer = 0;
    this.smokeTimer = 0;
    this.say('🔧 تم إصلاح السيارة بالكامل!', 1900);
  }

  public emergencyRefuel() {
    this.fuel = 100;
    this.carHealth = 100;
    this.repairPlayerCar();
    this.carDust = 0;
    this.playerCar?.setDust(0);
    this.say('⛽🔧 تم التزويد بالوقود والإصلاح والغسيل الكامل!', 2200);
  }

  public toggleCruiseControl() {
    if (this.raceStatus === 'cd') return;
    if (this.cruiseActive) {
      this.cruiseActive = false;
      this.say('تم إيقاف مثبت السرعة', 1400);
      return;
    }
    if (this.fuel <= 0.05) {
      this.say('⛽ لا يمكن تشغيل مثبت السرعة — نفد الوقود!', 1800);
      return;
    }
    const maxMs = this.playerSpec.maxSpeedKmh / 3.6;
    const minCruiseMs = 40 / 3.6;
    const curKmh = this.vf * 3.6;
    const lockedMs = curKmh >= 40 ? Math.min(maxMs * 0.98, this.vf) : Math.min(maxMs * 0.72, 100 / 3.6);
    this.cruiseTargetMs = Math.max(minCruiseMs, lockedMs);
    this.cruiseActive = true;
    this.say(`🚗 تم تفعيل مثبت السرعة (${Math.round(this.cruiseTargetMs * 3.6)} كم/س)`, 1900);
  }

  public say(msg: string, ms = 1800) {
    this.toastText = msg;
    this.toastUntil = performance.now() + ms;
  }

  private emitImpactSparks(x: number, y: number, z: number, count = 24) {
    let left = count;
    for (let i = 0; i < this.fxSparks.length && left > 0; i++) {
      const sp = this.fxSparks[i];
      if (sp.userData.life <= 0) {
        left--;
        sp.position.set(x + (Math.random() - 0.5) * 1.1, y + Math.random() * 0.55, z + (Math.random() - 0.5) * 1.1);
        sp.scale.setScalar(0.45 + Math.random() * 0.65);
        sp.userData.life = 0.45 + Math.random() * 0.36;
        sp.userData.vel.set((Math.random() - 0.5) * 26, 4.5 + Math.random() * 14, (Math.random() - 0.5) * 26);
        sp.visible = true;
      }
    }
  }

  private emitExhaustSpark(x: number, y: number, z: number, ejectVx: number, ejectVz: number, isNitro: boolean) {
    for (let i = 0; i < this.fxSparks.length; i++) {
      const sp = this.fxSparks[i];
      if (sp.userData.life <= 0) {
        sp.position.set(x + (Math.random() - 0.5) * 0.14, y + (Math.random() - 0.5) * 0.08, z + (Math.random() - 0.5) * 0.14);
        sp.scale.setScalar(isNitro ? 0.24 + Math.random() * 0.22 : 0.28 + Math.random() * 0.28);
        sp.userData.life = isNitro ? 0.24 + Math.random() * 0.16 : 0.30 + Math.random() * 0.20;
        sp.userData.vel.set(
          ejectVx + (Math.random() - 0.5) * 5.2,
          1.2 + Math.random() * 3.4,
          ejectVz + (Math.random() - 0.5) * 5.2
        );
        (sp.material as THREE.SpriteMaterial).color.setHex(isNitro ? (i % 2 === 0 ? 0x5be3ff : 0xffffff) : 0xff9b28);
        sp.visible = true;
        return;
      }
    }
  }

  private emitSandClumps(
    x: number,
    y: number,
    z: number,
    wakeVx: number,
    wakeVz: number,
    latDirX: number,
    latDirZ: number,
    fwdX: number,
    fwdZ: number,
    count: number,
    power: number
  ) {
    if (!this.sandClumpMesh) return;
    if (count > 0) this.sandClumpMesh.visible = true;
    for (let k = 0; k < count; k++) {
      const idx = this.sandClumpCursor;
      this.sandClumpCursor = (this.sandClumpCursor + 1) % this.sandClumpCount;
      const p3 = idx * 3;
      this.sandClumpPos[p3] = x + (Math.random() - 0.5) * 0.28;
      this.sandClumpPos[p3 + 1] = y + 0.14 + Math.random() * 0.14;
      this.sandClumpPos[p3 + 2] = z + (Math.random() - 0.5) * 0.28;

      const backSpd = 3.2 + power * 6.5 + Math.random() * 3.4;
      const latSpread = (Math.random() * 1.4 - 0.25) * (1.2 + power * 1.8);
      this.sandClumpVel[p3] = wakeVx * 0.32 - fwdX * backSpd + latDirX * latSpread;
      this.sandClumpVel[p3 + 1] = 2.4 + power * 4.2 + Math.random() * 2.2;
      this.sandClumpVel[p3 + 2] = wakeVz * 0.32 - fwdZ * backSpd + latDirZ * latSpread;

      this.sandClumpLife[idx] = 0.42 + Math.random() * 0.34;
      this.sandClumpScale[idx] = 0.55 + Math.random() * 0.95;
    }
  }

  private emitTireSmoke(
    x: number,
    y: number,
    z: number,
    wakeVx: number,
    wakeVz: number,
    latDirX: number,
    latDirZ: number,
    intensity = 0.8,
    onDirt = false
  ) {
    for (let i = 0; i < this.fxSmoke.length; i++) {
      const sm = this.fxSmoke[i];
      if (sm.userData.life <= 0) {
        sm.position.set(x + (Math.random() - 0.5) * 0.28, y + 0.18, z + (Math.random() - 0.5) * 0.28);
        sm.userData.baseScale = (onDirt ? 1.38 : 0.78) + intensity * (onDirt ? 0.88 : 0.58) + Math.random() * 0.52;
        sm.userData.rotSpeed = (Math.random() - 0.5) * 2.2;
        sm.userData.maxOpacity = (onDirt ? 0.38 : 0.26) + intensity * 0.24;
        const smMat = sm.material as THREE.SpriteMaterial;
        smMat.rotation = Math.random() * Math.PI * 2;
        if (onDirt) {
          smMat.color.setHex(intensity > 0.65 ? 0xe6c48a : 0xd2a866);
        } else {
          smMat.color.setHex(intensity > 0.72 ? 0xe4e9f0 : 0xc8d0da);
        }
        sm.scale.setScalar(sm.userData.baseScale);
        sm.userData.life = onDirt ? 0.95 + Math.random() * 0.55 : 0.84 + Math.random() * 0.46;
        const outPush = 1.15 + intensity * (onDirt ? 1.9 : 1.45);
        sm.userData.vel.set(
          wakeVx * 0.24 + latDirX * outPush + (Math.random() - 0.5) * 2.1,
          (onDirt ? 1.55 : 1.35) + intensity * 1.35 + Math.random() * 1.0,
          wakeVz * 0.24 + latDirZ * outPush + (Math.random() - 0.5) * 2.1
        );
        sm.visible = true;
        return;
      }
    }
  }

  private emitExhaustSmoke(
    x: number,
    y: number,
    z: number,
    ejectVx: number,
    ejectVz: number,
    intensity: number
  ) {
    for (let i = 0; i < this.fxExhaust.length; i++) {
      const ex = this.fxExhaust[i];
      if (ex.userData.life <= 0) {
        ex.position.set(x + (Math.random() - 0.5) * 0.05, y + (Math.random() - 0.5) * 0.04, z + (Math.random() - 0.5) * 0.05);
        ex.userData.baseScale = 0.19 + intensity * 0.15 + Math.random() * 0.09;
        ex.userData.rotSpeed = (Math.random() - 0.5) * 2.8;
        ex.userData.maxOpacity = 0.14 + intensity * 0.22;
        const exMat = ex.material as THREE.SpriteMaterial;
        exMat.rotation = Math.random() * Math.PI * 2;
        exMat.color.setHex(intensity > 0.65 ? 0xaab4c2 : 0xdbe3ee);
        ex.scale.setScalar(ex.userData.baseScale);
        ex.userData.life = 0.48 + intensity * 0.34 + Math.random() * 0.22;
        ex.userData.vel.set(
          ejectVx + (Math.random() - 0.5) * 0.9,
          0.65 + intensity * 0.85 + Math.random() * 0.45,
          ejectVz + (Math.random() - 0.5) * 0.9
        );
        ex.visible = true;
        return;
      }
    }
  }

  private emitWheelWake(x: number, y: number, z: number, onDirt: boolean, wetSpray = false) {
    for (let i = 0; i < this.fxWake.length; i++) {
      const wk = this.fxWake[i];
      if (wk.userData.life <= 0) {
        wk.position.set(x + (Math.random() - 0.5) * 0.24, y + 0.14, z + (Math.random() - 0.5) * 0.24);
        wk.userData.baseScale = onDirt ? 0.96 : wetSpray ? 0.62 : 0.48;
        wk.scale.setScalar(wk.userData.baseScale);
        wk.userData.life = onDirt ? 0.48 + Math.random() * 0.24 : wetSpray ? 0.42 + Math.random() * 0.18 : 0.34 + Math.random() * 0.16;
        wk.userData.vel.set(
          (Math.random() - 0.5) * (onDirt ? 2.2 : 1.5),
          (onDirt ? 1.15 : wetSpray ? 1.25 : 0.8) + Math.random() * 1.0,
          (Math.random() - 0.5) * (onDirt ? 2.2 : 1.5)
        );
        (wk.material as THREE.SpriteMaterial).color.setHex(
          onDirt ? 0xdec086 : wetSpray ? 0xd9ecff : 0xaebbc9
        );
        wk.visible = true;
        return;
      }
    }
  }

  private dispatchPoliceNearPlayer(_countTarget: number) {
    // No city traffic patrols active in open arena mode
  }

  private triggerPolicePursuit(reason: 'radar' | 'crash', speedKmh: number, sourceName?: string) {
    const now = this.elapsedSec;
    if (reason === 'radar') {
      this.wantedLevel = Math.min(3, Math.max(1, this.wantedLevel + 1));
      this.radarFlash = 1.0;
      this.radarSpeedKmh = Math.round(speedKmh);
      this.pursuitTimer = 34;
      this.audio.playRadarFlash();
      this.say(
        `📸 رادار ${sourceName || ''} التقطك (${Math.round(speedKmh)} كم/س) — الشرطة تطاردك!`,
        3000
      );
      this.dispatchPoliceNearPlayer(2 + this.wantedLevel);
    } else if (now - this.lastCrashPursuitAt > 4.5) {
      this.lastCrashPursuitAt = now;
      this.wantedLevel = Math.min(3, Math.max(1, this.wantedLevel + (this.wantedLevel === 0 ? 1 : 0)));
      this.radarSpeedKmh = Math.max(this.radarSpeedKmh, Math.round(speedKmh));
      this.pursuitTimer = Math.max(this.pursuitTimer, 28);
      this.say('🚨 مخالفة واصطدام بسرعة عالية — الشرطة تطاردك!', 2600);
      this.dispatchPoliceNearPlayer(2 + this.wantedLevel);
    }
  }

  private crash(strength = 1, hitX?: number, hitZ?: number) {
    const now = this.elapsedSec;
    this.shake = 0;
    this.impactFlash = Math.max(this.impactFlash, Math.min(1.0, strength * 0.85));
    if (strength > 0.4) this.impactShake = Math.max(this.impactShake, Math.min(1, strength * 0.8));
    const p = this.playerCar.group.position;
    if (now - this.lastImpactSoundTime > 0.22) {
      this.audio.playImpact(strength);
      this.lastImpactSoundTime = now;
    }
    // Mobile haptic feedback on noticeable collisions
    if (strength > 0.3 && now - this.lastVibrateAt > 0.18 && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      this.lastVibrateAt = now;
      try {
        navigator.vibrate(strength > 0.85 ? [70, 30, 110] : Math.round(30 + strength * 65));
      } catch {
        // Ignore browsers blocking vibration without gesture
      }
    }
    this.emitImpactSparks(hitX ?? p.x, 0.85, hitZ ?? p.z, Math.min(28, Math.round(10 + strength * 14)));
    const sv = Math.hypot(this.vx, this.vz);
    if (strength > 0.35) {
      const dmg = Math.min(28, strength * 10.5);
      this.carHealth = Math.max(8, this.carHealth - dmg);
      if (this.driftScore > 120) {
        this.driftScore = 0;
        this.driftMultiplier = 1;
        this.driftBankTimer = 0;
      }
    }
    if (strength > 1.05 && sv > 30) {
      this.triggerPolicePursuit('crash', sv * 3.6);
    } else if (strength > 0.45 && now - this.lastHitTime > 0.75) {
      this.say(
        this.carHealth < 40 ? '💥 تصادم قوي! المحرك يدخن — اتجه لمحطة صيانة' : '💥 تصادم!',
        1200
      );
      this.lastHitTime = now;
    }
  }

  /**
   * 2D Separating Axis Theorem (SAT) overlap test between two oriented rectangles.
   * Returns exact minimum translation vector pushing box A out of box B, or null if separated.
   */
  private resolveOBB(
    ax: number,
    az: number,
    ahw: number,
    ahl: number,
    ahdg: number,
    bx: number,
    bz: number,
    bhw: number,
    bhl: number,
    bhdg: number
  ): { nx: number; nz: number; pen: number } | null {
    const afx = -Math.sin(ahdg);
    const afz = -Math.cos(ahdg);
    const arx = Math.cos(ahdg);
    const arz = -Math.sin(ahdg);

    const bfx = -Math.sin(bhdg);
    const bfz = -Math.cos(bhdg);
    const brx = Math.cos(bhdg);
    const brz = -Math.sin(bhdg);

    const dx = ax - bx;
    const dz = az - bz;

    let minPen = Infinity;
    let bestNx = 0;
    let bestNz = 0;

    const testAxis = (ux: number, uz: number) => {
      const dist = dx * ux + dz * uz;
      const projA = Math.abs(arx * ux + arz * uz) * ahw + Math.abs(afx * ux + afz * uz) * ahl;
      const projB = Math.abs(brx * ux + brz * uz) * bhw + Math.abs(bfx * ux + bfz * uz) * bhl;
      const overlap = projA + projB - Math.abs(dist);
      if (overlap <= 0) return false;
      if (overlap < minPen) {
        minPen = overlap;
        const s = dist >= 0 ? 1 : -1;
        bestNx = ux * s;
        bestNz = uz * s;
      }
      return true;
    };

    if (!testAxis(arx, arz)) return null;
    if (!testAxis(afx, afz)) return null;
    if (!testAxis(brx, brz)) return null;
    if (!testAxis(bfx, bfz)) return null;

    return { nx: bestNx, nz: bestNz, pen: minPen };
  }

  /** Crumples the player's body panels where something hit them. (nx,nz) points into the car. */
  private dentPlayerCar(wx: number, wz: number, nx: number, nz: number, impact: number) {
    if (impact < 3 || !this.playerCar) return;
    const t = performance.now();
    if (t - this.lastDentAt < 110) return;
    this.lastDentAt = t;
    const g = this.playerCar.group;
    this.dentContact.set(wx, g.position.y + 0.6, wz);
    this.dentInto.set(nx, 0, nz);
    // Scale panel deformation with impact energy while keeping a conservative vertex displacement cap.
    const depth = THREE.MathUtils.clamp(impact * 0.043, 0.055, 0.78);
    const radius = THREE.MathUtils.clamp(0.92 + impact * 0.065, 1.0, 2.35);
    const wheelPivots = new Set<THREE.Object3D>();
    for (const w of this.playerCar.wheels) wheelPivots.add(w.steerPivot);
    try {
      if (dentCar(g, this.dentContact, this.dentInto, depth, radius, wheelPivots) > 0) this.playerDented = true;
    } catch (error) {
      console.warn('Car damage failed:', error);
    }
    if (impact > 5) {
      const col = (this.playerCar.paintMaterial.color as THREE.Color).getHex();
      this.emitDebris(wx, g.position.y + 0.5, wz, -nx, -nz, this.vx, this.vz, Math.min(15, Math.round(3 + impact * 0.52)), col);
      // A heavy hit on one side leaves the car pulling toward that side.
      const rx = Math.cos(this.heading);
      const rz = -Math.sin(this.heading);
      const lateral = (wx - g.position.x) * rx + (wz - g.position.z) * rz;
      if (Math.abs(lateral) > 0.35 && impact > 6) {
        this.damagePull = THREE.MathUtils.clamp(this.damagePull + Math.sign(lateral) * Math.min(0.6, impact * 0.03), -1, 1);
      }
    }
  }

  private repairPlayerCar() {
    if (!this.playerCar) return;
    resetCarDamage(this.playerCar.group);
    this.playerDented = false;
    this.damagePull = 0;
  }

  private ensureDebrisPool() {
    if (this.debrisAssets) return;
    const mobile = this.isMobileViewport();
    this.debrisAssets = {
      geo: new THREE.BoxGeometry(1, 1, 1),
      paint: new THREE.MeshStandardMaterial({ color: 0xaaaaaa, roughness: 0.35, metalness: 0.5 }),
      plastic: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7, metalness: 0.05 }),
      glass: new THREE.MeshStandardMaterial({ color: 0xbfe6f2, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.55 }),
    };
    const n = mobile ? 18 : 44;
    for (let i = 0; i < n; i++) {
      const mat = i % 3 === 0 ? this.debrisAssets.paint : i % 3 === 1 ? this.debrisAssets.plastic : this.debrisAssets.glass;
      const mesh = new THREE.Mesh(this.debrisAssets.geo, mat);
      mesh.visible = false;
      mesh.castShadow = false;
      this.scene.add(mesh);
      this.fxDebris.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
  }

  /** Flying body fragments (paint flakes, plastic, glass) thrown from an impact point. */
  private emitDebris(x: number, y: number, z: number, outX: number, outZ: number, baseVx: number, baseVz: number, count: number, paintHex: number) {
    this.ensureDebrisPool();
    this.debrisAssets!.paint.color.setHex(paintHex);
    let left = count;
    for (let i = 0; i < this.fxDebris.length && left > 0; i++) {
      const d = this.fxDebris[i];
      if (d.life > 0) continue;
      left--;
      d.life = 3.5 + Math.random() * 2.5;
      d.mesh.position.set(x + (Math.random() - 0.5) * 0.7, y + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.7);
      const isGlass = i % 3 === 2;
      const size = isGlass ? 0.05 + Math.random() * 0.07 : 0.09 + Math.random() * 0.2;
      d.mesh.scale.set(size * (0.6 + Math.random()), size * (0.25 + Math.random() * 0.4), size * (0.6 + Math.random()));
      const spread = 3 + Math.random() * 7;
      d.vel.set(
        baseVx * 0.6 + outX * spread + (Math.random() - 0.5) * 6,
        2.5 + Math.random() * 6,
        baseVz * 0.6 + outZ * spread + (Math.random() - 0.5) * 6
      );
      d.spin.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
      d.mesh.visible = true;
    }
  }

  private updateDebris(dt: number) {
    if (this.fxDebris.length === 0) return;
    const floor = this.visualRideY + 0.04;
    for (let i = 0; i < this.fxDebris.length; i++) {
      const d = this.fxDebris[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.mesh.visible = false;
        continue;
      }
      d.vel.y -= 18 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      if (d.mesh.position.y < floor) {
        d.mesh.position.y = floor;
        d.vel.y *= -0.3;
        d.vel.x *= 0.72;
        d.vel.z *= 0.72;
        d.spin.multiplyScalar(0.6);
      }
      d.mesh.rotation.x += d.spin.x * dt;
      d.mesh.rotation.y += d.spin.y * dt;
      d.mesh.rotation.z += d.spin.z * dt;
      if (d.life < 0.8) d.mesh.scale.multiplyScalar(Math.max(0.0, 1 - dt * 2.2));
    }
  }

  /** Hull point (relative to the car centre) that digs deepest into a surface whose outward normal is (nx,nz). */
  private hullContact(heading: number, hw: number, hl: number, nx: number, nz: number): { rx: number; rz: number } {
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    const rxv = Math.cos(heading);
    const rzv = -Math.sin(heading);
    let minD = Infinity;
    for (let a = -1; a <= 1; a += 2) {
      for (let b = -1; b <= 1; b += 2) {
        const d = (fx * hl * a + rxv * hw * b) * nx + (fz * hl * a + rzv * hw * b) * nz;
        if (d < minD) minD = d;
      }
    }
    let sx = 0;
    let sz = 0;
    let n = 0;
    for (let a = -1; a <= 1; a += 2) {
      for (let b = -1; b <= 1; b += 2) {
        const cx = fx * hl * a + rxv * hw * b;
        const cz = fz * hl * a + rzv * hw * b;
        if (cx * nx + cz * nz < minD + 0.15) {
          sx += cx;
          sz += cz;
          n++;
        }
      }
    }
    return { rx: sx / Math.max(1, n), rz: sz / Math.max(1, n) };
  }

  /**
   * Rigid-body impact of the player's car against an immovable surface (wall, barrier, building).
   * Uses the contact point's lever arm: nose-first hits bounce back, corner hits spin the car, and
   * glancing hits scrape along the surface (Coulomb friction) while the car is turned parallel to it.
   */
  private applyStaticImpact(nx: number, nz: number, rx: number, rz: number): { impact: number; slide: number } | null {
    const vn = this.vx * nx + this.vz * nz;
    if (vn >= 0) return null;
    const impact = -vn;
    const k2 = 1.35;
    const e = impact < 4 ? 0.06 : impact < 12 ? 0.16 : 0.24;
    const arm = rz * nx - rx * nz;
    const jn = (-(1 + e) * vn) / (1 + (arm * arm) / k2);
    const tx = -nz;
    const tz = nx;
    const vt = this.vx * tx + this.vz * tz;
    const armT = rz * tx - rx * tz;
    const maxFriction = 0.32 * jn;
    const jt = THREE.MathUtils.clamp(-vt / (1 + (armT * armT) / k2), -maxFriction, maxFriction);
    const jx = jn * nx + jt * tx;
    const jz = jn * nz + jt * tz;
    this.vx += jx;
    this.vz += jz;
    const dOmega = (rz * jx - rx * jz) / k2;
    this.angularVel = THREE.MathUtils.clamp(this.angularVel - dOmega * 0.8, -5, 5);
    // Directional chassis shock on wall/barrier collision (nose-hit dips nose, side-hit rolls chassis)
    if (impact > 2.2) {
      const fxI = -Math.sin(this.heading);
      const fzI = -Math.cos(this.heading);
      const rxI = Math.cos(this.heading);
      const rzI = -Math.sin(this.heading);
      const frontDot = nx * fxI + nz * fzI;
      const sideDot = nx * rxI + nz * rzI;
      const shock = Math.min(1.6, impact * 0.048);
      this.pitchVel += frontDot * shock;
      this.rollVel += sideDot * shock * 0.9;
    }
    return { impact, slide: vt };
  }

  private roadSurfaceAt(x: number, z: number, rideY: number): number {
    return this.roadElevationAt(x, z, rideY) + 0.005;
  }

  private roadElevationAt(x: number, z: number, fallback = 0): number {
    // Height is taken only from asphalt directly beneath the car. A wide
    // nearest-edge search can select a neighboring bridge, curb or road layer
    // and gradually lift the chassis even while the car stays on a flat lane.
    const surface = this.city?.getRoadSurfaceAt(x, z, 2.5, fallback);
    if (surface && surface.distance <= 1.35) return surface.y;
    // Off the sampled lanes (junctions, shoulders, ramps): follow the drawn road
    // instead of freezing at the last height. Budgeted to keep frames cheap.
    if (this.city && this.rayBudget > 0) {
      this.rayBudget--;
      const drawn = this.city.getRenderedRoadY(x, z, fallback);
      // Always allow downward snaps so wheels never freeze hovering above a lower deck/road; cap upward climbs to reject overhead bridges.
      if (drawn !== null && drawn - fallback <= 3.2 && fallback - drawn <= 90) return drawn;
    }
    return fallback;
  }

  private roadDistance(_x: number, _z: number): number {
    const surface = this.city?.getRoadSurfaceAt(_x, _z, 60, this.visualRideY);
    if (surface) return surface.distance;
    return Infinity;
  }

  private smoothLift(car: BuiltCar, targetLift: number, dt: number, airHeight = 0): number {
    const prev = (car.group.userData._smoothLift as number | undefined) ?? targetLift;
    const next = airHeight > 0.08 ? 0 : THREE.MathUtils.damp(prev, targetLift, 16, dt);
    car.group.userData._smoothLift = next;
    return next;
  }

  private wheelFit(w: WheelAssembly): number {
    if (w.tireContactLift !== undefined) return w.tireContactLift;
    return (w.actualRadius ?? w.baseY) - w.baseY;
  }

  private bodyShiftAt(_car: BuiltCar, _w: WheelAssembly): number {
    return 0;
  }

  private seatGroundEffects(car: BuiltCar, surface: number, airHeight = 0) {
    const invScale = 1 / CAR_SCALE;
    const relativeSurface = (surface - car.group.position.y) * invScale;
    const airLocal = airHeight * 0.96 * invScale;
    const shadowY = relativeSurface + 0.012;
    if (car.shadowPlane) {
      car.shadowPlane.position.y = shadowY - airLocal;
      const airScale = 1 + Math.min(0.45, airHeight * 0.14);
      car.shadowPlane.scale.set(airScale, airScale, 1);
    }
    car.underglow.position.y = relativeSurface + 0.016 - airLocal;
    for (let i = 0; i < car.headGroundPools.length; i++) {
      car.headGroundPools[i].position.y = relativeSurface + 0.02 - airLocal;
    }
    if (car.tailGroundGlow) {
      car.tailGroundGlow.position.y = relativeSurface + 0.023 - airLocal;
    }
  }

  private seatCar(car: BuiltCar, dt: number, sampleWheelTerrain = true) {
    if (!car.group.visible) return;
    const invScale = 1 / CAR_SCALE;
    const surface = this.roadSurfaceAt(car.group.position.x, car.group.position.z, car.group.position.y);
    const bodyLift = (car.group.userData._bodyGroundLift as number | undefined) ?? 0;
    car.bodyTiltGroup.position.y = this.smoothLift(car, bodyLift, dt, 0);
    this.seatGroundEffects(car, surface, 0);
    const heading = car.group.rotation.y;
    const cosHeading = Math.cos(heading);
    const sinHeading = Math.sin(heading);
    for (let i = 0; i < car.wheels.length; i++) {
      const w = car.wheels[i];
      const fit = this.wheelFit(w);
      let terrainOffset = 0;
      if (sampleWheelTerrain) {
        // Sample terrain at each wheel for nearby cars so wheels stay planted on uneven roads.
        const wx = car.group.position.x + (w.xLocal * cosHeading + w.zLocal * sinHeading) * CAR_SCALE;
        const wz = car.group.position.z + (-w.xLocal * sinHeading + w.zLocal * cosHeading) * CAR_SCALE;
        const cornerSurface = this.roadSurfaceAt(wx, wz, surface);
        terrainOffset = Number.isFinite(cornerSurface - surface)
          ? THREE.MathUtils.clamp(cornerSurface - surface, -0.12, 0.12) * invScale
          : 0;
      }
      const previousOffset = Number(w.suspPivot.userData._terrainOffset ?? 0);
      const nextOffset = THREE.MathUtils.damp(previousOffset, terrainOffset, 12, dt);
      w.suspPivot.userData._terrainOffset = nextOffset;
      w.suspPivot.position.y = fit - this.bodyShiftAt(car, w) + nextOffset;
      if (w.contactPatch) {
        w.contactPatch.position.y = -w.baseY + fit + 0.008 + nextOffset;
      }
    }
  }

  public onResize() {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.useComposer && this.composer) {
      const pr = this.renderer.getPixelRatio();
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      if (this.clarityPass) {
        const size = this.renderer.getDrawingBufferSize(this._v2Buf);
        this.clarityPass.uniforms.uResolution.value.set(Math.max(1, size.x), Math.max(1, size.y));
      }
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 16);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.destroyed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 16);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.destroyed || this.contextLost) return;
    const nowMs = performance.now();
    // Clean frame pacing tolerance so 60Hz displays never skip into 30Hz judder
    // Match the selected refresh target instead of letting a 60 FPS setting
    const isMob = this.isMobileViewport();
    const effectiveTargetFps = isMob ? Math.min(this.settings.targetFps, 60) : this.settings.targetFps;
    // Let native VSync pace 60/90/120Hz phones smoothly without uneven skip-frame judder.
    const minFrameMs =
      effectiveTargetFps === 30 ? 31.5 :
      effectiveTargetFps === 120 ? 7.2 :
      0;
    if (!this.isSoftwareGl && minFrameMs > 0 && nowMs - this.lastRenderMs < minFrameMs) {
      this.frameId = requestAnimationFrame(this.tick);
      return;
    }
    this.mobPrevTickMs = nowMs;
    this.mobSkipNext = false;
    this.mobFastFrameStreak = 0;
    this.lastRenderMs = nowMs;
    this.city?.resetSampleCache?.();

    const rawDt = Math.max((nowMs - this.lastFrameMs) * 0.001, 0.001);
    const clampedDt = Math.min(rawDt, 0.036);
    // Responsive smoothing filters jitter while keeping steering and motion crisp.
    this.smoothDt += (clampedDt - this.smoothDt) * 0.52;
    const dt = Math.min(this.smoothDt, 0.036);
    this.lastFrameMs = nowMs;
    this.elapsedSec += dt;
    this.frameCounter++;
    const now = this.elapsedSec;

    // Bot-race rivals are fully disabled; do not spawn or build AI opponent cars.

    // Zero-stutter hysteresis FPS monitor: smoothly balances resolution only on sustained drops
    // with a 6 s cooldown so there is never mid-race resize thrash or visual pop.
    const instFps = Math.min(120, 1 / Math.max(0.008, rawDt));
    this.fpsEma += (instFps - this.fpsEma) * (isMob ? 0.08 : 0.06);
    if (this.adaptiveCooldownSec > 0) this.adaptiveCooldownSec -= dt;
    if (!this.isSoftwareGl && this.settings.adaptiveQuality && this.elapsedSec > (isMob ? 1.5 : 2.5) && !this.showroomMode && !this.photoMode) {
      const targetMin = effectiveTargetFps === 30 ? 26 : isMob ? 48 : 45;
      const targetHigh = effectiveTargetFps === 30 ? 29 : 56;
      if (this.fpsEma < targetMin) {
        this.adaptiveSlowSec += dt;
        this.adaptiveFastSec = 0;
        if (this.adaptiveSlowSec >= (isMob ? 0.9 : 1.5) && this.adaptiveCooldownSec <= 0) {
          this.adaptiveSlowSec = 0;
          this.adaptiveCooldownSec = isMob ? 3.0 : 4.5;
          if (this.adaptiveLevel < 1) {
            this.adaptiveLevel = 1;
            this.applyRuntimeQualityState();
          } else if (this.fpsEma < (isMob ? 38 : 34) && this.adaptiveLevel < 2) {
            this.adaptiveLevel = 2;
            this.applyRuntimeQualityState();
          }
        }
      } else if (this.fpsEma > targetHigh) {
        this.adaptiveFastSec += dt;
        this.adaptiveSlowSec = 0;
        if (this.adaptiveFastSec >= 5.5 && this.adaptiveCooldownSec <= 0) {
          this.adaptiveFastSec = 0;
          this.adaptiveCooldownSec = 6.0;
          this.dynamicResScale = 1.0;
          if (this.adaptiveLevel > 1) {
            this.adaptiveLevel = 1;
            this.applyRuntimeQualityState();
          } else if (this.adaptiveLevel > 0) {
            this.adaptiveLevel = 0;
            this.applyRuntimeQualityState();
          }
        }
      } else {
        this.adaptiveSlowSec = Math.max(0, this.adaptiveSlowSec - dt * 0.5);
        this.adaptiveFastSec = Math.max(0, this.adaptiveFastSec - dt * 0.5);
      }
    } else if (!this.settings.adaptiveQuality && (this.adaptiveLevel !== 0 || this.dynamicResScale < 0.99)) {
      this.adaptiveLevel = 0;
      this.dynamicResScale = 1.0;
      this.applyRuntimeQualityState();
    }

    // Live 3D Showroom Camera: gentle orbiting turntable preview of player's car while Garage is open
    if (this.showroomMode) {
      this.showroomYaw += dt * 0.42;
      const target = this.playerCar.group.position;
      const viewW = Math.max(1, this.container.clientWidth || window.innerWidth);
      const viewH = Math.max(1, this.container.clientHeight || window.innerHeight);
      const cache = this.showroomViewCache;
      const { spec: activeShowroomSpec, len: targetLen, width: targetW, roofH: showroomRoofH } = this.getActiveCarBounds();
      const isBusShowroom = activeShowroomSpec.id === 'brisbane_metro_bus_25';
      const groupCount = this.roomShowcaseActive ? this.remoteRacers.size : 0;
      const specChanged =
        cache.specId !== activeShowroomSpec.id ||
        Math.abs(cache.targetLen - targetLen) > 0.05 ||
        Math.abs(cache.targetW - targetW) > 0.05 ||
        Math.abs(cache.roofH - showroomRoofH) > 0.05 ||
        cache.groupCount !== groupCount;
      if (
        specChanged ||
        this.frameCounter - cache.lastDomCheckFrame >= 15 ||
        cache.viewW !== viewW ||
        cache.viewH !== viewH
      ) {
        cache.lastDomCheckFrame = this.frameCounter;
        const panel = document.querySelector('[data-showroom-panel]')?.getBoundingClientRect();
        const sheet = Boolean(panel && panel.width > viewW * 0.75);
        const coverW = Math.max(0, panel && !sheet ? Math.min(viewW - 200, panel.right) : 0);
        const coverH = Math.max(0, panel && sheet ? Math.min(viewH - 160, viewH - panel.top) : 0);
        if (
          specChanged ||
          cache.viewW !== viewW ||
          cache.viewH !== viewH ||
          Math.abs(cache.coverW - coverW) > 1 ||
          Math.abs(cache.coverH - coverH) > 1
        ) {
          cache.viewW = viewW;
          cache.viewH = viewH;
          cache.coverW = coverW;
          cache.coverH = coverH;
          cache.specId = activeShowroomSpec.id;
          cache.targetLen = targetLen;
          cache.targetW = targetW;
          cache.roofH = showroomRoofH;
          cache.groupCount = groupCount;
          const fitW = Math.max(120, viewW - coverW);
          const fitH = Math.max(120, viewH - coverH);
          this.cam.fov = 34;
          this.cam.setViewOffset(viewW, viewH, -coverW / 2, coverH / 2, viewW, viewH);
          this.cam.updateProjectionMatrix();
          // Use the exact camera FOV and full rotated diagonal so bumpers, mirrors, wheels, and roof never clip at any 360° angle.
          const diagSpan = Math.hypot(targetLen, targetW);
          const fitSpan = Math.max(4.4, diagSpan * 1.08);
          const pitchProjExtra =
            diagSpan * Math.abs(Math.sin(Math.min(0.45, Math.max(0.16, this.showroomPitch)))) * 0.32;
          const fitHVal = Math.max(
            (isBusShowroom ? 3.8 : 2.6) * CAR_SCALE,
            showroomRoofH * 1.5 + pitchProjExtra
          );
          const focal = viewH / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov * 0.5)));
          const frontCornerOffset = diagSpan * 0.28;
          const minSafeDist = Math.max(5.8, diagSpan * 0.92 + showroomRoofH * 0.45);
          cache.fitDist = THREE.MathUtils.clamp(
            Math.max(
              minSafeDist,
              focal * Math.max(fitSpan / fitW, fitHVal / fitH) + frontCornerOffset
            ),
            5.8,
            78
          );
        }
      }
      const groupScale =
        groupCount <= 0
          ? 1.0
          : groupCount === 1
            ? 1.65
            : groupCount === 2
              ? 2.0
              : groupCount <= 4
                ? 2.38
                : 2.68;
      const dist = cache.fitDist * (this.showroomDist / 4.9) * groupScale;
      const focusY = Math.max((isBusShowroom ? 1.25 : 0.62) * CAR_SCALE, showroomRoofH * 0.46);
      const cx = target.x + Math.sin(this.showroomYaw) * Math.cos(this.showroomPitch) * dist;
      const cy = target.y + focusY + Math.sin(this.showroomPitch) * dist;
      const cz = target.z + Math.cos(this.showroomYaw) * Math.cos(this.showroomPitch) * dist;
      this.seatCar(this.playerCar, dt);
      if (this.roomShowcaseActive && this.remoteRacers.size > 0) {
        this.remoteRacers.forEach((entry) => {
          if (entry.car.group.parent !== this.scene) this.scene.add(entry.car.group);
          entry.car.group.visible = true;
          entry.label.visible = true;
          this.seatCar(entry.car, dt);
        });
      }
      this.cam.position.set(cx, cy, cz);
      this.cam.lookAt(target.x, target.y + focusY, target.z);
      this.skySystem.update(now, this.cam.position);
      this.skyPlane?.update(dt, now, this.dayCycleNightBlend);
      this.renderSceneFrame();
      if (this.isSoftwareGl) this.afterDraw(this.tick);
      else this.frameId = requestAnimationFrame(this.tick);
      return;
    }

    // Interactive Photo Mode: freeze simulation and smoothly orbit around the car
    if (this.photoMode) {
      const target = this.playerCar.group.position;
      const { roofH } = this.getActiveCarBounds();
      const focusY = Math.max(0.78 * CAR_SCALE, roofH * 0.44);
      const cx = target.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;
      const cy = target.y + focusY + Math.sin(this.photoPitch) * this.photoDist;
      const cz = target.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;
      this.cam.position.set(cx, cy, cz);
      this.cam.lookAt(target.x, target.y + focusY, target.z);
      this.skySystem.update(now, this.cam.position);
      this.skyPlane?.update(dt, now, this.dayCycleNightBlend);
      this.renderSceneFrame();
      if (performance.now() - this.lastHudEmit > (this.isMobileViewport() ? 110 : 80)) {
        this.lastHudEmit = performance.now();
        this.onHudUpdate({
          speedKmh: 0,
          gear: 'P',
          rpm: 900,
          redlineRpm: this.playerEffectiveSpec.redlineRpm,
          nitro: this.nitro,
          fuel: this.fuel,
          placeText: 'وضع التصوير',
          timerText: '',
          countdownText: '',
          raceStatus: this.raceStatus,
          toastText: '',
          cameraLabel: 'كاميرا تصوير',
          muted: this.audio.muted,
          isDrifting: false,
          isNitroActive: false,
          speedFxOpacity: 0,
          districtName: this.city.nameAr,
          bestRaceTime: this.bestRaceTime,
          wantedLevel: this.wantedLevel,
          pursuitCount: this.pursuitCount,
          radarSpeedKmh: this.radarSpeedKmh,
          absActive: false,
          lightsOn: this.getEffectiveLightsOn(),
          overspeedAlert: false,
          speedLimitKmh: 120,
          cruiseActive: false,
          cruiseTargetKmh: 0,
          dayClockLabel: `${String(Math.floor((Math.floor(this.dayPhase * 1440) % 1440) / 60)).padStart(2, '0')}:${String(Math.floor(this.dayPhase * 1440) % 60).padStart(2, '0')}`,
          playerX: target.x,
          playerZ: target.z,
          playerHeading: this.heading,
          rivalsPositions: this._rivalsPosScratch,
          fps: Math.round(this.fpsEma),
          activeMission: null,
          raceTargetX: null,
          raceTargetZ: null,
          raceTargetDistM: 0,
          raceTargetBearingRelRad: 0,
          activeTrackNameAr: '',
          carHealth: Math.round(this.carHealth),
          carDust: Math.round(this.carDust),
          driftScore: 0,
          driftBest: this.driftBest,
          driftMultiplier: 1,
          xp: this.xp,
          driverLevel: 1 + Math.floor(this.xp / 500),
          driverTitleAr:
            this.xp >= 5000 ? 'أسطورة السباقات' : this.xp >= 2500 ? 'ملك الطرق السريعة' : this.xp >= 1000 ? 'سائق محترف' : 'سائق جديد',
          weatherLabelAr: this.weatherLabelAr,
          radioStation: this.audio.radioStation,
          helicopterActive: this.heliActive,
          inTunnel: this.inTunnel,
          photoMode: true,
          photoFilter: this.photoFilter,
          radarBestKmh: this.radarBestKmh,
        });
      }
      if (this.isSoftwareGl) this.afterDraw(this.tick);
      else this.frameId = requestAnimationFrame(this.tick);
      return;
    }

    // Dynamic Weather: Clear / Dawn Mist / Rain / Desert Sandstorm
    const weatherCycle = (now + 35) % 240;
    // Online rooms: no local-only weather (it differs per device and costs frames), same clear sky for all.
    const targetRain =
      this.multiplayerActive
        ? 0.0
        : this.settings.weatherMode === 'rain'
        ? 1.0
        : this.settings.weatherMode === 'clear' || this.settings.weatherMode === 'sandstorm'
          ? 0.0
          : weatherCycle > 145 && weatherCycle < 192
            ? 0.92
            : 0.0;
    const targetSand =
      this.multiplayerActive
        ? 0.0
        : this.settings.weatherMode === 'sandstorm'
        ? 1.0
        : // Automatic weather no longer produces sandstorms: both maps are city/highway (Hong Kong, straight
          // road) where yellow wind-blown sand specks floating in the air looked like glowing orbs at night.
          // A sandstorm now only happens when the player explicitly selects that weather mode.
          0.0;
    this.rainIntensity = THREE.MathUtils.damp(this.rainIntensity, targetRain, 1.4, dt);
    this.sandIntensity = THREE.MathUtils.damp(this.sandIntensity, targetSand, 1.2, dt);
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.8);
    }
    if (this.rainIntensity > 0.45) {
      this.thunderCooldown -= dt;
      if (this.thunderCooldown <= 0) {
        this.thunderCooldown = 11 + Math.random() * 14;
        this.lightningFlash = 0.85;
        this.audio.playThunder();
      }
    }
    if (this.rainIntensity > 0.15) {
      this.roadWetness = Math.min(1.0, this.roadWetness + dt * 0.16 * this.rainIntensity);
      this.carDust = Math.max(0, this.carDust - dt * 18 * this.rainIntensity);
    } else {
      const wetFloor = this.settings.weatherMode === 'rain' ? 0.85 : 0.0;
      this.roadWetness = Math.max(wetFloor, this.roadWetness - dt * 0.035);
    }
    this.weatherLabelAr =
      this.sandIntensity > 0.35
        ? 'عاصفة رملية'
        : this.rainIntensity > 0.35
          ? 'ممطر'
          : Math.abs(this.dayPhase - 0.28) < 0.06
            ? 'ضباب الفجر'
            : 'صحو';
    this.playerCar?.setRainWetness(this.roadWetness);
    this.playerCar?.setDust(this.carDust / 100);

    // Online rooms use one fixed bright midday for everyone. (A shared wall-clock cycle put
    // half of all rooms at night, which made the screen dark and unreadable.)
    this.dayPhase = this.multiplayerActive
      ? 0.5
      : (DAY_CYCLE_START_PHASE + this.elapsedSec / DAY_CYCLE_SECONDS) % 1;
    const weatherSig = this.rainIntensity + this.sandIntensity * 2 + this.lightningFlash * 3;
    if (
      Math.abs(this.dayPhase - this.lastDayCyclePhase) > (isMob || this.adaptiveLevel > 0 ? 0.0006 : 0.0003) ||
      Math.abs(weatherSig - this.lastDayCycleWeather) > 0.015
    ) {
      this.lastDayCyclePhase = this.dayPhase;
      this.lastDayCycleWeather = weatherSig;
      this.updateDayNightCycle(this.dayPhase);
    }
    const locked = this.raceStatus === 'cd' || this.monsterCarry !== null;

    // Lightweight native Gamepad API support (Bluetooth/USB controllers on mobile & desktop)
    let gpGas = false;
    let gpBrk = false;
    let gpHb = false;
    let gpNt = false;
    let gpSteer = 0;
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      try {
        const pads = navigator.getGamepads();
        const pad = pads && (pads[0] || pads[1] || pads[2] || pads[3]);
        if (pad && pad.connected) {
          const rawAxis = pad.axes[0] ?? 0;
          gpSteer = Math.abs(rawAxis) > 0.12 ? THREE.MathUtils.clamp(rawAxis, -1, 1) : 0;
          if (pad.buttons[14]?.pressed) gpSteer = -1;
          if (pad.buttons[15]?.pressed) gpSteer = 1;
          gpGas = (pad.buttons[7]?.value ?? 0) > 0.18 || Boolean(pad.buttons[12]?.pressed);
          gpBrk = (pad.buttons[6]?.value ?? 0) > 0.18 || Boolean(pad.buttons[13]?.pressed);
          gpHb = Boolean(pad.buttons[0]?.pressed || pad.buttons[2]?.pressed || pad.buttons[4]?.pressed);
          gpNt = Boolean(pad.buttons[1]?.pressed || pad.buttons[5]?.pressed);
          const camPressed = Boolean(pad.buttons[3]?.pressed);
          if (camPressed && !this.lastGamepadCamPressed) {
            this.cycleCamera();
          }
          this.lastGamepadCamPressed = camPressed;
        }
      } catch {
        // Ignore restricted gamepad access
      }
    }

    const rawGas = !locked && (this.inputs.gas || gpGas);
    const hasFuel = this.fuel > 0.05;
    const gas = rawGas && hasFuel;
    const brk = this.inputs.brake || gpBrk;
    const lf = this.inputs.left || gpSteer < -0.15;
    const rg = this.inputs.right || gpSteer > 0.15;
    const hb = this.inputs.hb || gpHb;
    const nt = gas && (this.inputs.nitro || gpNt) && this.nitro > 1;
    if (nt && !this.prevNitro) {
      this.audio.playNitroIgnite();
    }
    this.prevNitro = nt;

    if (this.cruiseActive && (locked || brk || hb || !hasFuel)) {
      this.cruiseActive = false;
      if (!locked && (brk || hb)) {
        this.say('تم إيقاف مثبت السرعة بالفرامل', 1200);
      }
    }
    const cruiseEngaged = this.cruiseActive && hasFuel && !locked && !brk && !hb;
    const driveThrottle = gas || cruiseEngaged;

    if (rawGas && !hasFuel && now - this.outOfFuelWarnAt > 3.2) {
      this.outOfFuelWarnAt = now;
      this.say('⛽ نفد البنزين! اضغط تزويد فوري أو توجه لمحطة وقود', 2600);
    }

    let px = this.playerCar.group.position.x;
    let pz = this.playerCar.group.position.z;
    const previousPx = px;
    const previousPz = pz;
    const previousHeading = this.heading;

    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);

    this.vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * rx + this.vz * rz;

    const initRoadDist = this.roadDistance(px, pz);
    const offRoad = initRoadDist > 10;
    const onSandInit = offRoad;
    const wetness = onSandInit ? 0 : this.roadWetness;
    const isAirborneNow = this.airHeight > 0.14;

    const effSpec = this.playerEffectiveSpec;
    const nitroStage = this.playerUpgrades.nitroStage ?? 0;
    const maxMs = effSpec.maxSpeedKmh / 3.6;
    const speedBoost = this.adminVpnAllowed && this.adminVpnEnabled && gas && this.raceStatus === 'free' && !this.multiplayerActive && !this.roomShowcaseActive;
    const paidBoost = this.vpnPaid && !this.adminVpnAllowed && gas && !this.roomShowcaseActive && (this.multiplayerActive ? this.roomBetEgp === 0 : this.raceStatus === 'free');
    // A wrecked car loses power: up to 25% top speed when almost destroyed.
    const damageFrac = THREE.MathUtils.clamp((60 - this.carHealth) / 52, 0, 1);
    const damagePower = 1 - 0.25 * damageFrac;
    const vm = speedBoost ? maxMs * 3 : (paidBoost ? maxMs * 2 : nt ? maxMs * (1.12 + nitroStage * 0.03) : maxMs) * damagePower;
    const sv = Math.abs(this.vf);
    // Class-authentic aerodynamic downforce (real m/s² vertical acceleration added on top of 9.81 m/s² Earth gravity).
    // Hypercars/supercars plant deeply at high speed; heavy SUVs/4x4/tuk-tuk rely mostly on mass & mechanical grip.
    const aeroHandlingMult = 1 + (this.playerUpgrades.handlingStage ?? 0) * 0.09;
    const isHyperAero =
      !effSpec.isBedouin4x4 &&
      effSpec.wheelCount !== 3 &&
      (effSpec.engineType === 'v12' ||
        effSpec.engineType === 'v10' ||
        effSpec.engineType === 'v8_fp' ||
        effSpec.engineType === 'flat6' ||
        effSpec.maxSpeedKmh >= 290);
    const isSportAero =
      !isHyperAero &&
      !effSpec.isBedouin4x4 &&
      effSpec.wheelCount !== 3 &&
      (effSpec.engineType === 'v8_sc' || effSpec.engineType === 'v6_tt' || effSpec.maxSpeedKmh >= 235);
    const aeroK = isHyperAero ? 0.00088 : isSportAero ? 0.00058 : effSpec.isBedouin4x4 || effSpec.wheelCount === 3 ? 0.00018 : 0.00034;
    const aeroCap = isHyperAero ? 6.8 : isSportAero ? 4.6 : effSpec.isBedouin4x4 || effSpec.wheelCount === 3 ? 1.35 : 2.65;
    const groundEffectMult = THREE.MathUtils.clamp(1.0 - this.airHeight * 0.62, 0.32, 1.0);
    const aeroDownforceAtSpeed = (speedMs: number) =>
      Math.min(aeroCap * aeroHandlingMult, speedMs * speedMs * aeroK * aeroHandlingMult) * groundEffectMult;
    const downforce = 1.0 + aeroDownforceAtSpeed(sv) / 9.81;
    // Dynamic normal-force scaling: crests unload the suspension toward weightlessness, dips & speed plant tires hard.
    const normalLoadMult = THREE.MathUtils.clamp(this.wheelLoadScale * downforce, 0.28, 1.88);
    let a = 0;

    // Fuel consumption curve (~110-140s full-throttle range across highways)
    if (!locked) {
      const burnRate = nt ? 1.55 : driveThrottle ? (gas ? 0.42 : 0.28) + (sv / maxMs) * 0.42 : 0.015;
      this.fuel = Math.max(0, this.fuel - burnRate * dt);
      if (this.fuel <= 18 && this.fuel > 0.05 && now - this.lowFuelWarnAt > 14) {
        this.lowFuelWarnAt = now;
        this.say('⛽ تنبيه: البنزين منخفض — اتجه لأقرب محطة بنزين على الطريق', 2600);
      }
    }

    // Realistic multi-speed gearbox driven by shared gear ratios, final drive & slope-aware shift logic
    this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    const gearbox = getGearboxProfile(effSpec);
    const gearCount = gearbox.ratios.length;
    const topRatio = gearbox.ratios[gearCount - 1];
    const sinSlopePitch = Math.sin(this.dunePitch);
    const sinSlopeRoll = Math.sin(this.duneRoll);
    if (gearCount === 1 || this.vf < -0.5) {
      this.currentGearNum = 1;
    } else {
      this.currentGearNum = Math.min(gearCount, Math.max(1, this.currentGearNum));
      const curIdx = this.currentGearNum - 1;
      const curRedlineMs = vm * (topRatio / gearbox.ratios[curIdx]);
      // Climbing holds gears longer for torque; descending off-throttle downshifts early for engine braking
      const uphillHold = Math.max(0, sinSlopePitch) * 0.16;
      const downhillHold = !gas && sinSlopePitch < -0.04 ? Math.min(0.14, -sinSlopePitch * 0.65) : 0;
      const upshiftTrigger = curRedlineMs * Math.min(1.01, (gas ? 0.94 : 0.72) + uphillHold);
      // Kickdown / downshift checks what RPM the lower gear would land at
      const lowerRedlineMs = curIdx > 0 ? vm * (topRatio / gearbox.ratios[curIdx - 1]) : 0;
      const downshiftTrigger = lowerRedlineMs * (gas ? 0.62 + uphillHold * 0.55 : 0.46 + Math.max(uphillHold, downhillHold) * 0.65);
      if (this.currentGearNum < gearCount && this.vf > upshiftTrigger) {
        this.currentGearNum++;
        if (gas && gearbox.shiftCutSec > 0) this.shiftCutTimer = gearbox.shiftCutSec;
      } else if (this.currentGearNum > 1 && this.vf < downshiftTrigger) {
        this.currentGearNum--;
      }
    }
    const estGearIdx = this.vf < -0.5 ? 0 : Math.min(gearCount - 1, Math.max(0, this.currentGearNum - 1));
    const activeGearRatio = gearbox.ratios[estGearIdx];
    const activeGearRedlineMs = Math.max(4, vm * (topRatio / activeGearRatio));
    const rpmFrac = THREE.MathUtils.clamp((this.rpm - 900) / Math.max(1200, effSpec.redlineRpm - 900), 0, 1);
    // Real torque multiplication scaled gently from gear ratio so 1st pulls strong and top gears stretch against wind drag
    const gearRatioTorque = gearCount === 1 ? 1.08 : Math.min(1.52, Math.max(0.76, Math.pow(activeGearRatio / topRatio, 0.34)));
    // Rotating flywheel/wheel inertia slows acceleration more noticeably in lower gears
    const rotInertiaFactor = 1.0 + gearbox.rotatingInertia[estGearIdx];
    // Real power-to-weight thrust modulation (hp / metric ton) so light supercars leap & heavy buses build momentum realistically
    const hpPerTon = effSpec.horsepower / Math.max(0.30, effSpec.massKg / 1000);
    const powerWeightMult = THREE.MathUtils.clamp(Math.pow(hpPerTon / 195, 0.22), 0.72, 1.32);
    const torqueBand = sampleTorqueCurve(effSpec.engineType, rpmFrac);
    // Soft electronic rev-limiter cut prevents unrealistic over-revving at redline
    const revLimiterCut =
      !nt && !speedBoost && !paidBoost && this.currentGearNum === gearCount && rpmFrac > 0.96
        ? Math.max(0.15, 1.0 - ((rpmFrac - 0.96) / 0.05) * 0.85)
        : 1.0;
    const shiftCutMult = gearbox.shiftCutSec > 0 && this.shiftCutTimer > 0 ? 0.14 : 1.0;

    const isAwd4x4 = Boolean(effSpec.isBedouin4x4);
    const isFwdCar = effSpec.brand === 'Renault' || effSpec.id.includes('megane');
    const isRwdSport =
      !isAwd4x4 &&
      !isFwdCar &&
      effSpec.wheelCount !== 3 &&
      (effSpec.engineType === 'v8_sc' ||
        effSpec.engineType === 'v8_fp' ||
        effSpec.engineType === 'v6_tt' ||
        effSpec.maxSpeedKmh >= 240);
    // Warm tires slightly raise peak grip (realistic optimal tire window ~0.45..0.85)
    const tireHeatGrip = 0.94 + 0.10 * Math.exp(-Math.pow((this.tireTemp - 0.65) / 0.36, 2));

    // Progressive mechanical throttle actuator (crisp tip-in, natural rev hang & engine inertia)
    const rawThrottleTarget = gas ? 1.0 : 0.0;
    this.throttleSmooth = THREE.MathUtils.damp(
      this.throttleSmooth,
      rawThrottleTarget,
      gas ? (effSpec.engineType === 'ev_metro' ? 28 : 16.5) : 13.5,
      dt
    );
    // Progressive brake pedal actuator: light tap gives gentle modulation; sustained hold or panic engages full ABS force
    if (brk && this.vf > 0.65) {
      const panicBoost = hb || sv > 42 ? 1.8 : 1.0;
      const rampTarget = 1.0;
      if (this.brakePedal < 0.42) {
        this.brakePedal = 0.42;
      } else {
        this.brakePedal = Math.min(rampTarget, this.brakePedal + dt * 3.4 * panicBoost);
      }
    } else {
      this.brakePedal = Math.max(0, this.brakePedal - dt * 18.0);
    }
    // Weight impact on stopping distance: heavier vehicles carry far more kinetic momentum under braking
    const massBrakeScale = THREE.MathUtils.clamp(Math.pow(1550 / Math.max(320, effSpec.massKg), 0.16), 0.72, 1.12);
    // High-speed wet aquaplaning factor (mild, controllable softening rather than ice-skating)
    const aquaplaneLoss =
      wetness > 0.15 && sv > 32
        ? Math.min(isAwd4x4 ? 0.06 : 0.12, ((sv - 32) / 55) * wetness * (isAwd4x4 ? 0.07 : 0.14))
        : 0;

    // Aerodynamic slipstream / drafting tow behind nearby traffic & rivals ahead (zero-GC scan)
    let targetDraft = 0;
    if (!isAirborneNow && sv > 22 && this.vf > 18) {
      const tCars = this.traffic?.cars;
      if (tCars) {
        for (let i = 0; i < tCars.length; i++) {
          const tc = tCars[i];
          if (!tc.car.group.visible) continue;
          const dx = tc.x - px;
          const dz = tc.z - pz;
          const along = dx * fx + dz * fz;
          if (along <= 6 || along >= 36) continue;
          const lat = Math.abs(dx * rx + dz * rz);
          if (lat >= 2.8) continue;
          if (Math.cos(tc.heading - this.heading) <= 0.65) continue;
          const strength = (1 - Math.abs(along - 16) / 20) * (1 - lat / 2.8);
          if (strength > targetDraft) targetDraft = strength;
        }
      }
      for (let i = 0; i < this.rivals.length; i++) {
        const rv = this.rivals[i];
        if (!rv.car.group.visible) continue;
        const rPos = rv.car.group.position;
        const dx = rPos.x - px;
        const dz = rPos.z - pz;
        const along = dx * fx + dz * fz;
        if (along <= 6 || along >= 38) continue;
        const lat = Math.abs(dx * rx + dz * rz);
        if (lat >= 2.9) continue;
        if (Math.cos(rv.heading - this.heading) <= 0.65) continue;
        const strength = (1 - Math.abs(along - 17) / 21) * (1 - lat / 2.9);
        if (strength > targetDraft) targetDraft = strength;
      }
    }
    this.slipstreamBoost = THREE.MathUtils.damp(
      this.slipstreamBoost,
      THREE.MathUtils.clamp(targetDraft, 0, 1),
      targetDraft > this.slipstreamBoost ? 5.5 : 3.2,
      dt
    );
    const draftTowMult = 1 + this.slipstreamBoost * 0.14;

    // Longitudinal acceleration driven by Torque Curve, Gear Ratios, Power-to-Weight, Rev Limiter, Slipstream & Surface Traction
    if (gas || (this.throttleSmooth > 0.04 && !brk && this.vf >= 0)) {
      if (gas) this.reverseHoldTimer = 0;
      if (!isAirborneNow) {
        if (gas && this.vf < -0.5) {
          a = effSpec.braking * massBrakeScale * (0.94 + Math.max(0, -sinSlopePitch) * 0.22);
        } else {
          const surfaceTraction = onSandInit
            ? (isAwd4x4 ? 0.96 : 0.75)
            : 1 - wetness * (isAwd4x4 ? 0.05 : 0.14) - aquaplaneLoss * 0.5;
          const launchBoost = 1 + 0.18 * Math.exp(-sv / 12.5);
          const nitroBoost = 1.44 + nitroStage * 0.08;
          const speedBoostAccel = speedBoost ? 3 : 1;
          const accelBase = nt
            ? effSpec.accelRate * nitroBoost * powerWeightMult
            : effSpec.accelRate * launchBoost * speedBoostAccel * powerWeightMult;
          // Authentic uphill/downhill axle-load traction:
          const gradeTraction = isAwd4x4
            ? 1 + THREE.MathUtils.clamp(sinSlopePitch * 0.12, -0.05, 0.10)
            : isFwdCar
            ? 1 - THREE.MathUtils.clamp(sinSlopePitch * 0.30, -0.10, 0.17)
            : 1 + THREE.MathUtils.clamp(sinSlopePitch * 0.22, -0.10, 0.15);
          const throttleMult = nt ? 1.0 : this.throttleSmooth;
          // Speed envelope tapers smoothly into aerodynamic drag equilibrium (no unrealistic infinite pull)
          const topSpeedTaper = Math.max(0, 1 - Math.pow(Math.max(this.vf, 0) / Math.max(1, vm * (1.02 + this.slipstreamBoost * 0.05)), 3.1));
          a =
            (accelBase *
              throttleMult *
              torqueBand *
              gearRatioTorque *
              surfaceTraction *
              tireHeatGrip *
              Math.min(1.22, 0.72 + normalLoadMult * 0.28) *
              gradeTraction *
              shiftCutMult *
              revLimiterCut *
              draftTowMult *
              topSpeedTaper) /
            rotInertiaFactor;
        }
      }
    } else if (cruiseEngaged && !isAirborneNow) {
      this.reverseHoldTimer = 0;
      const speedErr = this.cruiseTargetMs - this.vf;
      if (speedErr > -0.4) {
        const gradeFeedFwd = THREE.MathUtils.clamp(sinSlopePitch * 9.81, -4.5, 9.5);
        const cruiseThrottle = THREE.MathUtils.clamp(0.18 + speedErr * 0.26 + gradeFeedFwd * 0.06, 0, 0.96);
        a =
          (effSpec.accelRate * powerWeightMult * cruiseThrottle * torqueBand *
            Math.max(0, 1 - Math.pow(Math.max(this.vf, 0) / vm, 2.6))) /
          rotInertiaFactor;
      } else if (sinSlopePitch < -0.03 && speedErr < -0.8) {
        a = Math.max(-5.5, speedErr * 1.45);
      }
    }
    if (brk) {
      if (this.vf > 0.65) {
        this.reverseHoldTimer = 0;
        if (!isAirborneNow) {
          // Progressive pedal modulation -> full ABS threshold braking scaled by vehicle mass, aero & slope load
          const absMod = 1 - Math.abs(this.steer) * 0.11;
          const wetBrakeMult = 1 - wetness * (isAwd4x4 ? 0.07 : 0.15);
          const sandBrakeMult = onSandInit ? (isAwd4x4 ? 0.94 : 0.84) : 1.0;
          const slopeBrakeMod = 1 - THREE.MathUtils.clamp(-sinSlopePitch * 0.22, -0.06, 0.12);
          // Thermal brake fade when rotors glow past optimal heat window (max 14% fade so stops stay fair & tactile)
          const brakeFadeMult = this.brakeHeat > 1.85 ? Math.max(0.86, 1 - (this.brakeHeat - 1.85) * 0.12) : 1.0;
          const pedalForce = Math.max(0.42, this.brakePedal);
          a =
            -effSpec.braking *
            massBrakeScale *
            pedalForce *
            (0.88 + 0.24 * Math.min(1, sv / 22)) *
            (1 + (normalLoadMult - 1) * 0.46) *
            absMod *
            wetBrakeMult *
            sandBrakeMult *
            tireHeatGrip *
            brakeFadeMult *
            slopeBrakeMod;
        }
      } else if (!isAirborneNow && this.vf > -0.25 && !gas) {
        // Smooth hill-hold before engaging Reverse gear (prevents sudden rollback on climbs)
        this.vf = 0;
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer >= 0.22) {
          a = -8.2 * Math.max(0.68, massBrakeScale);
        }
      } else if (!isAirborneNow) {
        a = -8.2 * Math.max(0.68, massBrakeScale);
      }
    } else if (!driveThrottle) {
      this.reverseHoldTimer = 0;
    }

    // Steering rack target (crisp self-centering & direct proportional feel for both buttons and wheel)
    if (!this.inputs.wheelDragging) {
      this.inputs.wheelAngle *= Math.exp(-dt * 12.5);
      if (Math.abs(this.inputs.wheelAngle) < 0.35) this.inputs.wheelAngle = 0;
    }
    const normWheel = THREE.MathUtils.clamp(this.inputs.wheelAngle / 62, -1, 1);
    const curvedWheel = Math.sign(normWheel) * Math.pow(Math.abs(normWheel), 1.08) * this.wheelSensitivity;
    // Dead-center straight driving on asphalt so roads never pull the car sideways
    const camberSteerPull =
      !isAirborneNow && onSandInit && sv > 5 && Math.abs(sinSlopeRoll) > 0.06
        ? THREE.MathUtils.clamp(-sinSlopeRoll * 0.08, -0.025, 0.025)
        : 0;
    const rawTargetSteer = THREE.MathUtils.clamp((rg ? 1 : 0) - (lf ? 1 : 0) + curvedWheel + camberSteerPull, -1, 1);

    // ── Per-Wheel Contact-Patch Surface Friction, Tire Pressure & Weight Setup ──
    const isThreeWheelCar = effSpec.wheelCount === 3;
    const isLongBusCar = effSpec.id === 'city_bus_eg' || effSpec.id.includes('bus') || effSpec.id.includes('coach');
    const coldPressureBar = isLongBusCar
      ? 3.40
      : isAwd4x4
      ? (onSandInit ? 1.95 : 2.35) // Lower off-road pressure softens sidewall & widens sand contact patch
      : isRwdSport || isHyperAero
      ? 2.25
      : isThreeWheelCar
      ? 1.95
      : 2.40;
    this.tirePressureOptBar = isLongBusCar ? 3.45 : isAwd4x4 ? (onSandInit ? 2.00 : 2.40) : isRwdSport || isHyperAero ? 2.32 : isThreeWheelCar ? 2.00 : 2.45;
    // Simplified ideal-gas pressure build-up from tire temperature
    const targetPressureBar = coldPressureBar * (1 + (this.tireTemp - 0.25) * 0.16);
    this.tirePressureBar = THREE.MathUtils.damp(this.tirePressureBar, targetPressureBar, 2.2, dt);
    const pDev = (this.tirePressureBar - this.tirePressureOptBar) / Math.max(0.5, this.tirePressureOptBar);
    // Pressure shapes contact-patch stiffness, rolling resistance, and asphalt vs sand grip
    const pressureGripAsphalt = THREE.MathUtils.clamp(1.02 - pDev * pDev * 0.36, 0.88, 1.03);
    const pressureGripSand = THREE.MathUtils.clamp(1.0 + Math.max(0, -pDev) * 0.32 - Math.max(0, pDev) * 0.14, 0.90, 1.12);
    const pressureCrrMult = THREE.MathUtils.clamp(1.0 + Math.max(0, -pDev) * 0.28 - Math.max(0, pDev) * 0.12, 0.90, 1.24);
    const pressureStiffMult = THREE.MathUtils.clamp(1.0 + pDev * 0.36, 0.84, 1.16);

    // Base peak friction coefficient per surface type (dry asphalt strongly grippy, wet significantly lower)
    const dryAsphaltMu =
      (isHyperAero ? 1.38 : isRwdSport ? 1.30 : isAwd4x4 ? 1.12 : isLongBusCar || isThreeWheelCar ? 1.06 : 1.21) *
      (0.88 + effSpec.handling * 0.14);
    const sandBaseMu = effSpec.desertGripBonus
      ? 0.56 + (effSpec.desertGripBonus - 0.7) * 0.65
      : isAwd4x4
      ? 0.76
      : 0.56;
    const gravelBaseMu = Math.min(0.92, sandBaseMu + 0.16);
    const wetPenalty = 1 - wetness * (isAwd4x4 ? 0.14 : 0.22) - aquaplaneLoss;
    const wetAsphaltMu = Math.max(0.72, dryAsphaltMu * wetPenalty);

    const pWheelsPhys = this.playerCar.wheels;
    const wheelCountPhys = Math.max(1, pWheelsPhys.length);
    const cosHPhys = Math.cos(this.heading);
    const sinHPhys = Math.sin(this.heading);
    // Only run per-wheel road surface queries near actual curb/shoulder transitions (10.5..20m) to eliminate wasted lane raycasts
    const nearSurfaceEdge = initRoadDist >= 9.8 && initRoadDist <= 21.5;
    let avgSurfaceMu = 0;
    let avgSurfaceCrr = 0;
    let frontWheelCount = 0;
    let rearWheelCount = 0;
    let frontZSum = 0;
    let rearZSum = 0;
    let maxTrackHalf = 0.75;

    for (let wi = 0; wi < wheelCountPhys; wi++) {
      const w = pWheelsPhys[wi];
      if (w.isFront) {
        frontWheelCount++;
        frontZSum += w.zLocal * CAR_SCALE;
      } else {
        rearWheelCount++;
        rearZSum += w.zLocal * CAR_SCALE;
      }
      const axLocal = Math.abs(w.xLocal * CAR_SCALE);
      if (axLocal > maxTrackHalf) maxTrackHalf = axLocal;

      let wd = initRoadDist;
      if (nearSurfaceEdge && this.city) {
        const wxP = px + (w.xLocal * cosHPhys + w.zLocal * sinHPhys) * CAR_SCALE;
        const wzP = pz + (-w.xLocal * sinHPhys + w.zLocal * cosHPhys) * CAR_SCALE;
        const ws = this.city.getRoadSurfaceAt(wxP, wzP, 30, this.visualRideY);
        wd = ws ? ws.distance : 99;
      }

      let wMu = wetAsphaltMu * pressureGripAsphalt;
      let wCrr = (0.014 + wetness * 0.008) * pressureCrrMult;
      let wIsSand = 0;
      if (wd <= 10.5) {
        // Pure asphalt (dry or wet)
        wMu = wetAsphaltMu * pressureGripAsphalt;
        wCrr = (0.014 + wetness * 0.008) * pressureCrrMult;
      } else if (wd <= 14.5) {
        // Asphalt shoulder / curb transition
        const tEdge = (wd - 10.5) / 4.0;
        const shoulderMu = Math.max(gravelBaseMu, wetAsphaltMu * 0.84) * pressureGripAsphalt;
        wMu = wetAsphaltMu * pressureGripAsphalt * (1 - tEdge) + shoulderMu * tEdge;
        wCrr = (0.014 + wetness * 0.008 + tEdge * 0.014) * pressureCrrMult;
      } else if (wd <= 20.0) {
        // Packed dirt / gravel shoulder
        const tDirt = (wd - 14.5) / 5.5;
        wMu = gravelBaseMu * pressureGripSand * (1 - tDirt) + sandBaseMu * pressureGripSand * tDirt;
        wCrr = (isAwd4x4 ? 0.042 + tDirt * 0.024 : 0.058 + tDirt * 0.045) * pressureCrrMult;
        wIsSand = 0.65;
      } else {
        // Deep desert sand / dunes
        wMu = sandBaseMu * pressureGripSand;
        wCrr = (isAwd4x4 ? 0.068 : 0.112) * pressureCrrMult;
        wIsSand = 1.0;
      }
      wMu *= tireHeatGrip;
      this.wheelSurfaceMu[wi] = wMu;
      this.wheelSurfaceCrr[wi] = wCrr;
      this.wheelSurfaceIsSand[wi] = wIsSand;
      avgSurfaceMu += wMu;
      avgSurfaceCrr += wCrr;
    }
    avgSurfaceMu /= wheelCountPhys;
    avgSurfaceCrr /= wheelCountPhys;

    // Normalize geometry back to real-world meters (CAR_SCALE only scales the 3D mesh)
    // so rotational inertia and yaw dynamics aren't made sluggish by the 1.62x visual scale.
    const frontZMean = frontWheelCount > 0 ? frontZSum / frontWheelCount : -1.8;
    const rearZMean = rearWheelCount > 0 ? rearZSum / rearWheelCount : 1.8;
    const wheelBasePhys = Math.max(1.75, (rearZMean - frontZMean) / CAR_SCALE);
    const trackWidthPhys = Math.max(1.2, (maxTrackHalf * 2) / CAR_SCALE);
    const cgHeightPhys = isHyperAero ? 0.44 : isRwdSport ? 0.48 : isAwd4x4 ? 0.72 : isLongBusCar ? 1.05 : isThreeWheelCar ? 0.68 : 0.56;
    const massKg = Math.max(320, effSpec.massKg);
    const refWheelLoadN = (massKg * 9.81) / wheelCountPhys;
    // Snappy yaw moment of inertia tuned for agile street cornering
    const yawInertia = massKg * (isLongBusCar ? 0.16 : isAwd4x4 ? 0.13 : 0.105) * wheelBasePhys * wheelBasePhys;

    // Per-class agile street steering calibration:
    // High turn-in lock at low/mid speeds and generous sweep authority at highway speeds
    const DEG = Math.PI / 180;
    const isCamaroOrSport = isRwdSport || isHyperAero;
    const steerLowRad = (isLongBusCar ? 38 : isThreeWheelCar ? 45 : isAwd4x4 ? 42 : isCamaroOrSport ? 44 : 42) * DEG;
    const steerHighRad = (isLongBusCar ? 11.5 : isThreeWheelCar ? 15.0 : isAwd4x4 ? 13.5 : isCamaroOrSport ? 16.0 : 14.0) * DEG;
    const steerHalfSpeedMs = isLongBusCar ? 32 : isThreeWheelCar ? 36 : isAwd4x4 ? 38 : isCamaroOrSport ? 42 : 39;

    // Unified handling agility multiplier per car class + garage handling upgrade
    const handlingStageBonus = 1 + (this.playerUpgrades.handlingStage ?? 0) * 0.06;
    const classAgility = isLongBusCar ? 0.84 : isThreeWheelCar ? 1.18 : isAwd4x4 ? 1.02 : isCamaroOrSport ? 1.14 : 1.06;
    const handlingAgility = THREE.MathUtils.clamp((0.80 + effSpec.handling * 0.24) * classAgility * handlingStageBonus, 0.78, 1.38);

    const driftFactor = effSpec.driftBias;
    // Fixed internal physics cadence capped at 3 substeps (1/90s) on mobile to cut CPU spikes while keeping crisp handling.
    const clampedPhysDt = Math.min(dt, 0.045);
    const FIXED_SUB_DT = isMob ? 1 / 90 : 1 / 120;
    const subSteps = locked ? 1 : Math.min(isMob ? 3 : 5, Math.max(1, Math.round(clampedPhysDt / FIXED_SUB_DT)));
    const subDt = clampedPhysDt / subSteps;
    let avgAccel = a;

    for (let stepIdx = 0; stepIdx < subSteps; stepIdx++) {
      const sSpeed = Math.abs(this.vf);
      // Progressive real-world steering rack: smooth initial bite, crisp mid-stroke carve, instant counter-steer switching
      const switchingDir = rawTargetSteer * this.steer < -0.01;
      const returningInput = Math.abs(rawTargetSteer) < Math.abs(this.steer) || switchingDir;
      const highSpeedCalm = sSpeed > 38 ? Math.max(0.68, 1 - (sSpeed - 38) * 0.0046) : 1.0;
      const initialSmooth = !returningInput && Math.abs(this.steer) < 0.22 ? 0.86 : 1.0;
      const steerResp = hb
        ? 30.0
        : switchingDir
          ? 56.0
          : returningInput
            ? 46.0
            : 32.0 * highSpeedCalm * initialSmooth;
      const maxSteerRate =
        (hb ? 28.0 : switchingDir ? 52.0 : returningInput ? 44.0 : 30.0 * highSpeedCalm) *
        (isLongBusCar ? 0.82 : 1.0);
      const maxDelta = maxSteerRate * subDt;
      this.steerInputFiltered = rawTargetSteer;
      const nextSteer = this.steer + (rawTargetSteer - this.steer) * (1 - Math.exp(-subDt * steerResp));
      this.steer += THREE.MathUtils.clamp(nextSteer - this.steer, -maxDelta, maxDelta);
      if (Math.abs(rawTargetSteer) < 0.005 && Math.abs(this.steer) < 0.006) {
        this.steerInputFiltered = 0;
        this.steer = 0;
      }

      const sDownforce = 1.0 + aeroDownforceAtSpeed(sSpeed) / 9.81;
      const totalNormalN = massKg * 9.81 * THREE.MathUtils.clamp(this.wheelLoadScale * sDownforce, 0.36, 1.85);

      // Speed-sensitive Ackermann steering angle (no choking cap that locks the wheels at street speeds!)
      const speedBlend = 1 / (1 + Math.pow(sSpeed / steerHalfSpeedMs, 1.25));
      const counterSteerRoom = this.steer * vl < -0.35 ? Math.min(0.14, Math.abs(vl) * 0.018) : 0;
      const maxSteerRad = steerHighRad + (steerLowRad - steerHighRad) * speedBlend + counterSteerRoom;
      const baseSteerRad = this.steer * maxSteerRad;
      const absTanBase = Math.abs(Math.tan(baseSteerRad));
      const ackFactor = (trackWidthPhys * 0.5) / wheelBasePhys;
      const innerSteerRad = absTanBase > 0.002 ? Math.atan(absTanBase / Math.max(0.42, 1 - ackFactor * absTanBase)) : 0;
      const outerSteerRad = absTanBase > 0.002 ? Math.atan(absTanBase / (1 + ackFactor * absTanBase)) : 0;
      const steerSign = Math.sign(baseSteerRad);

      // Dynamic weight transfer across front/rear and left/right wheel contact patches (48/52 planted rear bias)
      const slopeWeightShift = sinSlopePitch * 0.36;
      const frontLoadFrac = THREE.MathUtils.clamp(
        0.48 - (this.prevAccel * cgHeightPhys) / (9.81 * wheelBasePhys * 0.85) - slopeWeightShift,
        0.24,
        0.74
      );
      const rearLoadFrac = 1.0 - frontLoadFrac;
      const latAccelEst = this.vf * this.yawRate;
      const latTransferFrac = THREE.MathUtils.clamp(
        (latAccelEst * cgHeightPhys) / (9.81 * trackWidthPhys * 0.72) + sinSlopeRoll * 0.35,
        -0.36,
        0.36
      );

      // Longitudinal load fraction per axle for combined-slip traction circle
      const longLoadRatio = THREE.MathUtils.clamp(Math.abs(this.prevAccel) / (9.81 * Math.max(0.55, avgSurfaceMu)), 0, 0.90);
      const frontLongShare = brk && this.vf > 0.5 ? 0.78 : isFwdCar ? 0.92 : isAwd4x4 ? 0.46 : 0.08;
      const rearLongShare = brk && this.vf > 0.5 ? 0.45 : isFwdCar ? 0.08 : isAwd4x4 ? 0.54 : 0.92;
      const brakeBiasF = THREE.MathUtils.clamp(0.64 - sinSlopePitch * 0.20, 0.48, 0.80);

      // Accumulate real forces & yaw torque directly from every wheel's contact patch
      let sumFx = 0;
      let sumFy = 0;
      let sumMz = 0;
      let sumCaLat = 0;
      let sumCaYaw = 0;
      let driveTracWeight = 0;

      if (!isAirborneNow) {
        // Real traction-loss drifting ONLY: never artificially slash rear grip just because steer + gas are pressed!
        for (let wi = 0; wi < wheelCountPhys; wi++) {
          const w = pWheelsPhys[wi];
          const xi = w.xLocal;
          const zi = w.zLocal;

          // Compute exact Ackermann angle for this wheel (+ = turned RIGHT, - = turned LEFT)
          let delta = 0;
          if (w.isFront) {
            const isCenter = isThreeWheelCar || Math.abs(w.xLocal) < 0.08;
            if (isCenter || absTanBase <= 0.002) {
              delta = baseSteerRad;
            } else {
              // w.side > 0 is right wheel; turning right (+steer) makes right wheel the INNER wheel
              const isInner = w.side * steerSign > 0;
              delta = steerSign * (isInner ? innerSteerRad : outerSteerRad);
            }
          } else {
            // Subtle rear stability toe-in / passive bushing compliance
            delta = gas && sSpeed > 8 ? -w.side * Math.min(0.010, sSpeed * 0.00018) : 0;
          }
          this.wheelSteerAngles[wi] = delta;

          // Contact-patch velocity in car frame: F = -Z (fwd), R = +X (right), omega = -yawRate around +Y
          const vwFwd = this.vf - this.yawRate * xi;
          const vwLat = vl - this.yawRate * zi;
          this.wheelGroundForward[wi] = vwFwd;

          const cosD = Math.cos(delta);
          const sinD = Math.sin(delta);
          const vtFwd = vwFwd * cosD + vwLat * sinD;
          const vtLat = vwLat * cosD - vwFwd * sinD;

          // Normal load Fz on this specific wheel (weight * load transfer)
          const axleShare = w.isFront ? frontLoadFrac / Math.max(1, frontWheelCount) : rearLoadFrac / Math.max(1, rearWheelCount);
          const isCenterWheel = Math.abs(w.xLocal) < 0.08;
          const sideMult = isCenterWheel ? 1.0 : THREE.MathUtils.clamp(1.0 + w.side * latTransferFrac, 0.28, 1.72);
          const fzWheel = Math.max(refWheelLoadN * 0.12, totalNormalN * axleShare * sideMult);
          this.wheelPatchLoads[wi] = fzWheel / Math.max(1, totalNormalN);

          // Nonlinear tire load sensitivity (heavily loaded tires lose slight peak μ efficiency)
          const loadRatio = THREE.MathUtils.clamp(fzWheel / Math.max(100, refWheelLoadN), 0.25, 2.2);
          const loadSensMu = Math.pow(loadRatio, -0.075);

          // Surface friction & pressure-calibrated Pacejka lateral curve
          // Wider rear tire balance (1.14x) produces authentic, planted neutral-to-slight-understeer stability.
          const wIsSand = this.wheelSurfaceIsSand[wi];
          let muEff = this.wheelSurfaceMu[wi] * loadSensMu * (w.isFront ? 1.0 : 1.14);
          if (!w.isFront && hb && sSpeed > 0.5) {
            muEff *= THREE.MathUtils.clamp(0.44 / driftFactor, 0.28, 0.50);
          }
          const isDrivenW = isAwd4x4 ? true : isFwdCar ? w.isFront : !w.isFront;
          if (isDrivenW) driveTracWeight += this.wheelPatchLoads[wi] * muEff;

          // Combined-slip traction circle softened under throttle so accelerating through corners never causes instant spinouts
          const wheelLongShare = (w.isFront ? frontLongShare : rearLongShare) * longLoadRatio;
          const circleFrac = Math.max(0.66, Math.sqrt(Math.max(0.35, 1.0 - Math.min(0.56, Math.pow(wheelLongShare * 0.62, 2)))));
          const fyMax = muEff * fzWheel * circleFrac;

          // Exact slip angle with low-speed denominator stabilization
          const vDenom = Math.max(2.4, Math.abs(vtFwd));
          const slipAng = Math.atan2(vtLat, vDenom);
          const absSlip = Math.min(1.38, Math.abs(slipAng));
          // High cornering stiffness with progressive plateau (zero sudden cliff drop/ice-skating)
          const pB = (wIsSand > 0.5 ? 7.5 : wetness > 0.15 ? 11.2 : isRwdSport ? 14.0 : 13.0) * pressureStiffMult;
          const pC = wIsSand > 0.5 ? 1.32 : 1.30;
          const pE = wIsSand > 0.5 ? -0.42 : -0.35;
          const bx = pB * absSlip;
          const pacejkaNorm = Math.sin(pC * Math.atan(bx - pE * (bx - Math.atan(bx))));
          const phi = Math.min(1.0, Math.abs(pacejkaNorm));

          // Lateral restoring force opposes vtLat; rotate back from tire (tR, tF) into car (R, F) frame:
          // tR = (cos δ, -sin δ) -> Fc_lat = Ft_lat * cos δ, Fc_fwd = -Ft_lat * sin δ (retarding cornering drag)
          const ftLat = -Math.sign(vtLat) * fyMax * phi;
          const fcLat = ftLat * cosD;
          const fcFwd = -ftLat * sinD * 0.55;

          // Store approximate slip ratio for visual smoke/skids & spin response
          this.wheelSlipRatio[wi] = THREE.MathUtils.clamp(
            Math.abs(slipAng) * 1.15 + (isDrivenW && gas && sSpeed < 16 ? 0.35 : 0) + (!w.isFront && hb ? 0.85 : 0),
            0,
            1.5
          );

          sumFy += fcLat;
          sumFx += fcFwd;
          sumMz += -zi * fcLat;

          // Linear cornering stiffness contribution for unconditionally stable semi-implicit damping
          const cAlpha = (fyMax * pB * pC) / vDenom;
          sumCaLat += cAlpha * cosD * cosD;
          sumCaYaw += cAlpha * zi * zi * cosD * cosD;
        }

        // True Newton-Euler body-frame integration combined with a street-racing yaw controller:
        // gives instant, sharp left/right street turning and rock-solid stability without plowing or spinouts.
        const prevVfStep = this.vf;
        const prevYawStep = this.yawRate;
        const stabLat = Math.min(6.0, (sumCaLat * 0.72 / massKg) * subDt);
        const stabYaw = Math.min(6.0, (sumCaYaw * 0.72 / yawInertia) * subDt);
        const dVl = ((sumFy / massKg - prevVfStep * prevYawStep) * subDt) / (1 + stabLat);
        const dYaw = ((sumMz / yawInertia) * subDt) / (1 + stabYaw);
        vl += dVl;
        this.yawRate += dYaw;

        // Sim-cade street yaw curve: crisp 90° street turn-in paired with living Pacejka tire weight & slip feel
        const dirSign = this.vf >= 0 ? 1 : -1;
        const lowSpeedRamp = THREE.MathUtils.clamp(sSpeed / 3.8, 0, 1);
        const surfaceTurnMult = (onSandInit ? (isAwd4x4 ? 0.96 : 0.78) : wetness > 0.15 ? 0.89 : 1.0) * (0.94 + 0.06 * tireHeatGrip);
        const trailBrakeTurn = brk && !gas && sSpeed > 6 ? 1.24 : 1.0;
        const maxTurnYaw =
          (2.12 * handlingAgility * surfaceTurnMult * trailBrakeTurn) / (1 + sSpeed * 0.024);
        const clampedMaxYaw = THREE.MathUtils.clamp(maxTurnYaw, 0.58 * handlingAgility, 2.38 * handlingAgility);

        if (!hb) {
          // Subtle catchable RWD power-oversteer bias on hard corner-exit throttle
          const rwdPowerOver =
            isRwdSport && gas && !brk && Math.abs(this.steer) > 0.35 && sSpeed > 14
              ? 1 + Math.min(0.14, ((sSpeed - 14) / 40) * (0.09 + wetness * 0.08))
              : 1.0;
          const desiredYaw = this.steer * clampedMaxYaw * rwdPowerOver * lowSpeedRamp * dirSign;
          const releasingOrCounter =
            Math.abs(rawTargetSteer) < 0.04 ||
            rawTargetSteer * this.yawRate * dirSign < -0.02;
          // Surface-coupled yaw follow: crisp on dry tarmac, organically progressive on wet roads & loose desert sand
          const surfaceYawResp = onSandInit ? (isAwd4x4 ? 11.4 : 9.4) : wetness > 0.15 ? 11.8 : 15.4;
          const yawFollowRate = (releasingOrCounter ? 20.5 : surfaceYawResp) / (1 + sSpeed * 0.008);
          this.yawRate += (desiredYaw - this.yawRate) * (1 - Math.exp(-subDt * yawFollowRate));
          this.yawRate = THREE.MathUtils.clamp(this.yawRate, -clampedMaxYaw * 1.16, clampedMaxYaw * 1.16);

          // Living lateral tire slip: car tracks cleanly where the nose points while breathing naturally on load
          const alignDamp = onSandInit ? (isAwd4x4 ? 6.4 : 4.0) : wetness > 0.15 ? 6.8 : 10.2;
          const rwdExitSlip = isRwdSport && gas && !brk && sSpeed > 14 ? 1.45 : 1.0;
          const slipBias =
            Math.abs(this.steer) > 0.38 && sSpeed > 12
              ? -this.steer *
                rwdExitSlip *
                Math.min(
                  onSandInit ? 2.8 : wetness > 0.15 ? 1.65 : 0.92,
                  sSpeed * (onSandInit ? 0.072 : wetness > 0.15 ? 0.040 : 0.022)
                ) *
                dirSign
              : 0;
          vl = slipBias + (vl - slipBias) * Math.exp(-subDt * alignDamp);
          if (Math.abs(rawTargetSteer) < 0.02 && Math.abs(this.steer) < 0.04) {
            vl *= Math.exp(-subDt * 12.5);
            this.yawRate *= Math.exp(-subDt * 14.5);
          }
          // Natural slip ceiling prevents runaway spinouts while preserving authentic tire-edge feel
          if (!onSandInit && sSpeed > 4) {
            const maxGripSlip = Math.max(0.85, sSpeed * (wetness > 0.15 ? 0.165 : 0.115));
            vl = THREE.MathUtils.clamp(vl, -maxGripSlip, maxGripSlip);
          }
        } else {
          // Handbrake drift mode: controllable wide powerslide with extra rotation authority
          const driftYawMax = Math.min(3.25, clampedMaxYaw * 1.52);
          const driftTargetYaw = this.steer * driftYawMax * THREE.MathUtils.clamp(sSpeed / 3.2, 0, 1) * dirSign;
          this.yawRate += (driftTargetYaw - this.yawRate) * (1 - Math.exp(-subDt * 11.5));
          this.yawRate = THREE.MathUtils.clamp(this.yawRate, -driftYawMax, driftYawMax);
          vl *= Math.exp(-subDt * 1.85);
          if (sSpeed > 4) {
            const maxDriftSlip = Math.max(4.8, sSpeed * 0.48);
            vl = THREE.MathUtils.clamp(vl, -maxDriftSlip, maxDriftSlip);
          }
        }

        // Mild forward/lateral induced cornering drag from front tire slip angle
        sumFx /= massKg;
      } else {
        // Airborne: conserve world velocity momentum through body-frame rotation
        const prevVfAir = this.vf;
        const prevVlAir = vl;
        vl -= prevVfAir * this.yawRate * subDt;
        this.vf += prevVlAir * this.yawRate * subDt;
        this.yawRate *= Math.exp(-subDt * 2.4);
        for (let wi = 0; wi < wheelCountPhys; wi++) {
          this.wheelSteerAngles[wi] = pWheelsPhys[wi].isFront ? baseSteerRad : 0;
          this.wheelGroundForward[wi] = this.vf;
          this.wheelSlipRatio[wi] = 0;
        }
      }

      // Scale longitudinal drive traction gently by real wheel-contact μ sum
      const contactDriveScale = isAirborneNow ? 0 : THREE.MathUtils.clamp(driveTracWeight / Math.max(0.25, (isAwd4x4 ? 1.0 : 0.5) * 1.15), 0.55, 1.15);

      // Physical aerodynamic drag (0.5 * rho * CdA * v^2 / m) + rolling resistance (Crr * g * cos(slope))
      // + gear-coupled engine braking + contact-patch cornering tire scrub
      // Light cornering tire scrub so fast street turns stay fluid without stalling the car
      const cornerScrub = isAirborneNow ? 0 : Math.min(2.6, Math.abs(vl) * 0.16 + Math.max(0, -sumFx) * 0.22);
      const gearBrakeMult = 0.85 + (activeGearRatio / topRatio) * 0.32;
      const downhillHoldExtra = sinSlopePitch < -0.04 ? 1.28 : 1.0;
      const engineBrake =
        !driveThrottle && !brk && !isAirborneNow && sSpeed > 1.2
          ? (0.52 + Math.min(1.05, sSpeed / 40)) * gearBrakeMult * downhillHoldExtra
          : 0;
      const aeroDecel = (0.5 * 1.225 * gearbox.cda * this.vf * this.vf) / massKg;
      const rollResist = isAirborneNow
        ? 0.08
        : avgSurfaceCrr * 9.81 * Math.max(0.75, Math.cos(this.dunePitch)) + 0.32 + engineBrake;
      const awdDriveBonus = isAwd4x4 && (onSandInit || wetness > 0.15) && a > 0 ? 1.16 : 1.0;
      const longDriveMult = a > 0 ? awdDriveBonus * (0.72 + 0.28 * contactDriveScale) : 1.0;
      let stepA =
        a * longDriveMult -
        Math.sign(this.vf) * (rollResist + aeroDecel + cornerScrub + (hb && !isAirborneNow ? 6.2 : 0));

      // Prevent unrealistic runaway acceleration past physical top speed (even downhill) unless boosting
      if (!nt && !speedBoost && !paidBoost && this.vf > vm) {
        stepA -= Math.min(18.0, (this.vf - vm) * 4.8);
      }

      // Gravity along longitudinal slopes and steep banked cross-slopes (small road crowns don't cause phantom side-slip!)
      if (!isAirborneNow) {
        stepA -= 9.81 * sinSlopePitch;
        if (Math.abs(sinSlopeRoll) > 0.045 || hb) {
          vl -= 9.81 * (Math.abs(sinSlopeRoll) > 0.045 ? sinSlopeRoll - Math.sign(sinSlopeRoll) * 0.045 : sinSlopeRoll) * subDt;
        }
      }
      avgAccel = stepA;
      this.prevAccel = THREE.MathUtils.damp(this.prevAccel, stepA, 13, subDt);
      // Light energy coupling for natural corner feel without violent speed loss during sharp turns
      const cornerEnergyCouple = isAirborneNow ? 0 : sumFx * 0.28 + Math.min(0, vl * this.yawRate * 0.15);
      this.vf += (stepA + cornerEnergyCouple) * subDt;
      if (this.vf < -13.0) this.vf = -13.0;

      // ── Anti-Continuous-Side-Slip Static Friction Lock ──
      // Eliminates phantom low-speed crabbing and straight-line residual drift!
      if (!isAirborneNow && !hb) {
        if (Math.abs(this.vf) < 2.2) {
          vl *= Math.exp(-subDt * 18.0);
          if (Math.abs(this.steer) < 0.05) this.yawRate *= Math.exp(-subDt * 14.0);
        } else if (Math.abs(this.steer) < 0.03 && Math.abs(vl) < 0.55) {
          vl *= Math.exp(-subDt * 14.0);
          this.yawRate *= Math.exp(-subDt * 10.0);
        }
        // Prevent extreme runaway lateral sliding when speed drops or steering centers
        if (Math.abs(this.steer) < 0.06 && Math.abs(vl) > 0.1) {
          vl *= Math.exp(-subDt * (2.6 + avgSurfaceMu * 2.2));
        }
      }

      if (!driveThrottle && !brk && !isAirborneNow) {
        const steepSlope = Math.abs(sinSlopePitch) > 0.028;
        if (!steepSlope) {
          if (Math.abs(this.vf) < 1.55) {
            this.vf *= Math.exp(-subDt * 8.2);
          }
          if (Math.abs(this.vf) < 0.34) {
            this.vf = 0;
            vl = 0;
            this.yawRate = 0;
            this.angularVel = 0;
          }
        } else if (Math.abs(this.vf) < 0.25) {
          vl *= Math.exp(-subDt * 8.0);
        }
      }
      if (locked) {
        this.vf = 0;
        vl = 0;
        this.angularVel = 0;
        this.yawRate = 0;
      }

      // Integrate heading & world position in the car's rotated frame per substep
      this.angularVel *= Math.exp(-subDt * 7.6);
      this.damagePull *= Math.exp(-subDt * 1.8);
      const damageTurn = this.damagePull * damageFrac * 0.018 * Math.min(1, Math.abs(this.vf) / 25);
      this.heading -= (this.yawRate + this.angularVel + damageTurn) * subDt;
      const sFx = -Math.sin(this.heading);
      const sFz = -Math.cos(this.heading);
      const sRx = Math.cos(this.heading);
      const sRz = -Math.sin(this.heading);
      this.vx = sFx * this.vf + sRx * vl;
      this.vz = sFz * this.vf + sRz * vl;
      px += this.vx * subDt;
      pz += this.vz * subDt;
    }
    a = avgAccel;

    const nitroDrain = 19 * (1 - nitroStage * 0.14);
    const nitroRegen = 9.0 * (1 + nitroStage * 0.25);
    this.nitro = nt ? Math.max(0, this.nitro - dt * nitroDrain) : Math.min(100, this.nitro + dt * nitroRegen);

    // Oriented car hull dimensions (matched accurately to scaled chassis!)
    const carHalfW = this.playerSpec.width * 0.62 * CAR_SCALE;
    const carHalfLen = Math.max(1.4, getCarTargetLength(this.playerSpec) * 0.48 * CAR_SCALE);

    // Building and barrier collisions: collect solids across the full swept corridor.
    // The former 3x3 lookup around the final position missed barriers/buildings
    // whenever the vehicle moved across several spatial cells in one physics tick.
    const collisionMargin = carHalfLen + carHalfW + 2;
    const minCellX = Math.floor((Math.min(previousPx, px) - collisionMargin) / 80);
    const maxCellX = Math.floor((Math.max(previousPx, px) + collisionMargin) / 80);
    const minCellZ = Math.floor((Math.min(previousPz, pz) - collisionMargin) / 80);
    const maxCellZ = Math.floor((Math.max(previousPz, pz) + collisionMargin) / 80);
    this.seenBuildings.clear();
    let bestImpact = 0;
    let bestImpactX = px;
    let bestImpactZ = pz;
    let bestImpactNx = 0;
    let bestImpactNz = 1;
    let bestScrapeSlide = 0;
    let bestScrapeX = px;
    let bestScrapeZ = pz;
    const carBottomY = this.visualRideY + this.airHeight;

    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const cellBuildings = this.city.solids[`${cellX},${cellZ}`];
        if (!cellBuildings) continue;
        for (let bi = 0; bi < cellBuildings.length; bi++) {
          const b = cellBuildings[bi];
          if (this.seenBuildings.has(b)) continue;
          this.seenBuildings.add(b);
          if (
            Math.max(previousPx, px) < b.x - b.hw - carHalfLen - 1 ||
            Math.min(previousPx, px) > b.x + b.hw + carHalfLen + 1 ||
            Math.max(previousPz, pz) < b.z - b.hd - carHalfLen - 1 ||
            Math.min(previousPz, pz) > b.z + b.hd + carHalfLen + 1
          ) {
            continue;
          }
          if (
            b.minY !== undefined &&
            b.maxY !== undefined &&
            (b.maxY - 0.15 < carBottomY || b.minY > carBottomY + 2.45)
          ) {
            continue;
          }
          // Low rails do not reach cars up on a flyover
          if (b.h <= 1 && this.visualRideY > 1.4) continue;

          let hit = this.resolveOBB(
            px,
            pz,
            carHalfW,
            carHalfLen,
            this.heading,
            b.x,
            b.z,
            b.obb?.hw ?? b.hw,
            b.obb?.hl ?? b.hd,
            b.obb?.heading ?? 0
          );
          if (!hit) {
            const segDx = px - previousPx;
            const segDz = pz - previousPz;
            const segLenSq = segDx * segDx + segDz * segDz;
            if (segLenSq > 0.04) {
              const bHw = b.obb?.hw ?? b.hw;
              const bHl = b.obb?.hl ?? b.hd;
              const bRad = Math.hypot(bHw, bHl) + carHalfLen + 0.5;
              const tProj = THREE.MathUtils.clamp(((b.x - previousPx) * segDx + (b.z - previousPz) * segDz) / segLenSq, 0, 1);
              const dcx = previousPx + segDx * tProj - b.x;
              const dcz = previousPz + segDz * tProj - b.z;
              if (dcx * dcx + dcz * dcz <= bRad * bRad) {
                const travel = Math.sqrt(segLenSq);
                const sweepSteps = Math.min(24, Math.ceil(travel / 0.45));
                const headingDelta = wrapAngle(this.heading - previousHeading);
                for (let step = 1; step < sweepSteps; step++) {
                  const t = step / sweepSteps;
                  const sweepX = THREE.MathUtils.lerp(previousPx, px, t);
                  const sweepZ = THREE.MathUtils.lerp(previousPz, pz, t);
                  const sweepHeading = previousHeading + headingDelta * t;
                  hit = this.resolveOBB(
                    sweepX,
                    sweepZ,
                    carHalfW,
                    carHalfLen,
                    sweepHeading,
                    b.x,
                    b.z,
                    bHw,
                    bHl,
                    b.obb?.heading ?? 0
                  );
                  if (hit) {
                    px = sweepX;
                    pz = sweepZ;
                    this.heading = sweepHeading;
                    break;
                  }
                }
              }
            }
          }
          if (hit) {
            px += hit.nx * hit.pen;
            pz += hit.nz * hit.pen;

            const contact = this.hullContact(this.heading, carHalfW, carHalfLen, hit.nx, hit.nz);
            const imp = this.applyStaticImpact(hit.nx, hit.nz, contact.rx, contact.rz);
            if (imp) {
              const contactX = px + contact.rx;
              const contactZ = pz + contact.rz;
              if (imp.impact > bestImpact) {
                bestImpact = imp.impact;
                bestImpactX = contactX;
                bestImpactZ = contactZ;
                bestImpactNx = hit.nx;
                bestImpactNz = hit.nz;
              }
              const absSlide = Math.abs(imp.slide);
              if (absSlide > bestScrapeSlide) {
                bestScrapeSlide = absSlide;
                bestScrapeX = contactX;
                bestScrapeZ = contactZ;
              }
            }
          }
        }
      }
    }

    // Solid map walls (buildings, bridge piers, tunnel arches, concrete parapets & barriers):
    // 5-point hull coverage (center spine + front bumper corners) prevents diagonal corner clipping.
    if (this.city.wallHit) {
      const wallY = carBottomY;
      const hx = -Math.sin(this.heading);
      const hz = -Math.cos(this.heading);
      const headingDeltaWall = wrapAngle(this.heading - previousHeading);
      const travelWall = Math.hypot(px - previousPx, pz - previousPz);
      const wallSteps = travelWall > 0.35 ? Math.min(24, Math.ceil(travelWall / 0.40)) : 1;
      const spineFactors = FaresRacingEngine.WALL_SPINE_FACTORS;
      const cornerSides = FaresRacingEngine.WALL_CORNER_SIDES;
      let curX = previousPx;
      let curZ = previousPz;
      for (let ws = 1; ws <= wallSteps; ws++) {
        const wt = ws / wallSteps;
        const stepX = THREE.MathUtils.lerp(previousPx, px, wt);
        const stepZ = THREE.MathUtils.lerp(previousPz, pz, wt);
        const stepH = previousHeading + headingDeltaWall * wt;
        const shx = ws === wallSteps ? hx : -Math.sin(stepH);
        const shz = ws === wallSteps ? hz : -Math.cos(stepH);
        const srx = -shz;
        const srz = shx;
        let pushedX = stepX;
        let pushedZ = stepZ;
        let hitAny = false;
        for (let pass = 0; pass < 3; pass++) {
          let passHit = false;
          for (let si = 0; si < 3; si++) {
            const off = carHalfLen * spineFactors[si];
            const w = this.city.wallHit(
              pushedX + shx * off,
              pushedZ + shz * off,
              carHalfW * 0.96,
              wallY,
              curX + shx * off,
              curZ + shz * off
            );
            if (!w) continue;
            hitAny = true;
            passHit = true;
            pushedX += w.nx * w.pen;
            pushedZ += w.nz * w.pen;
            const imp = this.applyStaticImpact(
              w.nx,
              w.nz,
              shx * off - w.nx * carHalfW * 0.96,
              shz * off - w.nz * carHalfW * 0.96
            );
            if (imp) {
              const contactX = pushedX - w.nx * carHalfW;
              const contactZ = pushedZ - w.nz * carHalfW;
              if (imp.impact > bestImpact) {
                bestImpact = imp.impact;
                bestImpactX = contactX;
                bestImpactZ = contactZ;
                bestImpactNx = w.nx;
                bestImpactNz = w.nz;
              }
              const absSlide = Math.abs(imp.slide);
              if (absSlide > bestScrapeSlide) {
                bestScrapeSlide = absSlide;
                bestScrapeX = contactX;
                bestScrapeZ = contactZ;
              }
            }
          }
          // Front bumper corner probes prevent sharp diagonal nose entry into building corners or tunnel walls
          for (let ci = 0; ci < 2; ci++) {
            const side = cornerSides[ci];
            const cOffF = carHalfLen * 0.78;
            const cOffR = side * carHalfW * 0.56;
            const cRad = carHalfW * 0.44;
            const probeX = pushedX + shx * cOffF + srx * cOffR;
            const probeZ = pushedZ + shz * cOffF + srz * cOffR;
            const w = this.city.wallHit(
              probeX,
              probeZ,
              cRad,
              wallY,
              curX + shx * cOffF + srx * cOffR,
              curZ + shz * cOffF + srz * cOffR
            );
            if (!w) continue;
            hitAny = true;
            passHit = true;
            pushedX += w.nx * w.pen;
            pushedZ += w.nz * w.pen;
            const imp = this.applyStaticImpact(
              w.nx,
              w.nz,
              shx * cOffF + srx * cOffR - w.nx * cRad,
              shz * cOffF + srz * cOffR - w.nz * cRad
            );
            if (imp && imp.impact > bestImpact) {
              bestImpact = imp.impact;
              bestImpactX = probeX - w.nx * cRad;
              bestImpactZ = probeZ - w.nz * cRad;
              bestImpactNx = w.nx;
              bestImpactNz = w.nz;
            }
          }
          if (!passHit) break;
        }
        curX = pushedX;
        curZ = pushedZ;
        if (hitAny) {
          px = pushedX;
          pz = pushedZ;
          break;
        }
      }
    }

    if (bestImpact > 0) {
      this.dentPlayerCar(bestImpactX, bestImpactZ, bestImpactNx, bestImpactNz, bestImpact);
      if (bestImpact > 4.2) {
        this.heaveVel -= Math.min(1.6, bestImpact * 0.06);
        this.crash(Math.min(1.5, bestImpact / 34 + 0.28), bestImpactX, bestImpactZ);
      } else if (bestScrapeSlide > 7 && now - this.lastScrapeTime > 0.09) {
        this.lastScrapeTime = now;
        this.emitImpactSparks(bestScrapeX, carBottomY + 0.75, bestScrapeZ, 4);
        this.audio.playScrape(Math.min(1.1, bestScrapeSlide / 26));
      }
    }

    // Ambient traffic / parked cars: solid bodies for the player


    // Friends' cars in online rooms are solid too. Each device pushes only its own car, so both cars bounce.
    if (this.multiplayerActive && this.remoteRacers.size > 0) {
      this.remoteRacers.forEach((entry) => {
        const rp = entry.car.group.position;
        if (Math.abs(px - rp.x) > 7 || Math.abs(pz - rp.z) > 7) return;
        const hit = this.resolveOBB(px, pz, carHalfW, carHalfLen, this.heading, rp.x, rp.z, carHalfW, carHalfLen, entry.car.group.rotation.y);
        if (!hit) return;
        px += hit.nx * hit.pen;
        pz += hit.nz * hit.pen;
        const relVn = (this.vx - entry.velX) * hit.nx + (this.vz - entry.velZ) * hit.nz;
        if (relVn < 0) {
          this.vx -= hit.nx * relVn * 1.3;
          this.vz -= hit.nz * relVn * 1.3;
          if (Math.abs(relVn) > 3.5) {
            this.crash(Math.min(1.3, Math.abs(relVn) / 34 + 0.25), (px + rp.x) * 0.5, (pz + rp.z) * 0.5);
          }
        }
      });
    }

    // Challengeable traffic cars are solid: both bodies get shoved, the player takes the crash.
    if (this.traffic && this.traffic.cars.length > 0) {
      for (const tc of this.traffic.cars) {
        if (!tc.placed || !tc.car.group.visible) continue;
        if (Math.abs(px - tc.x) > 9 || Math.abs(pz - tc.z) > 9) continue;
        const hit = this.resolveOBB(px, pz, carHalfW, carHalfLen, this.heading, tc.x, tc.z, tc.halfW, tc.halfLen, tc.car.group.rotation.y);
        if (!hit) continue;
        px += hit.nx * hit.pen;
        pz += hit.nz * hit.pen;
        const relVn = (this.vx - tc.velX) * hit.nx + (this.vz - tc.velZ) * hit.nz;
        if (relVn < 0) {
          // Mass-aware impulse transfer: heavy trucks/buses stand firm while lighter cars get shoved & rock visibly
          const mPlayer = Math.max(300, effSpec.massKg);
          const mTraffic = Math.max(300, tc.spec.massKg);
          const invSum = 1 / (mPlayer + mTraffic);
          const playerShare = mTraffic * invSum;
          const trafficShare = mPlayer * invSum;
          const impulse = -relVn * 1.48;
          this.vx += hit.nx * impulse * playerShare;
          this.vz += hit.nz * impulse * playerShare;
          this.pitchVel -= Math.min(0.95, Math.abs(relVn) * 0.045) * (hit.nx * fx + hit.nz * fz);
          this.rollVel += Math.min(0.85, Math.abs(relVn) * 0.042) * (hit.nx * Math.cos(this.heading) - hit.nz * Math.sin(this.heading));
          // The traffic car gets physically shoved and rocks realistically on its springs.
          tc.zVel -= hit.nz * impulse * trafficShare * 0.85;
          tc.speed = Math.max(0, tc.speed + hit.nx * impulse * trafficShare * tc.dir * 0.55);
          tc.bodyRollVel += THREE.MathUtils.clamp(-hit.nz * relVn * trafficShare * 0.24 * tc.dir, -2.1, 2.1);
          tc.bodyPitchVel += THREE.MathUtils.clamp(hit.nx * relVn * trafficShare * 0.16 * tc.dir, -1.6, 1.6);
          tc.bodyHeaveVel += Math.min(1.1, Math.abs(relVn) * trafficShare * 0.085);
          tc.stunTimer = 1.2;
          if (Math.abs(relVn) > 3.5) {
            this.crash(Math.min(1.3, Math.abs(relVn) / 34 + 0.25), (px + tc.x) * 0.5, (pz + tc.z) * 0.5);
          }
        }
      }
    }

    // Lamp collisions (ground level only; skip while cruising overhead on كوبري الدائري)
    if (this.visualRideY < 3.2) {
      let lampRes = this.city.checkLampHit(px, pz, sv, this.vx, this.vz, (s) => this.crash(s, px, pz));
      if (!lampRes.hit && sv > 3) {
        const bumperX = px + fx * (carHalfLen * 0.55);
        const bumperZ = pz + fz * (carHalfLen * 0.55);
        lampRes = this.city.checkLampHit(bumperX, bumperZ, sv, this.vx, this.vz, (s) => this.crash(s, bumperX, bumperZ));
      }
      if (lampRes.hit) {
        this.vx = lampRes.vx;
        this.vz = lampRes.vz;
        this.heaveVel -= 0.7;
        this.say('💡 كسرت عمود إنارة!', 1500);
      }
    }

    // Open arena perimeter bounds
    const { minX: worldMinX, maxX: worldMaxX, minZ: worldMinZ, maxZ: worldMaxZ } = this.city.bounds;
    let hitBounds = false;
    if (px < worldMinX) {
      px = worldMinX;
      if (this.vx < 0) this.vx *= -0.25;
      hitBounds = true;
    } else if (px > worldMaxX) {
      px = worldMaxX;
      if (this.vx > 0) this.vx *= -0.25;
      hitBounds = true;
    }
    if (pz < worldMinZ) {
      pz = worldMinZ;
      if (this.vz < 0) this.vz *= -0.25;
      hitBounds = true;
    } else if (pz > worldMaxZ) {
      pz = worldMaxZ;
      if (this.vz > 0) this.vz *= -0.25;
      hitBounds = true;
    }
    if (hitBounds) {
      this.vf = this.vx * fx + this.vz * fz;
      this.angularVel *= 0.5;
      this.say(`حدود ${this.city.nameAr}`, 900);
    }
    // Hong Kong: invisible, soft play-area limit (replaces the old red chevron boards).
    if (this.city.playAreaEdge) {
      const PLAY_MARGIN = 150;
      const SOFT_ZONE = 30;
      const edge = this.city.playAreaEdge(px, pz);
      if (edge.d > PLAY_MARGIN - SOFT_ZONE) {
        const outward = this.vx * edge.nx + this.vz * edge.nz;
        if (outward > 0) {
          const k = THREE.MathUtils.clamp((edge.d - (PLAY_MARGIN - SOFT_ZONE)) / SOFT_ZONE, 0, 1);
          const cut = outward * Math.min(1, k * k * 4 * dt + (edge.d > PLAY_MARGIN ? 1 : 0));
          this.vx -= edge.nx * cut;
          this.vz -= edge.nz * cut;
        }
        if (edge.d > PLAY_MARGIN) {
          px -= edge.nx * (edge.d - PLAY_MARGIN);
          pz -= edge.nz * (edge.d - PLAY_MARGIN);
          this.say(`حدود ${this.city.nameAr}`, 900);
        }
      }
    }
    const currSurface = this.city?.getRoadSurfaceAt(px, pz, 60, this.visualRideY) ?? null;
    const currRoadDist = currSurface ? currSurface.distance : Infinity;
    const onPavedRoad = currRoadDist < 14;
    const onSand = !onPavedRoad;
    const inDunes = false;
    this.safePx = px;
    this.safePz = pz;

    this.rayBudget = 18;
    let sampledRideY = this.visualRideY;
    if (currSurface && currSurface.distance <= 24) {
      sampledRideY = currSurface.y;
    } else if (this.city && this.rayBudget > 0) {
      this.rayBudget--;
      const drawn = this.city.getRenderedRoadY(px, pz, this.visualRideY);
      // Accept any downward snap cleanly so the car never freezes suspended in midair; cap upward snap to ignore overhead bridges.
      if (drawn !== null && drawn - this.visualRideY <= 3.2 && this.visualRideY - drawn <= 90) {
        sampledRideY = drawn;
      }
    }
    // ~15–30 Hz: compare sampled road height with drawn road mesh ONLY on flat sections.
    // Strictly downward-only (max 0.0) so calibration can NEVER lift the car up off the asphalt!
    this.roadCalibFrame = (this.roadCalibFrame + 1) % 2;
    const flatForCalib = Math.abs(this.dunePitch) < 0.04 && Math.abs(this.duneRoll) < 0.04 && !this.wasAirborne;
    if (this.roadCalibFrame === 0 && this.city && flatForCalib) {
      const drawnY = this.city.getRenderedRoadY(px, pz, sampledRideY);
      if (drawnY !== null && Math.abs(drawnY - sampledRideY) < 0.65) {
        const clampedCalib = THREE.MathUtils.clamp(drawnY - sampledRideY, -0.35, 0.0);
        this.roadCalib = THREE.MathUtils.damp(this.roadCalib, clampedCalib, 14, dt * 2);
      }
    } else if (!flatForCalib) {
      // Decay calibration toward zero on ramps/inclines so tyres sit flush on the actual mesh
      this.roadCalib = THREE.MathUtils.damp(this.roadCalib, 0, 12, dt);
    }
    const rideBaseY = sampledRideY + this.roadCalib;
    this.prevRideBaseY = rideBaseY;
    // Allow faster downward tracking so tires NEVER hang above descents, ramps, or drops!
    const maxRideUp = THREE.MathUtils.clamp(sv * dt * 0.85 + 0.12, 0.18, 1.85);
    const maxRideDown = THREE.MathUtils.clamp(sv * dt * 1.45 + 0.35, 0.45, 4.5);
    const prevGroundY = this.visualRideY;
    const prevAbsY = prevGroundY + this.airHeight;
    const stableRideTarget = THREE.MathUtils.clamp(
      rideBaseY,
      this.visualRideY - maxRideDown,
      this.visualRideY + maxRideUp
    );
    // Smooth micro-seam road tracking: filters tiny GLB triangle seams while snapping fast on genuine drops & ramps.
    const goingDown = stableRideTarget < this.visualRideY;
    const rideDeltaAbs = Math.abs(stableRideTarget - this.visualRideY);
    const rideDampRate = rideDeltaAbs < 0.08 ? 22 : goingDown ? 50 : 38;
    this.visualRideY = THREE.MathUtils.damp(this.visualRideY, stableRideTarget, rideDampRate, dt);

    // True Earth gravity (9.81 m/s²) + progressive ground-effect & wing downforce so jumps arc naturally and land heavy.
    const massScale = Math.max(0.55, effSpec.massKg / 1500);
    const airbrakeAeroBonus = brk && sv > 20 && !this.wasAirborne && this.playerCar.activeWing ? 1.35 : 1.0;
    const slopeNormalCos = Math.max(0.72, Math.cos(this.dunePitch) * Math.cos(this.duneRoll));
    const groundProximityAero = this.wasAirborne ? Math.exp(-this.airHeight * 0.65) : 1.0;
    const aeroDownforceAccel = aeroDownforceAtSpeed(sv) * airbrakeAeroBonus * slopeNormalCos * groundProximityAero;
    const wingAirDownforce = this.wasAirborne ? Math.min(5.4, aeroDownforceAtSpeed(sv) * 0.60 * Math.max(0, Math.cos(this.dunePitch))) : 0;
    const vertDragCoeff = 0.021 / massScale;
    const airDragVert = this.wasAirborne ? vertDragCoeff * this.airVelY * Math.abs(this.airVelY) : 0;
    const GRAV = this.thrown ? 9.81 : 9.81 + wingAirDownforce + aeroDownforceAccel * (this.wasAirborne ? 0.58 : 1.0);
    const gDt = Math.max(dt, 1e-3);
    const rawGroundVy = THREE.MathUtils.clamp((this.visualRideY - prevGroundY) / gDt, -22, 22);
    const prevGroundVy = this.groundVySmooth;
    this.groundVySmooth = THREE.MathUtils.damp(this.groundVySmooth, rawGroundVy, 18, dt);
    const groundAccelY = THREE.MathUtils.clamp((this.groundVySmooth - prevGroundVy) / gDt, -19, 19);
    // Crests genuinely unload suspension toward weightlessness (~0.16g); dips compress heavy (~1.98g)
    const targetWheelLoad = this.wasAirborne
      ? 0.04
      : THREE.MathUtils.clamp(
          slopeNormalCos + (groundAccelY / 9.81) * 1.02 + (aeroDownforceAccel / 9.81) * 0.38,
          0.16,
          1.98
        );
    this.wheelLoadScale = THREE.MathUtils.damp(this.wheelLoadScale, targetWheelLoad, 16, dt);
    // Physical chassis heave & camera G-compression when dipping into the bottom of a hill/ramp
    if (!this.wasAirborne && groundAccelY > 3.6 && sv > 12) {
      const dipG = Math.min(1.0, (groundAccelY - 3.6) / 9.5);
      this.heaveVel -= dipG * 0.52 * dt * 16;
      this.camHeaveVel -= dipG * 0.38 * dt * 16;
    }
    const massNormG = THREE.MathUtils.clamp((effSpec.massKg - 850) / 2800, 0, 1);
    const isLongBus = (effSpec.wheelCount ?? 4) >= 6;
    const targetAeroSquat = this.wasAirborne
      ? -0.036
      : THREE.MathUtils.clamp(
          (aeroDownforceAccel / 9.81) *
            (isHyperAero
              ? 0.055
              : isSportAero
                ? 0.044
                : effSpec.isBedouin4x4 || effSpec.wheelCount === 3 || isLongBus
                  ? 0.010
                  : 0.026),
          0,
          isHyperAero ? 0.026 : isSportAero ? 0.020 : effSpec.isBedouin4x4 || effSpec.wheelCount === 3 || isLongBus ? 0.004 : 0.012
        );
    this.aeroSquat = THREE.MathUtils.damp(this.aeroSquat, targetAeroSquat, 9.2, dt);

    // Sample slope directly at the car's actual front/rear axles & left/right wheel track
    // BEFORE deciding launch angular momentum so liftoff inherits the true ramp angle & rate.
    const gradeFx = -Math.sin(this.heading);
    const gradeFz = -Math.cos(this.heading);
    const gradeRx = Math.cos(this.heading);
    const gradeRz = -Math.sin(this.heading);
    const frontAxleDist = Math.max(1.25, Math.abs(effSpec.wheelBaseFront * LONG_STRETCH) * CAR_SCALE);
    const rearAxleDist = Math.max(1.25, Math.abs(effSpec.wheelBaseRear * LONG_STRETCH) * CAR_SCALE);
    const trackHalfW = Math.max(0.85, effSpec.width * 0.5 * CAR_SCALE);
    const axleSpan = frontAxleDist + rearAxleDist;
    const trackSpan = trackHalfW * 2;
    const routeGrade = currRoadDist < 36;
    const gradeBlend = THREE.MathUtils.clamp((36 - currRoadDist) / 12, 0, 1);
    const frontRoadY = routeGrade
      ? this.roadElevationAt(px + gradeFx * frontAxleDist, pz + gradeFz * frontAxleDist, this.visualRideY)
      : rideBaseY;
    const rearRoadY = routeGrade
      ? this.roadElevationAt(px - gradeFx * rearAxleDist, pz - gradeFz * rearAxleDist, this.visualRideY)
      : rideBaseY;
    const rightRoadY = routeGrade
      ? this.roadElevationAt(px + gradeRx * trackHalfW, pz + gradeRz * trackHalfW, this.visualRideY)
      : rideBaseY;
    const leftRoadY = routeGrade
      ? this.roadElevationAt(px - gradeRx * trackHalfW, pz - gradeRz * trackHalfW, this.visualRideY)
      : rideBaseY;
    const groundPitch = THREE.MathUtils.clamp(Math.atan2(frontRoadY - rearRoadY, axleSpan), -0.42, 0.42) * gradeBlend;
    const groundRoll = THREE.MathUtils.clamp(Math.atan2(rightRoadY - leftRoadY, trackSpan), -0.26, 0.26) * gradeBlend;
    const groundPitchRate = THREE.MathUtils.clamp((groundPitch - this.prevGroundPitch) / gDt, -2.4, 2.4);
    const groundRollRate = THREE.MathUtils.clamp((groundRoll - this.prevGroundRoll) / gDt, -2.0, 2.0);
    this.prevGroundPitch = groundPitch;
    this.prevGroundRoll = groundRoll;
    this.landGroundPitch = groundPitch;
    this.landGroundRoll = groundRoll;

    const groundY = this.visualRideY;
    const ballisticY = prevAbsY + this.airVelY * dt - 0.5 * (GRAV + airDragVert) * dt * dt;
    // Natural crest & ramp liftoff: tires stay glued on flat tarmac, while fast crests/ramps launch cleanly off the lip.
    const crestThreshold = 0.18 + Math.min(0.16, sv * 0.0028);
    const roadDroppingAway =
      groundPitchRate < -0.42 || rawGroundVy < this.groundVySmooth - 3.2 || (this.groundVySmooth > 5.0 && groundPitch < -0.04);
    if (!this.wasAirborne) {
      if (this.thrown || (sv > 18.0 && roadDroppingAway && ballisticY > groundY + crestThreshold)) {
        this.wasAirborne = true;
        this.airPeakHeight = Math.max(0, ballisticY - groundY);
        // Preserve true ramp-tangent upward momentum on takeoff instead of clamping it flat.
        const tangentLaunchVy = Math.sin(Math.max(0, groundPitch)) * sv * 0.92;
        this.airVelY = THREE.MathUtils.clamp(Math.max(this.groundVySmooth, tangentLaunchVy), -10, 26) - GRAV * dt;
        this.airHeight = Math.max(0.02, ballisticY - groundY);
        this.airPitchVel = THREE.MathUtils.clamp(groundPitchRate * 0.42 + Math.max(0, groundPitch) * 0.32, -1.15, 0.58);
        this.airRollVel = THREE.MathUtils.clamp(groundRollRate * 0.40 - this.roll * 0.65, -0.95, 0.95);
        this.camHeaveVel += Math.min(1.18, Math.max(0.16, this.airVelY * 0.14));
      } else {
        this.airHeight = 0;
        this.airPeakHeight = 0;
        this.airPitchVel = 0;
        this.airRollVel = 0;
        // Track steep ramp climbs tightly while preventing flat road seams from tossing the car.
        const rampTangentVy = Math.sin(Math.max(-0.35, Math.min(0.45, groundPitch))) * sv * 0.85;
        this.airVelY = THREE.MathUtils.clamp(Math.max(this.groundVySmooth, rampTangentVy), -14, 22);
      }
    } else {
      // Subtle aerodynamic pitch-angle drag slows forward momentum if flying heavily nose-up/down.
      const airPitchSin = Math.sin(this.dunePitch);
      const flightProfileDrag = Math.exp(-(0.02 + 0.14 * airPitchSin * airPitchSin) * dt);
      this.vx *= flightProfileDrag;
      this.vz *= flightProfileDrag;
      this.vf *= flightProfileDrag;

      const impactV = -(this.airVelY - (GRAV + airDragVert) * dt) + this.groundVySmooth;
      if (ballisticY <= groundY + 0.02) {
        this.wasAirborne = false;
        this.airHeight = 0;
        this.airVelY = this.groundVySmooth;
        const dropPeak = this.airPeakHeight;
        this.airPeakHeight = 0;
        if (this.thrown && this.thrown.settle === 0) {
          const th = this.thrown;
          const impactForce = Math.min(1.0, 0.42 + impactV / 34);
          this.crash(impactForce, px, pz);
          this.emitImpactSparks(px, this.visualRideY + 0.35, pz, Math.min(26, Math.round(12 + impactV * 0.8)));
          const puff = Math.min(1.0, 0.45 + impactV / 18);
          this.emitTireSmoke(px + 0.9, this.visualRideY + 0.1, pz, this.vx, this.vz, 1, 0, puff, false);
          this.emitTireSmoke(px - 0.9, this.visualRideY + 0.1, pz, this.vx, this.vz, -1, 0, puff, false);
          this.camHeaveVel -= Math.min(3.8, impactV * 0.22);

          // Restitution decreases realistically across consecutive bounces.
          const restitutions = [0.38, 0.26, 0.17];
          const tiltP = Math.sin(th.pitch);
          const tiltR = Math.sin(th.roll);
          if (th.bounces < 3 && impactV > 6.5) {
            const rest = restitutions[th.bounces] ?? 0.16;
            th.bounces++;
            this.wasAirborne = true;
            this.airVelY = Math.max(2.6, impactV * rest * (1 + Math.abs(tiltP) * 0.18));
            this.airHeight = 0.08;
            // Corner/roof contact scrubs horizontal speed & injects realistic bounce torque.
            const scrub = 0.68 - Math.min(0.14, Math.abs(tiltP) * 0.1 + Math.abs(tiltR) * 0.1);
            this.vx *= scrub;
            this.vz *= scrub;
            th.sy = th.sy * 0.62 + tiltR * impactV * 0.08;
            th.sp = th.sp * 0.48 - tiltP * impactV * 0.24;
            th.sr = th.sr * 0.52 - tiltR * impactV * 0.26;
          } else {
            th.settle = 0.001;
            this.vx *= 0.78;
            this.vz *= 0.78;
            this.say('💥 الوحش رماك!', 1900);
          }
        }
        if (impactV > 1.0) {
          // Real per-axle touchdown: nose-first hits slam the front springs & slap the rear down;
          // rear-first hits squat the tail & snap the nose down; slope-matched landings absorb smoothly!
          const misP = THREE.MathUtils.clamp(this.dunePitch - this.landGroundPitch, -0.58, 0.58);
          const misR = THREE.MathUtils.clamp(this.duneRoll - this.landGroundRoll, -0.45, 0.45);
          const noseFirst = Math.max(0, -misP);
          const rearFirst = Math.max(0, misP);
          const flatMatch = 1 - Math.min(1, Math.abs(misP) / 0.25 + Math.abs(misR) / 0.25);

          const heaveImpulse = Math.min(3.95, impactV * (0.172 + massNormG * 0.068) * (1.10 - flatMatch * 0.18));
          this.heaveVel -= heaveImpulse;
          this.camHeaveVel -= Math.min(3.25, impactV * 0.235);
          // Pitch slam-down torque rotates the airborne axle down toward the asphalt realistically.
          this.pitchVel += THREE.MathUtils.clamp(
            -misP * 10.6 + (rearFirst - noseFirst) * impactV * 0.050 - impactV * (0.020 + massNormG * 0.010),
            -2.3,
            2.3
          );
          this.rollVel += THREE.MathUtils.clamp(-misR * 8.6, -1.45, 1.45);
          // Asymmetric left/right landing gently jolts yaw through the steering rack.
          if (Math.abs(misR) > 0.035 && !this.thrown) {
            this.angularVel += THREE.MathUtils.clamp(-misR * Math.min(1, impactV / 9.0) * 0.48, -0.28, 0.28);
          }
          if (impactV > 1.8 && !this.thrown) {
            this.audio.playSuspensionThump(Math.min(1.0, 0.26 + impactV * 0.098));
          }
          // Per-axle compression kicks (visible in front/rear wheels & suspension travel).
          const baseKick = Math.min(1.22, impactV / 10.4);
          this.frontLandKick = Math.max(this.frontLandKick, baseKick * (1 + noseFirst * 2.3 - rearFirst * 0.45));
          this.rearLandKick = Math.max(this.rearLandKick, baseKick * (1 + rearFirst * 2.3 - noseFirst * 0.45));
          // Elastic tire-sidewall & spring rebound bounce after big drops (less bounce when slope-matched!).
          const bounceTrigger = 6.6 + flatMatch * 2.6;
          if (!this.thrown && impactV > bounceTrigger && this.landKick < 0.40) {
            this.wasAirborne = true;
            this.airVelY = Math.min(3.35, impactV * (0.165 + (1 - flatMatch) * 0.065));
            this.airHeight = 0.04;
            this.airPitchVel = THREE.MathUtils.clamp(-misP * 1.75, -0.80, 0.80);
            this.airRollVel = THREE.MathUtils.clamp(-misR * 1.45, -0.60, 0.60);
          } else {
            this.airPitchVel = 0;
            this.airRollVel = 0;
          }
          // Bad nose-first or crooked landings scrub noticeably more speed than clean WRC slope-matched touchdowns.
          const scrub = 1 - Math.min(0.18, impactV * 0.0044 + Math.abs(misP) * 0.16 + Math.abs(misR) * 0.09);
          this.vx *= scrub;
          this.vz *= scrub;
          this.vf *= scrub;
          if (impactV > 3.0) {
            const rxL = Math.cos(this.heading);
            const rzL = -Math.sin(this.heading);
            const puff = Math.min(1.0, impactV / 12.5);
            const gy = this.visualRideY;
            this.emitTireSmoke(px + rxL * 0.95, gy, pz + rzL * 0.95, this.vx, this.vz, rxL, rzL, puff, false);
            this.emitTireSmoke(px - rxL * 0.95, gy, pz - rzL * 0.95, this.vx, this.vz, -rxL, -rzL, puff, false);
          }
          if (impactV > 6.4 || (noseFirst > 0.13 && impactV > 4.2)) {
            // Suspension bottoms out: nose skidplate or underbody scrapes sparks off the road!
            const sparkOffset = noseFirst > 0.13 ? 1.45 : rearFirst > 0.13 ? -1.45 : 0;
            this.emitImpactSparks(
              px + gradeFx * sparkOffset,
              this.visualRideY + 0.12,
              pz + gradeFz * sparkOffset,
              Math.min(18, Math.round(impactV * 1.2 + dropPeak * 1.4))
            );
          }
          this.landKick = Math.min(1.0, baseKick);
          if (impactV > 11.5) this.crash(Math.min(1.3, impactV / 34 + 0.25), px, pz);
        } else {
          this.airPitchVel = 0;
          this.airRollVel = 0;
        }
      } else {
        this.airVelY -= (GRAV + airDragVert) * dt;
        let nextAirH = this.thrown ? ballisticY - groundY : Math.min(34.0, ballisticY - groundY);
        if (this.city?.getCeilingY) {
          const ceilY = this.city.getCeilingY(px, pz, groundY);
          const carRoofH = Math.max(1.35, this.getActiveCarBounds().roofH);
          if (ceilY !== null && groundY + nextAirH + carRoofH > ceilY) {
            nextAirH = Math.max(0, ceilY - carRoofH - groundY);
            if (this.airVelY > 0) this.airVelY = -this.airVelY * 0.25;
            this.heaveVel -= 0.45;
            this.airPitchVel *= 0.45;
          }
        }
        this.airHeight = nextAirH;
        if (nextAirH > this.airPeakHeight) this.airPeakHeight = nextAirH;
      }
    }

    if (this.wasAirborne && this.airHeight > 0.14) {
      // Realistic rigid-body flight: body weathercocks gently along the parabolic airflow vector
      // while front weight bias dips the nose on descent and driver gas/brake trims pitch for clean landings.
      const flightArcPitch = THREE.MathUtils.clamp(Math.atan2(this.airVelY, Math.max(8, sv)) * 0.68, -0.44, 0.30);
      const aeroAlignTorque = (flightArcPitch - this.dunePitch) * (1.1 + Math.min(1.6, sv / 38));
      const comPitchTorque = isHyperAero ? -0.18 : effSpec.isBedouin4x4 ? -0.46 : isFwdCar ? -0.42 : -0.28;
      const gyroStrength = isAwd4x4 ? 0.36 : isHyperAero ? 0.28 : 0.32;
      const gyroControl = (gas && !brk ? gyroStrength : 0) - (brk && !gas ? gyroStrength * 1.45 : 0);
      const extremeRestore = -this.dunePitch * Math.abs(this.dunePitch) * 1.05;
      const aeroPitchDamp = 1.35 + Math.min(0.95, sv / 65);
      this.airPitchVel += (aeroAlignTorque + comPitchTorque + gyroControl + extremeRestore - this.airPitchVel * aeroPitchDamp) * dt;
      this.airPitchVel = THREE.MathUtils.clamp(this.airPitchVel, -1.65, 1.15);
      this.dunePitch = THREE.MathUtils.clamp(this.dunePitch + this.airPitchVel * dt, -0.62, 0.44);

      // Gentle mid-air roll leveling + subtle high-altitude crosswind & wheel-gyro steer trim
      const airSteerTrim = -this.steer * Math.min(0.18, sv / 180) * 0.65;
      const highAirGust =
        this.airHeight > 2.2
          ? Math.sin(now * 2.6 + px * 0.04) * 0.08 * Math.min(1, (this.airHeight - 2.2) / 6.0) * (1 + Math.max(this.rainIntensity, this.sandIntensity))
          : 0;
      const rollLeveling = -this.duneRoll * 0.92;
      const airRollDamp = 1.45 + Math.min(0.65, sv / 75);
      this.airRollVel += (rollLeveling + airSteerTrim + highAirGust - this.airRollVel * airRollDamp) * dt;
      this.airRollVel = THREE.MathUtils.clamp(this.airRollVel, -1.25, 1.25);
      this.duneRoll = THREE.MathUtils.clamp(this.duneRoll + this.airRollVel * dt, -0.44, 0.44);
    } else {
      // Track ramp entry crisply upward so front tires hug inclines immediately instead of floating or poking
      const climbingIntoRamp = groundPitch > this.dunePitch;
      const attitudeRate = climbingIntoRamp ? 20.0 : Math.abs(groundPitch) > 0.08 ? 17.0 : 13.5;
      this.dunePitch = THREE.MathUtils.damp(this.dunePitch, groundPitch, attitudeRate, dt);
      this.duneRoll = THREE.MathUtils.damp(this.duneRoll, groundRoll, attitudeRate, dt);
    }
    // Smoothly track road slope for chase camera elevation & look angle on climbs/descents
    this.camSlopePitch = THREE.MathUtils.damp(
      this.camSlopePitch,
      this.airHeight > 0.25 ? this.dunePitch * 0.45 : this.dunePitch,
      3.8,
      dt
    );

    const roadTravelPhase = px * gradeFx + pz * gradeFz;
    const tarStripPulse =
      this.airHeight <= 0.08 && onPavedRoad && sv > 7
        ? Math.pow(Math.max(0, Math.sin(roadTravelPhase * 0.19)), 28) * 0.0038 * Math.min(1, sv / 28)
        : 0;
    const loadCalm = THREE.MathUtils.clamp(0.55 + this.wheelLoadScale * 0.45, 0.5, 1.2);
    // Keep paved asphalt calm and composed; reserve stronger surface grain for off-road sand/dunes.
    const roadTexture =
      this.airHeight <= 0.08 && sv > 4.0
        ? ((Math.sin(roadTravelPhase * 1.15) * 0.58 + Math.sin(roadTravelPhase * 2.35 + px * 0.25) * 0.42) *
            Math.min(1, sv / 26) *
            (onSand ? (inDunes ? 0.017 : 0.013) : 0.0018) +
            tarStripPulse) *
          loadCalm
        : 0;

    // Weight-calibrated & upgrade-responsive suspension parameters
    const isThreeWheel = effSpec.wheelCount === 3;
    const isSportOrTrack =
      !effSpec.isBedouin4x4 &&
      !isThreeWheel &&
      (effSpec.engineType === 'v12' ||
        effSpec.engineType === 'v10' ||
        effSpec.engineType === 'v8_fp' ||
        effSpec.engineType === 'flat6' ||
        effSpec.maxSpeedKmh >= 245);
    const massNorm = THREE.MathUtils.clamp((effSpec.massKg - 850) / 2800, 0, 1);
    const handlingBonus = (this.playerUpgrades.handlingStage ?? 0) * 0.08;
    const stiffScale = THREE.MathUtils.clamp(
      (isSportOrTrack ? 1.24 : isThreeWheel ? 0.78 : 1.0 - massNorm * 0.22) + handlingBonus,
      0.72,
      1.42
    );
    const rollScale = THREE.MathUtils.clamp(
      (isThreeWheel ? 1.42 : isSportOrTrack ? 0.72 : 0.96 + massNorm * 0.46) - handlingBonus * 0.5,
      0.55,
      1.58
    );
    const pitchScale = THREE.MathUtils.clamp(
      (isSportOrTrack ? 0.78 : 0.98 + massNorm * 0.40) - handlingBonus * 0.45,
      0.62,
      1.48
    );

    // Subtle idle engine vibration & standstill rev torque rock on chassis
    const isEv = effSpec.engineType === 'ev_metro';
    const isRoughEngine = effSpec.engineType === 'tuktuk_2s' || effSpec.engineType === 'diesel_turbo';
    const idleVibAmp = isEv ? 0.0 : isRoughEngine ? 0.0026 : 0.0009;
    const idleVibY =
      sv < 7 && this.airHeight <= 0.05
        ? Math.sin(now * (isRoughEngine ? 34 : 46)) * idleVibAmp * (1 - sv / 7)
        : 0;
    const revRockRoll =
      !isEv && sv < 2.5 && gas ? Math.sin(now * 20) * 0.006 + 0.013 : 0;

    // 2nd-order asymmetrically damped harmonic springs driven by TRUE longitudinal & lateral G-forces.
    // Right-hand rule (+X right, -Z forward): +pitch = nose UP (accel squat), -pitch = nose DOWN (brake dive).
    // +roll = left side down / right side up; turning left (+latG) leans body right (-roll).
    const aeroStiffMult = 1 + Math.max(0, this.aeroSquat) * 3.8;
    const longG = a / 9.81;
    const latG = (this.vf * this.yawRate) / 9.81;
    const brakeDiveBias = brk && !gas && this.vf > 1.5 && this.airHeight <= 0.08 ? -this.brakePedal * 0.017 * Math.min(1, sv / 8) : 0;
    const liftOffDive = !gas && !brk && this.vf > 9 && this.airHeight <= 0.08 ? -Math.min(0.0105, sv * 0.00020) : 0;
    const shiftNod = this.shiftCutTimer > 0 && this.airHeight <= 0.08 ? -0.017 : 0;
    const downshiftNod = this.downshiftBlip > 0.04 && this.airHeight <= 0.08 ? -this.downshiftBlip * 0.014 : 0;
    const launchSquat = gas && !brk && longG > 0.25 && sv < 28 && this.airHeight <= 0.08 ? Math.min(0.016, longG * 0.014 * (1 - sv / 28)) : 0;
    const nitroSquat = nt && this.airHeight <= 0.08 ? 0.040 : 0;
    const highSpdBreath = sv > 42 && this.airHeight <= 0.08 ? Math.sin(now * 3.1) * 0.0032 * Math.min(1, (sv - 42) / 36) : 0;
    const slopePitchLean = Math.sin(this.dunePitch) * 0.038;
    const slopeRollLean = -Math.sin(this.duneRoll) * 0.082;
    const steerVel = dt > 1e-4 ? THREE.MathUtils.clamp((this.steer - this.prevSteerForRoll) / dt, -8, 8) : 0;
    this.prevSteerForRoll = this.steer;
    const cornerNoseBite = -Math.min(0.010, Math.abs(latG) * 0.0055 * Math.min(1, sv / 14));
    const maxPitchBody = isLongBus ? 0.036 : isSportOrTrack ? 0.064 : effSpec.isBedouin4x4 ? 0.092 : 0.074;
    const maxRollBody = isLongBus ? 0.052 : isSportOrTrack ? 0.082 : effSpec.isBedouin4x4 ? 0.120 : 0.096;
    const targetPitch =
      this.airHeight > 0.14
        ? 0 // Rigid-body dunePitch handles true airborne attitude; let body springs relax cleanly!
        : THREE.MathUtils.clamp(
            (longG * 0.068 + launchSquat + cornerNoseBite + brakeDiveBias * 1.7 + liftOffDive + shiftNod + downshiftNod + this.shiftKick * 0.042 + nitroSquat * 0.74 + slopePitchLean * 0.45) * pitchScale,
            -maxPitchBody,
            maxPitchBody
          );
    const clampedLatG = THREE.MathUtils.clamp(latG, -2.4, 2.4);
    // Transient roll impulse during rapid left/right lane-change flicks makes weaving feel weighty & lifelike
    const steerFlickRoll = steerVel * Math.min(1, sv / 18) * 0.0065;
    const latForce = clampedLatG * 0.062 + vl * 0.0068 + this.steer * Math.min(1, sv / 18) * 0.032 + steerFlickRoll;
    // Gentle open-highway storm crosswind & drafting wake buffet on body roll (never yanks steering off-center)
    const stormWindFactor = Math.max(this.rainIntensity, this.sandIntensity);
    const crosswindRoll =
      sv > 34 && stormWindFactor > 0.25 && this.airHeight <= 0.08
        ? (Math.sin(now * 1.9) * 0.65 + Math.sin(now * 4.3 + 1.1) * 0.35) *
          0.0085 *
          Math.min(1, (sv - 34) / 38) *
          stormWindFactor
        : 0;
    const draftBuffetRoll =
      this.slipstreamBoost > 0.15 && this.airHeight <= 0.08
        ? Math.sin(now * 8.7) * 0.0042 * this.slipstreamBoost
        : 0;
    const targetRoll =
      this.airHeight > 0.14
        ? 0
        : THREE.MathUtils.clamp(
            (-latForce + slopeRollLean * 0.52) * rollScale + revRockRoll * 0.45 + highSpdBreath + crosswindRoll + draftBuffetRoll,
            -maxRollBody,
            maxRollBody
          );

    // Asymmetric damper valving: crisp compression, firmer rebound to give authentic weighty car body motion.
    const kPitch = 64 * stiffScale * aeroStiffMult;
    const pitchMovingTowardTarget = (targetPitch - this.pitch) * this.pitchVel > 0;
    const cPitch = 2 * (pitchMovingTowardTarget ? 0.72 : 0.90) * Math.sqrt(kPitch);
    this.pitchVel += ((targetPitch - this.pitch) * kPitch - this.pitchVel * cPitch) * dt;
    this.pitchVel = THREE.MathUtils.clamp(this.pitchVel, -3.2, 3.2);
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchVel * dt, -maxPitchBody * 1.15, maxPitchBody * 1.15);

    const kRoll = 68 * stiffScale * aeroStiffMult;
    const rollMovingTowardTarget = (targetRoll - this.roll) * this.rollVel > 0;
    const cRoll = 2 * (rollMovingTowardTarget ? 0.74 : 0.92) * Math.sqrt(kRoll);
    this.rollVel += ((targetRoll - this.roll) * kRoll - this.rollVel * cRoll) * dt;
    this.rollVel = THREE.MathUtils.clamp(this.rollVel, -3.4, 3.4);
    this.roll = THREE.MathUtils.clamp(this.roll + this.rollVel * dt, -maxRollBody * 1.15, maxRollBody * 1.15);

    // Delayed rear-axle kick after passing over a speed bump (rear lifts -> tail up, nose dips slightly: -pitchVel)
    if (this.rearBumpTimer > 0) {
      this.rearBumpTimer -= dt;
      if (this.rearBumpTimer <= 0 && this.rearBumpJolt > 0) {
        this.heaveVel += this.rearBumpJolt * 0.95;
        this.pitchVel -= this.rearBumpJolt * 0.28;
        this.camBumpVel += this.rearBumpJolt * 0.34;
        this.camBumpPitchVel -= this.rearBumpJolt * 0.045;
        this.audio.playSuspensionThump(Math.min(0.95, 0.28 + sv / 42));
        this.rearBumpJolt = 0;
      }
    }

    this.landKick *= Math.exp(-dt * 4.6);
    this.frontLandKick *= Math.exp(-dt * 5.2);
    this.rearLandKick *= Math.exp(-dt * 5.2);
    const kHeave = (128 - massNorm * 22) * stiffScale * aeroStiffMult;
    const isReboundingHeave = this.heave * this.heaveVel < 0;
    const heaveZeta = (isReboundingHeave ? 0.94 : 0.80) + (1 - massNorm) * 0.05;
    const cHeave = 2 * heaveZeta * Math.sqrt(kHeave);
    const minHeave = effSpec.isBedouin4x4 ? -0.052 : -0.028;
    const maxHeave = 0.088;
    // Progressive hydraulic bump-stop near bottom/top of stroke absorbs hard hits without harsh snapping
    const bumpStopForce =
      this.heave < minHeave * 0.72
        ? (minHeave * 0.72 - this.heave) * kHeave * 1.8
        : this.heave > maxHeave * 0.78
        ? (maxHeave * 0.78 - this.heave) * kHeave * 1.4
        : 0;
    this.heaveVel += (-this.heave * kHeave + bumpStopForce - this.heaveVel * cHeave) * dt;
    this.heaveVel = THREE.MathUtils.clamp(this.heaveVel, -3.2, 3.2);
    this.heave = THREE.MathUtils.clamp(this.heave + this.heaveVel * dt, minHeave, maxHeave);
    // Tight, grounded vertical camera tracking keeps the car anchored firmly to the road while preserving impact weight.
    const kCamHeave = 98;
    const cCamHeave = 2 * 0.92 * Math.sqrt(kCamHeave);
    this.camHeaveVel += (-this.camHeaveLag * kCamHeave - this.camHeaveVel * cCamHeave) * dt;
    this.camHeaveLag = THREE.MathUtils.clamp(this.camHeaveLag + this.camHeaveVel * dt, -0.12, 0.12);
    // Dedicated critically damped speed-bump micro-impulse (completely silent on flat asphalt)
    const kCamBump = 115;
    const cCamBump = 2 * 0.88 * Math.sqrt(kCamBump);
    this.camBumpVel += (-this.camBumpOffset * kCamBump - this.camBumpVel * cCamBump) * dt;
    this.camBumpOffset = THREE.MathUtils.clamp(this.camBumpOffset + this.camBumpVel * dt, -0.045, 0.055);
    this.camBumpPitchVel += (-this.camBumpPitch * 120 - this.camBumpPitchVel * (2 * 0.88 * Math.sqrt(120))) * dt;
    this.camBumpPitch = THREE.MathUtils.clamp(this.camBumpPitch + this.camBumpPitchVel * dt, -0.008, 0.008);

    // Reuse rideBaseY + 0.005 instead of wasting an extra center road raycast
    const centerSurface = this.airHeight > 0.08 ? 0 : rideBaseY + 0.005;
    const pBodyLift = (this.playerCar.group.userData._bodyGroundLift as number | undefined) ?? 0;

    // Measure the real lowest point of the rendered tyres (exact vertices) against
    // the road under each wheel on flat segments, and trim the car so the gap is zero.
    // Skip entirely on steep tilts where trim updates are suppressed to avoid wasted GLB vertex scans.
    this.groundTrimTimer -= dt;
    if (this.groundTrimTimer <= 0 && this.airHeight <= 0.08 && this.playerCar.wheels.length > 0) {
      this.groundTrimTimer = this.isMobileViewport() ? 0.85 : 0.45;
      // Measure strictly when completely flat and upright so chassis pitch/roll never inflates wheel AABB and floats the car!
      const steepTilt =
        Math.abs(this.dunePitch) > 0.025 ||
        Math.abs(this.duneRoll) > 0.025 ||
        Math.abs(this.pitch) > 0.025 ||
        Math.abs(this.roll) > 0.025 ||
        Math.abs(this.groundVySmooth) > 0.35;
      if (!steepTilt) {
        let gapSum = 0;
        let gapN = 0;
        for (let wi = 0; wi < this.playerCar.wheels.length; wi++) {
          const w = this.playerCar.wheels[wi];
          const childCount = w.spinGroup.children.length;
          let cached = this.wheelRadiusCache.get(w.spinGroup);
          w.spinGroup.getWorldPosition(this.trimVec);
          if (!cached || cached.childCount !== childCount) {
            const savedRx = w.spinGroup.rotation.x;
            const savedRy = w.steerPivot.rotation.y;
            const savedRz = w.suspPivot.rotation.z;
            w.spinGroup.rotation.x = 0;
            w.steerPivot.rotation.y = 0;
            w.suspPivot.rotation.z = 0;
            w.steerPivot.updateMatrixWorld(true);
            w.spinGroup.getWorldPosition(this.trimVec);
            this.trimBox.makeEmpty();
            w.spinGroup.traverse((child) => {
              const m = child as THREE.Mesh;
              if (!m.isMesh || !m.visible || m === w.blurDisc || m === w.contactPatch || !m.geometry) return;
              this.trimBox.expandByObject(m, true);
            });
            w.spinGroup.rotation.x = savedRx;
            w.steerPivot.rotation.y = savedRy;
            w.suspPivot.rotation.z = savedRz;
            w.steerPivot.updateMatrixWorld(true);
            w.spinGroup.getWorldPosition(this.trimVec);
            if (this.trimBox.isEmpty()) continue;
            const measured = Math.max(0.05, this.trimVec.y - this.trimBox.min.y);
            const fallbackR = (w.actualRadius || this.playerSpec.wheelRadius || 0.34) * CAR_SCALE;
            const radius = Math.min(measured, fallbackR * 1.12);
            cached = { childCount, radius };
            this.wheelRadiusCache.set(w.spinGroup, cached);
          }
          const curWheelOff = this.suspOffsets[wi] ?? 0;
          if (Math.abs(curWheelOff) > 0.025) continue;
          const wheelMinY = this.trimVec.y - cached.radius;
          const ground = this.roadElevationAt(this.trimVec.x, this.trimVec.z, this.visualRideY) + this.roadCalib;
          gapSum += wheelMinY - ground;
          gapN++;
        }
        if (gapN > 0) {
          const gap = gapSum / gapN;
          if (Math.abs(gap) < 0.28) {
            // Strictly downward-only with a subtle -0.014m loaded-tire contact press so wheels NEVER float above the tarmac.
            const targetTrim = THREE.MathUtils.clamp(this.groundTrim - gap - 0.014, -0.14, 0.0);
            this.groundTrim = THREE.MathUtils.damp(this.groundTrim, targetTrim, 16, dt);
          }
        }
      } else {
        this.groundTrim = THREE.MathUtils.damp(this.groundTrim, Math.min(-0.012, this.groundTrim), 14, dt);
      }
    }
    this.playerCar.group.position.set(px, this.visualRideY + this.airHeight + Math.min(0, this.groundTrim), pz);
    this.playerCar.group.rotation.order = 'YXZ';
    this.playerCar.group.rotation.set(this.dunePitch, this.heading, this.duneRoll);
    if (this.contactShadowMesh && this.contactShadowMesh.visible && this.contactShadowMat) {
      const { len: csLen, width: csW } = this.getActiveCarBounds();
      const lift = Math.max(0, this.airHeight);
      // Shift contact AO shadow subtly opposite the sun direction so grounded cars and jumps read with true depth.
      const sunOffsetAmt = THREE.MathUtils.clamp(0.18 + lift * 0.42, 0, 2.2) * (1 - this.rainIntensity * 0.55);
      this.contactShadowMesh.position.set(
        px - this._sunDir.x * sunOffsetAmt,
        this.visualRideY + 0.009,
        pz - this._sunDir.z * sunOffsetAmt
      );
      this.contactShadowMesh.rotation.y = this.heading;
      const liftScale = 1 + Math.min(0.75, lift * 0.17);
      const loadDarken = Math.max(0, this.wheelLoadScale - 1) * 0.08;
      const squatDarken = Math.max(0, this.aeroSquat) * 1.4 + loadDarken;
      const overcastSoften = 1 - this.rainIntensity * 0.22;
      const baseShadowOpacity = Math.min(0.96, (this.renderer.shadowMap.enabled ? 0.72 : 0.94) + squatDarken) * overcastSoften;
      this.contactShadowMesh.scale.set(csW * 1.24 * liftScale, 1, csLen * 1.18 * liftScale);
      this.contactShadowMat.opacity = Math.max(0, baseShadowOpacity * Math.exp(-lift * 0.36));
      if (this.brakeGlowMesh && this.brakeGlowMat) {
        const wetBoost = 1 + this.roadWetness * 1.18;
        const nightOrRain = Math.max(this.dayCycleNightBlend, this.rainIntensity * 0.72, this.dayCycleGoldenBlend * 0.35);
        const residualHeatGlow = this.brakeHeat > 0.7 ? Math.min(0.22, (this.brakeHeat - 0.7) * 0.12) * nightOrRain : 0;
        const brakeTarget = Math.min(
          0.92,
          ((brk && this.vf > 0.2 ? 0.56 : 0) + (hb ? 0.46 : 0) + nightOrRain * 0.16 + residualHeatGlow) *
            wetBoost *
            Math.exp(-lift * 0.65)
        );
        this.brakeGlowMat.opacity = THREE.MathUtils.damp(this.brakeGlowMat.opacity, brakeTarget, 14, dt);
        const showGlow = this.brakeGlowMat.opacity > 0.015;
        this.brakeGlowMesh.visible = showGlow;
        if (showGlow) {
          const backOff = csLen * 0.62 + 1.0;
          this.brakeGlowMesh.position.set(
            px - Math.sin(this.heading) * -backOff,
            this.visualRideY + 0.014,
            pz - Math.cos(this.heading) * -backOff
          );
          this.brakeGlowMesh.rotation.y = this.heading;
          this.brakeGlowMesh.scale.set(csW * 1.85, 1, 4.2 + this.roadWetness * 2.4);
        }
      }
    }
    if (this.monsterCarry) {
      const c = this.monsterCarry;
      this.vx = 0;
      this.vz = 0;
      this.vf = 0;
      this.heading = c.yaw;
      this.playerCar.group.rotation.order = 'YXZ';
      this.playerCar.group.position.set(c.x, c.y, c.z);
      this.playerCar.group.rotation.set(c.pitch, c.yaw, c.roll);
    } else if (this.thrown) {
      const t = this.thrown;
      this.playerCar.group.rotation.order = 'YXZ';
      if (t.settle === 0) {
        // Real midair angular momentum with subtle aerodynamic damping until asphalt impact.
        const airSpinDrag = Math.exp(-0.22 * dt);
        t.sy *= airSpinDrag;
        t.sp *= airSpinDrag;
        t.sr *= airSpinDrag;
        t.yaw += t.sy * dt;
        t.pitch += t.sp * dt;
        t.roll += t.sr * dt;
        // Raise visual center slightly while inverted/sideways so the roof doesn't clip beneath asphalt on contact.
        const invClearance = (Math.abs(Math.sin(t.pitch)) * 0.75 + Math.abs(Math.sin(t.roll)) * 0.52) * Math.max(0, 1 - this.airHeight / 2.6);
        this.playerCar.group.position.y = this.visualRideY + this.airHeight + invClearance;
        this.playerCar.group.rotation.set(t.pitch, t.yaw, t.roll);
        this.heading = t.yaw;
      } else {
        // Gritty asphalt skid, spark trail, springy settle back onto the wheels, then restore control.
        t.settle += dt;
        const speedNow = Math.hypot(this.vx, this.vz);
        if (speedNow > 6 && t.settle < 0.75 && Math.random() < 0.45) {
          this.emitImpactSparks(px, this.visualRideY + 0.14, pz, 2);
        }
        const wrap = (a: number) => {
          while (a > Math.PI) a -= Math.PI * 2;
          while (a < -Math.PI) a += Math.PI * 2;
          return a;
        };
        t.pitch = THREE.MathUtils.damp(wrap(t.pitch), 0, 7.5, dt);
        t.roll = THREE.MathUtils.damp(wrap(t.roll), 0, 7.0, dt) + Math.sin(t.settle * 15) * 0.045 * Math.max(0, 1 - t.settle * 0.85);
        t.yaw += t.sy * dt * 0.35;
        t.sy *= Math.exp(-4.2 * dt);
        this.playerCar.group.rotation.set(t.pitch, t.yaw, t.roll);
        this.heading = t.yaw;
        const slideDrag = Math.exp(-1.75 * dt);
        this.vx *= slideDrag;
        this.vz *= slideDrag;
        this.vf = Math.hypot(this.vx, this.vz) * Math.sign(this.vf || 1);
        if (t.settle > 1.15) {
          this.playerCar.group.rotation.set(0, t.yaw, 0);
          this.thrown = null;
        }
      }
    }

    this.playerCar.bodyTiltGroup.rotation.x = this.pitch;
    this.playerCar.bodyTiltGroup.rotation.z = this.roll;
    const rideLift = this.smoothLift(this.playerCar, pBodyLift, dt, this.airHeight);
    // Seat the chassis cleanly at its authored ride height; high-speed aero applies subtle non-clipping squat.
    this.playerCar.bodyTiltGroup.position.y = this.heave + roadTexture + rideLift + idleVibY - this.aeroSquat;
    this.seatGroundEffects(this.playerCar, centerSurface, this.airHeight);

    // Lifelike 4-wheel kinematics: drivetrain-aware longitudinal slip/spin, front-biased ABS cadence,
    // handbrake rear lockup, Ackermann steering, dynamic load camber, slope-relative 2nd-order
    // spring-damper suspension with anti-roll bar coupling & contact-patch load response.
    const baseWrM = this.playerSpec.wheelRadius;
    const slipSpeedEarly = Math.abs(vl);
    const isLaunchSlip = gas && !locked && sv < 18 && this.vf >= -0.2 && this.airHeight <= 0.1;
    const launchSlipIntensity = isLaunchSlip
      ? THREE.MathUtils.clamp((1 - sv / 18) * (nt ? 1.4 : 0.95) * (isAwd4x4 ? 0.35 : 1.0), 0, 1.35)
      : 0;
    const isHardBrakingNow = brk && !gas && sv > 6 && this.airHeight <= 0.12;
    const absPulse = 0.84 + 0.16 * Math.sin(now * 56);
    const frontBrakeLoad = THREE.MathUtils.clamp(0.64 - sinSlopePitch * 0.25, 0.45, 0.82);
    const heatGain =
      (isHardBrakingNow ? 0.095 : 0) +
      (slipSpeedEarly > 2.2 && sv > 6 ? 0.13 : 0) +
      (launchSlipIntensity > 0.35 ? 0.09 : 0) +
      (sv > 22 ? Math.min(0.035, (sv - 22) * 0.0009) : 0);
    const heatCool = 0.028 + wetness * 0.055 + Math.min(0.03, sv / 800);
    this.tireTemp = THREE.MathUtils.clamp(this.tireTemp + (heatGain - heatCool) * dt, 0.18, 1.0);

    const invCarScale = 1 / CAR_SCALE;
    const cosH = Math.cos(this.heading);
    const sinH = Math.sin(this.heading);
    const bridgeJointHit =
      this.airHeight <= 0.08 && this.visualRideY > 1.8 && sv > 10
        ? Math.pow(Math.max(0, Math.sin((px * fx + pz * fz) * 0.22)), 22) * 0.020 * Math.min(1, sv / 30)
        : 0;

    const pWheels = this.playerCar.wheels;
    const kSusp = 158 * stiffScale * aeroStiffMult;
    const baseZetaSusp = 0.80 + (1 - massNorm) * 0.06;
    const cSuspComp = 2 * baseZetaSusp * Math.sqrt(kSusp);
    const cSuspReb = 2 * Math.min(0.98, baseZetaSusp + 0.14) * Math.sqrt(kSusp);
    const arbStiff = (isSportOrTrack ? 30 : 16) * stiffScale;
    let bumpExcessSum = 0;
    let bumpRollSum = 0;
    let bumpPitchSum = 0;
    let maxDrivenWheelSpeed = Math.abs(this.vf);

    for (let idx = 0; idx < pWheels.length; idx++) {
      const w = pWheels[idx];
      // Fix: never multiply CAR_SCALE twice when w.actualRadius is missing
      const effWr = (w.actualRadius || baseWrM) * CAR_SCALE;

      // Per-wheel target angular speed driven by ACTUAL local contact-patch forward speed (outer spins faster in turns!)
      const patchFwd = this.wheelGroundForward[idx] ?? this.vf;
      const wheelMuLocal = Math.max(0.45, this.wheelSurfaceMu[idx] ?? 1.15);
      const lowMuSlipBoost = THREE.MathUtils.clamp(1.25 / wheelMuLocal, 0.9, 1.9);
      let targetWheelSpeed = patchFwd;
      const isDrivenWheel = isAwd4x4 ? true : isFwdCar ? w.isFront : !w.isFront;
      if (this.airHeight > 0.14) {
        targetWheelSpeed = gas
          ? isDrivenWheel
            ? this.vf + (nt ? 22 : 14)
            : (this.wheelSpinVel[idx] ?? 0) * Math.exp(-dt * 2.5)
          : brk
          ? 0
          : (this.wheelSpinVel[idx] ?? 0) * Math.exp(-dt * 1.4);
      } else if (!w.isFront && hb && sv > 0.6) {
        targetWheelSpeed = 0; // Handbrake locks rear wheels sharply
      } else if (isHardBrakingNow) {
        const bias = w.isFront ? frontBrakeLoad : 1 - frontBrakeLoad;
        const lockFactor = THREE.MathUtils.clamp(1 - bias * (0.24 + (1.2 - Math.min(1.2, wheelMuLocal)) * 0.25) * (1.12 - absPulse), 0.18, 0.96);
        targetWheelSpeed = patchFwd * lockFactor;
      } else if (isDrivenWheel && launchSlipIntensity > 0.08) {
        targetWheelSpeed = patchFwd * (1 + launchSlipIntensity * 0.52 * lowMuSlipBoost) + launchSlipIntensity * (isAwd4x4 ? 2.2 : 5.4) * lowMuSlipBoost;
      } else if (isDrivenWheel && gas && nt && sv < 48) {
        targetWheelSpeed = patchFwd * (1 + 0.08 * lowMuSlipBoost) + 1.8 * lowMuSlipBoost;
      }

      const spinLagRate = hb && !w.isFront ? 36 : isHardBrakingNow ? 22 : 16;
      const nextSpinVel = THREE.MathUtils.damp(this.wheelSpinVel[idx] ?? targetWheelSpeed, targetWheelSpeed, spinLagRate, dt);
      this.wheelSpinVel[idx] = nextSpinVel;
      if (isDrivenWheel) maxDrivenWheelSpeed = Math.max(maxDrivenWheelSpeed, Math.abs(nextSpinVel));
      const nextAngle = ((this.wheelAngles[idx] ?? w.spinGroup.rotation.x) - (nextSpinVel * dt) / Math.max(0.14, effWr)) % (Math.PI * 2);
      this.wheelAngles[idx] = nextAngle;
      w.spinGroup.rotation.x = nextAngle;

      // Keep real 3D rims, spokes, lug nuts & tire treads razor-sharp at every speed
      w.blurDisc.visible = false;
      w.blurMat.opacity = 0;

      // Single-source-of-truth Ackermann front steering angle matched 1:1 with the physics contact-patch solver
      const isCenterFront = w.isFront && (isThreeWheel || Math.abs(w.xLocal) < 0.08);
      const isLoadedOuter = !isCenterFront && w.side * this.roll < 0;
      const cornerLoadNorm = THREE.MathUtils.clamp(Math.abs(latG) / 1.15, 0, 1);
      const brakeLoadNorm = w.isFront ? THREE.MathUtils.clamp(-this.prevAccel / 18, 0, 1) : THREE.MathUtils.clamp(this.prevAccel / 18, 0, 1);
      const cornerCamber = isCenterFront
        ? -this.roll * 0.14
        : -this.roll * (isLoadedOuter ? 0.30 : 0.14) - w.side * (brakeLoadNorm * 0.009 + cornerLoadNorm * (isLoadedOuter ? 0.012 : 0.004));
      // Subtle real elastic tire sidewall lateral flex kept tight so sidewalls never pierce fender lips
      const pressureFlexInv = THREE.MathUtils.clamp(this.tirePressureOptBar / Math.max(0.8, this.tirePressureBar), 0.85, 1.25);
      const tireFlexX = this.airHeight <= 0.08
        ? isCenterFront
          ? THREE.MathUtils.clamp(latG * 0.003 * pressureFlexInv, -0.004, 0.004)
          : THREE.MathUtils.clamp((latG * 0.006 + vl * 0.0005) * pressureFlexInv * (isLoadedOuter ? 1.15 : 0.7), -0.008, 0.008)
        : 0;
      w.suspPivot.position.x = THREE.MathUtils.damp(w.suspPivot.position.x, tireFlexX, 22, dt);
      const physSteerAngle = THREE.MathUtils.clamp(this.wheelSteerAngles[idx] ?? 0, -0.68, 0.68);
      if (w.isFront) {
        const steerVisual = -physSteerAngle;
        w.steerPivot.rotation.y = steerVisual;
        w.suspPivot.rotation.z = THREE.MathUtils.clamp(
          (isCenterFront ? 0 : w.side * 0.010) + steerVisual * 0.042 + cornerCamber,
          -0.048,
          0.048
        );
      } else {
        w.steerPivot.rotation.y = -physSteerAngle;
        w.suspPivot.rotation.z = THREE.MathUtils.clamp(w.side * 0.012 + cornerCamber * 0.65, -0.04, 0.04);
      }

      // Independent per-wheel road height relative to the tilted chassis plane,
      // converted from world meters into car-local space (prevents 1.62x floating/sinking!).
      const wx = px + (w.xLocal * cosH + w.zLocal * sinH) * CAR_SCALE;
      const wz = pz + (-w.xLocal * sinH + w.zLocal * cosH) * CAR_SCALE;
      const maxUpSusp = effSpec.isBedouin4x4 ? 0.055 : isSportOrTrack ? 0.022 : 0.030;
      const maxDownSusp = effSpec.isBedouin4x4 ? -0.120 : isSportOrTrack ? -0.072 : -0.092;
      let curbDelta = 0;
      if (this.airHeight > 0.08) {
        // Wheels droop smoothly below the fenders under gravity (long-travel 4x4 droops deepest).
        const maxDroopLocal = -maxDownSusp;
        curbDelta = -Math.min(maxDroopLocal, (this.airHeight * 0.22) * invCarScale);
      } else {
        const cornerSurface = this.roadSurfaceAt(wx, wz, centerSurface);
        const expectedPlaneY =
          -w.zLocal * CAR_SCALE * sinSlopePitch + w.xLocal * CAR_SCALE * sinSlopeRoll;
        const rawWorldDelta = cornerSurface - centerSurface - expectedPlaneY;
        // Divide by CAR_SCALE so wheel vertical travel matches exact road elevation in world meters!
        const cornerLocalDelta = Number.isFinite(rawWorldDelta)
          ? THREE.MathUtils.clamp(rawWorldDelta * invCarScale, -0.18, 0.18)
          : 0;
        curbDelta = cornerLocalDelta;
      }

      // Smooth spatial road micro-texture (zero frantic sinusoidal buzz on smooth asphalt)
      const sandGrain =
        onSand && this.airHeight <= 0.08 && sv > 4
          ? Math.sin(wx * 0.85 + wz * 0.78) * 0.0045 * Math.min(1, sv / 22)
          : 0;
      const cornerBump =
        this.airHeight <= 0.08 && sv > 4
          ? (sandGrain + bridgeJointHit * invCarScale + tarStripPulse * 0.55 * invCarScale) * Math.min(1, sv / 22)
          : 0;
      const axleLandKick = this.airHeight <= 0.08 ? 0 : (w.isFront ? this.frontLandKick : this.rearLandKick);

      // Pure unsprung wheel target: follows exact road height beneath EACH wheel while the
      // sprung chassis (bodyTiltGroup) dives, squats, and rolls cleanly over the planted tires!
      const rawTargetSusp = curbDelta + cornerBump + axleLandKick * 0.065;
      // When a tall curb exceeds fender-safe upward wheel travel, transfer the excess cleanly into the chassis.
      if (this.airHeight <= 0.08 && rawTargetSusp > maxUpSusp) {
        const excess = rawTargetSusp - maxUpSusp;
        bumpExcessSum += excess;
        bumpRollSum += excess * -w.side;
        bumpPitchSum += excess * (w.isFront ? 1 : -1);
      } else if (this.airHeight <= 0.08 && Math.abs(curbDelta) > 0.006) {
        // Gentle real-world feedback so uneven corners subtly rock the sprung chassis
        bumpRollSum += curbDelta * -w.side * 0.22;
        bumpPitchSum += curbDelta * (w.isFront ? 1 : -1) * 0.14;
      }
      const targetSusp = THREE.MathUtils.clamp(rawTargetSusp, maxDownSusp, maxUpSusp);

      // Anti-roll bar coupling: find matching opposite wheel on the SAME axle (handles 6-wheel buses accurately)
      let oppOffset = targetSusp;
      let bestDz = Infinity;
      for (let oi = 0; oi < pWheels.length; oi++) {
        if (oi !== idx && pWheels[oi].isFront === w.isFront && pWheels[oi].side === -w.side) {
          const dz = Math.abs(pWheels[oi].zLocal - w.zLocal);
          if (dz < bestDz && dz < 0.8) {
            bestDz = dz;
            oppOffset = this.suspOffsets[oi] ?? targetSusp;
          }
        }
      }

      const curSusp = this.suspOffsets[idx] ?? 0;
      const curVel = this.suspVels[idx] ?? 0;
      // Asymmetric wheel damper: softer on compression (upward), firmer on rebound (downward)
      const isRebounding = (targetSusp - curSusp) * curVel < 0 || curVel < -0.02;
      const cSusp = isRebounding ? cSuspReb : cSuspComp;
      const suspForce =
        (targetSusp - curSusp) * kSusp +
        (oppOffset - curSusp) * arbStiff -
        curVel * cSusp;
      const nextVel = THREE.MathUtils.clamp(curVel + suspForce * dt, -2.8, 2.8);
      const nextSusp = THREE.MathUtils.clamp(curSusp + nextVel * dt, maxDownSusp, maxUpSusp);
      // Zero velocity cleanly when resting on bump-stop/droop limit so wheels never chatter against stops
      const hitStop = (nextSusp >= maxUpSusp && nextVel > 0) || (nextSusp <= maxDownSusp && nextVel < 0);
      this.suspVels[idx] = hitStop ? 0 : nextVel;
      this.suspOffsets[idx] = nextSusp;

      // Every tire stays firmly seated ON TOP of asphalt/ramps while bump-stops prevent piercing fenders
      const fit = this.wheelFit(w);
      const suspensionRest = fit - this.bodyShiftAt(this.playerCar, w);
      w.suspPivot.position.y = THREE.MathUtils.clamp(
        nextSusp + suspensionRest,
        suspensionRest + maxDownSusp,
        suspensionRest + maxUpSusp
      );
      if (w.contactPatch) {
        // Keep contact patch flush right on top of the local road surface under this tire (compensates for downward groundTrim).
        const appliedTrim = Math.min(0, this.groundTrim);
        w.contactPatch.position.y = -w.baseY + fit + 0.006 + curbDelta - (this.airHeight * 0.96 + appliedTrim) * invCarScale;
        w.contactPatch.visible = this.airHeight < 1.8;
        // Anisotropic contact-patch squash driven by real per-wheel load, tire pressure & gravity:
        // lower pressure widens the footprint, loaded outside tires flatten wider in corners.
        const gravityPatch = THREE.MathUtils.clamp(0.76 + this.wheelLoadScale * 0.24, 0.72, 1.24);
        const pressureFootprint = THREE.MathUtils.clamp(this.tirePressureOptBar / Math.max(0.8, this.tirePressureBar), 0.90, 1.16);
        const loadPatchBoost = THREE.MathUtils.clamp(0.85 + (this.wheelPatchLoads[idx] ?? 0.25) * pWheels.length * 0.18, 0.85, 1.25);
        const cornerWiden = isCenterFront
          ? Math.abs(this.roll) * 0.25
          : (isLoadedOuter ? cornerLoadNorm * 0.22 : -cornerLoadNorm * 0.08) + Math.abs(this.roll) * 0.42;
        const patchScaleX = THREE.MathUtils.clamp((1 + Math.max(0, nextSusp) * 1.8 + cornerWiden) * gravityPatch * pressureFootprint * loadPatchBoost, 0.78, 1.42);
        const patchScaleZ = THREE.MathUtils.clamp((1 + Math.max(0, nextSusp) * 2.0 + brakeLoadNorm * 0.20) * gravityPatch * pressureFootprint * loadPatchBoost, 0.78, 1.42);
        w.contactPatch.scale.set(patchScaleX, 1, patchScaleZ);
      }
    }

    // Arch clearance: the sprung body must never dive/roll down onto an installed tire. Using the free arch gap
    // measured at load time, raise the body just enough whenever pitch + roll + heave + wheel bump travel would
    // close that gap (the tire can never pass through the fender; normal driving stays untouched).
    {
      const tilt = this.playerCar.bodyTiltGroup;
      const rideBase = pBodyLift;
      const relY = tilt.position.y - rideBase;
      let need = 0;
      if (this.airHeight <= 0.08) {
        for (let idx = 0; idx < pWheels.length; idx++) {
          const aw = pWheels[idx];
          if (aw.archGap === undefined) continue;
          const bodyDy = relY - aw.zLocal * this.pitch + aw.xLocal * this.roll;
          const closing = -bodyDy + Math.max(0, this.suspOffsets[idx] ?? 0);
          const over = closing - aw.archGap;
          if (over > need) need = over;
        }
      }
      const prevLift = (this.playerCar.group.userData._archLift as number | undefined) ?? 0;
      const nextLift = THREE.MathUtils.damp(prevLift, Math.min(0.1, need), need > prevLift ? 40 : 10, dt);
      this.playerCar.group.userData._archLift = nextLift;
      if (nextLift > 0.0005) tilt.position.y += nextLift;
    }

    // Transfer tall-curb bump-stop excess & unilateral unevenness smoothly into the sprung chassis (frame-rate independent impulse)
    if (this.airHeight <= 0.08 && pWheels.length > 0) {
      const invW = 1 / pWheels.length;
      if (bumpExcessSum > 0.001) {
        this.heaveVel += Math.min(0.65, bumpExcessSum * invW * 11.0);
      }
      if (Math.abs(bumpRollSum) > 0.001) {
        this.rollVel += THREE.MathUtils.clamp(bumpRollSum * invW * 3.0, -0.45, 0.45);
      }
      if (Math.abs(bumpPitchSum) > 0.001) {
        this.pitchVel += THREE.MathUtils.clamp(bumpPitchSum * invW * 2.6, -0.40, 0.40);
      }
    }

    // Animated cockpit steering wheel (full realistic lock-to-lock angle + tactile road/drift/ABS feedback)
    const wheelVib =
      this.airHeight <= 0.08
        ? ((brk && sv > 14 ? 0.022 : 0) + (onSand && sv > 8 ? 0.028 : 0) + (Math.abs(vl) > 3.2 ? 0.018 : 0)) *
          Math.sin(now * 46)
        : 0;
    this.playerCar.steeringWheel.rotation.z = -this.steer * 1.65 + wheelVib;

    // Taillights with realistic ABS emergency strobe, white Reverse glow spill, glowing brake rotors, active wing & shift backfire
    const brakingNow = brk || hb;
    const reversingNow = this.vf < -0.15 && brk;
    const absStrobeNow = brk && sv > 18 && this.airHeight <= 0.1;
    const absBlink = absStrobeNow ? (Math.sin(now * 42) > 0 ? 1.28 : 0.76) : 1.0;
    const tailEmissive = brakingNow
      ? (reversingNow ? 1.9 : 4.6 * absBlink)
      : 0.25 + this.dayCycleNightBlend * 1.45;
    this.playerCar.tailMaterial.emissiveIntensity = tailEmissive;
    this.playerCar.setTailGlow?.(
      brakingNow ? (reversingNow ? 1.8 : 4.2 * absBlink) : 0.16 + this.dayCycleNightBlend * 1.35
    );
    if (this.playerCar.tailGroundGlow) {
      const tggMat = this.playerCar.tailGroundGlow.material as THREE.MeshBasicMaterial;
      if (reversingNow) {
        tggMat.color.setHex(0xe8f3ff);
      } else {
        tggMat.color.setHex(0xff1e2a);
      }
      const targetTailGround = reversingNow
        ? 0.22 + this.dayCycleNightBlend * 0.18
        : brakingNow
        ? (0.34 + this.roadWetness * 0.18 + this.dayCycleNightBlend * 0.20) * absBlink
        : this.dayCycleNightBlend * 0.14;
      tggMat.opacity = THREE.MathUtils.damp(tggMat.opacity, targetTailGround, 15, dt);
    }

    const brakeMassFactor = 0.88 + massNorm * 0.32;
    const coolingRate = 1.9 + Math.min(2.4, sv / 28) + this.roadWetness * 1.4;
    const targetHeat = brakingNow && sv > 12 ? Math.min(2.95, (sv / 19) * brakeMassFactor) : 0;
    this.brakeHeat = THREE.MathUtils.damp(this.brakeHeat, targetHeat, targetHeat > this.brakeHeat ? 7.2 : coolingRate, dt);
    this.playerCar.rotorMaterial.emissive.lerpColors(
      this._cRotorCool,
      this._cRotorHot,
      THREE.MathUtils.clamp(this.brakeHeat / 2.2, 0, 1)
    );
    this.playerCar.rotorMaterial.emissiveIntensity = this.brakeHeat;
    this.playerCar.setBrakeHeat?.(this.brakeHeat, this.playerCar.rotorMaterial.emissive);
    if (this.playerCar.activeWing) {
      const highSpeedWing = sv > 36 ? Math.min(0.15, (sv - 36) * 0.004) : 0;
      const cornerWingBias = sv > 22 ? Math.min(0.10, Math.abs(latG) * 0.045) : 0;
      const targetWingPitch = brk && sv > 16 ? 0.44 : nt ? -0.09 : Math.min(0.24, highSpeedWing + cornerWingBias);
      this.playerCar.activeWing.rotation.x = THREE.MathUtils.damp(
        this.playerCar.activeWing.rotation.x,
        targetWingPitch,
        12,
        dt
      );
    }
    const shiftBackfire =
      !isAwd4x4 &&
      effSpec.wheelCount !== 3 &&
      effSpec.engineType !== 'ev_metro' &&
      ((Math.abs(this.shiftKick) > 0.26 && sv > 12) || this.backfireTimer > 0.02);
    const revLimitPop =
      !nt &&
      effSpec.engineType !== 'ev_metro' &&
      effSpec.wheelCount !== 3 &&
      rpmFrac > 0.96 &&
      gas &&
      this.currentGearNum === gearCount;
    const pFlames = this.playerCar.flames;
    for (let fi = 0; fi < pFlames.length; fi++) {
      const f = pFlames[fi];
      const showFlame =
        nt ||
        (shiftBackfire && Math.random() > 0.30) ||
        (revLimitPop && Math.random() > 0.55);
      f.visible = showFlame;
      if (showFlame) {
        const popScale = nt ? 1.0 : revLimitPop ? 0.58 : 0.66;
        f.scale.set(
          (0.85 + Math.random() * 0.48) * popScale,
          (0.75 + Math.random() * 0.92) * popScale,
          (0.85 + Math.random() * 0.48) * popScale
        );
      }
    }
    const ugEnabled = (this.playerUpgrades.underglowColor || 'none') !== 'none';
    const ugBaseOp = ugEnabled ? this.dayCycleNightBlend * 0.44 + this.dayCycleGoldenBlend * 0.16 : 0;
    (this.playerCar.underglow.material as THREE.MeshBasicMaterial).opacity = Math.max(
      nt ? 0.36 : 0,
      ugBaseOp + (ugEnabled && nt ? 0.22 : 0)
    );

    // Drift / Burnout / ABS Lockup / Offroad Desert Dust, Carved Sand Tracks & Ballistic Sand Rooster-Tails
    const slipSpeed = Math.abs(vl);
    const isLaunchBurnout = isLaunchSlip && launchSlipIntensity > 0.32 && !isAwd4x4;
    const isFrontLockup = brk && sv > 22 && Math.abs(this.steer) > 0.24;
    // Strong brake pressure at road speed lays visible rubber marks on asphalt.
    const isHardBraking = brk && sv > 12 && !isAirborneNow && onPavedRoad;
    const isDrifting = (slipSpeed > 2.6 && sv > 7) || (hb && sv > 8) || (isLaunchBurnout && sv > 1.2);
    const isOffroadDust = onSand && (sv > 3.2 || (gas && !locked && sv < 16));

    // Accumulate desert dust when driving off-road or in a sandstorm
    if (onSand && sv > 5) {
      this.carDust = Math.min(100, this.carDust + dt * (3.2 + sv * 0.11));
    } else if (this.sandIntensity > 0.25) {
      this.carDust = Math.min(100, this.carDust + dt * 2.2 * this.sandIntensity);
    }

    // Engine Hood Smoke when heavily damaged (< 45%)
    if (this.carHealth < 45) {
      this.hoodSmokeTimer -= dt;
      if (this.hoodSmokeTimer <= 0) {
        this.hoodSmokeTimer = 0.085 + (this.carHealth / 45) * 0.08;
        const hx = px + fx * 1.65;
        const hz = pz + fz * 1.65;
        this.emitTireSmoke(hx, this.visualRideY + 0.92, hz, this.vx * 0.35, this.vz * 0.35, 0, 0, 0.42, false);
      }
    }

    // Drift Combo Scoring & EGP/XP Banking
    if (isDrifting && sv > 9 && onPavedRoad && !locked) {
      const gain = (sv * 2.1 + slipSpeed * 5.2) * dt;
      this.driftScore += gain;
      this.driftBankTimer = 1.65;
      this.driftMultiplier = Math.min(5, 1 + Math.floor(this.driftScore / 450));
    } else if (this.driftScore > 0) {
      this.driftBankTimer -= dt;
      if (this.driftBankTimer <= 0) {
        const finalScore = Math.round(this.driftScore * this.driftMultiplier);
        if (finalScore >= 150) {
          const egpBonus = Math.min(4500, Math.max(80, Math.round(finalScore * 0.35)));
          const xpGain = Math.min(180, Math.max(10, Math.round(finalScore / 28)));
          this.xp += xpGain;
          this.onEarnEgp?.(egpBonus, `دريفت (${finalScore})`);
          this.onXpGain?.(xpGain);
          if (finalScore > this.driftBest) {
            this.driftBest = finalScore;
            this.onDriftBest?.(finalScore);
            this.say(`🔥 رقم قياسي دريفت ${finalScore} · +${egpBonus} رصيد`, 2400);
          } else {
            this.say(`🌀 دريفت ${finalScore} (×${this.driftMultiplier}) · +${egpBonus} رصيد`, 1900);
          }
        }
        this.driftScore = 0;
        this.driftMultiplier = 1;
      }
    }
    const hwRear = this.playerSpec.width * 0.56 * CAR_SCALE;
    const rearDist = this.playerSpec.wheelBaseRear * LONG_STRETCH * CAR_SCALE;
    const frontDist = this.playerSpec.wheelBaseFront * LONG_STRETCH * CAR_SCALE;
    // Sample actual 3D wheel contact centers so staggered supercars & narrow-front vehicles leave dead-center tracks
    const wheelWorldPos = (isFront: boolean, side: -1 | 1, fbX: number, fbZ: number) => {
      for (let i = 0; i < pWheels.length; i++) {
        const w = pWheels[i];
        if (w.isFront === isFront && w.side === side) {
          return {
            x: px + (w.xLocal * cosH + w.zLocal * sinH) * CAR_SCALE,
            z: pz + (-w.xLocal * sinH + w.zLocal * cosH) * CAR_SCALE,
          };
        }
      }
      return { x: fbX, z: fbZ };
    };
    const rlPos = wheelWorldPos(false, -1, px - rx * hwRear - fx * rearDist, pz - rz * hwRear - fz * rearDist);
    const rrPos = wheelWorldPos(false, 1, px + rx * hwRear - fx * rearDist, pz + rz * hwRear - fz * rearDist);
    const flPos = wheelWorldPos(true, -1, px - rx * hwRear + fx * frontDist, pz - rz * hwRear + fz * frontDist);
    const frPos = wheelWorldPos(true, 1, px + rx * hwRear + fx * frontDist, pz + rz * hwRear + fz * frontDist);
    const lx = rlPos.x;
    const lz = rlPos.z;
    const rxp = rrPos.x;
    const rzp = rrPos.z;
    const flx = flPos.x;
    const flz = flPos.z;
    const frx = frPos.x;
    const frz = frPos.z;

    // 3D Carved Tire Tracks directly on desert dunes & sand terrain (4-wheel on AWD/braking/turns)
    if (onSand && sv > 0.6) {
      const groundH = (_tx: number, _tz: number) => 0;
      const trackInten = Math.min(1, 0.35 + slipSpeed * 0.08);
      this.skidMarks.emitSand(0, lx, groundH(lx, lz), lz, this.duneRoll, this.heading, trackInten);
      this.skidMarks.emitSand(1, rxp, groundH(rxp, rzp), rzp, this.duneRoll, this.heading, trackInten);
      if (isAwd4x4 || brk || Math.abs(this.steer) > 0.22) {
        this.skidMarks.emitSand(2, flx, groundH(flx, flz), flz, this.duneRoll, this.heading, trackInten * 0.85);
        this.skidMarks.emitSand(3, frx, groundH(frx, frz), frz, this.duneRoll, this.heading, trackInten * 0.85);
      } else {
        this.skidMarks.resetSandTrail(2);
        this.skidMarks.resetSandTrail(3);
      }
    } else {
      this.skidMarks.resetSandTrail(0);
      this.skidMarks.resetSandTrail(1);
      this.skidMarks.resetSandTrail(2);
      this.skidMarks.resetSandTrail(3);
    }

    if (isDrifting || isFrontLockup || isOffroadDust || isHardBraking) {
      const inten = Math.min(
        1,
        (slipSpeed + (hb ? 6.5 : 0) + (isLaunchBurnout ? 5.5 : 0) + (isFrontLockup ? 4 : 0) + (isHardBraking ? Math.min(9, 2.5 + Math.abs(a) * 0.42 + sv * 0.08) : 0) + (onSand ? Math.min(9, sv * 0.32 + 2.8) : 0)) /
          15
      );
      if ((isDrifting || isHardBraking) && onPavedRoad && !isAirborneNow) {
        const skidBaseY = this.visualRideY + 0.055;
        const rearDistY = -rearDist * sinSlopePitch;
        const frontDistY = frontDist * sinSlopePitch;
        const rightRollY = hwRear * sinSlopeRoll;
        if (!isFwdCar || hb || isDrifting) {
          this.skidMarks.emit(0, lx, lz, this.heading, inten, skidBaseY + rearDistY - rightRollY, this.dunePitch, this.duneRoll, this.tireTemp);
          this.skidMarks.emit(1, rxp, rzp, this.heading, inten, skidBaseY + rearDistY + rightRollY, this.dunePitch, this.duneRoll, this.tireTemp);
        } else {
          this.skidMarks.resetTrail(0);
          this.skidMarks.resetTrail(1);
        }
        if (isHardBraking || isFrontLockup || (isAwd4x4 && isDrifting) || (isFwdCar && isLaunchSlip && launchSlipIntensity > 0.32)) {
          const frontInten = isHardBraking || isFrontLockup ? Math.min(1, inten * 0.92) : Math.min(0.85, inten * 0.72);
          this.skidMarks.emit(2, flx, flz, this.heading, frontInten, skidBaseY + frontDistY - rightRollY, this.dunePitch, this.duneRoll, this.tireTemp);
          this.skidMarks.emit(3, frx, frz, this.heading, frontInten, skidBaseY + frontDistY + rightRollY, this.dunePitch, this.duneRoll, this.tireTemp);
        } else {
          this.skidMarks.resetTrail(2);
          this.skidMarks.resetTrail(3);
        }
      } else {
        this.skidMarks.resetTrail(0);
        this.skidMarks.resetTrail(1);
        this.skidMarks.resetTrail(2);
        this.skidMarks.resetTrail(3);
      }
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = onSand ? (inDunes ? 0.022 : 0.028) : 0.026;
        if (isDrifting || isOffroadDust) {
          this.emitTireSmoke(lx, this.visualRideY, lz, this.vx, this.vz, -rx, -rz, inten, onSand);
          this.emitTireSmoke(rxp, this.visualRideY, rzp, this.vx, this.vz, rx, rz, inten, onSand);
        }
        if (isFrontLockup || (isAwd4x4 && isDrifting && sv > 14)) {
          this.emitTireSmoke(flx, this.visualRideY, flz, this.vx, this.vz, -rx, -rz, isFrontLockup ? 0.42 : 0.28, onSand);
          this.emitTireSmoke(frx, this.visualRideY, frz, this.vx, this.vz, rx, rz, isFrontLockup ? 0.42 : 0.28, onSand);
        } else if (isHardBraking && sv > 22 && this.brakeHeat > 1.0 && onPavedRoad) {
          const brakeVapor = Math.min(0.36, 0.16 + this.brakeHeat * 0.07);
          this.emitTireSmoke(flx, this.visualRideY, flz, this.vx, this.vz, -rx, -rz, brakeVapor, false);
          this.emitTireSmoke(frx, this.visualRideY, frz, this.vx, this.vz, rx, rz, brakeVapor, false);
        }
      }
      if (onSand && (sv > 4.2 || isLaunchBurnout)) {
        this.sandSprayTimer -= dt;
        if (this.sandSprayTimer <= 0) {
          this.sandSprayTimer = inDunes ? 0.024 : 0.032;
          const sprayPower = Math.min(1, 0.25 + sv / 38 + (isLaunchBurnout ? 0.5 : 0) + slipSpeed * 0.08);
          const count = sprayPower > 0.65 ? 3 : 2;
          this.emitSandClumps(lx, this.visualRideY, lz, this.vx, this.vz, -rx, -rz, fx, fz, count, sprayPower);
          this.emitSandClumps(rxp, this.visualRideY, rzp, this.vx, this.vz, rx, rz, fx, fz, count, sprayPower);
        }
      }
    } else {
      this.skidMarks.resetTrail(0);
      this.skidMarks.resetTrail(1);
      this.skidMarks.resetTrail(2);
      this.skidMarks.resetTrail(3);
    }

    // Real tire water-spray rooster-tails whenever driving on wet asphalt (even straight ahead — NOT only while drifting!)
    if (onPavedRoad && !isAirborneNow && this.roadWetness > 0.14 && sv > 6) {
      this.wetSprayTimer -= dt;
      if (this.wetSprayTimer <= 0) {
        const isDryingMist = this.rainIntensity < 0.08;
        this.wetSprayTimer = isDryingMist
          ? isMob || this.adaptiveLevel > 0
            ? 0.13
            : 0.085
          : isMob || this.adaptiveLevel > 0
            ? 0.055
            : 0.028;
        const speedNorm = Math.min(1, (sv - 6) / 48);
        const mistStrength = isDryingMist
          ? Math.min(0.26, (0.08 + speedNorm * 0.16) * this.roadWetness)
          : Math.min(0.76, (0.20 + speedNorm * 0.58) * Math.max(this.roadWetness, this.rainIntensity * 0.85));
        const wakeVx = this.vx * 0.45 - fx * (3.2 + speedNorm * 6.5);
        const wakeVz = this.vz * 0.45 - fz * (3.2 + speedNorm * 6.5);
        this.emitTireSmoke(lx, this.visualRideY + 0.06, lz, wakeVx, wakeVz, -rx * 0.9, -rz * 0.9, mistStrength, false);
        this.emitTireSmoke(rxp, this.visualRideY + 0.06, rzp, wakeVx, wakeVz, rx * 0.9, rz * 0.9, mistStrength, false);
        if (!isDryingMist && sv > 22 && !isMob && this.adaptiveLevel === 0) {
          this.emitTireSmoke(flx, this.visualRideY + 0.04, flz, wakeVx * 0.85, wakeVz * 0.85, -rx * 1.15, -rz * 1.15, mistStrength * 0.48, false);
          this.emitTireSmoke(frx, this.visualRideY + 0.04, frz, wakeVx * 0.85, wakeVz * 0.85, rx * 1.15, rz * 1.15, mistStrength * 0.48, false);
        }
      }
    }

    // Wet-road hot brake rotor cooling steam wisps off front hubs
    if (onPavedRoad && !isAirborneNow && this.roadWetness > 0.22 && this.brakeHeat > 0.85 && sv > 4) {
      this.brakeSteamTimer -= dt;
      if (this.brakeSteamTimer <= 0) {
        this.brakeSteamTimer = isMob || this.adaptiveLevel > 0 ? 0.14 : 0.07;
        const steamStr = THREE.MathUtils.clamp((this.brakeHeat - 0.75) * 0.26 * this.roadWetness, 0.12, 0.44);
        const stVx = this.vx * 0.32 - fx * 1.4;
        const stVz = this.vz * 0.32 - fz * 1.4;
        this.emitTireSmoke(flx, this.visualRideY + 0.26, flz, stVx, stVz, -rx * 1.25, -rz * 1.25, steamStr, false);
        this.emitTireSmoke(frx, this.visualRideY + 0.26, frz, stVx, stVz, rx * 1.25, rz * 1.25, steamStr, false);
      }
    }

    // Realistic Exhaust Pipe Smoke & Nitro / Backfire Sparks
    this.exhaustSmokeTimer -= dt;
    const exhaustDemand =
      this.backfireTimer > 0
        ? 0.92
        : gas && !nt && sv < 38
        ? 0.72
        : gas && !nt
        ? 0.44
        : !nt && sv < 10
        ? 0.22
        : 0;
    if ((exhaustDemand > 0 || nt) && this.exhaustSmokeTimer <= 0) {
      this.exhaustSmokeTimer = nt ? 0.032 : this.backfireTimer > 0 ? 0.025 : gas ? 0.048 : 0.14;
      const rearTipBase = this.playerRearTipDist;
      const rearTipY = this.visualRideY + 0.34 * CAR_SCALE;
      const hwPipe = this.playerSpec.width * 0.6 * CAR_SCALE;
      const pipeSpread = this.playerSpec.tripleExhaust ? 0.11 : this.playerSpec.centerExhaust ? 0.16 : 0.54;
      const ejectSpd = 2.8 + (nt ? 1.2 : exhaustDemand) * 7.5;
      const exVx = this.vx * 0.42 - fx * ejectSpd;
      const exVz = this.vz * 0.42 - fz * ejectSpd;
      const p1x = px - rx * hwPipe * pipeSpread - fx * rearTipBase;
      const p1z = pz - rz * hwPipe * pipeSpread - fz * rearTipBase;
      if (exhaustDemand > 0) {
        this.emitExhaustSmoke(p1x, rearTipY, p1z, exVx, exVz, exhaustDemand);
      }
      if ((nt && Math.random() < 0.48) || (this.backfireTimer > 0 && Math.random() < 0.7)) {
        this.emitExhaustSpark(p1x, rearTipY, p1z, exVx, exVz, nt);
      }
      if (this.playerSpec.tripleExhaust || gas || this.backfireTimer > 0) {
        const p2x = px + rx * hwPipe * pipeSpread - fx * rearTipBase;
        const p2z = pz + rz * hwPipe * pipeSpread - fz * rearTipBase;
        if (exhaustDemand > 0) {
          this.emitExhaustSmoke(p2x, rearTipY, p2z, exVx, exVz, exhaustDemand);
        }
        if ((nt && Math.random() < 0.48) || (this.backfireTimer > 0 && Math.random() < 0.7)) {
          this.emitExhaustSpark(p2x, rearTipY, p2z, exVx, exVz, nt);
        }
      }
    }

    // Dual 3D Nitro Afterburner Flame Cones
    if (this.nitroFlameGroup && this.nitroFlameMat) {
      const showFlame = !locked && (nt || this.backfireTimer > 0.02);
      this.nitroFlameGroup.visible = showFlame;
      if (showFlame) {
        const rearTipBase = this.playerRearTipDist;
        const rearTipY = this.visualRideY + 0.34 * CAR_SCALE;
        const hwPipe = this.playerSpec.width * 0.6 * CAR_SCALE;
        const pipeSpread = this.playerSpec.tripleExhaust ? 0.11 : this.playerSpec.centerExhaust ? 0.16 : 0.54;
        const flicker = 0.80 + Math.random() * 0.42;
        const lenScale = nt ? flicker * 1.28 : flicker * 0.68;
        this.nitroFlameGroup.position.set(px, 0, pz);
        this.nitroFlameGroup.rotation.y = this.heading;
        // Tuck base slightly into the rear diffuser recess so flames emerge cleanly from the exhaust pipes
        const pipeBaseZ = Math.max(0.8, rearTipBase - 0.14);
        this.nitroFlameCones[0].position.set(-hwPipe * pipeSpread, rearTipY, pipeBaseZ);
        this.nitroFlameCones[1].position.set(hwPipe * pipeSpread, rearTipY, pipeBaseZ);
        this.nitroFlameCones[0].scale.set(nt ? 1.05 : 0.78, nt ? 1.05 : 0.78, lenScale);
        this.nitroFlameCones[1].scale.set(nt ? 1.05 : 0.78, nt ? 1.05 : 0.78, lenScale);
        this.nitroFlameMat.uniforms.uTime.value = this.elapsedSec;
        this.nitroFlameMat.uniforms.uIntensity.value = nt ? 0.88 + Math.random() * 0.22 : 0.72;
        this.nitroFlameMat.uniforms.uNitro.value = nt ? 1.0 : 0.15;
        if (this.nitroLight) {
          const wetGlowBoost = 1 + this.roadWetness * 0.35;
          const lightBoost =
            (nt ? 6.8 : 4.2) *
            (0.76 + Math.random() * 0.42) *
            (0.55 + this.dayCycleNightBlend * 0.85) *
            wetGlowBoost;
          this.nitroLight.color.setHex(nt ? 0x6cb8ff : 0xff7c24);
          this.nitroLight.intensity = lightBoost;
          this.nitroLight.position.set(
            px - Math.sin(this.heading) * (rearTipBase + 0.65),
            rearTipY + 0.28,
            pz - Math.cos(this.heading) * (rearTipBase + 0.65)
          );
        }
      } else if (this.nitroLight && this.nitroLight.intensity > 0) {
        this.nitroLight.intensity = 0;
      }
    }

    // Disable high-speed 3D wind streaks & dry-road gray wake haze for crystal-clear vision at every speed
    if (this.windLines) {
      this.windLines.visible = false;
    }

    if (onSand && sv > 4.5) {
      this.wakeTimer -= dt;
      if (this.wakeTimer <= 0) {
        this.wakeTimer = 0.04;
        this.emitWheelWake(lx, this.visualRideY, lz, true, false);
        this.emitWheelWake(rxp, this.visualRideY, rzp, true, false);
      }
    }

    // Update 3D Sparks, Turbulent Tire Smoke, Exhaust Vapor & Wheel Wake
    this.impactFlash = THREE.MathUtils.damp(this.impactFlash, 0, 10, dt);
    this.impactShake = THREE.MathUtils.damp(this.impactShake, 0, 6, dt);
    this.updateDebris(dt);

    const sparkFloor = this.visualRideY > 1 ? this.visualRideY + 0.08 : 0.08;
    for (let i = 0; i < this.fxSparks.length; i++) {
      const sp = this.fxSparks[i];
      if (sp.userData.life > 0) {
        sp.userData.life -= dt * 1.45;
        sp.userData.vel.y -= 24 * dt;
        sp.position.addScaledVector(sp.userData.vel, dt);
        if (sp.position.y < sparkFloor) {
          sp.position.y = sparkFloor;
          sp.userData.vel.y *= -0.42;
        }
        (sp.material as THREE.SpriteMaterial).opacity = Math.max(0, sp.userData.life * 1.6);
        if (sp.userData.life <= 0) sp.visible = false;
      }
    }
    for (let i = 0; i < this.fxSmoke.length; i++) {
      const sm = this.fxSmoke[i];
      if (sm.userData.life > 0) {
        sm.userData.life -= dt * 0.88;
        sm.userData.vel.x *= Math.exp(-dt * 1.5);
        sm.userData.vel.z *= Math.exp(-dt * 1.5);
        sm.position.addScaledVector(sm.userData.vel, dt);
        const smMat = sm.material as THREE.SpriteMaterial;
        smMat.rotation += sm.userData.rotSpeed * dt;
        const age = 1 - Math.max(0, sm.userData.life);
        sm.scale.setScalar(sm.userData.baseScale * (1 + age * 2.65));
        smMat.opacity = Math.max(0, Math.min(1, sm.userData.life) * (sm.userData.maxOpacity || 0.42));
        if (sm.userData.life <= 0) sm.visible = false;
      }
    }
    for (let i = 0; i < this.fxExhaust.length; i++) {
      const ex = this.fxExhaust[i];
      if (ex.userData.life > 0) {
        ex.userData.life -= dt * 1.25;
        ex.userData.vel.x *= Math.exp(-dt * 2.4);
        ex.userData.vel.z *= Math.exp(-dt * 2.4);
        ex.position.addScaledVector(ex.userData.vel, dt);
        const exMat = ex.material as THREE.SpriteMaterial;
        exMat.rotation += ex.userData.rotSpeed * dt;
        const age = 1 - Math.max(0, ex.userData.life);
        ex.scale.setScalar(ex.userData.baseScale * (1 + age * 3.1));
        exMat.opacity = Math.max(0, Math.min(1, ex.userData.life) * (ex.userData.maxOpacity || 0.24));
        if (ex.userData.life <= 0) ex.visible = false;
      }
    }
    for (let i = 0; i < this.fxWake.length; i++) {
      const wk = this.fxWake[i];
      if (wk.userData.life > 0) {
        wk.userData.life -= dt * 2.4;
        wk.position.addScaledVector(wk.userData.vel, dt);
        const age = 1 - Math.max(0, wk.userData.life);
        wk.scale.setScalar(wk.userData.baseScale * (1 + age * 1.6));
        (wk.material as THREE.SpriteMaterial).opacity = Math.max(0, wk.userData.life * 0.34);
        if (wk.userData.life <= 0) wk.visible = false;
      }
    }

    // Update 3D Ballistic Desert Sand Clumps & Rooster-Tail Spray
    if (this.sandClumpMesh && this.sandClumpMesh.visible) {
      let anySandAlive = false;
      const drag = Math.exp(-dt * 1.8);
      for (let i = 0; i < this.sandClumpCount; i++) {
        const life = this.sandClumpLife[i];
        if (life > 0) {
          anySandAlive = true;
          const nextLife = life - dt * 1.35;
          this.sandClumpLife[i] = nextLife;
          const p3 = i * 3;
          this.sandClumpVel[p3] *= drag;
          this.sandClumpVel[p3 + 1] -= 23.0 * dt;
          this.sandClumpVel[p3 + 2] *= drag;

          const nx = this.sandClumpPos[p3] + this.sandClumpVel[p3] * dt;
          const ny = this.sandClumpPos[p3 + 1] + this.sandClumpVel[p3 + 1] * dt;
          const nz = this.sandClumpPos[p3 + 2] + this.sandClumpVel[p3 + 2] * dt;
          this.sandClumpPos[p3] = nx;
          this.sandClumpPos[p3 + 1] = ny;
          this.sandClumpPos[p3 + 2] = nz;

          const floorY = 0;
          if (nextLife <= 0 || ny < floorY - 0.1) {
            this.sandClumpLife[i] = 0;
            this.sandClumpDummy.scale.set(0, 0, 0);
          } else {
            const fade = Math.min(1, nextLife * 2.6);
            this.sandClumpDummy.position.set(nx, ny, nz);
            this.sandClumpDummy.rotation.set(nx * 2.1, nz * 1.7, ny * 2.4);
            this.sandClumpDummy.scale.setScalar(this.sandClumpScale[i] * fade);
          }
          this.sandClumpDummy.updateMatrix();
          this.sandClumpMesh.setMatrixAt(i, this.sandClumpDummy.matrix);
        }
      }
      if (anySandAlive) {
        this.sandClumpMesh.instanceMatrix.needsUpdate = true;
      } else {
        this.sandClumpMesh.visible = false;
      }
    }

    // Race logic & Rivals
    let countdownText = '';
    let placeText = 'تجول حر';
    let timerText = '';

    if (this.raceStatus === 'cd') {
      this.cd -= dt;
      const cdInt = Math.ceil(this.cd);
      if (cdInt < this.lastCountdownInt && cdInt > 0) {
        this.lastCountdownInt = cdInt;
        this.audio.playCountdownBeep(false);
      }
      countdownText = this.cd > 0 ? String(cdInt) : '';
      placeText = this.multiplayerActive ? `1 / ${1 + this.remoteRacers.size}` : '5 / 5';
      if (this.cd <= 0) {
        this.raceStatus = 'go';
        this.audio.playCountdownBeep(true);
        // Pyro spark celebration burst from both sides of the wide start line
        const stWp = this.activeTrack.waypoints[0];
        const nxWp = this.activeTrack.waypoints[1] || stWp;
        const stHdg = Math.atan2(-(nxWp.x - stWp.x), -(nxWp.z - stWp.z));
        const stRx = Math.cos(stHdg);
        const stRz = -Math.sin(stHdg);
        const stFx = -Math.sin(stHdg);
        const stFz = -Math.cos(stHdg);
        for (const side of [-16, 16]) {
          for (let si = 0; si < 6; si++) {
            const bx = stWp.x + stRx * side + stFx * 12;
            const bz = stWp.z + stRz * side + stFz * 12;
            this.emitExhaustSpark(
              bx,
              this.visualRideY + 1.4,
              bz,
              (Math.random() - 0.5) * 9,
              (Math.random() - 0.5) * 9,
              si % 2 === 0
            );
          }
        }
        this.say(this.multiplayerActive ? '🔥 انطلقوا!' : '🏁 انطلق! أقصى سرعة!', 1600);
      }
    }

    let raceTargetX: number | null = null;
    let raceTargetZ: number | null = null;
    let raceTargetDistM = 0;
    let raceTargetBearingRelRad = 0;

    const waypoints = this.activeTrack.waypoints;
    const totalWps = waypoints.length;
    const diffCfg = DIFFICULTY_CONFIGS[this.raceDifficulty];

    const calcTrackProgress = (x: number, z: number, wpIdx: number): number => {
      const clampedIdx = Math.max(1, Math.min(totalWps - 1, wpIdx));
      const target = waypoints[clampedIdx];
      return clampedIdx * 10000 - Math.hypot(target.x - x, target.z - z);
    };

    if (this.raceStatus === 'go' || this.raceStatus === 'fin') {
      if (this.raceStatus === 'go') {
        this.raceTimer += dt;
        // Record compact ghost replay sample every 0.15s
        this.ghostSampleTimer += dt;
        if (this.ghostSampleTimer >= 0.15 && this.ghostRecord.length < 900) {
          this.ghostSampleTimer = 0;
          this.ghostRecord.push({
            t: Math.round(this.raceTimer * 100) / 100,
            x: Math.round(px * 10) / 10,
            z: Math.round(pz * 10) / 10,
            h: Math.round(this.heading * 1000) / 1000,
          });
        }
        // Update translucent cyan Ghost Car along best recorded replay
        const ghostData = this.ghostReplays[this.activeTrack.id];
        if (this.ghostGroup && ghostData && ghostData.length >= 2) {
          let idx = 0;
          while (idx < ghostData.length - 2 && ghostData[idx + 1].t < this.raceTimer) idx++;
          const a = ghostData[idx];
          const b = ghostData[idx + 1];
          const span = Math.max(0.01, b.t - a.t);
          const alpha = THREE.MathUtils.clamp((this.raceTimer - a.t) / span, 0, 1);
          const gx = a.x + (b.x - a.x) * alpha;
          const gz = a.z + (b.z - a.z) * alpha;
          const gh = a.h + wrapAngle(b.h - a.h) * alpha;
          this.ghostGroup.visible = true;
          this.ghostGroup.position.set(gx, 0.05, gz);
          this.ghostGroup.rotation.y = gh;
        } else if (this.ghostGroup) {
          this.ghostGroup.visible = false;
        }
      } else if (this.ghostGroup) {
        this.ghostGroup.visible = false;
      }

      // Advance player waypoint (56m capture radius for wide boulevards + +20% Nitro burst!)
      const pTargetWp = waypoints[Math.min(totalWps - 1, this.playerWpIndex)];
      const pDistToWp = Math.hypot(pTargetWp.x - px, pTargetWp.z - pz);
      if (this.raceStatus === 'go' && this.playerWpIndex < totalWps - 1 && pDistToWp < 56) {
        this.playerWpIndex++;
        this.nitro = Math.min(100, this.nitro + 20);
        for (let si = 0; si < 8; si++) {
          const ang = (si / 8) * Math.PI * 2;
          this.emitExhaustSpark(
            px + Math.cos(ang) * 1.8,
            this.visualRideY + 0.9,
            pz + Math.sin(ang) * 1.8,
            Math.cos(ang) * 7,
            Math.sin(ang) * 7,
            true
          );
        }
        this.audio.playCheckpointChime();
        this.say(`⚡ نقطة ${this.playerWpIndex - 1}/${totalWps - 2} · +20% نيترو!`, 1400);
      }
      const playerTarget = waypoints[Math.min(totalWps - 1, this.playerWpIndex)];
      raceTargetX = playerTarget.x;
      raceTargetZ = playerTarget.z;
      raceTargetDistM = Math.round(Math.hypot(playerTarget.x - px, playerTarget.z - pz));
      const raceTargetWorldAng = Math.atan2(-(playerTarget.x - px), -(playerTarget.z - pz));
      raceTargetBearingRelRad = wrapAngle(raceTargetWorldAng - this.heading);

      const playerProgress = calcTrackProgress(px, pz, this.playerWpIndex);

      for (let i = 0; i < this.rivals.length; i++) {
        const r = this.rivals[i];
        const rxCur = r.car.group.position.x;
        const rzCur = r.car.group.position.z;
        const rWpTarget = waypoints[Math.min(totalWps - 1, r.wpIndex)];
        const dWp = Math.hypot(rWpTarget.x - rxCur, rWpTarget.z - rzCur);
        if (r.wpIndex < totalWps - 1 && dWp < 50) {
          r.wpIndex++;
        }

        // Compute smart steering target with lateral lane offset + obstacle avoidance
        const activeWp = waypoints[Math.min(totalWps - 1, r.wpIndex)];
        const prevWp = waypoints[Math.max(0, r.wpIndex - 1)];
        const segDx = activeWp.x - prevWp.x;
        const segDz = activeWp.z - prevWp.z;
        const segLen = Math.max(1, Math.hypot(segDx, segDz));
        const segUx = segDx / segLen;
        const segUz = segDz / segLen;
        const segRx = -segUz;
        const segRz = segUx;

        const avoidShift = 0;
        const desiredLane = THREE.MathUtils.clamp(
          r.laneOffset + Math.sin(this.raceTimer * 0.5 + i * 1.7) * 1.8 + avoidShift,
          -9.5,
          9.5
        );
        const aimX = activeWp.x + segRx * desiredLane;
        const aimZ = activeWp.z + segRz * desiredLane;
        const desiredHdg = Math.atan2(-(aimX - rxCur), -(aimZ - rzCur));
        const hdgErr = wrapAngle(desiredHdg - r.heading);

        // Corner speed braking & balanced rubber-banding + Nitro bursts
        r.distAlongTrack = calcTrackProgress(rxCur, rzCur, r.wpIndex);
        const gap = playerProgress - r.distAlongTrack; // positive = player is ahead
        const rubberBand = THREE.MathUtils.clamp(gap * diffCfg.aiRubberBand * 0.08, -11, 13);

        const cornerSlow = Math.abs(hdgErr) > 0.28 ? diffCfg.aiCornerBrake * 0.62 : Math.abs(hdgErr) > 0.14 ? 0.85 : 1.0;

        r.nitroCooldown = Math.max(0, r.nitroCooldown - dt);
        if (r.nitroTimer > 0) {
          r.nitroTimer = Math.max(0, r.nitroTimer - dt);
        } else if (
          this.raceStatus === 'go' &&
          r.nitroCooldown <= 0 &&
          Math.abs(hdgErr) < 0.12 &&
          gap > 25 &&
          Math.random() < diffCfg.aiNitroChance * dt * 0.45
        ) {
          r.nitroTimer = 2.0 + Math.random() * 1.2;
          r.nitroCooldown = 7.5 + Math.random() * 4;
        }
        const rivalNitro = r.nitroTimer > 0;
        const tg = Math.max(14, (r.baseSpeed + rubberBand) * cornerSlow * (rivalNitro ? 1.18 : 1.0));

        const prevV = r.v;
        r.v += (tg - r.v) * Math.min(1, dt * (rivalNitro ? 1.7 : 1.05));
        const rAccel = (r.v - prevV) / Math.max(0.005, dt);
        r.vxOff *= Math.exp(-dt * 3.5);
        r.spin *= Math.exp(-dt * 5.0);

        const maxTurn = 1.95 * Math.min(1, r.v / 6);
        const turnStep = THREE.MathUtils.clamp(hdgErr * 3.6, -maxTurn, maxTurn);
        r.heading = wrapAngle(r.heading + turnStep * dt);

        const rfx = -Math.sin(r.heading);
        const rfz = -Math.cos(r.heading);
        const rRx = Math.cos(r.heading);
        const rRz = -Math.sin(r.heading);
        const rNextX = r.car.group.position.x + (rfx * r.v + r.vxOff) * dt;
        const rNextZ = r.car.group.position.z + rfz * r.v * dt;
        r.car.group.position.x = rNextX;
        r.car.group.position.z = rNextZ;
        const rTargetY = this.roadElevationAt(rNextX, rNextZ, r.car.group.position.y);
        r.car.group.position.y = THREE.MathUtils.damp(r.car.group.position.y, rTargetY, 20, dt);

        // Slope pitch/roll & gravity speed effect on rival AI cars too!
        const rHalfLen = Math.max(1.6, getCarTargetLength(r.spec) * 0.44 * CAR_SCALE);
        const rHalfW = Math.max(0.85, r.spec.width * 0.48 * CAR_SCALE);
        const rFrontY = this.roadElevationAt(rNextX + rfx * rHalfLen, rNextZ + rfz * rHalfLen, rTargetY);
        const rRearY = this.roadElevationAt(rNextX - rfx * rHalfLen, rNextZ - rfz * rHalfLen, rTargetY);
        const rRightY = this.roadElevationAt(rNextX + rRx * rHalfW, rNextZ + rRz * rHalfW, rTargetY);
        const rLeftY = this.roadElevationAt(rNextX - rRx * rHalfW, rNextZ - rRz * rHalfW, rTargetY);
        const rGroundPitch = THREE.MathUtils.clamp(Math.atan2(rFrontY - rRearY, rHalfLen * 2), -0.34, 0.34);
        const rGroundRoll = THREE.MathUtils.clamp(Math.atan2(rRightY - rLeftY, rHalfW * 2), -0.22, 0.22);
        // Apply physical slope gravity to rival momentum
        r.v = Math.max(8, r.v - 9.81 * Math.sin(rGroundPitch) * dt * 0.65);

        r.steer = THREE.MathUtils.damp(r.steer, THREE.MathUtils.clamp(turnStep * 0.25, -0.45, 0.45), 9, dt);
        r.pitch = THREE.MathUtils.damp(r.pitch, THREE.MathUtils.clamp(rAccel * 0.0028 + Math.sin(rGroundPitch) * 0.04, -0.06, 0.06), 7, dt);
        r.roll = THREE.MathUtils.damp(r.roll, THREE.MathUtils.clamp(-turnStep * 0.042 - Math.sin(rGroundRoll) * 0.05, -0.065, 0.065), 7, dt);

        r.car.group.rotation.order = 'YXZ';
        r.car.group.rotation.x = THREE.MathUtils.damp(r.car.group.rotation.x, rGroundPitch, 10, dt);
        r.car.group.rotation.y = r.heading + r.spin;
        r.car.group.rotation.z = THREE.MathUtils.damp(r.car.group.rotation.z, rGroundRoll, 10, dt);
        r.car.bodyTiltGroup.rotation.x = r.pitch;
        r.car.bodyTiltGroup.rotation.z = r.roll;
        const rTail = rAccel < -3.0 ? 5.8 : 1.7;
        r.car.tailMaterial.emissiveIntensity = rTail;
        r.car.setTailGlow?.(rAccel < -3.0 ? 4.8 : 0.4);
        for (let fi = 0; fi < r.car.flames.length; fi++) {
          const fl = r.car.flames[fi];
          fl.visible = rivalNitro;
          if (rivalNitro) fl.scale.set(0.85, 0.8 + Math.random() * 0.8, 0.85);
        }

        // Player vs Rival mass-weighted OBB collision impulse
        if (r.car.group.visible) {
          const rxp = r.car.group.position.x;
          const rzp = r.car.group.position.z;
          if (Math.abs(px - rxp) < 8 && Math.abs(pz - rzp) < 8) {
            const rhw = r.spec.width * 0.62 * CAR_SCALE;
            const rhl = Math.max(1.4, getCarTargetLength(r.spec) * 0.48 * CAR_SCALE);
            const hit = this.resolveOBB(px, pz, carHalfW, carHalfLen, this.heading, rxp, rzp, rhw, rhl, r.heading + r.spin);
            if (hit) {
              const mPlayer = Math.max(500, effSpec.massKg);
              const mRival = Math.max(500, r.spec.massKg);
              const invP = 1 / mPlayer;
              const invR = 1 / mRival;
              const invSum = invP + invR;
              const pShare = invP / invSum;
              const rShare = invR / invSum;
              px += hit.nx * hit.pen * pShare;
              pz += hit.nz * hit.pen * pShare;
              r.car.group.position.x -= hit.nx * hit.pen * rShare;
              r.car.group.position.z -= hit.nz * hit.pen * rShare;

              const relVx = this.vx - (rfx * r.v + r.vxOff);
              const relVz = this.vz - rfz * r.v;
              const relVn = relVx * hit.nx + relVz * hit.nz;
              if (relVn < 0) {
                const jMag = (-(1 + 0.34) * relVn) / invSum;
                this.vx += hit.nx * jMag * invP;
                this.vz += hit.nz * jMag * invP;
                r.vxOff -= hit.nx * jMag * invR * 0.9;
                r.v = Math.max(6, r.v - jMag * invR * 0.38);
                r.spin += THREE.MathUtils.clamp(-hit.nx * (jMag * invR) * 0.04, -0.4, 0.4);
                const rivalArm = ((rxp - px) * hit.nz - (rzp - pz) * hit.nx) / Math.max(1, carHalfLen);
                this.angularVel -= THREE.MathUtils.clamp(rivalArm * Math.abs(relVn) * 0.08 * (pShare * 2), -1.8, 1.8);
                this.rollVel += THREE.MathUtils.clamp((hit.nx * Math.cos(this.heading) - hit.nz * Math.sin(this.heading)) * Math.abs(relVn) * 0.04, -0.8, 0.8);
                this.crash(Math.min(1.4, Math.abs(relVn) / 36 + 0.25), (px + rxp) * 0.5, (pz + rzp) * 0.5);
              }
            }
          }
        }

        // Fix double CAR_SCALE on rival wheels when w.actualRadius is absent
        const rBaseWrM = r.spec.wheelRadius;
        const rWheels = r.car.wheels;
        for (let wi = 0; wi < rWheels.length; wi++) {
          const w = rWheels[wi];
          const effRwr = (w.actualRadius || rBaseWrM) * CAR_SCALE;
          w.spinGroup.rotation.x = (w.spinGroup.rotation.x - (r.v * dt) / Math.max(0.14, effRwr)) % (Math.PI * 2);
          w.blurDisc.visible = false;
          w.blurMat.opacity = 0;
          const isRCenterFront = w.isFront && (r.spec.wheelCount === 3 || Math.abs(w.xLocal) < 0.08);
          const rCamber = -r.roll * (isRCenterFront ? 0.18 : 0.32);
          if (w.isFront) {
            const isInner = w.side * -r.steer > 0;
            const ackermann = !isRCenterFront && Math.abs(r.steer) > 0.02 ? (isInner ? 1.14 : 0.86) : 1.0;
            w.steerPivot.rotation.y = r.steer * ackermann;
            w.suspPivot.rotation.z = (isRCenterFront ? 0 : w.side * 0.015) + w.steerPivot.rotation.y * 0.048 + rCamber;
          } else {
            w.suspPivot.rotation.z = w.side * 0.016 + rCamber * 0.75;
          }
        }
      }

      let aheadCount = 0;
      if (this.multiplayerActive) {
        this.remoteRacers.forEach((entry) => {
          const rDist = Math.hypot(entry.targetX - px, entry.targetZ - pz);
          if (rDist > 1) {
            const fin = waypoints[totalWps - 1];
            const dMe = Math.hypot(fin.x - px, fin.z - pz);
            const dThem = Math.hypot(fin.x - entry.targetX, fin.z - entry.targetZ);
            if (dThem < dMe) aheadCount++;
          }
        });
        placeText = `${1 + aheadCount} / ${1 + this.remoteRacers.size}`;
      } else {
        for (let i = 0; i < this.rivals.length; i++) {
          if (this.rivals[i].distAlongTrack > playerProgress) aheadCount++;
        }
        placeText = `${1 + aheadCount} / 5`;
      }
      const pos = 1 + aheadCount;
      if (this.raceStatus === 'go' && this.raceTimer > 1.5 && pos === 1 && this.lastRacePos > 1) {
        this.say('🔥 تصدرت السباق! واصل!', 1600);
      }
      this.lastRacePos = pos;
      timerText = `${this.raceTimer.toFixed(1)} ث`;

      const finWp = waypoints[totalWps - 1];
      if (
        this.raceStatus === 'go' &&
        this.playerWpIndex >= totalWps - 1 &&
        Math.hypot(finWp.x - px, finWp.z - pz) < 56
      ) {
        this.raceStatus = 'fin';
        this.finTimer = 5.0;
        // Celebratory finish-line gold/cyan spark fountain
        for (let si = 0; si < 18; si++) {
          const ang = (si / 18) * Math.PI * 2;
          this.emitExhaustSpark(
            px + Math.cos(ang) * 2.2,
            this.visualRideY + 1.2,
            pz + Math.sin(ang) * 2.2,
            Math.cos(ang) * 9,
            Math.sin(ang) * 9,
            si % 2 === 0
          );
        }
        if (this.multiplayerActive) {
          this.audio.playRewardFanfare();
          this.say('🏁 وصلت لخط النهاية!', 4500);
          this.onMultiplayerFinish?.(Math.round(this.raceTimer * 1000));
        } else {
          const isNewRecord = pos === 1 && (this.bestRaceTime === null || this.raceTimer < this.bestRaceTime);
          if (isNewRecord) {
            this.bestRaceTime = this.raceTimer;
            if (this.ghostRecord.length >= 4) {
              this.ghostReplays[this.activeTrack.id] = [...this.ghostRecord];
              this.onSaveGhost?.(this.activeTrack.id, this.ghostRecord);
            }
          } else if (!this.ghostReplays[this.activeTrack.id] && this.ghostRecord.length >= 4) {
            this.ghostReplays[this.activeTrack.id] = [...this.ghostRecord];
            this.onSaveGhost?.(this.activeTrack.id, this.ghostRecord);
          }
          const reward = computeRaceRewardEgp(this.activeTrack, this.raceDifficulty, pos, isNewRecord);
          const raceXp = pos === 1 ? 260 : pos === 2 ? 170 : 100;
          this.xp += raceXp;
          this.onXpGain?.(raceXp);
          this.audio.playRewardFanfare();
          this.say(`🏁 المركز ${pos} — ربحت ${reward.total.toLocaleString('en-US')} رصيد!`, 5500);
          this.onRaceComplete?.({
            trackId: this.activeTrack.id,
            trackNameAr: this.activeTrack.nameAr,
            difficulty: this.raceDifficulty,
            position: pos,
            timeSec: this.raceTimer,
            isNewRecord,
            baseReward: reward.baseReward,
            difficultyBonus: reward.difficultyBonus,
            recordBonus: reward.recordBonus,
            totalEgp: reward.total,
          });
        }
      }
      if (this.raceStatus === 'fin') {
        this.finTimer -= dt;
        if (this.finTimer <= 0) {
          this.raceStatus = 'free';
          for (let i = 0; i < this.rivals.length; i++) {
            this.rivals[i].car.group.visible = false;
            this.rivals[i].car.flames.forEach((fl) => (fl.visible = false));
          }
          placeText = 'تجول حر';
          timerText = '';
        }
      }
    }

    // Active Governorate Mission Logic & 3D Glowing Beacon
    let missionHud: HudState['activeMission'] = null;
    if (this.activeMission) {
      const m = this.activeMission;
      this.missionTimeLeft = Math.max(0, this.missionTimeLeft - dt);
      const cp = m.checkpoints[Math.min(m.checkpoints.length - 1, this.missionCpIndex)];
      const distCp = Math.hypot(cp.x - px, cp.z - pz);
      const worldAng = Math.atan2(-(cp.x - px), -(cp.z - pz));
      const relAng = wrapAngle(worldAng - this.heading);

      this.beaconGroup.visible = true;
      this.beaconGroup.position.set(cp.x, 0, cp.z);
      this.beaconRing.rotation.z = now * 1.8;
      const pulse = 0.92 + Math.sin(now * 5.2) * 0.14;
      this.beaconRing.scale.setScalar(pulse);
      this.beaconMatPillar.color.setHex(0xffd24a);
      this.beaconMatRing.color.setHex(0xffe066);

      if (distCp < 36) {
        if (this.missionCpIndex >= m.checkpoints.length - 1) {
          const isReplay = this.completedMissionIds.has(m.id);
          const rewardEgp = isReplay ? m.replayRewardEgp : m.rewardEgp;
          const mXp = isReplay ? 120 : 280;
          this.xp += mXp;
          this.onXpGain?.(mXp);
          this.completedMissionIds.add(m.id);
          this.audio.playRewardFanfare();
          this.say(`🎉 اكتملت المهمة! ربحت ${rewardEgp.toLocaleString('en-US')} رصيد`, 4500);
          this.onMissionComplete?.({
            missionId: m.id,
            titleAr: m.titleAr,
            success: true,
            rewardEgp,
            timeLeftSec: this.missionTimeLeft,
            isReplay,
          });
          this.activeMission = null;
          this.beaconGroup.visible = false;
        } else {
          this.missionCpIndex++;
          this.audio.playCheckpointChime();
          const nextCp = m.checkpoints[this.missionCpIndex];
          this.say(`✓ ${cp.labelAr} · التالي: ${nextCp.labelAr}`, 2200);
        }
      } else if (this.missionTimeLeft <= 0) {
        this.say('⏱ انتهى وقت المهمة! حاول مرة أخرى', 3500);
        this.onMissionComplete?.({
          missionId: m.id,
          titleAr: m.titleAr,
          success: false,
          rewardEgp: 0,
          timeLeftSec: 0,
          isReplay: this.completedMissionIds.has(m.id),
        });
        this.activeMission = null;
        this.beaconGroup.visible = false;
      }

      if (this.activeMission) {
        const isReplayNow = this.completedMissionIds.has(m.id);
        missionHud = {
          id: m.id,
          titleAr: m.titleAr,
          checkpointIndex: this.missionCpIndex,
          checkpointTotal: m.checkpoints.length,
          targetLabelAr: cp.labelAr,
          targetX: cp.x,
          targetZ: cp.z,
          distanceM: Math.round(distCp),
          bearingRelRad: relAng,
          timeLeftSec: this.missionTimeLeft,
          rewardEgp: isReplayNow ? m.replayRewardEgp : m.rewardEgp,
        };
      }
    } else if (this.raceStatus === 'go' && raceTargetX !== null && raceTargetZ !== null) {
      this.beaconGroup.visible = true;
      this.beaconGroup.position.set(raceTargetX, 0, raceTargetZ);
      this.beaconRing.rotation.z = now * 2.2;
      const pulse = 0.94 + Math.sin(now * 6) * 0.14;
      this.beaconRing.scale.setScalar(pulse);
      this.beaconMatPillar.color.setHex(0x38bdf8);
      this.beaconMatRing.color.setHex(0x7dd3fc);
    } else {
      this.beaconGroup.visible = false;
    }

    // Update 3D Race Checkpoint Arch, Checkered Start/Finish Gantry & Countdown Signal Pods
    if (this.raceArchGroup && this.finishArchGroup && this.raceArchMat) {
      const showRaceGates = (this.raceStatus === 'cd' || this.raceStatus === 'go' || this.raceStatus === 'fin') && waypoints.length >= 2;
      if (showRaceGates) {
        const showStartLights = this.raceStatus === 'cd' || (this.raceStatus === 'go' && this.raceTimer < 2.2);
        if (showStartLights) {
          const stWpG = waypoints[0];
          const nxWpG = waypoints[1];
          const stHdg = Math.atan2(-(nxWpG.x - stWpG.x), -(nxWpG.z - stWpG.z));
          const gx = stWpG.x - Math.sin(stHdg) * 16;
          const gz = stWpG.z - Math.cos(stHdg) * 16;
          this.finishArchGroup.visible = true;
          this.finishArchGroup.position.set(gx, this.roadElevationAt(gx, gz, 0), gz);
          this.finishArchGroup.rotation.y = stHdg;
          const litCount = this.raceStatus === 'cd' ? Math.max(0, Math.min(5, Math.ceil(4.2 - this.cd))) : 5;
          for (let li = 0; li < this.startLightMats.length; li++) {
            if (this.raceStatus === 'go') {
              this.startLightMats[li].color.setHex(0x22c55e);
            } else {
              this.startLightMats[li].color.setHex(li < litCount ? 0xff1e22 : 0x260808);
            }
          }
        } else {
          const finWpG = waypoints[waypoints.length - 1];
          const prevFinWp = waypoints[waypoints.length - 2];
          const finHdg = Math.atan2(-(finWpG.x - prevFinWp.x), -(finWpG.z - prevFinWp.z));
          this.finishArchGroup.visible = true;
          this.finishArchGroup.position.set(finWpG.x, this.roadElevationAt(finWpG.x, finWpG.z, 0), finWpG.z);
          this.finishArchGroup.rotation.y = finHdg;
          for (let li = 0; li < this.startLightMats.length; li++) {
            this.startLightMats[li].color.setHex(0xfbbf24);
          }
        }

        const isLastLeg = this.playerWpIndex >= waypoints.length - 1;
        if (this.raceStatus === 'go' && !isLastLeg) {
          const cpCur = waypoints[this.playerWpIndex];
          const cpPrev = waypoints[Math.max(0, this.playerWpIndex - 1)];
          const cpHdg = Math.atan2(-(cpCur.x - cpPrev.x), -(cpCur.z - cpPrev.z));
          this.raceArchGroup.visible = true;
          this.raceArchGroup.position.set(cpCur.x, this.roadElevationAt(cpCur.x, cpCur.z, 0), cpCur.z);
          this.raceArchGroup.rotation.y = cpHdg;
          this.raceArchMat.opacity = 0.68 + Math.sin(now * 8) * 0.25;
        } else {
          this.raceArchGroup.visible = false;
        }
      } else {
        this.raceArchGroup.visible = false;
        this.finishArchGroup.visible = false;
      }
    }

    // Roadside Fuel Station Auto-Refuel, Full Repair & Car Wash
    for (let fsi = 0; fsi < this.city.fuelStations.length; fsi++) {
      const fs = this.city.fuelStations[fsi];
      const dx = px - fs.x;
      const dz = pz - fs.z;
      if (dx * dx + dz * dz < fs.radius * fs.radius) {
        if (this.fuel < 99.6 || this.nitro < 99.6 || this.carHealth < 99.5 || this.carDust > 2) {
          this.fuel = Math.min(100, this.fuel + dt * 65);
          this.nitro = Math.min(100, this.nitro + dt * 50);
          this.carHealth = Math.min(100, this.carHealth + dt * 80);
          if (this.carHealth > 99.5) this.repairPlayerCar();
          this.carDust = Math.max(0, this.carDust - dt * 110);
          this.playerCar?.setDust(this.carDust / 100);
          if (now - this.lastRefuelToastAt > 2.6) {
            this.lastRefuelToastAt = now;
            this.say(`⛽🔧🚿 تم التزويد والإصلاح وغسيل السيارة — ${fs.nameAr}`, 2300);
          }
        }
        break;
      }
    }

    this.radarFlash = THREE.MathUtils.damp(this.radarFlash, 0, 7.5, dt);

    const playerSpeedKmh = sv * 3.6;
    if (Math.abs(this.visualRideY) < 4.0) {
      for (let cpi = 0; cpi < this.city.checkpoints.length; cpi++) {
        const cp = this.city.checkpoints[cpi];
        const dx = px - cp.x;
        const dz = pz - cp.z;
        if (dx * dx + dz * dz < 38 * 38) {
          const prevHit = this.checkpointCooldowns.get(cpi) ?? -20;
          if (now - prevHit > 11) {
            this.checkpointCooldowns.set(cpi, now);
            if (playerSpeedKmh > this.radarBestKmh) {
              this.radarBestKmh = Math.round(playerSpeedKmh);
              this.onRadarBest?.(this.radarBestKmh);
              this.xp += 60;
              this.onXpGain?.(60);
            }
            if (playerSpeedKmh > cp.speedLimit) {
              this.triggerPolicePursuit('radar', playerSpeedKmh, cp.nameAr);
            } else {
              this.say(`🚓 ${cp.nameAr} · مرور آمن ✓`, 1900);
            }
          }
          break;
        }
      }
    }

    // No city traffic loop active when cities are removed
    const activeChasers = 0;
    const minPoliceDist = 9999;

    this.pursuitCount = activeChasers;
    if (this.wantedLevel > 0) {
      if (minPoliceDist < 240) {
        this.pursuitTimer = Math.max(this.pursuitTimer, 16);
      } else {
        this.pursuitTimer -= dt;
      }
      if (this.pursuitTimer <= 0) {
        this.wantedLevel = 0;
        this.pursuitCount = 0;
        this.radarSpeedKmh = 0;
        this.audio.updateSiren(false, 0);
        this.say('✅ تم الإفلات من مطاردة الشرطة!', 2400);
      } else {
        const proximity = THREE.MathUtils.clamp(1 - minPoliceDist / 260, 0.12, 1);
        this.audio.updateSiren(true, proximity);
      }
    } else {
      this.audio.updateSiren(false, 0);
    }

    // 3D Police Chase Helicopter (active overhead when wantedLevel >= 2)
    this.heliActive = this.wantedLevel >= 2;
    this.audio.updateHelicopterAudio(this.heliActive);
    if (this.heliGroup && this.heliGroundPool && this.heliMainRotor && this.heliTailRotor) {
      this.heliGroup.visible = this.heliActive;
      this.heliGroundPool.visible = this.heliActive;
      if (this.heliActive) {
        this.heliOrbitAngle += dt * 0.48;
        const hx = px + Math.sin(this.heliOrbitAngle) * 26 - Math.sin(this.heading) * 14;
        const hz = pz + Math.cos(this.heliOrbitAngle) * 26 - Math.cos(this.heading) * 14;
        const hy = this.visualRideY + 34 + Math.sin(now * 1.4) * 2.5;
        this.heliGroup.position.lerp(this._v3a.set(hx, hy, hz), Math.min(1, dt * 3.2));
        this.heliGroup.lookAt(px, this.visualRideY + 1, pz);
        this.heliGroup.rotation.x += 0.14;
        this.heliMainRotor.rotation.y += dt * 28;
        this.heliTailRotor.rotation.x += dt * 34;
        const flash = Math.floor(now * 8) % 2 === 0;
        if (this.heliBeaconR && this.heliBeaconB) {
          this.heliBeaconR.color.setHex(flash ? 0xff1122 : 0x33080a);
          this.heliBeaconB.color.setHex(!flash ? 0x11aaff : 0x081a33);
        }
        const poolX = px + Math.sin(now * 1.2) * 3.5;
        const poolZ = pz + Math.cos(now * 1.2) * 3.5;
        this.heliGroundPool.position.set(poolX, this.visualRideY + 0.14, poolZ);
        if (this.heliSpotCone) {
          this.heliSpotCone.visible = this.dayCycleNightBlend > 0.12 || this.dayCycleGoldenBlend > 0.35;
        }
      }
    }

    this.playerCar.group.position.x = px;
    this.playerCar.group.position.z = pz;

    // Gears & RPM coupled directly to actual gear ratios & wheel speed (authentic RPM drop on every upshift!)
    const gear: string | number = this.vf < -0.5 ? 'R' : this.currentGearNum;
    const redline = effSpec.redlineRpm;
    const effectiveRpmSpeed = Math.max(Math.abs(this.vf), maxDrivenWheelSpeed * 0.86);
    const wheelRpmNorm =
      gear === 'R'
        ? Math.min(0.85, Math.abs(this.vf) / 14)
        : THREE.MathUtils.clamp(effectiveRpmSpeed / activeGearRedlineMs, 0, 1.02);
    this.downshiftBlip = Math.max(0, this.downshiftBlip - dt * 3.2);
    const uphillRpmLoad = Math.max(0, sinSlopePitch) * 460;
    const revIdle = effSpec.engineType === 'ev_metro' ? 0 : 880;
    const revSlipAdd = gas ? (effSpec.engineType === 'ev_metro' ? 220 : 340 + uphillRpmLoad) : 0;
    const targetRpm = Math.min(
      redline * 1.02,
      revIdle + wheelRpmNorm * (redline - revIdle - 120) + revSlipAdd + this.downshiftBlip * 1150
    );
    this.rpm = THREE.MathUtils.damp(this.rpm, targetRpm, gas ? 14.0 : 10.5, dt);

    // Exhaust backfire pop, turbo blow-off & downshift rev-match crackle
    const upshift = typeof gear === 'number' && typeof this.prevGear === 'number' && gear > this.prevGear && gas;
    const downshift = typeof gear === 'number' && typeof this.prevGear === 'number' && gear < this.prevGear && sv > 8;
    const liftOffPop = this.prevGas && !gas && this.rpm > redline * 0.64 && sv > 14;
    const engKind = effSpec.engineType;
    const isTurboEng =
      engKind === 'diesel_turbo' ||
      engKind === 'i6_tt' ||
      engKind === 'v6_tt' ||
      engKind === 'flat6' ||
      engKind === 'v8_sc' ||
      (this.playerUpgrades.turboTier ?? 0) > 0;

    if (upshift) {
      this.shiftKick = engKind === 'ev_metro' ? 0.14 : 0.45;
      if (engKind !== 'ev_metro') {
        this.shiftCutTimer = 0.075;
        this.backfireTimer = 0.11;
        this.audio.playShiftPop(0.75);
        if (isTurboEng) this.audio.playTurboBlowOff(0.7);
      }
    } else if (downshift) {
      this.downshiftBlip = 1.0;
      if (engKind !== 'ev_metro' && engKind !== 'tuktuk_2s' && now - this.lastCrackleAt > 1.2) {
        this.lastCrackleAt = now;
        this.backfireTimer = 0.09;
        this.audio.playExhaustCrackle(3);
      }
    } else if (liftOffPop && engKind !== 'ev_metro') {
      this.backfireTimer = 0.085;
      if (isTurboEng) {
        this.audio.playTurboBlowOff(0.55);
      }
      if (now - this.lastCrackleAt > 1.35) {
        this.lastCrackleAt = now;
        this.audio.playExhaustCrackle(2);
      } else {
        this.audio.playShiftPop(0.45);
      }
    } else if (
      engKind !== 'ev_metro' &&
      effSpec.wheelCount !== 3 &&
      !isAwd4x4 &&
      this.backfireTimer <= 0 &&
      ((!gas && !brk && this.rpm > redline * 0.66 && sv > 18 && Math.random() < dt * 2.2) ||
        (gas && !nt && this.currentGearNum === gearCount && rpmFrac > 0.96 && Math.random() < dt * 5.2))
    ) {
      // Sustained overrun deceleration crackle & redline rev-limiter pops
      this.backfireTimer = 0.065;
    }
    this.prevGear = gear;
    this.prevGas = gas;
    this.backfireTimer = Math.max(0, this.backfireTimer - dt);
    this.shiftKick = THREE.MathUtils.damp(this.shiftKick, 0, 9, dt);

    const bfActive = !nt && engKind !== 'ev_metro' && this.backfireTimer > 0;
    const bfs = this.playerCar.backfireFlashes;
    for (let bi = 0; bi < bfs.length; bi++) {
      const bf = bfs[bi];
      bf.visible = bfActive && Math.random() > 0.22;
      if (bf.visible) {
        bf.scale.set(0.8 + Math.random() * 0.6, 0.7 + Math.random() * 0.85, 0.8 + Math.random() * 0.6);
      }
    }

    const speedKmh = sv * 3.6;
    if (this.camMode === 2) {
      this.dashCluster.update(speedKmh, this.rpm, redline, gear);
    }
    const surfaceAudioKind: 'asphalt' | 'sand' | 'wet' =
      onSand ? 'sand' : this.roadWetness > 0.15 ? 'wet' : 'asphalt';
    this.audio.update(
      this.rpm,
      driveThrottle,
      nt,
      this.airHeight > 0.14 ? 0 : isDrifting ? Math.min(1, slipSpeed / 14) : 0,
      this.airHeight <= 0.14 && brk && !gas,
      sv,
      surfaceAudioKind,
      this.roadWetness,
      {
        redlineRpm: redline,
        isCockpit: this.camMode === 2,
        tuningStage: this.playerUpgrades.engineStage ?? 0,
        turboTier: this.playerUpgrades.turboTier ?? 0,
        shiftCut: this.shiftCutTimer > 0,
        airborne: this.airHeight > 0.14,
      }
    );

    const overheadCeil = this.city?.getCeilingY ? this.city.getCeilingY(px, pz, this.visualRideY) : null;
    this.inTunnel = overheadCeil !== null && overheadCeil - this.visualRideY < 11.5;
    this.tunnelEchoSmooth = THREE.MathUtils.damp(this.tunnelEchoSmooth, this.inTunnel ? 0.85 : 0.0, 5.5, dt);
    this.audio.setTunnelEcho(this.tunnelEchoSmooth);

    // Urban Speed Bumps (realistic front-then-rear axle suspension jolt & deep damper thump)
    if (this.speedBumpCooldown > 0) this.speedBumpCooldown -= dt;
    else if (this.city.speedBumps && sv > 4 && this.visualRideY < 1.2) {
      for (let bi = 0; bi < this.city.speedBumps.length; bi++) {
        const b = this.city.speedBumps[bi];
        const bdx = px - b.x;
        const bdz = pz - b.z;
        if (bdx * bdx + bdz * bdz < b.radius * b.radius) {
          this.speedBumpCooldown = 0.72;
          const jolt = Math.min(1.9, sv * 0.064) * (1 - massNorm * 0.22);
          // Front axle hits first (nose lifts smoothly: +pitchVel), then rear axle follows after wheelbase travel delay
          this.heaveVel += jolt * 0.85;
          this.pitchVel += jolt * 0.18;
          this.camBumpVel += jolt * 0.34;
          this.camBumpPitchVel += jolt * 0.042;
          this.rearBumpJolt = jolt;
          this.rearBumpTimer = THREE.MathUtils.clamp(axleSpan / Math.max(4, sv), 0.06, 0.45);
          this.audio.playSuspensionThump(Math.min(1.0, 0.30 + sv / 44));
          break;
        }
      }
    }

    // Neon Speed Trap & Drift Challenge Gates (EGP + XP rewards)
    if (this.city.challengeGates) {
      for (let gi = 0; gi < this.city.challengeGates.length; gi++) {
        const g = this.city.challengeGates[gi];
        const cd = this.gateCooldowns.get(g.id) ?? 0;
        if (cd > 0) {
          this.gateCooldowns.set(g.id, cd - dt);
          continue;
        }
        const gdx = px - g.x;
        const gdz = pz - g.z;
        if (gdx * gdx + gdz * gdz < 11 * 11 && this.visualRideY < 2.2) {
          if (g.kind === 'speed' && speedKmh >= g.targetVal) {
            this.gateCooldowns.set(g.id, 18);
            const bonus = 1500 + Math.round((speedKmh - g.targetVal) * 20);
            this.onEarnEgp?.(bonus, g.labelAr);
            this.xp += 85;
            this.onXpGain?.(85);
            this.audio.playCheckpointChime();
            this.say(`⚡ ${g.labelAr} · ${Math.round(speedKmh)} كم/س (+${bonus.toLocaleString('en-US')} رصيد)`, 2600);
          } else if (g.kind === 'drift' && (isDrifting || slipSpeed > 5.5)) {
            this.gateCooldowns.set(g.id, 18);
            const bonus = 1800;
            this.onEarnEgp?.(bonus, g.labelAr);
            this.xp += 95;
            this.onXpGain?.(95);
            this.audio.playCheckpointChime();
            this.say(`🔥 ${g.labelAr} ناجح! (+${bonus.toLocaleString('en-US')} رصيد)`, 2600);
          }
        }
      }
    }

    // Smoothly interpolate live multiplayer friend cars on the track & spin/steer their wheels
    if (this.remoteRacers.size > 0) {
      const k = 1 - Math.exp(-dt * 14);
      const remoteNow = performance.now();
      this.remoteRacers.forEach((entry) => {
        if (entry.car.group.parent !== this.scene) {
          this.scene.add(entry.car.group);
        }
        entry.car.group.visible = true;
        entry.label.visible = true;
        if (!Number.isFinite(entry.targetX) || !Number.isFinite(entry.targetY) || !Number.isFinite(entry.targetZ)) {
          return;
        }
        const gp = entry.car.group.position;
        const prevX = gp.x;
        const prevZ = gp.z;
        // Dead-reckon from the last packet (up to 0.45 s) so the car keeps gliding between 5 Hz updates
        // instead of lurching forward on every packet.
        const age = Math.min(0.45, Math.max(0, (remoteNow - entry.recvAtMs) / 1000));
        const aimX = entry.targetX + entry.velX * age;
        const aimZ = entry.targetZ + entry.velZ * age;
        gp.x += (aimX - gp.x) * k;
        gp.y += (entry.targetY - gp.y) * k;
        gp.z += (aimZ - gp.z) * k;
        const dh = wrapAngle(entry.targetHeading - entry.car.group.rotation.y);
        entry.car.group.rotation.y += dh * k;

        const rHdg = entry.car.group.rotation.y;
        const fwdDist = (gp.x - prevX) * -Math.sin(rHdg) + (gp.z - prevZ) * -Math.cos(rHdg);
        const estSpeed = Math.abs(fwdDist / Math.max(0.004, dt));
        const steerTarget = THREE.MathUtils.clamp(dh * 0.55, -0.42, 0.42);
        const mWheels = entry.car.wheels;
        for (let wi = 0; wi < mWheels.length; wi++) {
          const w = mWheels[wi];
          const effWr = (w.actualRadius || 0.34) * CAR_SCALE;
          w.spinGroup.rotation.x = (w.spinGroup.rotation.x - fwdDist / effWr) % (Math.PI * 2);
          w.blurDisc.visible = false;
          w.blurMat.opacity = 0;
          if (w.isFront) {
            w.steerPivot.rotation.y = THREE.MathUtils.damp(w.steerPivot.rotation.y, steerTarget, 10, dt);
          }
        }
      });
    }

    if (this.traffic) {
      const trafficActive =
        !this.multiplayerActive &&
        !this.roomShowcaseActive &&
        !this.showroomMode &&
        !this.photoMode &&
        this.raceStatus === 'free' &&
        !this.activeMission;
      const trafficBeam = THREE.MathUtils.clamp(
        this.dayCycleNightBlend * 1.0 + this.dayCycleGoldenBlend * 0.45 + this.rainIntensity * 0.5,
        0,
        1
      );
      this.traffic.update(
        dt,
        { x: px, z: pz, vx: this.vx, vz: this.vz, heading: this.heading, speed: this.vf },
        trafficActive,
        trafficBeam
      );
    }

    // Everyone else: stand on the road surface; skip per-wheel raycasts on mobile & distant cars for zero CPU spikes
    for (let i = 0; i < this.rivals.length; i++) {
      const rPos = this.rivals[i].car.group.position;
      const distSq = (rPos.x - px) * (rPos.x - px) + (rPos.z - pz) * (rPos.z - pz);
      this.seatCar(this.rivals[i].car, dt, !isMob && distSq < 4225);
    }
    this.remoteRacers.forEach((entry) => {
      const fPos = entry.car.group.position;
      const distSq = (fPos.x - px) * (fPos.x - px) + (fPos.z - pz) * (fPos.z - pz);
      this.seatCar(entry.car, dt, !isMob && distSq < 4225);
    });

    // City update & Sun follow (texel-snapped when shadows are active to prevent shadow shimmer)
    const reflectionStrength = this.roadWetness * 0.35;
    // City maintenance mostly checks roadside instance visibility and wet-road material state.
    // Run it at 10 Hz instead of every render frame; the scene itself still renders every frame
    // with unchanged models, materials, lighting, and camera quality.
    this.cityMaintenanceTimer += dt;
    // 20 Hz on desktop keeps raindrop puddle ripples & harbor neon shimmer silky smooth; 10 Hz on mobile stays lean
    if (this.cityMaintenanceTimer >= (isMob ? 0.1 : 0.05)) {
      const cityDt = this.cityMaintenanceTimer;
      this.cityMaintenanceTimer = 0;
      this.city.update(cityDt, now, reflectionStrength, px, pz, this.roadWetness);
      this.skidMarks.setWetness(this.roadWetness);
    }
    this.updateMonster(dt, px, pz);
    this.coins ||= createCoinTrail(this.scene);
    const coinsGot = this.coins.update(dt, px, this.visualRideY, pz);
    if (coinsGot > 0) {
      const amount = coinsGot * COIN_VALUE_EGP;
      this.onEarnEgp?.(amount, 'عملة ذهب');
      this.nitro = Math.min(100, this.nitro + 6 * coinsGot);
      this.audio.playCheckpointChime();
      this.say(`🪙 +${amount} رصيد`, 900);
    }
    this.horizon?.update(px, pz, this._sunDir);
    const texelWorldStep =
      this.sunLight.castShadow && this.currentShadowMapSize > 0
        ? (this.sunLight.shadow.camera.right * 2) / this.currentShadowMapSize
        : 0.5;
    const snapX = Math.round(px / texelWorldStep) * texelWorldStep;
    const snapZ = Math.round(pz / texelWorldStep) * texelWorldStep;
    const sunDist = 420;
    this.sunLight.position.set(
      snapX + this._sunDir.x * sunDist,
      Math.max(82, this._sunDir.y * sunDist),
      snapZ + this._sunDir.z * sunDist
    );
    this.sunLight.target.position.set(snapX, 0, snapZ);
    if (this.rimLight) {
      // Angle rim light ~128 deg off-axis from the sun so fenders, roof pillars & spoilers catch sculptural edge highlights.
      const rimCos = -0.616;
      const rimSin = 0.788;
      const rdx = this._sunDir.x * rimCos - this._sunDir.z * rimSin;
      const rdz = this._sunDir.x * rimSin + this._sunDir.z * rimCos;
      this.rimLight.position.set(snapX + rdx * 240, 95, snapZ + rdz * 240);
      this.rimLight.target.position.set(snapX, 0, snapZ);
    }

    // Camera choreography (3 primary modes: 0 Chase, 1 Close-up Detail, 2 Interior Cockpit)
    // Gently blend toward velocity angle during handbrake drifts so the player always sees cleanly into the corner exit.
    const driftBlend = hb && sv > 8 ? THREE.MathUtils.clamp(Math.abs(vl) / 14, 0, 0.35) : 0;
    const velHeading = driftBlend > 0.01 ? Math.atan2(-this.vx, -this.vz) : this.heading;
    const desiredCamHdg = driftBlend > 0.01 ? wrapAngle(this.heading + wrapAngle(velHeading - this.heading) * driftBlend) : this.heading;
    const camDiff = wrapAngle(desiredCamHdg - this.camHeading);
    const largeDriftBoost = Math.abs(camDiff) > 0.55 ? (Math.abs(camDiff) - 0.55) * 4.0 : 0;
    const camFollowRate =
      this.camMode === 2
        ? 18.0 + largeDriftBoost
        : (this.camMode === 1 ? 12.5 : 11.5) + largeDriftBoost;
    this.camHeading = wrapAngle(this.camHeading + camDiff * (1 - Math.exp(-dt * camFollowRate)));
    // Responsive corner apex look-ahead + subtle lateral sway so left/right car sweeps read visibly and naturally
    const targetApexLead = this.camMode === 2 ? 0 : this.steer * Math.min(1, sv / 20) * (this.camMode === 1 ? 0.62 : 1.15);
    this.camApexLead = THREE.MathUtils.damp(this.camApexLead, targetApexLead, 7.2, dt);
    const targetLatSway =
      this.camMode === 2
        ? 0
        : THREE.MathUtils.clamp(
            -this.steer * Math.min(1, sv / 18) * (this.camMode === 1 ? 0.14 : 0.26) - vl * 0.012,
            -0.30,
            0.30
          );
    this.camLatSway = THREE.MathUtils.damp(this.camLatSway, targetLatSway, 5.2, dt);

    const csh = Math.sin(this.camHeading);
    const cch = Math.cos(this.camHeading);
    let targetCamX = px;
    let targetCamY = 4;
    let targetCamZ = pz;
    let lookX = px;
    let lookY = 1.2;
    let lookZ = pz;

    const { len: realLen, width: realW, roofH: realRoofH } = this.getActiveCarBounds();
    const lenExtra = Math.max(0, realLen - 4.8 * CAR_SCALE);
    // Raise camera cleanly above tall roofs (Jeep Gladiator, Tuk-Tuk, HiAce, Ambulance, Metro Bus)
    // so the car never blocks the player's sightline over the road ahead.
    const tallExtra = Math.max(0, realRoofH - 1.75);
    const isPortrait = this.cam.aspect < 0.8;
    const isMpCountdown = this.multiplayerActive && this.raceStatus === 'cd';
    // Subtle chassis-linked longitudinal camera weight (tugs back on launch/nitro/big air, leans in on braking; fixed FOV untouched)
    const airPullback = this.airHeight > 0.35 ? Math.min(0.45, (this.airHeight - 0.35) * 0.085) : 0;
    const targetLongOffset =
      this.camMode === 2 || isMpCountdown
        ? 0
        : THREE.MathUtils.clamp(this.pitch * (this.camMode === 1 ? 2.4 : 3.6) + (nt ? 0.08 : 0) + airPullback, -0.18, 0.68);
    this.camLongOffset = THREE.MathUtils.damp(this.camLongOffset, targetLongOffset, 5.2, dt);
    const tallFovBoost =
      this.camMode === 0
        ? Math.min(6, tallExtra * 2.6)
        : this.camMode === 1
          ? Math.min(5, tallExtra * 2.4)
          : 0;
    // Fixed FOV across all 3 driving modes: speed, acceleration, and nitro never zoom out or shrink the car.
    // Tuned for a low-slung, hero-scale GTA 6 chase lens where the car dominates the lower-center frame.
    const baseFov =
      (this.camMode === 0
        ? isMpCountdown
          ? isPortrait
            ? 64
            : 52
          : this.multiplayerActive
            ? isPortrait
              ? 63
              : 48
            : isPortrait
              ? 62
              : 47
        : this.camMode === 1
          ? isPortrait
            ? 64
            : 49
          : 72) + tallFovBoost;

    const computeRearCameraPose = (isCloseDetail: boolean) => {
      const tanV = Math.tan(THREE.MathUtils.degToRad(baseFov * 0.5));
      const tanH = tanV * Math.max(0.35, this.cam.aspect);
      // Pulled slightly closer for a tighter, larger hero-car silhouette while keeping exhausts & wheels intact.
      const bFitH = (realW * (isCloseDetail ? 0.49 : 0.55)) / tanH;
      const bFitV = (realRoofH * (isCloseDetail ? 0.68 : 0.78)) / tanV;
      const bDist = Math.max(
        isCloseDetail ? 2.45 : isMpCountdown ? 5.8 : 3.00,
        bFitH,
        Math.min(bFitV, realRoofH * 2.05)
      );
      const d = realLen * 0.5 + bDist + (isMpCountdown ? 1.8 : 0) + this.camLongOffset;
      // Low GTA 6 camera height: flush near the roofline on coupes/sedans, gently clearing tall SUV/van/bus roofs.
      const roofClearance =
        tallExtra <= 0.55
          ? isCloseDetail
            ? -0.16
            : 0.02
          : (isCloseDetail ? 0.04 : 0.14) + Math.min(0.28, (tallExtra - 0.55) * 0.10);
      const camLift = Math.max(
        1.34,
        realRoofH + roofClearance + (isPortrait ? 0.14 : 0) + (isMpCountdown ? 0.95 : 0)
      );
      const lookAhead =
        (isCloseDetail ? 9.8 : isMpCountdown ? 4.2 : 11.8) +
        tallExtra * (isCloseDetail ? 0.95 : 1.1) +
        lenExtra * (isCloseDetail ? 0.08 : 0.10);
      // Natural lateral sway opposing quick left/right lane changes so the rear fenders sweep organically across frame
      const latOffset = this.camLatSway;
      // Heavy low-pass vertical decoupling + subtle calculated speed-bump impulse (zero flat-road jitter)
      const bumpY = this.camBumpOffset * (isCloseDetail ? 0.85 : 1.0);
      const smoothAirY = this.airHeight * 0.34 + this.camHeaveLag * 0.38 + bumpY;
      // Slope-aware lift keeps the road ahead completely clear over climbs and drops
      const slopeCamOffset = THREE.MathUtils.clamp(-Math.sin(this.camSlopePitch) * d * 0.56, -0.55, 0.92);
      const slopeLookOffset = THREE.MathUtils.clamp(Math.sin(this.camSlopePitch) * lookAhead * 0.72, -0.75, 0.90);
      // Both camera position AND look point use smoothed camHeading + gentle apex lead so turns read effortlessly
      const apexOffset = this.camApexLead;
      targetCamX = px + csh * d + cch * latOffset;
      targetCamY = this.visualRideY + smoothAirY + camLift + slopeCamOffset;
      targetCamZ = pz + cch * d - csh * latOffset;
      // Lightweight building-occlusion pullback so the chase camera never clips inside facades.
      if (this.city?.wallHit) {
        const rayFloorY = this.visualRideY + 0.5;
        for (const t of [0.55, 0.80, 1.0]) {
          const testX = px + (targetCamX - px) * t;
          const testZ = pz + (targetCamZ - pz) * t;
          const hit = this.city.wallHit(testX, testZ, 0.65, rayFloorY, px, pz);
          if (hit) {
            const safeT = Math.max(0.38, t - 0.14);
            targetCamX = px + (targetCamX - px) * safeT;
            targetCamZ = pz + (targetCamZ - pz) * safeT;
            targetCamY += 0.35 * (1 - safeT);
            break;
          }
        }
      }
      lookX = px - csh * lookAhead + cch * (apexOffset - latOffset * 1.4);
      lookY =
        this.visualRideY +
        smoothAirY * 0.82 +
        realRoofH * (isCloseDetail ? 0.43 : 0.47) +
        (isPortrait ? 0.08 : 0) +
        slopeLookOffset +
        this.camLongOffset * 0.14;
      lookZ = pz - cch * lookAhead - csh * (apexOffset - latOffset * 1.4);
    };

    if (this.camMode === 0) {
      computeRearCameraPose(false);
    } else if (this.camMode === 1) {
      computeRearCameraPose(true);
    } else {
      // Interior cockpit camera from the driver's eye point looking forward through the windshield
      this.playerCar.cockpitAnchor.getWorldPosition(this._v3a);
      const bumpY = this.camBumpOffset * 0.65;
      targetCamX = this._v3a.x;
      targetCamY = this._v3a.y + bumpY;
      targetCamZ = this._v3a.z;
      lookX = targetCamX - csh * 18;
      lookY = targetCamY - 0.16 + THREE.MathUtils.clamp(Math.sin(this.camSlopePitch) * 18, -3.5, 3.5);
      lookZ = targetCamZ - cch * 18;
    }

    if (this.snapCam) {
      this.cam.position.set(targetCamX, targetCamY, targetCamZ);
      this._v3CamLook.set(lookX, lookY, lookZ);
      this._camRelPos.set(targetCamX - px, targetCamY - this.visualRideY, targetCamZ - pz);
      this._camRelLook.set(lookX - px, lookY - this.visualRideY, lookZ - pz);
      this.snapCam = false;
      this.camTransition = 0;
    } else if (this.camTransition > 0) {
      // Smooth car-relative glide between ALL 3 camera angles (works seamlessly at any speed, including cockpit!)
      this.camTransition = Math.max(0, this.camTransition - dt);
      const glideAlpha = 1 - Math.exp(-dt * 9.5);
      this._v3b.set(targetCamX - px, targetCamY - this.visualRideY, targetCamZ - pz);
      this._camRelPos.lerp(this._v3b, glideAlpha);
      this.cam.position.set(px + this._camRelPos.x, this.visualRideY + this._camRelPos.y, pz + this._camRelPos.z);
      this._v3b.set(lookX - px, lookY - this.visualRideY, lookZ - pz);
      this._camRelLook.lerp(this._v3b, glideAlpha);
      this._v3CamLook.set(px + this._camRelLook.x, this.visualRideY + this._camRelLook.y, pz + this._camRelLook.z);
    } else {
      // Tight, grounded offset-space tracking: car feels firmly locked onto the asphalt while turns & bumps stay silky
      const positionAlpha = 1 - Math.exp(-dt * (this.camMode === 2 ? 28 : this.camMode === 1 ? 16 : 14));
      const lookAlpha = 1 - Math.exp(-dt * (this.camMode === 2 ? 18 : this.camMode === 1 ? 16 : 15));
      this._v3b.set(targetCamX - px, targetCamY - this.visualRideY, targetCamZ - pz);
      this._camRelPos.lerp(this._v3b, positionAlpha);
      this.cam.position.set(px + this._camRelPos.x, this.visualRideY + this._camRelPos.y, pz + this._camRelPos.z);
      this._v3b.set(lookX - px, lookY - this.visualRideY, lookZ - pz);
      this._camRelLook.lerp(this._v3b, lookAlpha);
      this._v3CamLook.set(px + this._camRelLook.x, this.visualRideY + this._camRelLook.y, pz + this._camRelLook.z);
    }

    // Zero continuous road-buzz screen shake for crystal-stable driving view
    this.shake = 0;

    // Always use smoothed look target across all 3 camera modes
    this.cam.lookAt(this._v3CamLook);

    // Strongly restrained impact pulse on heavy collisions only; zero road-buzz or steering jitter.
    if (this.impactShake > 0.12 && this.camMode !== 2) {
      const impactPulse = Math.min(0.0045, (this.impactShake - 0.12) * 0.0038);
      this.cam.rotateX(Math.sin(this.elapsedSec * 22) * impactPulse);
    }
    // Decoupled camera attitude: natural lateral G horizon lean, subtle low-pass pitch, and calculated speed-bump nod
    const realLatG = THREE.MathUtils.clamp((this.vf * this.yawRate) / 9.81, -1.8, 1.8);
    const leanScale = this.camMode === 2 ? 0.007 : this.camMode === 1 ? 0.011 : 0.014;
    const turnLean = THREE.MathUtils.clamp(realLatG * leanScale, -0.018, 0.018);
    this.camLean = THREE.MathUtils.damp(this.camLean, turnLean, 3.6, dt);
    this.camPitchFiltered = THREE.MathUtils.damp(this.camPitchFiltered, this.pitch, 2.6, dt);
    this.cam.rotateZ(this.camLean);
    const bumpScale = this.camMode === 2 ? 0.7 : this.camMode === 1 ? 0.85 : 1.0;
    const softLandDip = -THREE.MathUtils.clamp(this.landKick * 0.0045, 0, 0.006) * bumpScale;
    const gPitch = THREE.MathUtils.clamp(-this.camPitchFiltered * 0.10, -0.005, 0.005) * bumpScale;
    this.cam.rotateX(softLandDip + gPitch + this.camBumpPitch * bumpScale);

    // Dynamic near plane prevents hood/dashboard/bumper clipping in close & interior camera modes.
    const targetNear = this.camMode === 2 ? 0.10 : this.camMode === 1 ? 0.22 : 0.28;
    // Fixed FOV across ALL 3 camera modes: speed, acceleration, and nitro never pull the camera back!
    const targetFov = baseFov;
    if (Math.abs(targetFov - this.cam.fov) > 0.005 || Math.abs(targetNear - this.cam.near) > 0.005) {
      this.cam.near = targetNear;
      this.cam.fov += (targetFov - this.cam.fov) * Math.min(1, dt * 6.5);
      this.cam.updateProjectionMatrix();
    }

    // Update 3D Rain Streaks around Camera (dense gusting wind, forward-led spawn, speed-stretched, ground-clamped)
    if (this.rainLines && this.rainPosAttr && this.rainSeeds && this.rainMat) {
      const showRain = this.rainIntensity > 0.03;
      this.rainLines.visible = showRain;
      if (showRain) {
        const rainNightLift = this.dayCycleNightBlend * 0.14 + this.lightningFlash * 0.18;
        this.rainMat.opacity = Math.min(0.56, this.rainIntensity * (0.36 + rainNightLift));
        const cx = this.cam.position.x + Math.max(-14, Math.min(14, this.vx * 0.32));
        const cy = this.cam.position.y;
        const cz = this.cam.position.z + Math.max(-14, Math.min(14, this.vz * 0.32));
        const gust = Math.sin(now * 0.62) * 0.48 + Math.cos(now * 1.43) * 0.24;
        const windX = -this.vx * 0.052 + 0.55 + gust;
        const windZ = -this.vz * 0.052 + 0.28 + gust * 0.45;
        const speedLen = Math.min(2.35, sv * 0.032);
        const groundY = this.visualRideY;
        const activeDrops =
          this.adaptiveLevel >= 2
            ? Math.floor(this.rainCount * 0.45)
            : this.adaptiveLevel === 1
              ? Math.floor(this.rainCount * 0.65)
              : Math.floor(this.rainCount * Math.min(1, 0.35 + this.rainIntensity * 0.75));
        this.rainGeo?.setDrawRange(0, activeDrops * 2);
        const arr = this.rainPosAttr.array as Float32Array;
        const fallSpeed = 30 + this.rainIntensity * 11;
        for (let i = 0; i < activeDrops; i++) {
          const sIdx = i * 4;
          const speedMult = this.rainSeeds[sIdx + 3];
          const ox = this.rainSeeds[sIdx] + gust * (0.8 + (i & 3) * 0.25);
          let oy = this.rainSeeds[sIdx + 1] - dt * fallSpeed * speedMult;
          const oz = this.rainSeeds[sIdx + 2];
          const x0 = cx + ox;
          let y0 = cy - 4 + oy;
          const z0 = cz + oz;
          if (y0 < groundY || oy < -5) {
            oy = 17 + ((i * 37) % 100) * 0.07;
            y0 = cy - 4 + oy;
          }
          this.rainSeeds[sIdx + 1] = oy;
          const streakH = 1.05 + speedMult * 0.48 + speedLen;
          const pIdx = i * 6;
          arr[pIdx] = x0;
          arr[pIdx + 1] = y0;
          arr[pIdx + 2] = z0;
          arr[pIdx + 3] = x0 + windX * speedMult;
          arr[pIdx + 4] = y0 + streakH;
          arr[pIdx + 5] = z0 + windZ * speedMult;
        }
        this.rainPosAttr.needsUpdate = true;
      }
    }
    if (this.rainIntensity > 0.04 || this.rainGroundActive) {
      this.rainGroundActive = this.rainIntensity > 0.04;
      this.rainGround?.update(
        dt,
        px,
        pz,
        this.visualRideY,
        this.vx,
        this.vz,
        this.rainIntensity,
        this.roadWetness,
        this.dayCycleNightBlend,
        this.rainSurfaceSampler,
        this.adaptiveLevel >= 2
      );
    }

    // Update 3D Sandstorm Wind-Blown Sand Wisps (Zero-GC)
    if (this.sandPoints && this.sandPosAttr && this.sandSeeds && this.sandMat) {
      const effectiveSand = this.sandIntensity;
      const showSand = effectiveSand > 0.04;
      this.sandPoints.visible = showSand;
      if (showSand) {
        this.sandMat.opacity = effectiveSand * 0.42;
        const sArr = this.sandPosAttr.array as Float32Array;
        const cx = this.cam.position.x;
        const cy = this.cam.position.y;
        const cz = this.cam.position.z;
        for (let i = 0; i < this.sandCount; i++) {
          const sIdx = i * 4;
          let ox = this.sandSeeds[sIdx] + dt * 20 * this.sandSeeds[sIdx + 3];
          if (ox > 24) ox -= 48;
          this.sandSeeds[sIdx] = ox;
          const oy = this.sandSeeds[sIdx + 1] + Math.sin(now * 2.2 + i) * 0.04;
          let oz = this.sandSeeds[sIdx + 2] + dt * 9 * this.sandSeeds[sIdx + 3];
          if (oz > 24) oz -= 48;
          this.sandSeeds[sIdx + 2] = oz;
          const pIdx = i * 3;
          sArr[pIdx] = cx + ox;
          sArr[pIdx + 1] = cy - 2 + oy;
          sArr[pIdx + 2] = cz + oz;
        }
        this.sandPosAttr.needsUpdate = true;
      }
    }

    // Update atmospheric sky dome, drifting volumetric clouds & flying jet
    this.skySystem.update(now, this.cam.position, this.rainIntensity, this.sandIntensity);
    this.skyPlane?.update(dt, now, this.dayCycleNightBlend);

    // Refresh shadow map adaptively when autoUpdate is off (phones & adaptive desktop; skip redundant passes while parked)
    if (
      this.renderer.shadowMap.enabled &&
      !this.renderer.shadowMap.autoUpdate &&
      this.frameCounter - this.lastShadowUpdateFrame >= (this.adaptiveLevel > 0 ? 3 : 2) &&
      (sv > 0.25 || Math.abs(this.angularVel) > 0.02 || this.lastShadowUpdateFrame < 0)
    ) {
      this.lastShadowUpdateFrame = this.frameCounter;
      this.renderer.shadowMap.needsUpdate = true;
    }

    // Desktop uses single-pass Clarity + Filmic Color Grading; mobile uses zero-blit hardware MSAA with rich PBR & exposure
    this.renderSceneFrame();

    const perfNow = performance.now();

    // Draw minimap (~5fps on mobile, ~10fps desktop) to keep 2D canvas blit overhead minimal
    if (this.minimapCtx && perfNow - this.lastMinimapDraw > (isMob ? 200 : 100)) {
      this.lastMinimapDraw = perfNow;
      const MM = 240;
      const mg = this.minimapCtx;
      const { minX: mapMinX, maxX: mapMaxX, minZ: mapMinZ, maxZ: mapMaxZ } = this.city.bounds;
      const mmScaleX = MM / (mapMaxX - mapMinX);
      const mmScaleZ = MM / (mapMaxZ - mapMinZ);
      mg.drawImage(this.minimapBase, 0, 0);
      // Draw glowing active Mission / Race beacon on minimap
      const beaconTarget = missionHud
        ? { x: missionHud.targetX, z: missionHud.targetZ, color: '#ffd24a' }
        : this.raceStatus === 'go' && raceTargetX !== null && raceTargetZ !== null
        ? { x: raceTargetX, z: raceTargetZ, color: '#38bdf8' }
        : null;
      if (beaconTarget) {
        const bx = (beaconTarget.x - mapMinX) * mmScaleX;
        const bz = (beaconTarget.z - mapMinZ) * mmScaleZ;
        const rPulse = 5 + Math.sin(now * 6) * 2.5;
        mg.save();
        mg.strokeStyle = beaconTarget.color;
        mg.lineWidth = 2.2;
        mg.beginPath();
        mg.arc(bx, bz, rPulse, 0, Math.PI * 2);
        mg.stroke();
        mg.fillStyle = beaconTarget.color;
        mg.beginPath();
        mg.arc(bx, bz, 3.2, 0, Math.PI * 2);
        mg.fill();
        mg.restore();
      }
      const rColors = FaresRacingEngine.RIVAL_MAP_COLORS;
      for (let idx = 0; idx < this.rivals.length; idx++) {
        const r = this.rivals[idx];
        if (r.car.group.visible) {
          mg.fillStyle = rColors[idx];
          mg.beginPath();
          mg.arc(
            (r.car.group.position.x - mapMinX) * mmScaleX,
            (r.car.group.position.z - mapMinZ) * mmScaleZ,
            4.2,
            0,
            Math.PI * 2
          );
          mg.fill();
        }
      }
      // Draw live multiplayer friends on the minimap with bright cyan/gold markers
      if (this.remoteRacers.size > 0) {
        const friendColors = FaresRacingEngine.FRIEND_MAP_COLORS;
        let friendIdx = 0;
        mg.save();
        mg.strokeStyle = '#ffffff';
        mg.lineWidth = 1.6;
        mg.font = 'bold 10px Cairo, sans-serif';
        mg.textAlign = 'center';
        mg.textBaseline = 'bottom';
        this.remoteRacers.forEach((entry) => {
          if (!entry.car.group.visible) return;
          const fx = THREE.MathUtils.clamp((entry.car.group.position.x - mapMinX) * mmScaleX, 6, MM - 6);
          const fz = THREE.MathUtils.clamp((entry.car.group.position.z - mapMinZ) * mmScaleZ, 6, MM - 6);
          mg.fillStyle = friendColors[friendIdx % friendColors.length];
          mg.beginPath();
          mg.arc(fx, fz, 5.2, 0, Math.PI * 2);
          mg.fill();
          mg.stroke();
          mg.fillStyle = '#e0f2fe';
          mg.fillText((entry.name || 'صديق').slice(0, 8), fx, Math.max(12, fz - 7));
          friendIdx++;
        });
        mg.restore();
      }
      mg.save();
      mg.translate((px - mapMinX) * mmScaleX, (pz - mapMinZ) * mmScaleZ);
      mg.rotate(-this.heading);
      mg.fillStyle = '#ff2038';
      mg.strokeStyle = '#ffffff';
      mg.lineWidth = 1.6;
      mg.beginPath();
      mg.moveTo(0, -9);
      mg.lineTo(6, 7);
      mg.lineTo(-6, 7);
      mg.closePath();
      mg.fill();
      mg.stroke();
      mg.restore();
    }

    // Emit HUD state at a steady relaxed cadence on mobile to keep React lightweight and zero-stutter
    if (perfNow - this.lastHudEmit > (isMob ? 165 : 105)) {
      this.lastHudEmit = perfNow;
      const distName = this.city.nameAr;
      const speedLimitKmh = 120;
      const absActive = (brk && !gas && sv > 6) || isFrontLockup;
      const lightsOn = this.getEffectiveLightsOn();
      const overspeedAlert = speedKmh > speedLimitKmh;
      const totalMins = Math.floor(this.dayPhase * 1440) % 1440;
      if (totalMins !== this.lastClockMin) {
        this.lastClockMin = totalMins;
        const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
        const mm = String(totalMins % 60).padStart(2, '0');
        this.lastClockLabel = `${hh}:${mm}`;
      }
      this._rivalsPosScratch.length = 0;
      for (let ri = 0; ri < this.rivals.length; ri++) {
        if (this.rivals[ri].car.group.visible) {
          const slot = this._rivalsPosPool[ri];
          slot.x = this.rivals[ri].car.group.position.x;
          slot.z = this.rivals[ri].car.group.position.z;
          this._rivalsPosScratch.push(slot);
        }
      }
      this.onHudUpdate({
        speedKmh: Math.round(speedKmh),
        gear,
        rpm: this.rpm,
        redlineRpm: redline,
        nitro: this.nitro,
        fuel: this.fuel,
        placeText,
        timerText,
        countdownText,
        raceStatus: this.raceStatus,
        toastText: perfNow < this.toastUntil ? this.toastText : '',
        cameraLabel: CAMERA_LABELS[this.camMode],
        muted: this.audio.muted,
        isDrifting,
        isNitroActive: nt,
        speedFxOpacity: 0,
        districtName: distName,
        bestRaceTime: this.bestRaceTime,
        wantedLevel: this.wantedLevel,
        pursuitCount: this.pursuitCount,
        radarSpeedKmh: this.radarSpeedKmh,
        absActive,
        lightsOn,
        overspeedAlert,
        speedLimitKmh,
        cruiseActive: this.cruiseActive,
        cruiseTargetKmh: Math.round(this.cruiseTargetMs * 3.6),
        dayClockLabel: this.lastClockLabel,
        playerX: px,
        playerZ: pz,
        playerHeading: this.heading,
        rivalsPositions: this._rivalsPosScratch,
        fps: Math.round(this.fpsEma),
        activeMission: missionHud,
        raceTargetX,
        raceTargetZ,
        raceTargetDistM,
        raceTargetBearingRelRad,
        activeTrackNameAr: this.raceStatus !== 'free' ? this.activeTrack.nameAr : '',
        carHealth: Math.round(this.carHealth),
        carDust: Math.round(this.carDust),
        driftScore: Math.round(this.driftScore * this.driftMultiplier),
        driftBest: this.driftBest,
        driftMultiplier: this.driftMultiplier,
        xp: this.xp,
        driverLevel: 1 + Math.floor(this.xp / 500),
        driverTitleAr:
          this.xp >= 5000 ? 'أسطورة السباقات' : this.xp >= 2500 ? 'ملك الطرق السريعة' : this.xp >= 1000 ? 'سائق محترف' : 'سائق جديد',
        weatherLabelAr: this.weatherLabelAr,
        radioStation: this.audio.radioStation,
        helicopterActive: this.heliActive,
        inTunnel: this.inTunnel,
        photoMode: this.photoMode,
        photoFilter: this.photoFilter,
        radarBestKmh: this.radarBestKmh,
      });
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  /** True while the page is hidden: engine, radio and effects go silent so nothing keeps playing in the background. */
  public setBackgrounded(backgrounded: boolean) {
    this.audio.setBackgrounded(backgrounded);
  }

  public dispose() {
    this.traffic?.dispose();
    this.traffic = null;
    this.monster?.dispose();
    this.monster = null;
    this.audio.stopMonsterAudio();
    this.coins?.dispose();
    this.horizon?.dispose();
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.audio.dispose();
    this.skySystem?.dispose();
    this.skyPlane?.dispose();
    this.city?.dispose();
    this.skidMarks?.dispose();
    this.dashCluster?.dispose();
    this.playerCar?.dispose();
    this.rivals.forEach((r) => r.car.dispose());
    this.remoteRacers.forEach((entry) => {
      entry.car.dispose();
      (entry.label.material as THREE.SpriteMaterial).dispose();
      entry.labelTex.dispose();
    });
    this.remoteRacers.clear();
    this.composer?.dispose();
    this.composer = null;
    this.clarityPass = null;
    if (this.nitroLight) {
      this.scene.remove(this.nitroLight);
      this.nitroLight.dispose();
      this.nitroLight = null;
    }
    if (this.envTexByMode) {
      this.envTexByMode.day.dispose();
      this.envTexByMode.golden.dispose();
      this.envTexByMode.night.dispose();
      this.envTexByMode = null;
      this.envTex = null;
    } else {
      this.envTex?.dispose();
      this.envTex = null;
    }
    this.ghostMat?.dispose();
    this.fxSparks.forEach((s) => (s.material as THREE.Material).dispose());
    if (this.debrisAssets) {
      this.fxDebris.forEach((d) => this.scene.remove(d.mesh));
      this.debrisAssets.geo.dispose();
      this.debrisAssets.paint.dispose();
      this.debrisAssets.plastic.dispose();
      this.debrisAssets.glass.dispose();
    }
    this.fxSmoke.forEach((s) => (s.material as THREE.Material).dispose());
    this.fxExhaust.forEach((s) => (s.material as THREE.Material).dispose());
    this.fxWake.forEach((s) => (s.material as THREE.Material).dispose());
    this.rainGeo?.dispose();
    this.rainMat?.dispose();
    this.rainGround?.dispose();
    this.rainGround = null;
    this.sandGeo?.dispose();
    this.sandMat?.dispose();
    this.sandClumpGeo?.dispose();
    this.sandClumpMat?.dispose();
    this.sandClumpMesh?.dispose();
    this.windGeo?.dispose();
    this.windMat?.dispose();
    this.raceArchMat?.dispose();
    this.finishArchTex?.dispose();
    this.nitroFlameMat?.dispose();
    this.beaconPillar.geometry.dispose();
    this.beaconRing.geometry.dispose();
    this.beaconMatPillar.dispose();
    this.beaconMatRing.dispose();
    if (this.contactShadowMesh) {
      this.scene.remove(this.contactShadowMesh);
      this.contactShadowMesh.geometry.dispose();
      this.contactShadowMesh = null;
    }
    this.contactShadowMat?.dispose();
    this.contactShadowMat = null;
    this.contactShadowTex?.dispose();
    this.contactShadowTex = null;
    if (this.brakeGlowMesh) {
      this.scene.remove(this.brakeGlowMesh);
      this.brakeGlowMesh.geometry.dispose();
      this.brakeGlowMesh = null;
    }
    this.brakeGlowMat?.dispose();
    this.brakeGlowMat = null;
    this.brakeGlowTex?.dispose();
    this.brakeGlowTex = null;
    if (this.carAssets) {
      disposeSharedCarAssets(this.carAssets);
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
