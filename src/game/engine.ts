import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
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
import {
  getCarTargetLength,
  preloadCarModels,
  prioritizeCarModel,
  waitForCarModelReady,
} from './carModel';
import { createOutdoorEnvironment, HorizonRidge } from './detail';
import { SkidMarkSystem } from './skidMarks';
import { AmbientTrafficSystem } from './traffic';
import { RacingAudioEngine } from './audio';
import type { RemoteRacerPose } from './multiplayer';

const CAMERA_LABELS = ['كاميرا مطاردة', 'كاميرا أمامية', 'كاميرا داخلية', 'كاميرا سينمائية'];

interface RemoteRacerEntry {
  car: BuiltCar;
  label: THREE.Sprite;
  labelTex: THREE.CanvasTexture;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetHeading: number;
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
  const car = buildDetailedCar(spec, assets, {
    ...opts,
    onReady: (group) => {
      group.traverse((object) => object.layers.set(1));
      cacheCarDimensions(car);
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

const CLARITY_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uSharpness: { value: 0.78 },
    uContrast: { value: 1.04 },
    uSaturation: { value: 1.08 },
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
    varying vec2 vUv;
    void main() {
      vec2 px = 1.0 / max(uResolution, vec2(1.0));
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 c = base.rgb;
      vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
      vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
      vec3 e = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb;
      vec3 w = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;

      vec3 mn = min(c, min(min(n, s), min(e, w)));
      vec3 mx = max(c, max(max(n, s), max(e, w)));
      vec3 span = mx - mn;
      float maxSpan = max(span.r, max(span.g, span.b));

      // RCAS-style bounded sharpening: crisp mid-contrast details, zero noise amplification, zero halo overshoot
      float noiseFloor = smoothstep(0.015, 0.075, maxSpan);
      float edgeGuard = 1.0 - smoothstep(0.22, 0.62, maxSpan);
      vec3 avg4 = (n + s + e + w) * 0.25;
      vec3 sharpened = c + (c - avg4) * (uSharpness * noiseFloor * (0.45 + 0.55 * edgeGuard));
      vec3 col = clamp(sharpened, mn, mx);

      col = (col - 0.5) * uContrast + 0.5;
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(lum), col, uSaturation);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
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
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight | null = null;
  private envTex: THREE.Texture | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private clarityPass: ShaderPass | null = null;
  private useComposer = false;
  private currentShadowMapSize = 0;
  private skySystem!: SkyCloudSystem;
  private skyPlane: SkyPlaneSystem | null = null;

  private city!: TrackWorld;
  private ambient: AmbientTrafficSystem | null = null;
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
  private readonly rainCount = typeof window !== 'undefined' && window.matchMedia('(max-width: 600px), (max-height: 450px) and (max-width: 950px)').matches ? 90 : 340;
  private rainIntensity = 0;
  private horizon: HorizonRidge | null = null;
  private roadWetness = 0.0;
  private sandPoints: THREE.Points | null = null;
  private sandGeo: THREE.BufferGeometry | null = null;
  private sandMat: THREE.PointsMaterial | null = null;
  private sandPosAttr: THREE.BufferAttribute | null = null;
  private sandSeeds: Float32Array | null = null;
  private readonly sandCount = typeof window !== 'undefined' && window.matchMedia('(max-width: 600px), (max-height: 450px) and (max-width: 950px)').matches ? 80 : 260;
  private sandIntensity = 0;
  private sandClumpMesh: THREE.InstancedMesh | null = null;
  private sandClumpGeo: THREE.BufferGeometry | null = null;
  private sandClumpMat: THREE.MeshStandardMaterial | null = null;
  private readonly sandClumpCount = typeof window !== 'undefined' && window.matchMedia('(max-width: 600px), (max-height: 450px) and (max-width: 950px)').matches ? 40 : 160;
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
  private roomShowcaseActive = false;
  private remoteRacers = new Map<string, RemoteRacerEntry>();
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
  private nitroFlameMat: THREE.MeshBasicMaterial | null = null;

  // Kinetic 3D High-Speed Wind Streaks (zero-GC pooled LineSegments)
  private windLines: THREE.LineSegments | null = null;
  private windGeo: THREE.BufferGeometry | null = null;
  private windPosAttr: THREE.BufferAttribute | null = null;
  private windMat: THREE.LineBasicMaterial | null = null;
  private windSeeds: Float32Array = new Float32Array(0);
  private readonly windCount = typeof window !== 'undefined' && window.matchMedia('(max-width: 600px), (max-height: 450px) and (max-width: 950px)').matches ? 14 : 46;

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
  private roadCalibFrame = 0;
  private brakeHeat = 0;
  private suspOffsets = [0, 0, 0, 0, 0, 0, 0, 0];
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

  // Reusable math vectors & scratch objects (zero GC in loop)
  private _v3a = new THREE.Vector3();
  private _v3b = new THREE.Vector3();
  private _v3CamLook = new THREE.Vector3();
  private _v2Buf = new THREE.Vector2();
  private _sunDir = new THREE.Vector3(240, 240, -210).normalize();
  private _q1 = new THREE.Quaternion();
  private _cDayHemiSky = new THREE.Color(0x7cc8ff);
  private _cDayHemiGnd = new THREE.Color(0x7a6342);
  private _cDaySun = new THREE.Color(0xfffdf2);
  private _cGoldHemiSky = new THREE.Color(0xffad66);
  private _cGoldHemiGnd = new THREE.Color(0x6b4b32);
  private _cGoldSun = new THREE.Color(0xffc660);
  private _cNightHemiSky = new THREE.Color(0x1f3a6e);
  private _cNightHemiGnd = new THREE.Color(0x080c14);
  private _cNightSun = new THREE.Color(0xa6c4f5);
  private _cRotorCool = new THREE.Color(0xff2a0a);
  private _cRotorHot = new THREE.Color(0xff8e2b);
  private seenBuildings = new Set<object>();
  private safePx = 0;
  private safePz = 0;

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
      const mobileBoot = this.isMobileViewport();
      this.renderer = new THREE.WebGLRenderer({
        // MSAA can multiply framebuffer memory on phones; crisp resolution is provided by DPR scaling.
        antialias: !mobileBoot && this.settings.quality !== 'low',
        powerPreference: mobileBoot ? 'default' : 'high-performance',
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
    this.renderer.toneMappingExposure = 0.90;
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
    const aspect = viewW / viewH;
    // Raising near plane from 0.25 -> 0.42 nearly doubles depth precision at far road distances
    this.cam = new THREE.PerspectiveCamera(62, aspect, 0.42, 13500);
    this.cam.layers.enable(1); // Render cars on their unlit layer while keeping the world visible.
    this.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());

    // Crisp lighting rig: Hemisphere + Sun Directional + subtle cool sky rim light on desktop
    this.hemiLight = new THREE.HemisphereLight(0x82caff, 0x75634e, 1.18);
    this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xfff8e8, 3.05);
    this.sunLight.castShadow = false;
    this.scene.add(this.sunLight, this.sunLight.target);
    if (!this.isSoftwareGl && !this.isMobileViewport()) {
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

    onProgress?.(14, 'جاري تهيئة الإضاءة والسماء التلقائية...');
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    // Bake environment reflections once so the player's hero car gets crisp sky & sun
    // clearcoat reflections on both desktop and mobile (rivals & traffic skip clearcoat).
    if (!this.isSoftwareGl) {
      try {
        this.envTex = createOutdoorEnvironment(this.renderer);
        this.scene.environment = this.settings.reflections ? this.envTex : null;
      } catch {
        this.envTex = null;
        this.scene.environment = null;
      }
    } else {
      this.envTex = null;
      this.scene.environment = null;
    }

    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    const mobile = this.isMobileViewport();
    const maxGpuTex = this.renderer.capabilities.maxTextureSize || 1024;
    const tq = this.settings.textureQuality;
    const qInit = this.settings.quality;
    setMaxTextureSize(
      mobile
        ? Math.min(maxGpuTex, 768)
        : Math.min(maxGpuTex, tq === 'low' ? 1024 : tq === 'medium' ? 1536 : 2048)
    );
    const texScale =
      this.isSoftwareGl
        ? 0.5
        : mobile
          ? 0.56
          : tq === 'low'
            ? 0.85
            : 1.0;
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
    preloadCarModels(immediateUrls, mobile ? [] : deferredUrls);

    this.carAssets = createSharedCarAssets(initAniso);
    this.dashCluster = new DynamicDashboardCluster(initAniso);
    this.scene.background = new THREE.Color(0x9bd3ff);
    this.scene.fog = new THREE.Fog(0x9bd3ff, 2800, 14500);
    this.skySystem = new SkyCloudSystem(this.scene, this.dayPhase);
    this.skySystem.setQuality(!this.isSoftwareGl && !mobile && (qInit === 'high' || qInit === 'ultra'), true);
    this.skyPlane = mobile ? null : createSkyPlaneSystem(this.scene, initAniso);
    this.updateDayNightCycle(this.dayPhase, true);

    onProgress?.(42, 'جاري تحميل خريطة السباق...');
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    onProgress?.(42, 'جاري تحميل حلبة السباق...');
    this.city = await buildTrackWorld(this.scene, DEFAULT_RACE_MAP_ID, onProgress);
    this.city.setDrawDistance(this.settings.drawDistance);
    this.city.setTextureAnisotropy(initAniso);
    this.rebuildAmbientTraffic();
    this.horizon = new HorizonRidge(this.scene);
    onProgress?.(48, `تم تحميل ${this.city.nameAr}، جاري تجهيز السيارة...`);
    if (this.destroyed || isAborted?.()) return;
    this.city.prewarm(0, 0);
    onProgress?.(52, `تم تجهيز ${this.city.nameAr} بنجاح...`);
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
      color: 0xd0e8ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);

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

    // Kinetic Dual Nitro Exhaust Afterburner Cones
    const flameGrp = new THREE.Group();
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xff8a24,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const coneGeo = new THREE.ConeGeometry(0.18, 1.45, 10, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 0, 0.72);
    const coneL = new THREE.Mesh(coneGeo, flameMat);
    const coneR = new THREE.Mesh(coneGeo, flameMat);
    flameGrp.add(coneL, coneR);
    flameGrp.visible = false;
    this.scene.add(flameGrp);
    this.nitroFlameGroup = flameGrp;
    this.nitroFlameCones = [coneL, coneR];
    this.nitroFlameMat = flameMat;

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

    onProgress?.(68, 'جاري تجهيز سيارتك...');
    if (foundSpec.modelUrl) {
      await waitForCarModelReady(foundSpec.modelUrl, mobile ? 1400 : 4500);
    }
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
      dashboardCluster: this.dashCluster,
      rimFinish: this.playerRimFinish,
      upgrades: this.playerUpgrades,
      onReady: this.compileObjectShadersAsync,
    });
    this.playerCar.group.position.set(0, 0, 0);
    this.updateDayNightCycle(this.dayPhase);
    this.scene.add(this.playerCar.group);
    this.startFreeDrive();
    this.audio.setEngineType(this.playerSpec.engineType);
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    this.pendingRivalIdx = 0;

    onProgress?.(94, 'جاري تجهيز الرسوميات والمؤثرات...');
    this.cam.position.set(0, 2.28, 5.85);
    this.cam.lookAt(0, 0.96, -6.5);
    this.skySystem.update(0, this.cam.position);
    this.updateDayNightCycle(this.dayPhase);
    this.sunLight.position.set(this._sunDir.x * 420, Math.max(85, this._sunDir.y * 420), this._sunDir.z * 420);
    this.sunLight.target.position.set(0, 0, 0);

    const rendererAny = this.renderer as unknown as {
      compileAsync?: (object: THREE.Object3D, camera: THREE.Camera, targetScene?: THREE.Scene | null) => Promise<THREE.Object3D>;
    };
    if (!this.isSoftwareGl && !this.destroyed && !mobile) {
      if (typeof rendererAny.compileAsync === 'function') {
        try {
          await Promise.race([
            rendererAny.compileAsync(this.scene, this.cam),
            new Promise<void>((res) => setTimeout(res, 1800)),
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

    onProgress?.(100, 'جاهز للانطلاق!');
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
    if (this.isMobileViewport()) return Math.min(4, this.anisotropy);
    const tq = this.settings.textureQuality;
    if (tq === 'low') return Math.min(8, this.anisotropy);
    return this.anisotropy;
  }

  private isMobileViewport(): boolean {
    if (typeof window === 'undefined') return false;
    // Treat compact touch devices as phones; keep tablets on their normal layout/render path.
    const compactTouchScreen =
      (navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches) &&
      window.matchMedia('(max-width: 600px), (max-height: 450px) and (max-width: 950px)').matches;
    const deviceMemory = Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0);
    const lowPowerHardware = (navigator.hardwareConcurrency || 8) <= 4 || (deviceMemory > 0 && deviceMemory <= 4);
    return compactTouchScreen || lowPowerHardware;
  }

  private setupComposer(viewW: number, viewH: number) {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.bloomPass = null;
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
      const targetSamples = q === 'ultra' && maxSamples >= 4 ? 4 : maxSamples >= 2 ? 2 : 0;
      const rt = new THREE.WebGLRenderTarget(rtW, rtH, {
        type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        samples: targetSamples,
      });
      const composer = new EffectComposer(this.renderer, rt);
      composer.setPixelRatio(pr);
      composer.setSize(viewW, viewH);
      composer.addPass(new RenderPass(this.scene, this.cam));
      // Half-resolution bloom cuts fill-rate cost ~4x with identical smooth cinematic glow
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(viewW * 0.5)), Math.max(1, Math.floor(viewH * 0.5))),
        q === 'ultra' ? 0.14 : 0.10,
        0.28,
        1.15
      );
      bloom.enabled = false;
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      const clarity = new ShaderPass(CLARITY_GRADE_SHADER);
      clarity.uniforms.uResolution.value.set(rtW, rtH);
      composer.addPass(clarity);
      this.composer = composer;
      this.bloomPass = bloom;
      this.clarityPass = clarity;
      this.useComposer = true;
    } catch {
      this.composer = null;
      this.bloomPass = null;
      this.clarityPass = null;
      this.useComposer = false;
    }
  }

  private renderSceneFrame() {
    if (this.useComposer && this.composer && this.clarityPass) {
      const size = this.renderer.getDrawingBufferSize(this._v2Buf);
      this.clarityPass.uniforms.uResolution.value.set(Math.max(1, size.x), Math.max(1, size.y));
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.cam);
    }
  }

  private getEffectiveDrawDistance(): 'short' | 'medium' | 'far' {
    if (this.isSoftwareGl || this.isMobileViewport() || this.adaptiveLevel === 2) return 'short';
    // Keep the user's Far setting on phones too; nearby scenery remains fully detailed.
    return this.settings.drawDistance;
  }

  private computeTargetPixelRatio(mobileViewport: boolean, viewWidth: number, viewHeight: number): number {
    if (this.isSoftwareGl) return 1;
    const q = this.settings.quality;
    const gl = this.renderer.getContext();
    const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const hardwarePixelRatioCap = Math.min(
      (maxViewport?.[0] || 4096) / Math.max(1, viewWidth),
      (maxViewport?.[1] || 4096) / Math.max(1, viewHeight)
    );
    const mobilePixelCap = 1.45;
    const desktopPixelCap =
      q === 'ultra' ? 2.0 : q === 'high' ? 1.85 : q === 'medium' ? 1.5 : 1.25;
    const pixelCap = mobileViewport ? mobilePixelCap : desktopPixelCap;
    const adaptiveScale = mobileViewport
      ? this.adaptiveLevel === 0 ? 1.0 : this.adaptiveLevel === 1 ? 0.92 : 0.82
      : this.adaptiveLevel === 0 ? 1.0 : this.adaptiveLevel === 1 ? 0.93 : 0.85;
    const requestedPixelRatio = Math.max(1, Math.min(window.devicePixelRatio || 1, pixelCap));
    const minPr = mobileViewport ? 0.72 : q === 'ultra' ? 0.78 : 0.7;
    const rawPr = requestedPixelRatio * adaptiveScale * this.dynamicResScale;
    return Math.min(
      Math.max(minPr, rawPr),
      pixelCap,
      hardwarePixelRatioCap
    );
  }

  private applyDynamicPixelRatio() {
    if (!this.renderer || this.isSoftwareGl) return;
    const mobileViewport = this.isMobileViewport();
    const viewWidth = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
    const viewHeight = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
    const nextPr = this.computeTargetPixelRatio(mobileViewport, viewWidth, viewHeight);
    if (Math.abs(nextPr - this.renderer.getPixelRatio()) < 0.025) return;
    this.renderer.setPixelRatio(nextPr);
    if (this.useComposer && this.composer) {
      this.composer.setPixelRatio(nextPr);
      if (this.bloomPass) {
        this.bloomPass.resolution.set(
          Math.max(1, Math.floor(viewWidth * 0.5)),
          Math.max(1, Math.floor(viewHeight * 0.5))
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

    // Real-time PCFSoftShadowMap sun shadows on desktop Medium/High/Ultra (disabled automatically on mobile/SoftwareGL/adaptive drop)
    const wantShadows =
      !this.isSoftwareGl &&
      !mobileViewport &&
      this.settings.shadows &&
      this.settings.shadowQuality !== 'off' &&
      this.adaptiveLevel < 2 &&
      Boolean(this.sunLight);
    this.renderer.shadowMap.enabled = wantShadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = wantShadows;
    if (this.sunLight) {
      this.sunLight.castShadow = wantShadows;
      if (wantShadows) {
        const maxTex = Number(this.renderer.capabilities.maxTextureSize || 2048);
        const targetMapSize =
          (q === 'ultra' || q === 'high') && this.settings.shadowQuality === 'high' && this.adaptiveLevel === 0 && maxTex >= 2048
            ? 2048
            : 1024;
        // Tighter frustum on Ultra gives ~2.1cm shadow texels around cars & spoilers at 2048 speed
        const ortho = q === 'ultra' && targetMapSize >= 2048 ? 22 : targetMapSize >= 2048 ? 25 : 24;
        const sc = this.sunLight.shadow.camera;
        if (sc.right !== ortho || sc.far !== 780) {
          sc.left = -ortho;
          sc.right = ortho;
          sc.top = ortho;
          sc.bottom = -ortho;
          sc.near = 40;
          sc.far = 780;
          sc.updateProjectionMatrix();
        }
        this.sunLight.shadow.radius = 2.0;
        this.sunLight.shadow.bias = -0.00022;
        this.sunLight.shadow.normalBias = 0.018;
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

    // RCAS sharpening & clarity composer enabled on desktop High AND Ultra for razor-sharp distant roads and poles
    const shouldCompose =
      !this.isSoftwareGl &&
      !mobileViewport &&
      (q === 'high' || q === 'ultra') &&
      this.adaptiveLevel === 0;
    if (shouldCompose && !this.composer) {
      this.setupComposer(viewWidth, viewHeight);
    } else if (!shouldCompose) {
      this.useComposer = false;
    } else if (this.composer) {
      this.composer.setPixelRatio(nextPr);
      this.composer.setSize(viewWidth, viewHeight);
      if (this.bloomPass) {
        this.bloomPass.resolution.set(
          Math.max(1, Math.floor(viewWidth * 0.5)),
          Math.max(1, Math.floor(viewHeight * 0.5))
        );
      }
      this.useComposer = true;
    }
    this.renderer.domElement.style.filter = '';

    // Car & environment reflections
    if (this.scene && this.envTex) {
      this.scene.environment = this.settings.reflections ? this.envTex : null;
    }
    if (this.carAssets) {
      setSharedCarEnvMap(this.carAssets, this.settings.reflections ? this.envTex : null);
    }
    this.skySystem?.setQuality(!this.isSoftwareGl && !mobileViewport && (q === 'high' || q === 'ultra'), true);

    const effDraw = this.getEffectiveDrawDistance();
    if (this.cam) {
      // Keep nearby track geometry crisp while avoiding excess distant rendering on phones.
      const targetFar = this.isMobileViewport()
        ? (this.adaptiveLevel >= 2 ? 3600 : this.adaptiveLevel === 1 ? 4500 : 5400)
        : (effDraw === 'short'
          ? 7600
          : effDraw === 'medium'
            ? 12500
            : this.settings.quality === 'ultra'
              ? 18000
              : 15500);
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
      const effDraw = this.getEffectiveDrawDistance();
      const drawFogMult = effDraw === 'short' ? 1.08 : effDraw === 'medium' ? 1.32 : 1.62;
      this.scene.fog.near =
        (6800 * db + 5200 * gb + 3800 * nb) *
        drawFogMult *
        (1 - this.sandIntensity * 0.62);
      this.scene.fog.far =
        (15400 * db + 12600 * gb + 9800 * nb) *
        drawFogMult *
        (1 - this.rainIntensity * 0.12 - this.sandIntensity * 0.56);
    }

    setMixed(this.hemiLight.color, this._cDayHemiSky, this._cGoldHemiSky, this._cNightHemiSky);
    setMixed(this.hemiLight.groundColor, this._cDayHemiGnd, this._cGoldHemiGnd, this._cNightHemiGnd);
    this.hemiLight.intensity = 1.18 * db + 0.88 * gb + 0.25 * nb;

    setMixed(this.sunLight.color, this._cDaySun, this._cGoldSun, this._cNightSun);
    this.sunLight.intensity = (3.05 * db + 2.25 * gb + 0.13 * nb) * (1 - this.rainIntensity * 0.20);

    if (this.rimLight) {
      this.rimLight.intensity = 0.88 * db + 0.54 * gb + 0.1 * nb;
    }

    this.scene.environmentIntensity = 0.58 * db + 0.42 * gb + 0.12 * nb;
    const qualityExposure = this.settings.quality === 'ultra' ? 0.98 : this.settings.quality === 'high' ? 0.95 : 0.92;
    this.renderer.toneMappingExposure =
      qualityExposure * (0.94 * db + 0.89 * gb + 0.82 * nb);
    // Subtle bloom on headlights, taillights & streetlamps during golden hour and night
    if (this.bloomPass) {
      const base = this.settings.lightingQuality === 'ultra' ? 0.14 : 0.10;
      const nightAmt = Math.max(0, (nb - 0.30) / 0.70);
      const goldAmt = Math.max(0, (gb - 0.55) / 0.45) * 0.45;
      const bloomAmt = Math.max(nightAmt, goldAmt);
      this.bloomPass.strength = base * bloomAmt;
      this.bloomPass.enabled = this.settings.lightingQuality !== 'low' && bloomAmt > 0.01;
    }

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

    const autoBeam = THREE.MathUtils.clamp(nb * 1.0 + st.goldenBlend * 0.42 + this.rainIntensity * 0.45, 0, 1);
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
    this.wasAirborne = false;
    this.backfireTimer = 0;

    this.playerCar = buildCarWithoutSceneLighting(spec, this.carAssets, {
      colorHex: this.playerColor,
      detailedInterior: true,
      withLights: true,
      dashboardCluster: this.dashCluster,
      rimFinish,
      upgrades: this.playerUpgrades,
      onReady: this.compileObjectShadersAsync,
    });
    this.playerCar.group.position.copy(pos);
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.playerCar.group.rotation.set(0, rotY, 0);
    this.updateDayNightCycle(this.dayPhase);
    this.playerCar.setInteriorView(this.camMode === 2);
    this.scene.add(this.playerCar.group);
    this.audio.setEngineType(spec.engineType);
    const hasTuned =
      this.playerUpgrades.engineStage > 0 ||
      this.playerUpgrades.handlingStage > 0 ||
      this.playerUpgrades.nitroStage > 0 ||
      this.playerUpgrades.aeroKit !== 'stock';
    this.say(
      hasTuned ? `تم تجهيز ${spec.arLabel} بالتعديلات (${this.playerEffectiveSpec.horsepower} حصان)` : `تم تجهيز ${spec.arLabel}`,
      2000
    );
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

  public setInputs(partial: Partial<ControlInputs>) {
    Object.assign(this.inputs, partial);
  }

  public attachMinimap(canvas: HTMLCanvasElement | null) {
    this.minimapCanvas = canvas;
    this.minimapCtx = canvas ? canvas.getContext('2d') : null;
  }

  public cycleCamera() {
    this.camMode = ((this.camMode + 1) % 4) as CameraMode;
    this.snapCam = this.camMode === 2;
    this.camTransition = this.camMode === 2 ? 0 : 0.38;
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
    this.wasAirborne = false;
    this.shiftCutTimer = 0;
    this.downshiftBlip = 0;
    this.prevNitro = false;
    const startY = this.roadElevationAt(x, z, 0);
    this.visualRideY = startY;
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.prevRideBaseY = startY;
    this.steer = 0;
    this.heading = targetHeading;
    this.camHeading = targetHeading;
    this.snapCam = true;
    this.safePx = x;
    this.safePz = z;
    this.skidMarks.clearAll();
    this.playerCar.group.position.set(x, startY + this.groundTrim, z);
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

  public setRadioStation(station: 0 | 1 | 2 | 3 | 4, silent = false) {
    this.audio.init();
    this.audio.setRadioStation(station);
    if (!silent) {
      const names = [
        'إيقاف الراديو',
        '🎵 راديو شرقي · إيقاع حجاز',
        '🏜️ راديو الصحراء',
        '⚡ راديو الليل سينث',
        '🔥 حمو المرشدي — الشباب نبارة (يشعرون بحرارة)',
      ];
      this.say(names[station], 2200);
    }
  }

  public setCustomRadioFile(file: File | null) {
    this.audio.init();
    if (!file) {
      this.audio.setCustomRadioUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    this.audio.setCustomRadioUrl(url);
    this.audio.setRadioStation(4);
    this.say(`🔥 تم تشغيل: ${file.name}`, 2400);
  }

  public honkHorn() {
    this.audio.init();
    this.audio.playHorn(true, this.playerSpec.hornType || 'sport');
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
    // Bot races are permanently disabled; free drive and human multiplayer remain available.
    this.startFreeDrive();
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

    nextWorld.setTextureAnisotropy(this.getEffectiveAnisotropy());
    const previousWorld = this.city;
    this.city = nextWorld;
    previousWorld?.dispose();
    this.rebuildAmbientTraffic();
    this.buildMinimapBase();
    if (this.playerCar) this.startFreeDrive();
  }

  /** Ambient cars driving and parked on the arena road so the track never looks empty. */
  private rebuildAmbientTraffic() {
    this.ambient?.dispose();
    this.ambient = null;
    if (!this.city || this.destroyed) return;
    const city = this.city;
    this.ambient = new AmbientTrafficSystem(
      this.scene,
      city.waypoints,
      (x, z) => {
        const surf = city.getRoadSurfaceAt(x, z, 3);
        if (!surf || surf.distance > 2.5) return null;
        return city.getRenderedRoadY(x, z, surf.y) ?? surf.y;
      },
      this.isMobileViewport()
    );
  }

  public startFreeDrive(): void {
    const start = this.city.waypoints[0];
    if (this.playerCar) {
      this.playerCar.group.visible = true;
    }
    this.teleportTo(start.x, start.z, this.city.nameAr, this.city.startHeading);
  }

  public async startRace(_trackId: string, _difficulty: RaceDifficulty = 'medium'): Promise<void> {
    // Solo races against AI/bots are disabled permanently.
    this.startFreeDrive();
    return;
    /* Bot race implementation retired.
    const baseTrack = RACE_TRACKS.find((t) => t.id === trackId) || RACE_TRACKS[0];
    await this.setRaceMap(baseTrack.mapId);
    const track: RaceTrackDef = {
      ...baseTrack,
      waypoints: this.city.waypoints,
      startHeading: this.city.startHeading,
      distanceLabelAr: this.city.distanceLabelAr,
    };
    const diffCfg = DIFFICULTY_CONFIGS[difficulty];
    this.audio.init();
    this.activeTrack = track;
    this.raceDifficulty = difficulty;
    this.activeMission = null;
    this.raceStatus = 'cd';
    this.lastCountdownInt = 4;
    this.lastRacePos = 0;
    this.playerWpIndex = 1;
    this.cruiseActive = false;
    this.cd = 3.99;
    this.raceTimer = 0;
    this.ghostRecord = [];
    this.ghostSampleTimer = 0;

    const startWp = track.waypoints[0];
    const nextWp = track.waypoints[1] || startWp;
    const startHdg = Math.atan2(-(nextWp.x - startWp.x), -(nextWp.z - startWp.z));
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
    this.wasAirborne = false;
    this.shiftCutTimer = 0;
    this.downshiftBlip = 0;
    this.prevNitro = false;
    this.reverseHoldTimer = 0;
    this.steer = 0;
    this.nitro = 100;
    this.fuel = 100;
    this.safePx = startWp.x;
    this.safePz = startWp.z;
    this.skidMarks.clearAll();
    this.playerCar.group.visible = true;
    this.playerCar.group.position.set(startWp.x, this.roadElevationAt(startWp.x, startWp.z), startWp.z);
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.playerCar.group.rotation.set(0, startHdg, 0);
    this.playerCar.bodyTiltGroup.rotation.set(0, 0, 0);

    const rxStart = Math.cos(startHdg);
    const rzStart = -Math.sin(startHdg);
    const baseMaxMs = this.playerEffectiveSpec.maxSpeedKmh / 3.6;

    this.rivals.forEach((r, idx) => {
      const rivalMax = Math.max(46, Math.min(82, baseMaxMs * (0.94 + idx * 0.045)));
      r.baseSpeed = rivalMax * diffCfg.aiSpeedMult;
      r.v = 0;
      r.vxOff = 0;
      r.spin = 0;
      r.heading = startHdg;
      r.steer = 0;
      r.pitch = 0;
      r.roll = 0;
      r.wpIndex = 1;
      r.laneOffset = r.x0;
      r.nitroTimer = 0;
      r.nitroCooldown = 3.5 + idx * 1.4;
      r.distAlongTrack = 0;
      r.car.group.visible = true;
      const rx = startWp.x + rxStart * r.x0;
      const rz = startWp.z + rzStart * r.x0;
      r.car.group.position.set(rx, this.roadElevationAt(rx, rz), rz);
      r.car.group.rotation.y = startHdg;
      r.car.bodyTiltGroup.rotation.set(0, 0, 0);
    });

    this.camHeading = startHdg;
    this.snapCam = true;
    this.say(`🏁 ${track.nameAr} — مستوى ${diffCfg.labelAr}`, 2600);
  }

  public previewLobbyCar(carId: string, colorHex?: string, rimFinish: 'silver' | 'black' | 'gold' = 'silver') {
    const key = `${carId}|${colorHex || ''}|${rimFinish}`;
    if (this.lobbyPreviewKey === key) return;
    const spec = CARS_CATALOG.find((c) => c.id === carId) || CARS_CATALOG[0];
    if (spec.modelUrl) {
      prioritizeCarModel(spec.modelUrl);
    }

    // Fast color-only update when previewing another color on the same car model
    if (this.lobbyPreviewKey && this.lobbyPreviewCarSpecId === spec.id && this.lobbyPreviewRim === rimFinish && this.playerCar) {
      this.lobbyPreviewKey = key;
      this.playerCar.setPaintColor(colorHex || spec.defaultColor);
      return;
    }

    this.lobbyPreviewKey = key;
    this.lobbyPreviewCarSpecId = spec.id;
    this.lobbyPreviewRim = rimFinish;
    this.showroomPreviewSpec = spec;
    this.showroomViewCache.viewW = -1;
    this.showroomViewCache.lastDomCheckFrame = -999;
    const pos = this.playerCar.group.position.clone();
    const rotY = this.playerCar.group.rotation.y;

    this.scene.remove(this.playerCar.group);
    this.playerCar.dispose();

    this.playerCar = buildCarWithoutSceneLighting(spec, this.carAssets, {
      colorHex: colorHex || spec.defaultColor,
      detailedInterior: false,
      withLights: true,
      dashboardCluster: this.dashCluster,
      rimFinish,
      onReady: this.compileObjectShadersAsync,
    });
    this.playerCar.group.position.copy(pos);
    this.playerCar.group.rotation.set(0, rotY, 0);
    this.playerCar.bodyTiltGroup.rotation.set(0, 0, 0);
    this.playerCar.setEnvMap(this.scene.environment);
    this.playerCar.setNightBeamIntensity(this.getEffectiveLightsOn() ? 0.9 : 0);
    this.scene.add(this.playerCar.group);
  }

  public restoreOwnedPlayerCar(
    carId: string,
    colorHex?: string,
    rimFinish: 'silver' | 'black' | 'gold' = 'silver',
    upgrades: CarUpgrades = this.playerUpgrades
  ) {
    if (!this.lobbyPreviewKey) return;
    this.selectCar(carId, colorHex, rimFinish, upgrades);
  }

