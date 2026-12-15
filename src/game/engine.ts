import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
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
  createSoftGlowTexture,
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
} from './carBuilder';
import { SkyCloudSystem } from './skySystem';
import { createSkyPlaneSystem, SkyPlaneSystem } from './skyPlane';
import { setPalmDaylight } from './palmTree';
import { COIN_VALUE_EGP, createCoinTrail } from './coins';
import { buildCityWorld, BuildingCollider, CityWorld } from './cityBuilder';
import {
  getCarTargetLength,
  isCarModelReady,
  preloadCarModels,
  prioritizeCarModel,
  waitForCarModelReady,
} from './carModel';
import { createOutdoorEnvironment, GroundClutter, HorizonRidge, RoadsidePalms } from './detail';
import { createWorldLifeSystem, WorldLifeSystem } from './worldLife';
import {
  CONGESTION_ZONES,
  distToSegment,
  EGYPT_GOVERNORATES,
  EGYPT_ROADS,
  evalFlyoverDeckY,
  getCongestionAt,
  getEgyptTerrainHeight,
  getLocationLabelAr,
  getMinRoadDistance,
  getNileCenterX,
  getRoadElevationAt,
  getRoadSurfaceY,
  isWaterAt,
  PLAY_MAX_X,
  PLAY_MAX_Z,
  PLAY_MIN_X,
  PLAY_MIN_Z,
  RING_FLYOVERS,
  STREET_RACE_END_Z,
  STREET_RACE_START_Z,
  STREET_RACE_X,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from './egyptData';
import { getDuneFieldAt } from './dunes';
import { SkidMarkSystem } from './skidMarks';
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
    g.fillStyle = 'rgba(6, 14, 24, 0.88)';
    g.strokeStyle = 'rgba(56, 189, 248, 0.9)';
    g.lineWidth = 3;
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
  sprite.scale.set(3.4, 0.85, 1);
  sprite.position.y = 2.6;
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
function buildCarWithoutSceneLighting(
  spec: CarSpec,
  assets: Parameters<typeof buildDetailedCar>[1],
  opts: Parameters<typeof buildDetailedCar>[2] = {}
): BuiltCar {
  const car = buildDetailedCar(spec, assets, opts);
  car.group.traverse((object) => object.layers.set(1));

  return car;
}

// توقيت اليوم بثواني اللعب: ٣ دقائق نهار، ثم غروب تدريجي، ليل، فجر، صباح
// [المدة بالثواني، وقت البداية، وقت النهاية] والوقت جزء من اليوم (0.5 = الظهر)
const DAY_SCHEDULE: [number, number, number][] = [
  [180, 0.52, 0.66],
  [100, 0.66, 0.855],
  [120, 0.855, 1.19],
  [60, 1.19, 1.33],
  [50, 1.33, 1.52],
];
const DAY_LOOP_SECONDS = DAY_SCHEDULE.reduce((sum, [sec]) => sum + sec, 0);
function dayPhaseAt(seconds: number): number {
  let t = seconds;
  for (const [sec, from, to] of DAY_SCHEDULE) {
    if (t < sec) return (from + (to - from) * (t / sec)) % 1;
    t -= sec;
  }
  return 0.52;
}

const CLARITY_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uSharpness: { value: 0.48 },
    uContrast: { value: 1.10 },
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

interface TrafficEntity {
  spec: CarSpec;
  car: BuiltCar;
  sp: number;
  curSpeed: number;
  d: 1 | -1;
  roadIdx: number;
  t: number;
  laneTrack: 0 | 1;
  laneBlend: number;
  laneSwitchCooldown: number;
  hornCooldown: number;
  isPolice: boolean;
  isTruck?: boolean;
  halfW?: number;
  halfL?: number;
  wheelR?: number;
  pursuing?: boolean;
  heading: number;
  targetHeading: number;
  steer: number;
  pitch: number;
  roll: number;
  braking: boolean;
  turnCooldown: number;
  ready: boolean;
  knockVx: number;
  knockVz: number;
  spin: number;
  spinVel: number;
  cachedDesiredSpeed?: number;
  cachedHazard?: boolean;
  cachedCzMaxSpeed?: number;
}

interface RoadGraphEntry {
  length: number;
  ux: number;
  uz: number;
  end0Neighbors: number[];
  end1Neighbors: number[];
}

const ROAD_GRAPH: RoadGraphEntry[] = (() => {
  const entries: RoadGraphEntry[] = EGYPT_ROADS.map((r) => {
    const dx = r.x2 - r.x1;
    const dz = r.z2 - r.z1;
    const length = Math.max(1, Math.hypot(dx, dz));
    return {
      length,
      ux: dx / length,
      uz: dz / length,
      end0Neighbors: [],
      end1Neighbors: [],
    };
  });
  for (let i = 0; i < EGYPT_ROADS.length; i++) {
    const a = EGYPT_ROADS[i];
    for (let j = 0; j < EGYPT_ROADS.length; j++) {
      if (i === j) continue;
      const b = EGYPT_ROADS[j];
      const d0 = Math.min(Math.hypot(a.x1 - b.x1, a.z1 - b.z1), Math.hypot(a.x1 - b.x2, a.z1 - b.z2));
      const d1 = Math.min(Math.hypot(a.x2 - b.x1, a.z2 - b.z1), Math.hypot(a.x2 - b.x2, a.z2 - b.z2));
      if (d0 < 40) entries[i].end0Neighbors.push(j);
      if (d1 < 40) entries[i].end1Neighbors.push(j);
    }
  }
  return entries;
})();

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

  private city!: CityWorld;
  private worldLife: WorldLifeSystem | null = null;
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
  private readonly rainCount = 340;
  private rainIntensity = 0;
  private clutter: GroundClutter | null = null;
  private horizon: HorizonRidge | null = null;
  private palms: RoadsidePalms | null = null;
  private roadWetness = 0.0;
  private sandPoints: THREE.Points | null = null;
  private sandGeo: THREE.BufferGeometry | null = null;
  private sandMat: THREE.PointsMaterial | null = null;
  private sandPosAttr: THREE.BufferAttribute | null = null;
  private sandSeeds: Float32Array | null = null;
  private readonly sandCount = 260;
  private sandIntensity = 0;
  private sandClumpMesh: THREE.InstancedMesh | null = null;
  private sandClumpGeo: THREE.BufferGeometry | null = null;
  private sandClumpMat: THREE.MeshStandardMaterial | null = null;
  private readonly sandClumpCount = 160;
  private sandClumpPos = new Float32Array(160 * 3);
  private sandClumpVel = new Float32Array(160 * 3);
  private sandClumpLife = new Float32Array(160);
  private sandClumpScale = new Float32Array(160);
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
  private traffic: TrafficEntity[] = [];
  private trafficNextSpawnIdx = 0;
  private trafficTotalTarget = 0;
  private trafficTaxiCount = 0;
  private trafficBedouinCount = 0;
  private activeTrafficIndices: number[] = [];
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
  private showroomDist = 6.2;
  private showroomViewCache = {
    viewW: 0,
    viewH: 0,
    coverW: -1,
    coverH: -1,
    fitDist: 5.5,
    lastDomCheckFrame: -999,
  };

  // Live Online Multiplayer state
  private multiplayerActive = false;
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
  private readonly windCount = 46;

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
  private dayPhase = 0.52; // بداية اللعب: نهار صافٍ
  private dayClock = 0;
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
  private _cNightHemiSky = new THREE.Color(0x3b63a3);
  private _cNightHemiGnd = new THREE.Color(0x161c28);
  private _cNightSun = new THREE.Color(0xc4dcff);
  private _cRotorCool = new THREE.Color(0xff2a0a);
  private _cRotorHot = new THREE.Color(0xff8e2b);
  private seenBuildings = new Set<object>();
  private safePx = 152;
  private safePz = -880;
  private londonWorldActive = false;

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
        antialias:
          this.settings.quality !== 'low' &&
          (!this.isMobileViewport() || this.settings.quality === 'high' || this.settings.quality === 'ultra'),
        powerPreference: 'high-performance',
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
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = false;
    this.applyRendererQuality();
    this.renderer.setSize(viewW, viewH);
    container.appendChild(this.renderer.domElement);
    // A lightweight display-level grade boosts saturation and contrast without
    // adding another WebGL post-processing pass or touching any 3D model.
    this.renderer.domElement.style.filter = 'saturate(1.16) contrast(1.015)';

    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);

    this.scene = new THREE.Scene();
    const aspect = viewW / viewH;
    this.cam = new THREE.PerspectiveCamera(62, aspect, 0.25, 9200);
    this.cam.layers.enable(1); // Render cars on their unlit layer while keeping the world visible.
    this.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());

    // Crisp lighting rig: Hemisphere + Sun Directional + subtle cool sky rim light on desktop
    this.hemiLight = new THREE.HemisphereLight(0x7cc8ff, 0x7a6342, 1.38);
    this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xfffdf2, 3.6);
    this.sunLight.castShadow = false;
    this.scene.add(this.sunLight, this.sunLight.target);
    if (!this.isSoftwareGl && !this.isMobileViewport()) {
      this.rimLight = new THREE.DirectionalLight(0x8ec8ff, 0.95);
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

    // Generate studio/sky IBL inside initAsync after first progress paint so UI never stalls at 5%.
    try {
      this.envTex = createOutdoorEnvironment(this.renderer);
      this.scene.environment = this.envTex;
    } catch {
      this.envTex = null;
    }

    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    const mobile = this.isMobileViewport();
    const maxGpuTex = this.renderer.capabilities.maxTextureSize || 1024;
    const tq = this.settings.textureQuality;
    const qInit = this.settings.quality;
    setMaxTextureSize(
      mobile
        ? Math.min(maxGpuTex, tq === 'low' ? 768 : 1536)
        : Math.min(maxGpuTex, tq === 'low' ? 1024 : tq === 'medium' ? 1536 : 2048)
    );
    const texScale =
      this.isSoftwareGl
        ? 0.55
        : tq === 'low'
          ? 0.72
          : 1.0;
    setTextureDetailScale(texScale);

    const foundSpec = CARS_CATALOG.find((c) => c.id === initialCarId) || CARS_CATALOG[0];
    const softGlow = createSoftGlowTexture();
    const initAniso = this.getEffectiveAnisotropy();

    // Prioritize the player's active car + compact starter traffic + Tuk-Tuk & Microbus GLBs; drain heavier GLBs cleanly in background.
    const immediateUrls = Array.from(
      new Set(
        [
          foundSpec.modelUrl || '',
          'cars/2009_renault_megane_grand_tour.glb',
          'cars/2003_ford_e-450_ambulance.glb',
          'cars/low_poly_autorickshaw_aka_tuktuk.glb',
          'models/hiace.glb',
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
    preloadCarModels(immediateUrls, deferredUrls);

    this.carAssets = createSharedCarAssets(initAniso);
    this.dashCluster = new DynamicDashboardCluster(initAniso);
    this.scene.background = new THREE.Color(0x9bd3ff);
    this.scene.fog = new THREE.Fog(0x9bd3ff, 2100, 9200);
    this.skySystem = new SkyCloudSystem(this.scene, this.dayPhase);
    this.skySystem.setQuality(!this.isSoftwareGl && !mobile && (qInit === 'high' || qInit === 'ultra'), true);
    this.skyPlane = createSkyPlaneSystem(this.scene, initAniso);
    this.updateDayNightCycle(this.dayPhase, true);

    onProgress?.(38, 'جاري تحميل خريطة لندن الأساسية...');
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    // Replace the complete Egyptian procedural world with the uploaded London city.
    // Align the imported model's lowest world-space point with the game's Y=0 ground
    // plane instead of assuming a fixed GLB vertical offset.
    try {
      const londonLoader = new GLTFLoader();
      const londonGltf = await londonLoader.loadAsync(`${import.meta.env.BASE_URL}assets/london_city.glb`);
      if (this.destroyed || isAborted?.()) return;
      const londonCity = londonGltf.scene;
      // The final road alignment below applies the actual city height.
      // Start at zero; do not rely on this temporary value.
      londonCity.position.set(0, 0, 0);
      londonCity.updateMatrixWorld(true);
      // Align to the actual drivable street surface at the player's spawn.
      // The GLB also contains a large, perfectly flat sea plane; selecting the
      // largest thin horizontal mesh mistakenly aligned the city to the sea.
      // Find the closest real street triangle to the intended spawn point.
      // This uses the road mesh itself, not the model origin or the sea plane.
      let nearestRoad: { x: number; y: number; z: number; distanceSq: number } | null = null;
      londonCity.updateMatrixWorld(true);
      const intendedSpawnX = 152;
      const intendedSpawnZ = -880;
      londonCity.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const materialNames = materials.map((material) => material?.name || '').join(' ').toLowerCase();
        if (!materialNames.includes('street') || materialNames.includes('lightmap')) return;
        const position = mesh.geometry.getAttribute('position');
        if (!position) return;
        const index = mesh.geometry.index;
        const vertexCount = index ? index.count : position.count;
        const a = new THREE.Vector3();
        const b = new THREE.Vector3();
        const c = new THREE.Vector3();
        const ab = new THREE.Vector3();
        const ac = new THREE.Vector3();
        const normal = new THREE.Vector3();
        for (let i = 0; i + 2 < vertexCount; i += 3) {
          const ia = index ? index.getX(i) : i;
          const ib = index ? index.getX(i + 1) : i + 1;
          const ic = index ? index.getX(i + 2) : i + 2;
          a.fromBufferAttribute(position, ia).applyMatrix4(mesh.matrixWorld);
          b.fromBufferAttribute(position, ib).applyMatrix4(mesh.matrixWorld);
          c.fromBufferAttribute(position, ic).applyMatrix4(mesh.matrixWorld);
          const minY = Math.min(a.y, b.y, c.y);
          const maxY = Math.max(a.y, b.y, c.y);
          if (maxY - minY > 0.2) continue;
          ab.subVectors(b, a);
          ac.subVectors(c, a);
          normal.crossVectors(ab, ac);
          if (normal.lengthSq() < 1e-10) continue;
          normal.normalize();
          if (Math.abs(normal.y) < 0.94) continue;
          const x = (a.x + b.x + c.x) / 3;
          const y = (a.y + b.y + c.y) / 3;
          const z = (a.z + b.z + c.z) / 3;
          const dx = x - intendedSpawnX;
          const dz = z - intendedSpawnZ;
          const distanceSq = dx * dx + dz * dz;
          if (!nearestRoad || distanceSq < nearestRoad.distanceSq) {
            nearestRoad = { x, y, z, distanceSq };
          }
        }
      });
      if (nearestRoad) {
        londonCity.position.y = -nearestRoad.y;
        this.safePx = nearestRoad.x;
        this.safePz = nearestRoad.z;
        console.info('London player spawn placed on nearest street:', nearestRoad);
      } else {
        // Keep the known spawn coordinates; never align the city to a sea/ground plane.
        londonCity.position.y = 0;
        this.safePx = intendedSpawnX;
        this.safePz = intendedSpawnZ;
        console.warn('No named street triangles found in London GLB; using default spawn.');
      }
      londonCity.updateMatrixWorld(true);
      const spawnX = 152;
      const spawnZ = -880;
      londonCity.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const materialNames = materials.map((material) => material?.name || '').join(' ').toLowerCase();
        // Use the actual street material only; exclude its lightmap copy and sea.
        if (!materialNames.includes('street') || materialNames.includes('lightmap')) return;
        const position = mesh.geometry.getAttribute('position');
        if (!position) return;
        const index = mesh.geometry.index;
        const vertexCount = index ? index.count : position.count;
        const a = new THREE.Vector3();
        const b = new THREE.Vector3();
        const c = new THREE.Vector3();
        const ab = new THREE.Vector3();
        const ac = new THREE.Vector3();
        const normal = new THREE.Vector3();
        for (let i = 0; i + 2 < vertexCount; i += 3) {
          const ia = index ? index.getX(i) : i;
          const ib = index ? index.getX(i + 1) : i + 1;
          const ic = index ? index.getX(i + 2) : i + 2;
          a.fromBufferAttribute(position, ia).applyMatrix4(mesh.matrixWorld);
          b.fromBufferAttribute(position, ib).applyMatrix4(mesh.matrixWorld);
          c.fromBufferAttribute(position, ic).applyMatrix4(mesh.matrixWorld);
          const minY = Math.min(a.y, b.y, c.y);
          const maxY = Math.max(a.y, b.y, c.y);
          if (maxY - minY > 0.2) continue;
          ab.subVectors(b, a);
          ac.subVectors(c, a);
          normal.crossVectors(ab, ac);
          if (normal.lengthSq() < 1e-10) continue;
          normal.normalize();
          if (Math.abs(normal.y) < 0.94) continue;
          const centerX = (a.x + b.x + c.x) / 3;
          const centerZ = (a.z + b.z + c.z) / 3;
          if (Math.abs(centerX - spawnX) > 70 || Math.abs(centerZ - spawnZ) > 70) continue;
          roadHeights.push((a.y + b.y + c.y) / 3);
        }
      });
      if (roadHeights.length) {
        roadHeights.sort((a, b) => a - b);
        const roadY = roadHeights[Math.floor(roadHeights.length / 2)];
        londonCity.position.y = -roadY;
        console.info('London spawn road aligned to Y=0:', roadY, 'offset:', londonCity.position.y);
      } else {
        // Never align to the sea or a rooftop if no road is found.
        londonCity.position.y = 0;
        console.warn('No street triangles found around London spawn; model origin kept unchanged.');
      }
      londonCity.updateMatrixWorld(true);

      // Build real collision volumes from the imported building meshes. The
      // previous London setup used an empty solids map, so cars could pass
      // through every imported wall/building despite the collision solver.
      const londonSolids: Record<string, BuildingCollider[]> = {};
      const colliderKeys = new Set<string>();
      const addLondonCollider = (box: THREE.Box3) => {
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        // Ignore roads, ground sheets, distant skyline shells and oversized
        // merged city blocks; retain bounded building/structure meshes.
        if (size.y < 5 || size.x < 5 || size.z < 5 ||
            size.x > 420 || size.z > 420 || size.y > 420) return;
        const key = [center.x, center.z, size.x, size.z]
          .map((v) => Math.round(v / 2)).join(':');
        if (colliderKeys.has(key)) return;
        colliderKeys.add(key);
        const collider: BuildingCollider = {
          x: center.x, z: center.z,
          hw: Math.max(1, size.x * 0.5),
          hd: Math.max(1, size.z * 0.5),
          h: size.y,
        };
        const minCellX = Math.floor((center.x - collider.hw) / 80);
        const maxCellX = Math.floor((center.x + collider.hw) / 80);
        const minCellZ = Math.floor((center.z - collider.hd) / 80);
        const maxCellZ = Math.floor((center.z + collider.hd) / 80);
        for (let gx = minCellX; gx <= maxCellX; gx++) {
          for (let gz = minCellZ; gz <= maxCellZ; gz++) {
            const cellKey = `${gx},${gz}`;
            (londonSolids[cellKey] ||= []).push(collider);
          }
        }
      };
      londonCity.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const bounds = new THREE.Box3().setFromObject(mesh);
        addLondonCollider(bounds);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.frustumCulled = true;
      });
      this.scene.add(londonCity);
      this.londonWorldActive = true;

      // Keep gameplay systems active and feed the collision solver London data.
      this.city = {
        solids: londonSolids,
        fuelStations: [],
        checkpoints: [],
        speedBumps: [],
        challengeGates: [],
        update: () => {},
        checkLampHit: (_px, _pz, _sv, vx, vz) => ({ vx, vz, hit: false }),
        setDayNightState: () => {},
        setDrawDistance: () => {},
        setTextureAnisotropy: () => {},
        dispose: () => {
          londonCity.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.geometry?.dispose();
          });
        },
      };
      this.clutter = null;
      this.horizon = null;
      this.palms = null;
      this.city.setDrawDistance(this.settings.drawDistance);
      onProgress?.(52, 'تم تحميل لندن وتجهيز طريق البداية...');
    } catch (error) {
      this.londonWorldActive = false;
      console.error('تعذر تحميل مدينة لندن الأساسية:', error);
      throw new Error('تعذر تحميل خريطة لندن. تحقق من ملف assets/london_city.glb ثم أعد المحاولة.');
    }
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    this.worldLife = createWorldLifeSystem(this.scene, []);
    this.skidMarks = new SkidMarkSystem(this.scene, initAniso);

    // Pooled 3D Collision Sparks (64) + Turbulent Tire Smoke (96) + Exhaust (44) + Wake (48)
    for (let i = 0; i < 64; i++) {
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

    for (let i = 0; i < 96; i++) {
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

    for (let i = 0; i < 44; i++) {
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

    for (let i = 0; i < 48; i++) {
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
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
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
      await waitForCarModelReady(foundSpec.modelUrl, 4500);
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
    this.playerCar.group.position.set(this.safePx, 0, this.safePz);
    this.updateDayNightCycle(this.dayPhase);
    this.scene.add(this.playerCar.group);
    this.audio.setEngineType(this.playerSpec.engineType);
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    // Spawn an immediate starter wave of cached/lightweight vehicles;
    // remaining traffic streams cleanly in staggered frames when frame time allows.
    this.trafficTotalTarget = this.isSoftwareGl
      ? 6
      : this.isMobileViewport()
        ? 8
        : this.settings.trafficDensity === 'low'
          ? 20
          : this.settings.trafficDensity === 'medium'
            ? 28
            : 36;
    this.trafficNextSpawnIdx = 0;
    this.trafficTaxiCount = 0;
    this.trafficBedouinCount = 0;
    this.pendingRivalIdx = 0;

    const initialWave = Math.min(this.trafficTotalTarget, this.isMobileViewport() ? 2 : 8);
    while (this.trafficNextSpawnIdx < initialWave) {
      this.spawnTrafficActor(this.trafficNextSpawnIdx++);
    }

    onProgress?.(94, 'جاري تجهيز الرسوميات والمؤثرات...');
    this.cam.position.set(this.safePx, 2.28, this.safePz + 5.85);
    this.cam.lookAt(this.safePx, 0.96, this.safePz - 6.5);
    this.skySystem.update(0, this.cam.position);
    this.updateDayNightCycle(this.dayPhase);
    this.sunLight.position.set(this.safePx + this._sunDir.x * 420, Math.max(85, this._sunDir.y * 420), this.safePz + this._sunDir.z * 420);
    this.sunLight.target.position.set(this.safePx, 0, this.safePz);

    const rendererAny = this.renderer as unknown as {
      compileAsync?: (object: THREE.Object3D, camera: THREE.Camera, targetScene?: THREE.Scene | null) => Promise<THREE.Object3D>;
    };
    if (typeof rendererAny.compileAsync === 'function' && !this.destroyed) {
      try {
        await Promise.race([
          rendererAny.compileAsync(this.scene, this.cam),
          new Promise<void>((res) => setTimeout(res, 1800)),
        ]);
      } catch {
        // Fallback smoothly if compileAsync is unsupported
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

  private spawnTrafficActor(i: number) {
    const findCar = (id: string) => CARS_CATALOG.find((c) => c.id === id) || CARS_CATALOG[0];
    const allTrafficSpecs = [
      findCar('renault_megane_grand_tour_2009'),
      findCar('chevrolet_camaro_1le'),
      findCar('lotus_exige_cup_380_2017'),
      findCar('aston_martin_vantage_gte_2018'),
      findCar('renault_megane_grand_tour_2009'),
      findCar('ford_e450_ambulance_2003'),
      findCar('jeep_gladiator_2020'),
    ];
    const policeSpecs = [
      findCar('chevrolet_camaro_1le'),
      findCar('lotus_exige_cup_380_2017'),
      findCar('aston_martin_vantage_gte_2018'),
    ];
    const readyOrFast = (spec: CarSpec, fallback: CarSpec): CarSpec =>
      !spec.modelUrl || isCarModelReady(spec.modelUrl) ? spec : fallback;

    const trafficPalette = [
      '#eef2f6',
      '#1c355e',
      '#147a5c',
      '#c98a2c',
      '#8a1c2b',
      '#36414f',
      '#171a21',
      '#d6dde6',
      '#9ca3af',
      '#0c5ee8',
    ];
    const trafficRims: ('silver' | 'black' | 'gold')[] = ['silver', 'black', 'gold'];

    const isPolice = i % 9 === 0;
    const isTaxi = !isPolice && i % 5 === 2 && this.trafficTaxiCount < 8;
    const isEmergency = !isPolice && !isTaxi && i % 8 === 4 && this.trafficBedouinCount < 6;
    const isTukTuk = !isPolice && !isTaxi && !isEmergency && i % 7 === 3;
    const isMicrobus = !isPolice && !isTaxi && !isEmergency && !isTukTuk && i % 6 === 1;

    const microbusColors = ['#ffffff', '#fff8e1', '#dce9ff', '#e8eef5'];
    const fastSedan = findCar('renault_megane_grand_tour_2009');
    const rawSpec = isPolice
      ? readyOrFast(policeSpecs[Math.floor(i / 9) % policeSpecs.length], findCar('chevrolet_camaro_1le'))
      : isEmergency
        ? findCar('ford_e450_ambulance_2003')
        : isMicrobus
          ? readyOrFast(findCar('toyota_hiace_microbus'), fastSedan)
          : isTaxi
            ? fastSedan
            : isTukTuk
              ? readyOrFast(findCar('tuktuk_classic'), fastSedan)
              : readyOrFast(allTrafficSpecs[i % allTrafficSpecs.length], fastSedan);

    const tSpec = rawSpec;

    if (isTaxi) this.trafficTaxiCount++;
    if (isEmergency) this.trafficBedouinCount++;

    const car = buildCarWithoutSceneLighting(tSpec, this.carAssets, {
      colorHex: isPolice
        ? '#111827'
        : isTaxi
          ? '#f8fafc'
          : tSpec.id === 'toyota_hiace_microbus'
            ? microbusColors[i % microbusColors.length]
            : trafficPalette[i % trafficPalette.length],
      detailedInterior: false,
      withLights: false,
      lightweightPaint: true,
      rimFinish: isPolice || isTaxi ? 'black' : trafficRims[i % trafficRims.length],
      policeLivery: isPolice,
      taxiLivery: isTaxi,
      onReady: this.compileObjectShadersAsync,
    });
    car.group.visible = false;
    this.scene.add(car.group);

    const isAmbulance = tSpec.id === 'ford_e450_ambulance_2003';
    const isMicrobusTraffic = tSpec.id === 'toyota_hiace_microbus';
    const isTukTukTraffic = tSpec.id === 'tuktuk_classic';
    const baseSpd = isTukTukTraffic
      ? 11 + Math.random() * 5
      : isAmbulance || isMicrobusTraffic
        ? 14 + Math.random() * 6
        : isPolice
          ? 14 + Math.random() * 6
          : 16 + Math.random() * 10;

    const initialLane = isAmbulance ? 1 : ((i % 2) as 0 | 1);
    this.traffic.push({
      spec: tSpec,
      car,
      sp: baseSpd,
      curSpeed: baseSpd,
      d: 1,
      roadIdx: 0,
      t: 0.5,
      laneTrack: initialLane,
      laneBlend: initialLane,
      laneSwitchCooldown: 2.0 + Math.random() * 4.0,
      hornCooldown: 0,
      isPolice,
      isTruck: false,
      halfW: isMicrobusTraffic ? 1.12 : isAmbulance ? 1.15 : isTukTukTraffic ? 0.78 : undefined,
      halfL: isMicrobusTraffic ? 2.58 : isAmbulance ? 3.15 : isTukTukTraffic ? 1.5 : undefined,
      wheelR: isMicrobusTraffic ? 0.365 : isAmbulance ? 0.46 : isTukTukTraffic ? 0.27 : undefined,
      pursuing: false,
      heading: 0,
      targetHeading: 0,
      steer: 0,
      pitch: 0,
      roll: 0,
      braking: false,
      turnCooldown: 0,
      ready: false,
      knockVx: 0,
      knockVz: 0,
      spin: 0,
      spinVel: 0,
    });
  }

  private roadSurfaceAt(x: number, z: number, y: number) {
    // Flyover decks are paved 8 cm above their own height
    if (y > 0.5 && getRoadElevationAt(x, z, y) > 0.5) return 0.08;
    return getRoadSurfaceY(x, z);
  }

  /** Eases the car up or down where the pavement starts, and keeps its contact shadow on top of it. */
  private smoothLift(car: BuiltCar, target: number, dt: number, groundOffset = 0) {
    const data = car.group.userData;
    const lift = THREE.MathUtils.damp((data.lift as number | undefined) ?? target, target, 20, dt);
    data.lift = lift;
    let shadow = data.shadow as THREE.Object3D | null | undefined;
    if (shadow === undefined) {
      shadow = car.group.children.find((o) => o.userData.contactShadow) ?? null;
      data.shadow = shadow;
    }
    if (shadow) shadow.position.y = lift + 0.016 - groundOffset;
    return lift;
  }

  /** Corrects models whose tyre bottom does not sit exactly on the model's ground line. */
  private wheelFit(w: BuiltCar['wheels'][number]) {
    return w.actualRadius ? THREE.MathUtils.clamp(w.actualRadius * 1.004 - w.baseY, -0.08, 0.12) : 0;
  }

  /**
   * How far the body moves the point where this wheel is mounted. Most wheels hang from the car
   * root and do not move with it; extra axles and three-wheelers may hang from the tilting body.
   */
  private bodyShiftAt(car: BuiltCar, w: BuiltCar['wheels'][number]) {
    if (w.steerPivot.parent !== car.bodyTiltGroup) return 0;
    const tilt = car.bodyTiltGroup.rotation;
    return car.bodyTiltGroup.position.y + w.xLocal * Math.sin(tilt.z) - w.zLocal * Math.sin(tilt.x);
  }

  private seatCar(car: BuiltCar, dt: number) {
    if (!car.group.visible) return;
    const p = car.group.position;
    const lift = this.smoothLift(car, this.roadSurfaceAt(p.x, p.z, p.y), dt);
    const roadBounce = (car.group.userData.roadBounce as number | undefined) ?? 0;
    car.bodyTiltGroup.position.y = lift + roadBounce;
    for (let i = 0; i < car.wheels.length; i++) {
      const w = car.wheels[i];
      w.suspPivot.position.y = lift + this.wheelFit(w) - this.bodyShiftAt(car, w);
    }
  }

  private processBackgroundBuildQueue(rawDt: number) {
    // Skip background instantiation during frame spikes; trickle at most 1 actor every 3 frames
    if (rawDt > 0.022 || this.frameCounter % (this.isMobileViewport() ? 10 : 3) !== 0) return;
    if (this.trafficNextSpawnIdx < this.trafficTotalTarget) {
      this.spawnTrafficActor(this.trafficNextSpawnIdx++);
      return;
    }
    if (this.pendingRivalIdx < (this.isMobileViewport() ? 2 : 4)) {
      this.buildSingleRival(this.pendingRivalIdx++);
    }
  }

  private buildMinimapBase() {
    const MM = 240;
    const mb = this.minimapBase.getContext('2d')!;
    const mapMinX = this.londonWorldActive ? -820 : WORLD_MIN_X;
    const mapMaxX = this.londonWorldActive ? 820 : WORLD_MAX_X;
    const mapMinZ = this.londonWorldActive ? -1490 : WORLD_MIN_Z;
    const mapMaxZ = this.londonWorldActive ? 590 : WORLD_MAX_Z;
    const worldW = mapMaxX - mapMinX;
    const worldH = mapMaxZ - mapMinZ;
    const mmScaleX = MM / worldW;
    const mmScaleZ = MM / worldH;
    const toMMX = (x: number) => (x - mapMinX) * mmScaleX;
    const toMMZ = (z: number) => (z - mapMinZ) * mmScaleZ;

    if (this.londonWorldActive) {
      mb.fillStyle = '#24313b';
      mb.fillRect(0, 0, MM, MM);
      // Clean London street-grid schematic in the imported model's coordinate frame.
      mb.strokeStyle = '#84939d';
      mb.lineWidth = 1.25;
      for (let x = -700; x <= 700; x += 100) {
        mb.beginPath(); mb.moveTo(toMMX(x), 0); mb.lineTo(toMMX(x), MM); mb.stroke();
      }
      for (let z = -1400; z <= 500; z += 100) {
        mb.beginPath(); mb.moveTo(0, toMMZ(z)); mb.lineTo(MM, toMMZ(z)); mb.stroke();
      }
      mb.strokeStyle = '#e7c66a';
      mb.lineWidth = 3;
      mb.beginPath(); mb.moveTo(toMMX(-760), toMMZ(-620)); mb.lineTo(toMMX(760), toMMZ(-620)); mb.stroke();
      mb.fillStyle = '#f8fafc';
      mb.font = 'bold 13px sans-serif';
      mb.fillText('LONDON', 8, 17);
      return;
    }

    // Paint Egypt's physical geography via direct ImageData buffer (zero fillRect stalls)
    const img = mb.createImageData(MM, MM);
    const data = img.data;
    const stepPx = 2;
    for (let py = 0; py < MM; py += stepPx) {
      const wz = WORLD_MIN_Z + (py + 1) / mmScaleZ;
      for (let px = 0; px < MM; px += stepPx) {
        const wx = WORLD_MIN_X + (px + 1) / mmScaleX;
        let r = 54;
        let g = 43;
        let b = 29; // Sahara Desert
        if (isWaterAt(wx, wz)) {
          r = 13;
          g = 110;
          b = 158;
        } else if (wx > 2050 && wz < -480) {
          r = 86;
          g = 57;
          b = 37; // Sinai Mountains
        } else if (
          (wz < -1420 && wx > -960 && wx < 1120) ||
          (wz >= -1420 && wx > -1500 && Math.abs(wx - getNileCenterX(wz)) < 190)
        ) {
          r = 30;
          g = 82;
          b = 46; // Nile Delta & Valley
        } else if (wx > 960) {
          r = 69;
          g = 51;
          b = 35; // Eastern Desert & Red Sea Hills
        }
        for (let dy = 0; dy < stepPx; dy++) {
          const row = (py + dy) * MM;
          for (let dx = 0; dx < stepPx; dx++) {
            const o = (row + px + dx) * 4;
            data[o] = r;
            data[o + 1] = g;
            data[o + 2] = b;
            data[o + 3] = 255;
          }
        }
      }
    }
    mb.putImageData(img, 0, 0);

    // Draw all highways with crisp casing
    for (const road of EGYPT_ROADS) {
      mb.strokeStyle =
        road.kind === 'coastal'
          ? '#67e8f9'
          : road.kind === 'express'
          ? '#facc15'
          : road.kind === 'urban'
          ? '#f8fafc'
          : '#94a3b8';
      mb.lineWidth = road.kind === 'express' || road.kind === 'coastal' ? 2.1 : 1.4;
      mb.beginPath();
      mb.moveTo(toMMX(road.x1), toMMZ(road.z1));
      mb.lineTo(toMMX(road.x2), toMMZ(road.z2));
      mb.stroke();
    }

    // City hub dots
    for (const gov of EGYPT_GOVERNORATES) {
      mb.fillStyle = gov.id === 'cairo' || gov.id === 'alexandria' ? '#38bdf8' : '#e2e8f0';
      mb.beginPath();
      mb.arc(toMMX(gov.x), toMMZ(gov.z), gov.hubKind === 'capital' ? 3.2 : 2.0, 0, Math.PI * 2);
      mb.fill();
    }

    // Giza pyramid markers
    mb.fillStyle = '#eab308';
    for (const [px, pz, pr] of [
      [-1330, -390, 5.5],
      [-1680, 10, 5.0],
      [-1990, 310, 4.0],
    ]) {
      const mx = toMMX(px);
      const mz = toMMZ(pz);
      mb.beginPath();
      mb.moveTo(mx, mz - pr);
      mb.lineTo(mx + pr, mz + pr * 0.8);
      mb.lineTo(mx - pr, mz + pr * 0.8);
      mb.closePath();
      mb.fill();
    }

    // Street Race markers
    mb.fillStyle = '#ffffff';
    mb.fillRect(toMMX(STREET_RACE_X) - 8, toMMZ(STREET_RACE_END_Z) - 2, 16, 3.5);
    mb.fillStyle = '#4ade80';
    mb.fillRect(toMMX(STREET_RACE_X) - 8, toMMZ(STREET_RACE_START_Z) - 2, 16, 3.5);

    // Fuel Stations (emerald markers) & Police Checkpoints (red/blue markers)
    for (const fs of this.city.fuelStations) {
      const fx = toMMX(fs.x);
      const fz = toMMZ(fs.z);
      mb.fillStyle = '#10b981';
      mb.strokeStyle = '#ffffff';
      mb.lineWidth = 1.0;
      mb.beginPath();
      mb.arc(fx, fz, 2.8, 0, Math.PI * 2);
      mb.fill();
      mb.stroke();
    }
    for (const cp of this.city.checkpoints) {
      const cx = toMMX(cp.x);
      const cz = toMMZ(cp.z);
      mb.fillStyle = '#ef4444';
      mb.fillRect(cx - 2.6, cz - 1.5, 2.6, 3.0);
      mb.fillStyle = '#3b82f6';
      mb.fillRect(cx, cz - 1.5, 2.6, 3.0);
    }
    // Traffic Congestion Zones
    for (const cz of CONGESTION_ZONES) {
      const zx = toMMX(cz.x);
      const zz = toMMZ(cz.z);
      const zr = Math.max(3.5, cz.radius * mmScaleX);
      mb.fillStyle = 'rgba(245, 158, 11, 0.28)';
      mb.strokeStyle = 'rgba(245, 158, 11, 0.85)';
      mb.lineWidth = 1.1;
      mb.beginPath();
      mb.arc(zx, zz, zr, 0, Math.PI * 2);
      mb.fill();
      mb.stroke();
    }
  }

  private getEffectiveAnisotropy(): number {
    if (this.isSoftwareGl) return 1;
    const tq = this.settings.textureQuality;
    if (tq === 'low') return Math.min(4, this.anisotropy);
    if (tq === 'medium') return Math.min(12, this.anisotropy);
    return this.anisotropy;
  }

  private isMobileViewport(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(max-width: 900px), (pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0
    );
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
      const targetSamples = maxSamples >= 4 ? 4 : maxSamples >= 2 ? 2 : 0;
      const rt = new THREE.WebGLRenderTarget(rtW, rtH, {
        type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        samples: targetSamples,
      });
      const composer = new EffectComposer(this.renderer, rt);
      composer.setPixelRatio(pr);
      composer.setSize(viewW, viewH);
      composer.addPass(new RenderPass(this.scene, this.cam));
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(viewW, viewH),
        q === 'ultra' ? 0.16 : 0.11,
        0.14,
        2.65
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
    if (this.isSoftwareGl || this.adaptiveLevel === 2) return 'short';
    if (this.isMobileViewport() && this.settings.drawDistance === 'far') return 'medium';
    return this.settings.drawDistance;
  }

  private applyRuntimeQualityState() {
    const q = this.settings.quality;
    const mobileViewport = this.isMobileViewport();
    // High-quality rendering with a mobile-safe adaptive pixel budget.
    // Start crisp (up to 1.75x on phones); reduce only when measured frame time
    // is poor, and never fall below native CSS resolution on hardware WebGL.
    const viewWidth = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
    const viewHeight = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
    const gl = this.renderer.getContext();
    const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const hardwarePixelRatioCap = Math.min(
      (maxViewport?.[0] || 4096) / viewWidth,
      (maxViewport?.[1] || 4096) / viewHeight
    );
    const mobilePixelCap =
      q === 'ultra' ? 1.65 : q === 'high' ? 1.45 : q === 'medium' ? 1.25 : 1.0;
    const desktopPixelCap =
      q === 'ultra' ? 1.85 : q === 'high' ? 1.6 : q === 'medium' ? 1.35 : 1.0;
    const pixelCap = mobileViewport ? mobilePixelCap : desktopPixelCap;
    const adaptiveScale = mobileViewport
      ? this.adaptiveLevel === 0 ? 1.0 : this.adaptiveLevel === 1 ? 0.85 : 0.72
      : this.adaptiveLevel === 0 ? 1.0 : this.adaptiveLevel === 1 ? 0.88 : 0.76;
    const requestedPixelRatio = Math.max(1, Math.min(window.devicePixelRatio || 1, pixelCap));
    const nextPr = this.isSoftwareGl
      ? 1
      : Math.min(Math.max(1, requestedPixelRatio * adaptiveScale), hardwarePixelRatioCap);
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
        const targetMapSize =
          q === 'ultra' && this.settings.shadowQuality === 'high' && this.adaptiveLevel === 0 ? 2048 : 1024;
        const ortho = targetMapSize >= 2048 ? 44 : 34;
        const sc = this.sunLight.shadow.camera;
        sc.left = -ortho;
        sc.right = ortho;
        sc.top = ortho;
        sc.bottom = -ortho;
        sc.near = 40;
        sc.far = 780;
        sc.updateProjectionMatrix();
        this.sunLight.shadow.bias = -0.00035;
        this.sunLight.shadow.normalBias = 0.025;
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

    // Direct hardware MSAA fast path on Low/Medium/High; composer bloom/clarity strictly on desktop Ultra
    const shouldCompose =
      !this.isSoftwareGl &&
      !mobileViewport &&
      q === 'ultra' &&
      this.adaptiveLevel === 0;
    if (shouldCompose && !this.composer) {
      this.setupComposer(viewWidth, viewHeight);
    } else if (!shouldCompose) {
      this.useComposer = false;
    } else if (this.composer) {
      this.composer.setPixelRatio(nextPr);
      this.composer.setSize(viewWidth, viewHeight);
      this.useComposer = true;
    }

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
      const targetFar = effDraw === 'short' ? 4400 : effDraw === 'medium' ? 7200 : 9600;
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
      const drawFogMult = effDraw === 'short' ? 0.78 : effDraw === 'medium' ? 1.08 : 1.42;
      this.scene.fog.near =
        (3600 * db + 2900 * gb + 2100 * nb) *
        drawFogMult *
        (1 - this.sandIntensity * 0.62);
      this.scene.fog.far =
        (10500 * db + 8600 * gb + 6400 * nb) *
        drawFogMult *
        (1 - this.rainIntensity * 0.12 - this.sandIntensity * 0.56);
    }

    setMixed(this.hemiLight.color, this._cDayHemiSky, this._cGoldHemiSky, this._cNightHemiSky);
    setMixed(this.hemiLight.groundColor, this._cDayHemiGnd, this._cGoldHemiGnd, this._cNightHemiGnd);
    this.hemiLight.intensity = 1.44 * db + 1.3 * gb + 0.94 * nb;

    setMixed(this.sunLight.color, this._cDaySun, this._cGoldSun, this._cNightSun);
    this.sunLight.intensity = (3.85 * db + 3.55 * gb + 1.65 * nb) * (1 - this.rainIntensity * 0.2);

    if (this.rimLight) {
      this.rimLight.intensity = 1.05 * db + 0.85 * gb + 0.58 * nb;
    }

    this.scene.environmentIntensity = 0.98 * db + 0.82 * gb + 0.38 * nb;
    this.renderer.toneMappingExposure = 1.02 * db + 1.06 * gb + 1.12 * nb;
    setPalmDaylight(db + 0.85 * gb + 0.3 * nb);
    // التوهج للأنوار العميقة ليلاً فقط حتى تبقى صورة النهار والغروب نقية 100% بلا أي ضبابية
    if (this.bloomPass) {
      const base = this.settings.lightingQuality === 'ultra' ? 0.16 : 0.11;
      this.bloomPass.strength = base * Math.max(0, (nb - 0.65) / 0.35);
      this.bloomPass.enabled = this.settings.lightingQuality !== 'low' && nb > 0.65;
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
    const startY = getRoadElevationAt(x, z, 0, undefined, Boolean(labelAr && labelAr.includes('كوبري الدائري')));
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
    this.traffic.forEach((t) => {
      t.ready = false;
      t.pursuing = false;
    });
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
    if (active) {
      this.showroomYaw = this.heading + 0.65;
      this.showroomPitch = 0.16;
      this.showroomDist = 4.6;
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
    this.showroomDist = THREE.MathUtils.clamp(this.showroomDist + ddist, 3.4, 10.5);
  }

  public setGhostReplays(replays: Record<string, GhostSample[]>, onSave?: (trackId: string, samples: GhostSample[]) => void) {
    this.ghostReplays = replays || {};
    this.onSaveGhost = onSave;
  }

  public setPhotoMode(active: boolean, filter?: PhotoFilterId) {
    this.photoMode = active;
    if (filter) this.photoFilter = filter;
    if (active) {
      this.photoYaw = this.heading + 0.65;
      this.photoPitch = 0.24;
      this.photoDist = 7.4;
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
    this.photoDist = THREE.MathUtils.clamp(this.photoDist + ddist, 3.8, 16.5);
  }

  public capturePhotoDataUrl(): string | null {
    try {
      const target = this.playerCar.group.position;
      const cx = target.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;
      const cy = target.y + 0.9 + Math.sin(this.photoPitch) * this.photoDist;
      const cz = target.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;
      this.cam.position.set(cx, cy, cz);
      this.cam.lookAt(target.x, target.y + 0.78, target.z);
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
    this.startRace(RACE_TRACKS[0].id, this.raceDifficulty);
  }

  public startRace(trackId: string, difficulty: RaceDifficulty = 'medium') {
    this.ensureRivalsBuilt();
    const track = RACE_TRACKS.find((t) => t.id === trackId) || RACE_TRACKS[0];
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
    this.playerCar.group.position.set(startWp.x, 0, startWp.z);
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
      r.car.group.position.set(startWp.x + rxStart * r.x0, 0, startWp.z + rzStart * r.x0);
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

  public startMultiplayerRace(
    trackId: string,
    slotIndex: number,
    onFinish: (finishTimeMs: number) => void
  ) {
    const track = RACE_TRACKS.find((t) => t.id === trackId) || RACE_TRACKS[0];
    this.audio.init();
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

    // Auto-start room anthem: حمو المرشدي — الشباب نبارة (يشعرون بحرارة)
    this.audio.setRadioStation(4);

    // Hide AI rivals during friends online betting races
    this.rivals.forEach((r) => {
      r.car.group.visible = false;
      r.car.flames.forEach((fl) => (fl.visible = false));
    });

    const startWp = track.waypoints[0];
    const nextWp = track.waypoints[1] || startWp;
    const startHdg = Math.atan2(-(nextWp.x - startWp.x), -(nextWp.z - startWp.z));
    const rxStart = Math.cos(startHdg);
    const rzStart = -Math.sin(startHdg);
    const fxStart = -Math.sin(startHdg);
    const fzStart = -Math.cos(startHdg);
    const lateralSlots = [-11.5, -3.8, 3.8, 11.5];
    const rowStagger = [0, -4.5, 0, -4.5];
    const clampedSlot = Math.max(0, Math.min(3, slotIndex));
    const latOffset = lateralSlots[clampedSlot];
    const fwdOffset = rowStagger[clampedSlot];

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
    const sx = startWp.x + rxStart * latOffset + fxStart * fwdOffset;
    const sz = startWp.z + rzStart * latOffset + fzStart * fwdOffset;
    this.safePx = sx;
    this.safePz = sz;
    this.skidMarks.clearAll();
    this.playerCar.group.position.set(sx, 0, sz);
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.playerCar.group.rotation.set(0, startHdg, 0);
    this.playerCar.bodyTiltGroup.rotation.set(0, 0, 0);
    this.camHeading = startHdg;
    this.snapCam = true;
    this.say(`🏆 ${track.nameAr} · 🔥 حمو المرشدي - الشباب نبارة`, 3200);
  }

  public stopMultiplayerRace() {
    this.multiplayerActive = false;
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

  public setMultiplayerOpponents(poses: RemoteRacerPose[]) {
    const aliveIds = new Set<string>();
    for (const pose of poses) {
      aliveIds.add(pose.uid);
      const existing = this.remoteRacers.get(pose.uid);
      if (existing && existing.carId === pose.carId && existing.colorHex === pose.colorHex) {
        existing.targetX = pose.x;
        existing.targetY = pose.y;
        existing.targetZ = pose.z;
        existing.targetHeading = pose.heading;
        existing.car.group.visible = true;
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
      const { sprite, tex } = makeNameTagSprite(pose.name || 'صديق');
      car.group.add(sprite);
      car.group.position.set(pose.x, pose.y, pose.z);
      car.group.rotation.y = pose.heading;
      this.scene.add(car.group);
      this.remoteRacers.set(pose.uid, {
        car,
        label: sprite,
        labelTex: tex,
        targetX: pose.x,
        targetY: pose.y,
        targetZ: pose.z,
        targetHeading: pose.heading,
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
      heading: this.heading,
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
    this.wasAirborne = false;
    this.shiftCutTimer = 0;
    this.downshiftBlip = 0;
    this.prevNitro = false;
    this.steer = 0;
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

  public emergencyRefuel() {
    this.fuel = 100;
    this.carHealth = 100;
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

  private dispatchPoliceNearPlayer(countTarget: number) {
    const px = this.playerCar.group.position.x;
    const pz = this.playerCar.group.position.z;
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);

    // Find closest road near player
    let bestRoadIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < EGYPT_ROADS.length; i++) {
      const r = EGYPT_ROADS[i];
      const d = Math.hypot((r.x1 + r.x2) * 0.5 - px, (r.z1 + r.z2) * 0.5 - pz);
      if (d < bestD) {
        bestD = d;
        bestRoadIdx = i;
      }
    }

    let activeNear = 0;
    for (let i = 0; i < this.traffic.length; i++) {
      const t = this.traffic[i];
      if (!t.isPolice) continue;
      const dist = Math.hypot(t.car.group.position.x - px, t.car.group.position.z - pz);
      if (dist < 220) activeNear++;
    }

    for (let i = 0; i < this.traffic.length && activeNear < countTarget; i++) {
      const t = this.traffic[i];
      if (!t.isPolice) continue;
      const dist = Math.hypot(t.car.group.position.x - px, t.car.group.position.z - pz);
      if (dist >= 220) {
        const behindOffset = 62 + activeNear * 18;
        const sideOffset = (activeNear % 2 === 0 ? -1 : 1) * 3.8;
        let sx = px - fx * behindOffset + Math.cos(this.heading) * sideOffset;
        let sz = pz - fz * behindOffset - Math.sin(this.heading) * sideOffset;
        if (isWaterAt(sx, sz) && getMinRoadDistance(sx, sz).dist > 4) {
          const r = EGYPT_ROADS[bestRoadIdx];
          sx = (r.x1 + r.x2) * 0.5;
          sz = (r.z1 + r.z2) * 0.5;
        }
        t.car.group.position.set(sx, 0, sz);
        t.heading = this.heading;
        t.targetHeading = this.heading;
        t.car.group.rotation.y = t.heading;
        t.curSpeed = THREE.MathUtils.clamp(Math.hypot(this.vx, this.vz) * 0.52, 14, 24);
        t.pursuing = true;
        t.ready = true;
        t.knockVx = 0;
        t.knockVz = 0;
        t.spin = 0;
        t.spinVel = 0;
        activeNear++;
      }
    }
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
    const p = this.playerCar.group.position;
    if (now - this.lastImpactSoundTime > 0.22) {
      this.audio.playImpact(strength);
      this.lastImpactSoundTime = now;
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

  private placeTraffic(t: TrafficEntity) {
    const p = this.playerCar.group.position;
    const candidates: number[] = [];
    const ringCandidates: number[] = [];
    const congestionCandidates: number[] = [];
    const desertRoadCandidates: number[] = [];
    for (let i = 0; i < EGYPT_ROADS.length; i++) {
      const r = EGYPT_ROADS[i];
      const mx = (r.x1 + r.x2) * 0.5;
      const mz = (r.z1 + r.z2) * 0.5;
      const near =
        Math.hypot(p.x - mx, p.z - mz) < 1200 ||
        Math.hypot(p.x - r.x1, p.z - r.z1) < 1000 ||
        Math.hypot(p.x - r.x2, p.z - r.z2) < 1000;
      if (near) {
        candidates.push(i);
        if (
          r.kind === 'desert' ||
          r.id.includes('giza') ||
          r.id.includes('pyramids') ||
          r.id.includes('siwa') ||
          r.id.includes('sinai')
        ) {
          desertRoadCandidates.push(i);
        }
        if (
          r.id.startsWith('ring_') ||
          r.id === 'cairo_downtown_e' ||
          r.id === 'cairo_downtown_w' ||
          r.id === 'cairo_giza_axis'
        ) {
          ringCandidates.push(i);
        }
        for (let ci = 0; ci < CONGESTION_ZONES.length; ci++) {
          const cz = CONGESTION_ZONES[ci];
          if (distToSegment(cz.x, cz.z, r.x1, r.z1, r.x2, r.z2) <= cz.radius + 90) {
            congestionCandidates.push(i);
            break;
          }
        }
      }
    }
    let bx = 0;
    let bz = 0;
    let chosenIdx = candidates.length
      ? candidates[Math.floor(Math.random() * candidates.length)]
      : Math.floor(Math.random() * EGYPT_ROADS.length);
    let chosenD: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    let chosenT = 0.5;
    let chosenFx = 0;
    let chosenFz = -1;

    let chosenRoadId = EGYPT_ROADS[chosenIdx].id;
    // Most cars go on the streets right around the player so they feel crowded
    const localPool = candidates.filter((i) => {
      const r = EGYPT_ROADS[i];
      return distToSegment(p.x, p.z, r.x1, r.z1, r.x2, r.z2) < 140;
    });
    for (let attempt = 0; attempt < 8; attempt++) {
      const useDesertPool = Boolean(t.spec.isBedouin4x4) && desertRoadCandidates.length > 0 && Math.random() < 0.72;
      const useCongestionPool = !useDesertPool && !t.isTruck && congestionCandidates.length > 0 && Math.random() < 0.44;
      const useRingPool = !useDesertPool && !useCongestionPool && ringCandidates.length > 0 && Math.random() < 0.55;
      const useLocalPool = localPool.length > 0 && Math.random() < 0.8;
      const pool = useLocalPool
        ? localPool
        : useDesertPool
        ? desertRoadCandidates
        : useCongestionPool
        ? congestionCandidates
        : useRingPool
        ? ringCandidates
        : candidates;
      const roadIdx = pool.length
        ? pool[Math.floor(Math.random() * pool.length)]
        : Math.floor(Math.random() * EGYPT_ROADS.length);
      const road = EGYPT_ROADS[roadIdx];
      const g = ROAD_GRAPH[roadIdx];
      const d: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      const rdx = road.x2 - road.x1;
      const rdz = road.z2 - road.z1;
      const nearT = ((p.x - road.x1) * rdx + (p.z - road.z1) * rdz) / (g.length * g.length || 1);
      const along = (Math.random() < 0.5 ? -1 : 1) * (45 + Math.random() * 260);
      const tVal = THREE.MathUtils.clamp(
        THREE.MathUtils.clamp(nearT, 0, 1) + along / Math.max(1, g.length),
        0.03,
        0.97
      );
      const fx = g.ux * d;
      const fz = g.uz * d;
      const rx = -fz;
      const rz = fx;
      const laneOffset = road.width >= 30 ? (t.laneTrack === 0 ? road.width * 0.165 : road.width * 0.31) : (t.laneTrack === 0 ? road.width * 0.175 : road.width * 0.33);
      const cx = road.x1 + (road.x2 - road.x1) * tVal + rx * laneOffset;
      const cz = road.z1 + (road.z2 - road.z1) * tVal + rz * laneOffset;
      chosenIdx = roadIdx;
      chosenRoadId = road.id;
      chosenD = d;
      chosenT = tVal;
      chosenFx = fx;
      chosenFz = fz;
      bx = cx;
      bz = cz;
      const distP = Math.hypot(cx - p.x, cz - p.z);
      const crowded = this.traffic.some(
        (o) => o !== t && o.ready && Math.abs(o.car.group.position.x - cx) < 9 && Math.abs(o.car.group.position.z - cz) < 9
      );
      if (distP > 40 && distP < 1100 && !crowded) break;
    }

    t.roadIdx = chosenIdx;
    t.d = chosenD;
    t.t = chosenT;
    const spawnY = getRoadElevationAt(bx, bz, 0, chosenRoadId);
    t.car.group.position.set(bx, spawnY, bz);
    t.heading = Math.atan2(-chosenFx, -chosenFz);
    t.targetHeading = t.heading;
    t.car.group.rotation.y = t.heading;
    const spawnZone = getCongestionAt(bx, bz);
    t.curSpeed = spawnZone ? Math.min(t.sp, spawnZone.maxSpeedMs) : t.sp;
    t.steer = 0;
    t.pitch = 0;
    t.roll = 0;
    t.braking = false;
    t.turnCooldown = 1.4;
    t.laneBlend = t.laneTrack;
    t.laneSwitchCooldown = 2.0 + Math.random() * 2.5;
    t.hornCooldown = 0;
    t.knockVx = 0;
    t.knockVz = 0;
    t.spin = 0;
    t.spinVel = 0;
    t.ready = true;
  }

  public onResize() {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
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
    // run near 95 FPS, which wastes GPU power and heats mobile devices.
    const minFrameMs =
      this.settings.targetFps === 30 ? 30.5 :
      this.settings.targetFps === 60 ? 14.2 :
      this.settings.targetFps === 120 ? 7.5 : 0;
    if (!this.isSoftwareGl && minFrameMs > 0 && nowMs - this.lastRenderMs < minFrameMs) {
      this.frameId = requestAnimationFrame(this.tick);
      return;
    }
    this.lastRenderMs = nowMs;

    const rawDt = Math.max((nowMs - this.lastFrameMs) * 0.001, 0.001);
    const clampedDt = Math.min(rawDt, 0.045);
    this.smoothDt += (clampedDt - this.smoothDt) * 0.25;
    const dt = Math.min(this.smoothDt, 0.045);
    this.lastFrameMs = nowMs;
    this.elapsedSec += dt;
    this.frameCounter++;
    const now = this.elapsedSec;

    const rivalBuildLimit = this.isMobileViewport() ? 2 : 4;
    if (this.pendingRivalIdx < rivalBuildLimit || this.trafficNextSpawnIdx < this.trafficTotalTarget) {
      this.processBackgroundBuildQueue(rawDt);
    }

    // Adaptive Graphics Monitor (keeps Android / lower-spec GPUs silky smooth)
    const instFps = Math.min(120, 1 / Math.max(0.008, rawDt));
    this.fpsEma += (instFps - this.fpsEma) * (this.isMobileViewport() ? 0.16 : 0.1);
    if (this.settings.adaptiveQuality && !this.isSoftwareGl) {
      this.adaptiveCheckTimer += dt;
      // Only lower quality to protect a smooth 60; never just to chase 120
      const targetFps = Math.min(this.settings.targetFps, 60);
      if (this.fpsEma > targetFps * 0.92) {
        this.adaptiveGoodTimer += dt;
      } else {
        this.adaptiveGoodTimer = 0;
      }
      if (this.adaptiveCheckTimer >= (this.isMobileViewport() ? 0.8 : 1.2)) {
        this.adaptiveCheckTimer = 0;
        const dropThreshold = this.isMobileViewport() ? 0.9 : 0.8;
        if (this.fpsEma < targetFps * dropThreshold && this.adaptiveLevel < 2) {
          this.adaptiveLevel = (this.adaptiveLevel + 1) as 0 | 1 | 2;
          this.qualityDrops++;
          this.applyRuntimeQualityState();
          this.adaptiveGoodTimer = 0;
        } else if (this.adaptiveGoodTimer >= (this.isMobileViewport() ? 10 : 8) && this.adaptiveLevel > 0) {
          this.adaptiveLevel = (this.adaptiveLevel - 1) as 0 | 1 | 2;
          this.applyRuntimeQualityState();
          this.adaptiveGoodTimer = 0;
        }
      }
    } else if (this.adaptiveLevel !== 0) {
      this.adaptiveLevel = 0;
      this.applyRuntimeQualityState();
    }

    // Live 3D Showroom Camera: gentle orbiting turntable preview of player's car while Garage is open
    if (this.showroomMode) {
      this.showroomYaw += dt * 0.42;
      const target = this.playerCar.group.position;
      const viewW = Math.max(1, this.container.clientWidth || window.innerWidth);
      const viewH = Math.max(1, this.container.clientHeight || window.innerHeight);
      const cache = this.showroomViewCache;
      const activeShowroomSpec = this.showroomPreviewSpec || this.playerSpec;
      const isBusShowroom = activeShowroomSpec.id === 'brisbane_metro_bus_25';
      const targetLen = getCarTargetLength(activeShowroomSpec);
      if (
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
          cache.viewW !== viewW ||
          cache.viewH !== viewH ||
          Math.abs(cache.coverW - coverW) > 1 ||
          Math.abs(cache.coverH - coverH) > 1
        ) {
          cache.viewW = viewW;
          cache.viewH = viewH;
          cache.coverW = coverW;
          cache.coverH = coverH;
          const fitW = Math.max(120, viewW - coverW);
          const fitH = Math.max(120, viewH - coverH);
          this.cam.fov = 40;
          this.cam.setViewOffset(viewW, viewH, -coverW / 2, coverH / 2, viewW, viewH);
          this.cam.updateProjectionMatrix();
          const fitLen = Math.max(3.6, targetLen * 0.96);
          const fitHVal = isBusShowroom ? 3.8 : 2.4;
          const focal = viewH / (2 * Math.tan(THREE.MathUtils.degToRad(20)));
          const minSafeDist = Math.max(3.3, targetLen * 0.68);
          cache.fitDist = THREE.MathUtils.clamp(
            Math.max(minSafeDist, focal * Math.max(fitLen / fitW, fitHVal / fitH)),
            3.3,
            28
          );
        }
      }
      const dist = cache.fitDist * (this.showroomDist / 4.6);
      const focusY = isBusShowroom ? 1.25 : 0.6;
      const cx = target.x + Math.sin(this.showroomYaw) * Math.cos(this.showroomPitch) * dist;
      const cy = target.y + focusY + Math.sin(this.showroomPitch) * dist;
      const cz = target.z + Math.cos(this.showroomYaw) * Math.cos(this.showroomPitch) * dist;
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
      const cx = target.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;
      const cy = target.y + 0.9 + Math.sin(this.photoPitch) * this.photoDist;
      const cz = target.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;
      this.cam.position.set(cx, cy, cz);
      this.cam.lookAt(target.x, target.y + 0.78, target.z);
      this.skySystem.update(now, this.cam.position);
      this.skyPlane?.update(dt, now, this.dayCycleNightBlend);
      this.renderSceneFrame();
      if (performance.now() - this.lastHudEmit > 80) {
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
          districtName: getLocationLabelAr(target.x, target.z, this.visualRideY),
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
            this.xp >= 5000 ? 'أسطورة مصر' : this.xp >= 2500 ? 'ملك الطرق السريعة' : this.xp >= 1000 ? 'سائق محترف' : 'سائق جديد',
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
    const targetRain =
      this.settings.weatherMode === 'rain'
        ? 1.0
        : this.settings.weatherMode === 'clear' || this.settings.weatherMode === 'sandstorm'
          ? 0.0
          : weatherCycle > 145 && weatherCycle < 192
            ? 0.92
            : 0.0;
    const targetSand =
      this.settings.weatherMode === 'sandstorm'
        ? 1.0
        : this.settings.weatherMode === 'clear' || this.settings.weatherMode === 'rain'
          ? 0.0
          : weatherCycle >= 202
            ? 0.88
            : 0.0;
    this.rainIntensity = THREE.MathUtils.damp(this.rainIntensity, targetRain, 1.4, dt);
    this.sandIntensity = THREE.MathUtils.damp(this.sandIntensity, targetSand, 1.2, dt);
    if (this.rainIntensity > 0.45) {
      this.thunderCooldown -= dt;
      if (this.thunderCooldown <= 0) {
        this.thunderCooldown = 11 + Math.random() * 14;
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

    this.dayClock = (this.dayClock + dt) % DAY_LOOP_SECONDS;
    this.dayPhase = dayPhaseAt(this.dayClock);
    this.updateDayNightCycle(this.dayPhase);
    const locked = this.raceStatus === 'cd';

    const rawGas = !locked && this.inputs.gas;
    const hasFuel = this.fuel > 0.05;
    const gas = rawGas && hasFuel;
    const brk = this.inputs.brake;
    const lf = this.inputs.left;
    const rg = this.inputs.right;
    const hb = this.inputs.hb;
    const nt = gas && this.inputs.nitro && this.nitro > 1;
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

    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);

    this.vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * rx + this.vz * rz;

    const { dist: initRoadDist } = getMinRoadDistance(px, pz);
    const flyInitY = getRoadElevationAt(px, pz, this.visualRideY);
    const onSandInit = initRoadDist > 2.4 && flyInitY <= 0.05;
    const offRoad = initRoadDist > 1.8;
    const wetness = onSandInit ? 0 : this.roadWetness;
    const isAirborneNow = this.airHeight > 0.14;

    const effSpec = this.playerEffectiveSpec;
    const nitroStage = this.playerUpgrades.nitroStage ?? 0;
    const maxMs = effSpec.maxSpeedKmh / 3.6;
    const vm = nt ? maxMs * (1.12 + nitroStage * 0.03) : maxMs;
    const sv = Math.abs(this.vf);
    // Speed-proportional aerodynamic downforce + gravitational road load pressing tires into street asphalt
    const downforce = 1.0 + Math.min(0.48, (sv * sv) / 7800);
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

    // RPM power-band curve & brief mechanical gear-shift torque cut
    this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    const rpmFrac = THREE.MathUtils.clamp((this.rpm - 900) / Math.max(1200, effSpec.redlineRpm - 900), 0, 1);
    const torqueBand =
      effSpec.engineType === 'ev_metro'
        ? 1.12
        : effSpec.engineType === 'diesel_turbo'
        ? 0.98 + 0.14 * Math.sin(rpmFrac * Math.PI * 0.85)
        : effSpec.engineType === 'tuktuk_2s'
        ? 0.92 + 0.14 * Math.sin(rpmFrac * Math.PI)
        : 0.9 + 0.18 * Math.sin(rpmFrac * Math.PI * 0.92);
    const shiftCutMult = effSpec.engineType !== 'ev_metro' && this.shiftCutTimer > 0 ? 0.22 : 1.0;

    // Longitudinal acceleration, Cruise Control speed lock & progressive ABS braking
    if (gas) {
      this.reverseHoldTimer = 0;
      if (!isAirborneNow) {
        if (this.vf < -0.5) {
          a = effSpec.braking * 0.96;
        } else {
          const launchBoost = 1 + 0.14 * Math.exp(-sv / 18);
          const nitroBoost = 1.38 + nitroStage * 0.08;
          const accelBase = nt ? effSpec.accelRate * nitroBoost : effSpec.accelRate * launchBoost;
          a =
            accelBase *
            torqueBand *
            shiftCutMult *
            Math.max(0, 1 - Math.pow(Math.max(this.vf, 0) / vm, 2.25));
        }
      }
    } else if (cruiseEngaged && !isAirborneNow) {
      this.reverseHoldTimer = 0;
      const speedErr = this.cruiseTargetMs - this.vf;
      if (speedErr > -0.4) {
        const cruiseThrottle = THREE.MathUtils.clamp(0.18 + speedErr * 0.24, 0, 0.92);
        a = effSpec.accelRate * cruiseThrottle * Math.max(0, 1 - Math.pow(Math.max(this.vf, 0) / vm, 2.25));
      }
    }
    if (brk) {
      if (this.vf > 0.65) {
        this.reverseHoldTimer = 0;
        if (!isAirborneNow) {
          // Progressive ABS threshold braking aided by aerodynamic downforce & surface grip
          const absMod = 1 - Math.abs(this.steer) * 0.08;
          const wetBrakeMult = 1 - wetness * (effSpec.isBedouin4x4 ? 0.07 : 0.14);
          const sandBrakeMult = onSandInit ? (effSpec.isBedouin4x4 ? 0.94 : 0.86) : 1.0;
          a =
            -effSpec.braking *
            (0.9 + 0.18 * Math.min(1, sv / 22)) *
            (1 + (downforce - 1) * 0.42) *
            absMod *
            wetBrakeMult *
            sandBrakeMult;
        }
      } else if (!isAirborneNow && this.vf > -0.25 && !gas) {
        // Hold smoothly at 0 for a brief moment before engaging Reverse gear
        this.vf = 0;
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer >= 0.2) {
          a = -8.5;
        }
      } else if (!isAirborneNow) {
        a = -8.5;
      }
    } else if (!driveThrottle) {
      this.reverseHoldTimer = 0;
    }

    // Dynamic front/rear weight transfer (trail braking increases front bite, throttle squats rear)
    const frontLoad = THREE.MathUtils.clamp(0.5 - this.prevAccel * 0.012, 0.26, 0.76);
    const rearLoad = 1.0 - frontLoad;

    if (!this.inputs.wheelDragging) {
      this.inputs.wheelAngle *= Math.exp(-dt * 14.0);
    }
    const normWheel = THREE.MathUtils.clamp(this.inputs.wheelAngle / 95, -1, 1);
    const curvedWheel = Math.sign(normWheel) * Math.pow(Math.abs(normWheel), 1.2) * this.wheelSensitivity;
    const targetSteer = THREE.MathUtils.clamp((rg ? 1 : 0) - (lf ? 1 : 0) + curvedWheel, -1, 1);
    const returningOrCounter =
      Math.abs(targetSteer) < Math.abs(this.steer) || targetSteer * this.steer < 0;
    const steerSpeed = hb ? 10.0 : returningOrCounter ? 7.5 : 5.2;
    this.steer += (targetSteer - this.steer) * (1 - Math.exp(-dt * steerSpeed));

    const offRoadMult = offRoad ? (effSpec.desertGripBonus ?? 0.85) : 1.0;
    const wetGripMult = 1 - wetness * (effSpec.isBedouin4x4 ? 0.08 : 0.16);
    const gripFactor = effSpec.handling * offRoadMult * wetGripMult;
    const driftFactor = effSpec.driftBias;

    // Speed-dependent Ackerman turn authority + traction-circle tire slip curve (ECDS feel)
    const speedSteerAuthority = 1 / (1 + Math.pow(sv / 58, 1.15));
    const slipAngle = Math.atan2(vl, Math.max(2.5, sv));
    const slipGripCurve = 1 / (1 + Math.pow(Math.abs(slipAngle) / 0.42, 2.0) * 0.45);
    const counterSteerBonus =
      this.steer * vl < -0.45 ? 1 + Math.min(0.62, Math.abs(vl) * 0.046) : 1.0;

    // Throttle-on oversteer kick at mid speeds + self-aligning drift stability
    const powerOversteer =
      gas && sv > 8 && sv < 42 && Math.abs(this.steer) > 0.45
        ? 1 + 0.1 * (driftFactor - 0.9)
        : 1.0;
    const driftStabilize =
      !isAirborneNow && !hb && Math.abs(vl) > 1.8 && Math.abs(this.steer) < 0.25
        ? Math.sign(vl) * Math.min(0.42, Math.abs(vl) * 0.045)
        : 0;

    const airSteerMult = isAirborneNow ? 0.08 : 1.0;
    const targetYawRate =
      (this.steer *
        1.85 *
        gripFactor *
        (0.86 + frontLoad * 0.32) *
        speedSteerAuthority *
        counterSteerBonus *
        powerOversteer *
        Math.min(1, sv / 2.4) *
        (hb ? 1.56 * driftFactor : 1) *
        (this.vf < -0.2 ? -1 : 1) +
        driftStabilize) *
      airSteerMult;

    // Crisp yaw damping plants street turns quickly while keeping physical chassis weight
    this.yawRate = THREE.MathUtils.damp(this.yawRate, targetYawRate, isAirborneNow ? 2.5 : 9.5, dt);

    // Progressive tire traction envelope: crisp street carve with smooth, predictable drift breakaway
    if (!isAirborneNow) {
      const corneringLoad = Math.abs(this.steer) * sv * 0.034;
      const throttleSlip = gas && sv < 28 && Math.abs(this.steer) > 0.55 && !hb ? 0.94 : 1.0;
      const baseGrip = hb
        ? (1.95 / driftFactor) * (1 - wetness * 0.12)
        : Math.max(
            4.8,
            14.6 * gripFactor * downforce * throttleSlip * slipGripCurve * (0.86 + rearLoad * 0.24) -
              Math.min(3.0, corneringLoad)
          );
      const recoveryBoost = Math.abs(this.steer) < 0.18 || this.steer * vl < 0 ? 1.72 : 1.0;
      vl *= Math.exp(-baseGrip * recoveryBoost * dt);
    }

    // Aerodynamic drag + rolling resistance + engine braking + cornering scrub + handbrake rear lock drag
    const cornerScrub = isAirborneNow ? 0 : Math.abs(vl) * 0.34 + Math.abs(this.yawRate) * sv * 0.034;
    const engineBrake = !driveThrottle && !brk && !isAirborneNow && sv > 1.2 ? 0.52 + Math.min(0.65, sv / 55) : 0;
    const rollDrag = isAirborneNow
      ? 0.12
      : onSandInit
      ? (effSpec.isBedouin4x4 ? 1.22 : 2.15)
      : 0.95 + wetness * 0.18 + engineBrake;
    a -= Math.sign(this.vf) * (rollDrag + 0.0011 * this.vf * this.vf + cornerScrub + (hb && !isAirborneNow ? 5.8 : 0));

    // الجاذبية على منحدرات الكثبان: أبطأ في الطلوع وأسرع في النزول
    if (!isAirborneNow) {
      a -= 9.81 * Math.sin(this.dunePitch);
    }
    this.prevAccel = THREE.MathUtils.damp(this.prevAccel, a, 12, dt);
    this.vf += a * dt;
    if (this.vf < -12.5) this.vf = -12.5;
    if (!driveThrottle && !brk && !isAirborneNow) {
      // Firm idle settle prevents phantom creeping when throttle is released
      if (Math.abs(this.vf) < 1.55) {
        this.vf *= Math.exp(-dt * 7.8);
      }
      if (Math.abs(this.vf) < 0.36) {
        this.vf = 0;
        vl = 0;
        this.yawRate = 0;
        this.angularVel = 0;
      }
    }
    if (locked) {
      this.vf = 0;
      vl = 0;
      this.angularVel = 0;
      this.yawRate = 0;
    }

    const nitroDrain = 19 * (1 - nitroStage * 0.14);
    const nitroRegen = 9.0 * (1 + nitroStage * 0.25);
    this.nitro = nt ? Math.max(0, this.nitro - dt * nitroDrain) : Math.min(100, this.nitro + dt * nitroRegen);

    this.vx = fx * this.vf + rx * vl;
    this.vz = fz * this.vf + rz * vl;
    px += this.vx * dt;
    pz += this.vz * dt;

    // Rotational impulse decay from glancing collisions
    this.angularVel *= Math.exp(-dt * 7.2);
    this.heading -= (this.yawRate + this.angularVel) * dt;

    // Oriented car hull dimensions (matched accurately to scaled chassis!)
    const carHalfW = this.playerSpec.width * 0.62 * CAR_SCALE;
    const carHalfLen = Math.max(1.4, getCarTargetLength(this.playerSpec) * 0.48 * CAR_SCALE);

    // Building collisions (2D SAT OBB vs building AABB across nearby grid cells)
    const cx0 = Math.floor(px / 80);
    const cz0 = Math.floor(pz / 80);
    this.seenBuildings.clear();
    for (let oxCell = -1; oxCell <= 1; oxCell++) {
      for (let ozCell = -1; ozCell <= 1; ozCell++) {
        const cellBuildings = this.city.solids[`${cx0 + oxCell},${cz0 + ozCell}`];
        if (!cellBuildings) continue;
        for (const b of cellBuildings) {
          if (this.seenBuildings.has(b)) continue;
          this.seenBuildings.add(b);
          if (Math.abs(px - b.x) > b.hw + carHalfLen + 1 || Math.abs(pz - b.z) > b.hd + carHalfLen + 1) continue;
          // Low rails do not reach cars up on a flyover
          if (b.h <= 1 && this.visualRideY > 1.4) continue;

          const hit = this.resolveOBB(px, pz, carHalfW, carHalfLen, this.heading, b.x, b.z, b.obb?.hw ?? b.hw, b.obb?.hl ?? b.hd, b.obb?.heading ?? 0);
          if (hit) {
            px += hit.nx * hit.pen;
            pz += hit.nz * hit.pen;

            const vn = this.vx * hit.nx + this.vz * hit.nz;
            if (vn < 0) {
              const tx = -hit.nz;
              const tz = hit.nx;
              const vt = this.vx * tx + this.vz * tz;
              const impactMag = Math.abs(vn);
              const restitution = impactMag < 6 ? 0.08 : 0.25;
              const slideFriction = Math.max(0.56, 1 - Math.min(0.42, impactMag * 0.014));
              const newVn = -vn * restitution;
              const newVt = vt * slideFriction;

              this.vx = hit.nx * newVn + tx * newVt;
              this.vz = hit.nz * newVn + tz * newVt;

              const hitDistX = b.x - px;
              const hitDistZ = b.z - pz;
              const torqueArm = (hitDistX * hit.nz - hitDistZ * hit.nx) / Math.max(1, carHalfLen);
              if (!b.obb) this.angularVel -= THREE.MathUtils.clamp(torqueArm * impactMag * 0.09, -2.4, 2.4);

              const contactX = px - hit.nx * (carHalfW * 0.8);
              const contactZ = pz - hit.nz * (carHalfW * 0.8);
              if (impactMag > 4.2) {
                this.heaveVel -= Math.min(1.6, impactMag * 0.06);
                this.crash(Math.min(1.5, impactMag / 34 + 0.28), contactX, contactZ);
              } else if (Math.abs(vt) > 7 && now - this.lastScrapeTime > 0.09) {
                this.lastScrapeTime = now;
                this.emitImpactSparks(contactX, 0.75, contactZ, 4);
                this.audio.playScrape(Math.min(1.1, Math.abs(vt) / 26));
              }
            }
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

    // Elevated Ring Road Flyover Jersey Parapet Guardrails (keep cars safely inside elevated viaduct deck)
    if (this.visualRideY > 1.4) {
      for (let fi = 0; fi < RING_FLYOVERS.length; fi++) {
        const f = RING_FLYOVERS[fi];
        const fRes = evalFlyoverDeckY(f, px, pz);
        if (!fRes.onSpan || fRes.y <= 1.8) continue;
        const maxPerp = f.width * 0.5 - carHalfW - 0.9;
        if (fRes.perpDist > maxPerp) {
          const coord = f.axis === 'x' ? pz : px;
          const sign = coord >= f.fixedCoord ? 1 : -1;
          const clamped = f.fixedCoord + sign * maxPerp;
          if (f.axis === 'x') {
            pz = clamped;
            if (sign * this.vz > 0) {
              if (Math.abs(this.vz) > 5) {
                this.emitImpactSparks(px, this.visualRideY + 0.7, pz + sign * carHalfW, 5);
                if (now - this.lastScrapeTime > 0.12) {
                  this.lastScrapeTime = now;
                  this.audio.playScrape(Math.min(1.0, Math.abs(this.vz) / 22));
                }
              }
              this.vz *= -0.28;
            }
          } else {
            px = clamped;
            if (sign * this.vx > 0) {
              if (Math.abs(this.vx) > 5) {
                this.emitImpactSparks(px + sign * carHalfW, this.visualRideY + 0.7, pz, 5);
                if (now - this.lastScrapeTime > 0.12) {
                  this.lastScrapeTime = now;
                  this.audio.playScrape(Math.min(1.0, Math.abs(this.vx) / 22));
                }
              }
              this.vx *= -0.28;
            }
          }
        }
      }
    }

    // Map perimeter: London uses the imported asset's real horizontal bounds.
    const worldMinX = this.londonWorldActive ? -790 : PLAY_MIN_X;
    const worldMaxX = this.londonWorldActive ? 790 : PLAY_MAX_X;
    const worldMinZ = this.londonWorldActive ? -1460 : PLAY_MIN_Z;
    const worldMaxZ = this.londonWorldActive ? 560 : PLAY_MAX_Z;
    if (px < worldMinX) {
      px = worldMinX;
      if (this.vx < 0) this.vx *= -0.25;
      this.say('حدود خريطة لندن', 900);
    } else if (px > worldMaxX) {
      px = worldMaxX;
      if (this.vx > 0) this.vx *= -0.25;
      this.say('حدود خريطة لندن', 900);
    }
    if (pz < worldMinZ) {
      pz = worldMinZ;
      if (this.vz < 0) this.vz *= -0.25;
      this.say('حدود خريطة لندن', 900);
    } else if (pz > worldMaxZ) {
      pz = worldMaxZ;
      if (this.vz > 0) this.vz *= -0.25;
      this.say('حدود خريطة لندن', 900);
    }
    // Coastal Sea & Nile River Water Guard (bridges over highways stay seamlessly drivable!)
    const { dist: currRoadDist } = this.londonWorldActive ? { dist: 0 } : getMinRoadDistance(px, pz);
    const onPavedRoad = this.londonWorldActive || currRoadDist < 2.5;
    if (!this.londonWorldActive && !onPavedRoad && isWaterAt(px, pz)) {
      px = this.safePx;
      pz = this.safePz;
      this.vx *= -0.3;
      this.vz *= -0.3;
      this.say('🌊 منطقة مياه — اعبر من الكوبري أو الطريق الساحلي!', 1400);
    } else if (this.londonWorldActive || !isWaterAt(px, pz) || onPavedRoad) {
      this.safePx = px;
      this.safePz = pz;
    }

    // Smooth Egypt Terrain + Elevated Ring Road Flyover Height, Dune Airtime & Class-Tuned Suspension
    const flyoverY = this.londonWorldActive ? 0 : getRoadElevationAt(px, pz, this.visualRideY);
    const rideBaseY = this.londonWorldActive ? 0 : flyoverY > 0.05 ? flyoverY : onPavedRoad ? 0.0 : Math.max(0, getEgyptTerrainHeight(px, pz));
    const onSand = !onPavedRoad && flyoverY <= 0.05;
    const inDunes = onSand && getDuneFieldAt(px, pz) !== null;
    if (inDunes && sv > 14 && flyoverY <= 0.05 && this.prevRideBaseY - rideBaseY > 0.09 && this.airHeight < 0.08) {
      const crestLaunch = Math.min(4.8, (this.prevRideBaseY - rideBaseY) * 2.4 + (sv - 14) * 0.14);
      this.airVelY = Math.max(this.airVelY, crestLaunch);
    } else if (inDunes && sv > 22 && this.prevRideBaseY - rideBaseY > 0.12) {
      this.heaveVel += Math.min(0.85, (this.prevRideBaseY - rideBaseY) * 2.4);
    } else if (!inDunes && Math.abs(rideBaseY - this.prevRideBaseY) > 0.25 && flyoverY <= 0.05) {
      const stepDelta = rideBaseY - this.prevRideBaseY;
      this.heaveVel += THREE.MathUtils.clamp(stepDelta > 0 ? -1.1 : 0.9, -1.6, 1.6);
    }
    this.prevRideBaseY = rideBaseY;
    this.visualRideY = THREE.MathUtils.damp(this.visualRideY, rideBaseY, flyoverY > 0.05 ? 28 : inDunes ? 60 : 18, dt);

    if (!inDunes || flyoverY > 0.05) {
      if (this.airHeight <= 0) {
        this.airHeight = 0;
        this.airVelY = 0;
        this.wasAirborne = false;
      }
    }
    if (this.airHeight > 0 || this.airVelY > 0) {
      this.airVelY -= 14.4 * dt;
      this.airHeight += this.airVelY * dt;
      if (this.airHeight <= 0) {
        if (this.wasAirborne && this.airVelY < -2.0) {
          const landForce = Math.min(1.25, Math.abs(this.airVelY) / 5.2);
          this.heaveVel -= Math.min(2.1, landForce * 1.45);
          this.pitchVel += landForce * 0.24;
          this.audio.playSuspensionThump(landForce);
          if (onSand) {
            this.emitSandClumps(px - rx * 0.7, this.visualRideY, pz - rz * 0.7, this.vx, this.vz, -rx, -rz, fx, fz, 3, landForce);
            this.emitSandClumps(px + rx * 0.7, this.visualRideY, pz + rz * 0.7, this.vx, this.vz, rx, rz, fx, fz, 3, landForce);
          }
        }
        this.airHeight = 0;
        this.airVelY = 0;
        this.wasAirborne = false;
      } else if (this.airHeight > 0.14) {
        this.wasAirborne = true;
      }
    }

    // ميل العربية مع انحدار الرمل تحتها
    let targetDunePitch = 0;
    let targetDuneRoll = 0;
    if (inDunes) {
      const fwdX = -Math.sin(this.heading);
      const fwdZ = -Math.cos(this.heading);
      const sideX = Math.cos(this.heading);
      const sideZ = -Math.sin(this.heading);
      const halfL = carHalfLen * 0.75;
      const groundAt = (x: number, z: number) => Math.max(0, getEgyptTerrainHeight(x, z));
      targetDunePitch = Math.atan2(
        groundAt(px + fwdX * halfL, pz + fwdZ * halfL) - groundAt(px - fwdX * halfL, pz - fwdZ * halfL),
        halfL * 2
      );
      targetDuneRoll = Math.atan2(
        groundAt(px + sideX * carHalfW, pz + sideZ * carHalfW) - groundAt(px - sideX * carHalfW, pz - sideZ * carHalfW),
        carHalfW * 2
      );
    }
    this.dunePitch = THREE.MathUtils.damp(this.dunePitch, targetDunePitch, this.airHeight > 0.14 ? 3 : 12, dt);
    this.duneRoll = THREE.MathUtils.damp(this.duneRoll, targetDuneRoll, this.airHeight > 0.14 ? 3 : 12, dt);

    const roadTexture =
      this.airHeight <= 0.08 && sv > 4
        ? (Math.sin(now * 22 + px * 0.55 + pz * 0.55) * 0.65 + Math.sin(now * 36 + pz * 0.8) * 0.35) *
          Math.min(1, sv / 25) *
          (onSand ? (inDunes ? 0.026 : 0.021) : 0.0038)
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
      (isThreeWheel ? 1.42 : isSportOrTrack ? 0.68 : 0.92 + massNorm * 0.48) - handlingBonus * 0.55,
      0.52,
      1.55
    );
    const pitchScale = THREE.MathUtils.clamp(
      (isSportOrTrack ? 0.72 : 0.92 + massNorm * 0.42) - handlingBonus * 0.5,
      0.58,
      1.45
    );

    // Subtle idle engine vibration & standstill rev torque rock on chassis
    const isEv = effSpec.engineType === 'ev_metro';
    const isRoughEngine = effSpec.engineType === 'tuktuk_2s' || effSpec.engineType === 'diesel_turbo';
    const idleVibAmp = isEv ? 0.0 : isRoughEngine ? 0.0028 : 0.0011;
    const idleVibY =
      sv < 8 && this.airHeight <= 0.05
        ? Math.sin(now * (isRoughEngine ? 42 : 58)) * idleVibAmp * (1 - sv / 8)
        : 0;
    const revRockRoll =
      !isEv && sv < 2.5 && gas ? Math.sin(now * 24) * 0.007 + 0.014 : 0;

    // 2nd-order damped harmonic springs for realistic body squat, brake dive, corner roll & curb bounce
    const targetPitch =
      this.airHeight > 0.14
        ? THREE.MathUtils.clamp(-this.airVelY * 0.018, -0.08, 0.08)
        : THREE.MathUtils.clamp((a * 0.0024 + this.shiftKick * 0.018) * pitchScale, -0.072, 0.072);
    const latForce = this.steer * Math.min(1, sv / 22) * 0.044 + vl * 0.0028;
    const targetRoll =
      this.airHeight > 0.14
        ? 0
        : THREE.MathUtils.clamp(-latForce * rollScale + revRockRoll, -0.082, 0.082);

    this.pitchVel += ((targetPitch - this.pitch) * 48 * stiffScale - this.pitchVel * 13.5) * dt;
    this.pitch += this.pitchVel * dt;

    this.rollVel += ((targetRoll - this.roll) * 52 * stiffScale - this.rollVel * 14.5) * dt;
    this.roll += this.rollVel * dt;

    this.heaveVel += (-this.heave * 115 * stiffScale - this.heaveVel * 13.5) * dt;
    this.heave = THREE.MathUtils.clamp(this.heave + this.heaveVel * dt, -0.16, 0.16);

    this.playerCar.group.position.set(px, this.visualRideY + this.airHeight, pz);
    this.playerCar.group.rotation.order = 'YXZ';
    this.playerCar.group.rotation.set(this.dunePitch, this.heading, this.duneRoll);

    this.playerCar.bodyTiltGroup.rotation.x = this.pitch;
    this.playerCar.bodyTiltGroup.rotation.z = this.roll;
    const rideLift = this.smoothLift(this.playerCar, this.roadSurfaceAt(px, pz, this.visualRideY), dt, this.airHeight);
    this.playerCar.bodyTiltGroup.position.y = this.heave + roadTexture + rideLift + idleVibY;

    // Lifelike 4-wheel kinematics: Ackermann steering, caster/camber lean, handbrake rear lockup,
    // ABS braking cadence, independent 4-corner curb compliance & high-speed radial spoke blur
    const wr = this.playerSpec.wheelRadius * CAR_SCALE;
    const isLaunchBurnout = gas && !locked && sv < 16 && this.vf >= -0.2 && this.airHeight <= 0.1;
    const rearSpinMult = isLaunchBurnout ? 1.85 : 1.0;
    const absBrakeSlip = brk && !gas && sv > 6 ? 0.82 * (0.86 + 0.14 * Math.sin(now * 58)) : 1.0;
    const cosH = Math.cos(this.heading);
    const sinH = Math.sin(this.heading);

    const pWheels = this.playerCar.wheels;
    for (let idx = 0; idx < pWheels.length; idx++) {
      const w = pWheels[idx];
      let wheelSpeed = w.isFront ? this.vf : this.vf * rearSpinMult + (isLaunchBurnout ? 6.5 : 0);
      if (!w.isFront && hb && sv > 0.8) {
        wheelSpeed = 0; // Handbrake locks the rear wheels cleanly while sliding!
      } else {
        wheelSpeed *= absBrakeSlip;
      }

      const effWr = (w.actualRadius || wr) * CAR_SCALE;
      w.spinGroup.rotation.x = (w.spinGroup.rotation.x - (wheelSpeed * dt) / effWr) % (Math.PI * 2);

      // Speed-based radial motion blur disc (eliminates spoke strobe above ~55 km/h)
      const absWheelSpd = Math.abs(wheelSpeed);
      w.blurDisc.visible = false;
      w.blurMat.opacity = 0;

      // Ackermann front wheel steering (inner wheel cuts sharper than outer wheel) + dynamic camber lean
      const cornerCamber = -this.roll * 0.28;
      if (w.isFront) {
        const isInner = w.side * this.steer > 0;
        const ackermann = Math.abs(this.steer) > 0.02 ? (isInner ? 1.13 : 0.87) : 1.0;
        const steerAng = -this.steer * 0.46 * ackermann;
        w.steerPivot.rotation.y = steerAng;
        w.suspPivot.rotation.z = w.side * 0.012 + steerAng * 0.045 + cornerCamber;
      } else {
        w.suspPivot.rotation.z = w.side * 0.014 + cornerCamber * 0.7;
      }

      // Independent 4-corner terrain & micro-bump compliance (with natural wheel droop while airborne)
      const wx = px + (w.xLocal * cosH + w.zLocal * sinH) * CAR_SCALE;
      const wz = pz + (-w.xLocal * sinH + w.zLocal * cosH) * CAR_SCALE;
      let curbDelta = 0;
      if (this.airHeight > 0.08) {
        curbDelta = -Math.min(0.14, this.airHeight * 0.28);
      } else {
        let wheelGroundY = 0;
        if (this.visualRideY > 0.05 || currRoadDist > -1.8) {
          const wOnRoad = currRoadDist < -1.8 ? true : getMinRoadDistance(wx, wz).dist < 2.5;
          const wFlyY = this.visualRideY > 0.25 ? getRoadElevationAt(wx, wz, this.visualRideY) : 0;
          wheelGroundY = wFlyY > 0.05 ? wFlyY : wOnRoad ? 0.0 : Math.max(0, getEgyptTerrainHeight(wx, wz));
        }
        const slopeY =
          this.visualRideY +
          (-w.zLocal * Math.tan(this.dunePitch) + w.xLocal * Math.tan(this.duneRoll)) * CAR_SCALE;
        curbDelta = THREE.MathUtils.clamp((wheelGroundY - slopeY) / CAR_SCALE, -0.35, 0.35);
      }
      const cornerBump =
        this.airHeight <= 0.08 && sv > 4
          ? Math.sin(now * 25 + wx * 0.7 + wz * 0.65) * 0.0038 * Math.min(1, sv / 24)
          : 0;
      const prevSusp = this.suspOffsets[idx] ?? 0;
      const nextSusp = THREE.MathUtils.damp(
        prevSusp,
        curbDelta + cornerBump,
        this.airHeight > 0.08 ? 8.5 : 15.5,
        dt
      );
      this.suspOffsets[idx] = nextSusp;
      // The tyre rides on the painted surface while the body squats, dives and rolls above it
      const surface = this.airHeight > 0.08 ? 0 : this.roadSurfaceAt(wx, wz, this.visualRideY);
      w.suspPivot.position.y = nextSusp + surface + this.wheelFit(w) - this.bodyShiftAt(this.playerCar, w);
    }

    // Animated cockpit steering wheel
    this.playerCar.steeringWheel.rotation.z = -this.steer * 1.15;

    // Taillights, Dynamic Red Ground Spill, Glowing Brake Rotors, Active Wing, Nitro & Exhaust Backfire
    const brakingNow = brk || hb;
    this.playerCar.tailMaterial.emissiveIntensity = brakingNow ? 6.2 : 0.3 + this.dayCycleNightBlend * 1.9;
    this.playerCar.setTailGlow?.(brakingNow ? 5.2 : 0.14 + this.dayCycleNightBlend * 1.85);
    if (this.playerCar.tailGroundGlow) {
      const tggMat = this.playerCar.tailGroundGlow.material as THREE.MeshBasicMaterial;
      const targetTailGround = brakingNow
        ? 0.34 + this.roadWetness * 0.18 + this.dayCycleNightBlend * 0.2
        : this.dayCycleNightBlend * 0.14;
      tggMat.opacity = THREE.MathUtils.damp(tggMat.opacity, targetTailGround, 14, dt);
    }

    const targetHeat = brakingNow && sv > 14 ? Math.min(2.6, sv / 22) : 0;
    this.brakeHeat = THREE.MathUtils.damp(this.brakeHeat, targetHeat, targetHeat > this.brakeHeat ? 6 : 2.2, dt);
    this.playerCar.rotorMaterial.emissive.lerpColors(
      this._cRotorCool,
      this._cRotorHot,
      THREE.MathUtils.clamp(this.brakeHeat / 2.2, 0, 1)
    );
    this.playerCar.rotorMaterial.emissiveIntensity = this.brakeHeat;
    if (this.playerCar.activeWing) {
      const targetWingPitch = brk && sv > 18 ? 0.34 : nt ? -0.06 : 0;
      this.playerCar.activeWing.rotation.x = THREE.MathUtils.damp(
        this.playerCar.activeWing.rotation.x,
        targetWingPitch,
        10,
        dt
      );
    }
    const pFlames = this.playerCar.flames;
    for (let fi = 0; fi < pFlames.length; fi++) {
      const f = pFlames[fi];
      f.visible = nt;
      if (nt) {
        f.scale.set(0.85 + Math.random() * 0.48, 0.75 + Math.random() * 0.92, 0.85 + Math.random() * 0.48);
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
    const isFrontLockup = brk && sv > 26 && Math.abs(this.steer) > 0.28;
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
            this.say(`🔥 رقم قياسي دريفت ${finalScore} · +${egpBonus} ج.م`, 2400);
          } else {
            this.say(`🌀 دريفت ${finalScore} (×${this.driftMultiplier}) · +${egpBonus} ج.م`, 1900);
          }
        }
        this.driftScore = 0;
        this.driftMultiplier = 1;
      }
    }
    const hwRear = this.playerSpec.width * 0.56 * CAR_SCALE;
    const rearDist = this.playerSpec.wheelBaseRear * LONG_STRETCH * CAR_SCALE;
    const frontDist = this.playerSpec.wheelBaseFront * LONG_STRETCH * CAR_SCALE;
    const lx = px - rx * hwRear - fx * rearDist;
    const lz = pz - rz * hwRear - fz * rearDist;
    const rxp = px + rx * hwRear - fx * rearDist;
    const rzp = pz + rz * hwRear - fz * rearDist;
    const flx = px - rx * hwRear + fx * frontDist;
    const flz = pz - rz * hwRear + fz * frontDist;
    const frx = px + rx * hwRear + fx * frontDist;
    const frz = pz + rz * hwRear + fz * frontDist;

    // 3D Carved Tire Tracks directly on desert dunes & sand terrain
    if (onSand && sv > 0.6) {
      const groundH = (tx: number, tz: number) => Math.max(0, getEgyptTerrainHeight(tx, tz));
      const trackInten = Math.min(1, 0.35 + slipSpeed * 0.08 + (inDunes ? 0.25 : 0));
      this.skidMarks.emitSand(0, lx, groundH(lx, lz), lz, this.duneRoll, this.heading, trackInten);
      this.skidMarks.emitSand(1, rxp, groundH(rxp, rzp), rzp, this.duneRoll, this.heading, trackInten);
      if (Math.abs(this.steer) > 0.14 || slipSpeed > 1.2 || brk || inDunes) {
        this.skidMarks.emitSand(2, flx, groundH(flx, flz), flz, this.duneRoll, this.heading, trackInten * 0.78);
        this.skidMarks.emitSand(3, frx, groundH(frx, frz), frz, this.duneRoll, this.heading, trackInten * 0.78);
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

    if (isDrifting || isFrontLockup || isOffroadDust) {
      const inten = Math.min(
        1,
        (slipSpeed + (hb ? 6.5 : 0) + (isLaunchBurnout ? 5.5 : 0) + (isFrontLockup ? 4 : 0) + (onSand ? Math.min(9, sv * 0.32 + 2.8) : 0)) /
          15
      );
      if (isDrifting && onPavedRoad) {
        this.skidMarks.emit(0, lx, lz, this.heading, inten);
        this.skidMarks.emit(1, rxp, rzp, this.heading, inten);
      } else {
        this.skidMarks.resetTrail(0);
        this.skidMarks.resetTrail(1);
      }
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = onSand ? (inDunes ? 0.022 : 0.028) : 0.026;
        if (isDrifting || isOffroadDust) {
          this.emitTireSmoke(lx, this.visualRideY, lz, this.vx, this.vz, -rx, -rz, inten, onSand);
          this.emitTireSmoke(rxp, this.visualRideY, rzp, this.vx, this.vz, rx, rz, inten, onSand);
        }
        if (isFrontLockup) {
          this.emitTireSmoke(flx, this.visualRideY, flz, this.vx, this.vz, -rx, -rz, 0.38, onSand);
          this.emitTireSmoke(frx, this.visualRideY, frz, this.vx, this.vz, rx, rz, 0.38, onSand);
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
        const flicker = 0.72 + Math.random() * 0.55;
        const lenScale = nt ? flicker * 1.35 : flicker * 0.75;
        this.nitroFlameGroup.position.set(px, 0, pz);
        this.nitroFlameGroup.rotation.y = this.heading;
        this.nitroFlameCones[0].position.set(-hwPipe * pipeSpread, rearTipY, rearTipBase);
        this.nitroFlameCones[1].position.set(hwPipe * pipeSpread, rearTipY, rearTipBase);
        this.nitroFlameCones[0].scale.set(nt ? 1.15 : 0.85, nt ? 1.15 : 0.85, lenScale);
        this.nitroFlameCones[1].scale.set(nt ? 1.15 : 0.85, nt ? 1.15 : 0.85, lenScale);
        this.nitroFlameMat.color.setHex(nt ? (Math.random() < 0.25 ? 0xe0f2fe : 0x38bdf8) : 0xff7b22);
        this.nitroFlameMat.opacity = nt ? 0.75 + Math.random() * 0.2 : 0.65;
      }
    }

    // High-Speed 3D Wind Streaks
    if (this.windLines && this.windPosAttr && this.windMat) {
      const speedKmhNow = sv * 3.6;
      const windAlpha = nt
        ? 0.52
        : THREE.MathUtils.clamp((speedKmhNow - 115) / 145, 0, 0.38);
      this.windLines.visible = windAlpha > 0.02 && !this.showroomMode;
      if (this.windLines.visible) {
        this.windMat.opacity = windAlpha;
        this.windMat.color.setHex(nt ? 0x7dd3fc : 0xe2f3ff);
        const wArr = this.windPosAttr.array as Float32Array;
        const streakLen = 2.4 + (nt ? 4.2 : (speedKmhNow / 260) * 3.5);
        for (let i = 0; i < this.windCount; i++) {
          let zRel = this.windSeeds[i * 3 + 2] + (sv * dt * 1.45);
          if (zRel > 22) zRel -= 44;
          this.windSeeds[i * 3 + 2] = zRel;
          const xLat = this.windSeeds[i * 3 + 0];
          const yH = this.visualRideY + this.windSeeds[i * 3 + 1];
          const x1 = px + rx * xLat - fx * zRel;
          const z1 = pz + rz * xLat - fz * zRel;
          const x2 = x1 + fx * streakLen;
          const z2 = z1 + fz * streakLen;
          const b = i * 6;
          wArr[b + 0] = x1;
          wArr[b + 1] = yH;
          wArr[b + 2] = z1;
          wArr[b + 3] = x2;
          wArr[b + 4] = yH;
          wArr[b + 5] = z2;
        }
        this.windPosAttr.needsUpdate = true;
      }
    }

    if (sv > 20 || (onSand && sv > 4.5) || (this.roadWetness > 0.25 && sv > 14)) {
      this.wakeTimer -= dt;
      if (this.wakeTimer <= 0) {
        const wetSpray = onPavedRoad && this.roadWetness > 0.25;
        this.wakeTimer = onSand ? 0.034 : wetSpray ? 0.038 : 0.065;
        this.emitWheelWake(lx, this.visualRideY, lz, onSand, wetSpray);
        this.emitWheelWake(rxp, this.visualRideY, rzp, onSand, wetSpray);
      }
    }

    // Update 3D Sparks, Turbulent Tire Smoke, Exhaust Vapor & Wheel Wake
    this.impactFlash = THREE.MathUtils.damp(this.impactFlash, 0, 10, dt);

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
    if (this.sandClumpMesh) {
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

          const floorY = Math.max(0, getEgyptTerrainHeight(nx, nz));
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
        this.say(this.multiplayerActive ? '🔥 انطلقوا! الشباب نبارة في الشارع!' : '🏁 انطلق! أقصى سرعة!', 1600);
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

        // Traffic & player obstacle avoidance offset
        let avoidShift = 0;
        const lookX = rxCur - Math.sin(r.heading) * 18;
        const lookZ = rzCur - Math.cos(r.heading) * 18;
        if (diffCfg.aiAvoidanceSkill > 0.2) {
          for (let ai = 0; ai < this.activeTrafficIndices.length; ai++) {
            const tr = this.traffic[this.activeTrafficIndices[ai]];
            if (!tr.car.group.visible) continue;
            const tp = tr.car.group.position;
            const odx = tp.x - lookX;
            const odz = tp.z - lookZ;
            if (odx * odx + odz * odz < 120) {
              const side = (tp.x - rxCur) * segRx + (tp.z - rzCur) * segRz;
              avoidShift += (side >= 0 ? -5.5 : 5.5) * diffCfg.aiAvoidanceSkill;
              break;
            }
          }
        }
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
        r.car.group.position.x += (rfx * r.v + r.vxOff) * dt;
        r.car.group.position.z += (rfz * r.v) * dt;
        const rTargetY = getRoadElevationAt(r.car.group.position.x, r.car.group.position.z, r.car.group.position.y);
        r.car.group.position.y = THREE.MathUtils.damp(r.car.group.position.y, rTargetY, 18, dt);

        r.steer = THREE.MathUtils.damp(r.steer, THREE.MathUtils.clamp(turnStep * 0.25, -0.45, 0.45), 9, dt);
        r.pitch = THREE.MathUtils.damp(r.pitch, THREE.MathUtils.clamp(rAccel * 0.0024, -0.045, 0.045), 7, dt);
        r.roll = THREE.MathUtils.damp(r.roll, THREE.MathUtils.clamp(-turnStep * 0.036, -0.048, 0.048), 7, dt);

        r.car.group.rotation.y = r.heading + r.spin;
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

        // Player vs Rival OBB collision
        if (r.car.group.visible) {
          const rxp = r.car.group.position.x;
          const rzp = r.car.group.position.z;
          if (Math.abs(px - rxp) < 8 && Math.abs(pz - rzp) < 8) {
            const rhw = r.spec.width * 0.62 * CAR_SCALE;
            const rhl = Math.max(1.4, getCarTargetLength(r.spec) * 0.48 * CAR_SCALE);
            const hit = this.resolveOBB(px, pz, carHalfW, carHalfLen, this.heading, rxp, rzp, rhw, rhl, r.heading + r.spin);
            if (hit) {
              px += hit.nx * hit.pen * 0.55;
              pz += hit.nz * hit.pen * 0.55;
              r.car.group.position.x -= hit.nx * hit.pen * 0.45;
              r.car.group.position.z -= hit.nz * hit.pen * 0.45;

              const relVx = this.vx - (rfx * r.v + r.vxOff);
              const relVz = this.vz - rfz * r.v;
              const relVn = relVx * hit.nx + relVz * hit.nz;
              if (relVn < 0) {
                const j = -(1 + 0.35) * relVn * 0.55;
                this.vx += hit.nx * j;
                this.vz += hit.nz * j;
                r.vxOff -= hit.nx * j * 0.9;
                r.v = Math.max(8, r.v - j * 0.4);
                r.spin += THREE.MathUtils.clamp(-hit.nx * 0.14, -0.35, 0.35);
                const rivalArm = ((rxp - px) * hit.nz - (rzp - pz) * hit.nx) / Math.max(1, carHalfLen);
                this.angularVel -= THREE.MathUtils.clamp(rivalArm * Math.abs(relVn) * 0.08, -1.6, 1.6);
                this.crash(Math.min(1.4, Math.abs(relVn) / 36 + 0.25), (px + rxp) * 0.5, (pz + rzp) * 0.5);
              }
            }
          }
        }

        const rwr = r.spec.wheelRadius * CAR_SCALE;
        const rSpd = Math.abs(r.v);
        const rWheels = r.car.wheels;
        for (let wi = 0; wi < rWheels.length; wi++) {
          const w = rWheels[wi];
          const effRwr = (w.actualRadius || rwr) * CAR_SCALE;
          w.spinGroup.rotation.x = (w.spinGroup.rotation.x - (r.v * dt) / effRwr) % (Math.PI * 2);
          w.blurDisc.visible = false;
          w.blurMat.opacity = 0;
          if (w.isFront) {
            const isInner = w.side * -r.steer > 0;
            const ackermann = Math.abs(r.steer) > 0.02 ? (isInner ? 1.12 : 0.88) : 1.0;
            w.steerPivot.rotation.y = r.steer * ackermann;
            w.suspPivot.rotation.z = w.side * 0.012 + w.steerPivot.rotation.y * 0.04;
          } else {
            w.suspPivot.rotation.z = w.side * 0.014;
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
          this.say(`🏁 المركز ${pos} — ربحت ${reward.total.toLocaleString('en-US')} ج.م!`, 5500);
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
          this.say(`🎉 اكتملت المهمة! ربحت ${rewardEgp.toLocaleString('en-US')} ج.م`, 4500);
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
          this.finishArchGroup.position.set(gx, getRoadElevationAt(gx, gz, 0), gz);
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
          this.finishArchGroup.position.set(finWpG.x, getRoadElevationAt(finWpG.x, finWpG.z, 0), finWpG.z);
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
          this.raceArchGroup.position.set(cpCur.x, getRoadElevationAt(cpCur.x, cpCur.z, 0), cpCur.z);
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

    // Highway Graph Traffic AI, Heavy Semi-Trucks & High-Speed Police Interceptors
    let policeSlot = 0;
    let activeChasers = 0;
    let minPoliceDist = 9999;
    let civilianShown = 0;
    const isMobTraffic = this.isMobileViewport();
    const baseCivLimit =
      this.settings.trafficDensity === 'low'
        ? (isMobTraffic ? 12 : 16)
        : this.settings.trafficDensity === 'medium'
          ? (isMobTraffic ? 18 : 24)
          : (isMobTraffic ? 24 : 30);
    const civilianLimit = this.adaptiveLevel >= 2 ? 12 : baseCivLimit;
    const activeSimSq =
      this.adaptiveLevel >= 2 || isMobTraffic
        ? 175 * 175
        : this.settings.drawDistance === 'far'
          ? 245 * 245
          : 205 * 205;
    const effDrawForTraffic = this.getEffectiveDrawDistance();
    const visibleSq =
      effDrawForTraffic === 'short'
        ? 210 * 210
        : effDrawForTraffic === 'medium'
          ? 290 * 290
          : 370 * 370;
    this.activeTrafficIndices.length = 0;

    for (let ti = 0; ti < this.traffic.length; ti++) {
      const t = this.traffic[ti];
      if (!t.ready) this.placeTraffic(t);
      if (!t.isPolice) {
        civilianShown++;
        if (civilianShown > civilianLimit) {
          t.car.group.visible = false;
          t.car.group.matrixWorldAutoUpdate = false;
          continue;
        }
      }
      const p = t.car.group.position;
      const dx = p.x - px;
      const dz = p.z - pz;
      const q = dx * dx + dz * dz;
      let isActivePursuit = false;
      if (t.isPolice) {
        policeSlot++;
        const dP = Math.sqrt(q);
        if (dP < minPoliceDist) minPoliceDist = dP;
        isActivePursuit = this.wantedLevel > 0 && policeSlot <= 2 + this.wantedLevel;
      }
      t.pursuing = isActivePursuit;

      if (q < activeSimSq || isActivePursuit) {
        this.activeTrafficIndices.push(ti);
      } else {
        // Off-screen distant traffic: 20Hz lightweight road progress & skip expensive AI/matrix updates
        t.car.group.visible = false;
        t.car.group.matrixWorldAutoUpdate = false;
        if ((ti + this.frameCounter) % 3 !== 0) continue;
        const farDt = dt * 3;
        if (
          q > 430 * 430 ||
          p.x < PLAY_MIN_X ||
          p.x > PLAY_MAX_X ||
          p.z < PLAY_MIN_Z ||
          p.z > PLAY_MAX_Z
        ) {
          this.placeTraffic(t);
        } else {
          const g = ROAD_GRAPH[t.roadIdx];
          t.t += (t.sp * farDt * t.d) / g.length;
          if (t.t >= 0.99 || t.t <= 0.01) {
            t.t = THREE.MathUtils.clamp(t.t, 0.02, 0.98);
            t.d = (t.d === 1 ? -1 : 1) as 1 | -1;
          }
          const curRoad = EGYPT_ROADS[t.roadIdx];
          const segFx = g.ux * t.d;
          const segFz = g.uz * t.d;
          t.laneBlend = THREE.MathUtils.damp(t.laneBlend, t.laneTrack, 3.0, farDt);
          const laneOffset =
            curRoad.width >= 30
              ? curRoad.width * (0.165 + t.laneBlend * 0.145)
              : curRoad.width * (0.175 + t.laneBlend * 0.155);
          p.x = curRoad.x1 + (curRoad.x2 - curRoad.x1) * t.t + -segFz * laneOffset;
          p.z = curRoad.z1 + (curRoad.z2 - curRoad.z1) * t.t + segFx * laneOffset;
        }
      }
    }

    for (let ai = 0; ai < this.activeTrafficIndices.length; ai++) {
      const ti = this.activeTrafficIndices[ai];
      const t = this.traffic[ti];
      const p = t.car.group.position;
      t.turnCooldown = Math.max(0, t.turnCooldown - dt);

      const dxToPlayer = px - p.x;
      const dzToPlayer = pz - p.z;
      const distSqToPlayer = dxToPlayer * dxToPlayer + dzToPlayer * dzToPlayer;
      const isActivePursuit = Boolean(t.pursuing);

      let tBaseVx = 0;
      let tBaseVz = 0;

      if (isActivePursuit) {
        activeChasers++;
        const distToPlayer = Math.sqrt(distSqToPlayer);
        // Reposition far-away cruiser onto road near player at realistic cruiser pace
        if (distToPlayer > 360) {
          const behind = 68 + activeChasers * 18;
          const sx = px - fx * behind + rx * ((activeChasers % 2 === 0 ? -1 : 1) * 3.8);
          const sz = pz - fz * behind + rz * ((activeChasers % 2 === 0 ? -1 : 1) * 3.8);
          if (!isWaterAt(sx, sz) || getMinRoadDistance(sx, sz).dist < 4) {
            p.set(sx, this.visualRideY, sz);
            t.heading = this.heading;
            t.curSpeed = THREE.MathUtils.clamp(sv * 0.52, 15, 25);
          }
        }

        // Aim slightly ahead/flank of player at measured patrol/pursuit pace
        const flankSign = activeChasers % 2 === 0 ? 1 : -1;
        const aimLead = Math.min(12, distToPlayer * 0.24);
        const aimX = px + fx * aimLead + rx * (flankSign * (distToPlayer > 12 ? 1.8 : 0.4));
        const aimZ = pz + fz * aimLead + rz * (flankSign * (distToPlayer > 12 ? 1.8 : 0.4));
        t.targetHeading = Math.atan2(-(aimX - p.x), -(aimZ - p.z));

        const hdgErr = wrapAngle(t.targetHeading - t.heading);
        const pursuitCap = Math.min(27 + this.wantedLevel * 3.0, Math.max(15, sv * 0.65 + 3.0));
        const targetPursuitSpd =
          distToPlayer < 6.0 ? Math.max(10, sv * 0.85) : pursuitCap * (Math.abs(hdgErr) > 0.7 ? 0.62 : 1.0);

        const prevSpd = t.curSpeed;
        t.curSpeed = THREE.MathUtils.damp(t.curSpeed, targetPursuitSpd, 2.2, dt);
        const tAccel = (t.curSpeed - prevSpd) / Math.max(0.005, dt);
        t.braking = tAccel < -2.4;

        const turnRate = THREE.MathUtils.clamp(hdgErr * 3.4, -1.85, 1.85) * Math.min(1, t.curSpeed / 4);
        t.heading = wrapAngle(t.heading + turnRate * dt);

        const pfx = -Math.sin(t.heading);
        const pfz = -Math.cos(t.heading);
        tBaseVx = pfx * t.curSpeed;
        tBaseVz = pfz * t.curSpeed;

        t.knockVx *= Math.exp(-dt * 2.8);
        t.knockVz *= Math.exp(-dt * 2.8);
        t.spinVel *= Math.exp(-dt * 4.2);
        t.spin += t.spinVel * dt;
        t.spin *= Math.exp(-dt * 1.8);

        p.x += (tBaseVx + t.knockVx) * dt;
        p.z += (tBaseVz + t.knockVz) * dt;
        const pFlyY = getRoadElevationAt(p.x, p.z, p.y);
        p.y = pFlyY > 0.05 ? pFlyY : getMinRoadDistance(p.x, p.z).dist < 3.5 ? 0 : Math.max(0, getEgyptTerrainHeight(p.x, p.z));

        t.steer = THREE.MathUtils.damp(t.steer, THREE.MathUtils.clamp(turnRate * 0.25, -0.45, 0.45), 11, dt);
        t.pitch = THREE.MathUtils.damp(t.pitch, THREE.MathUtils.clamp(tAccel * 0.0028, -0.048, 0.048), 8, dt);
        t.roll = THREE.MathUtils.damp(t.roll, THREE.MathUtils.clamp(-turnRate * 0.036, -0.052, 0.052), 8, dt);
      } else {
        const tfx = -Math.sin(t.heading);
        const tfz = -Math.cos(t.heading);
        t.laneSwitchCooldown = Math.max(0, t.laneSwitchCooldown - dt);
        t.hornCooldown = Math.max(0, t.hornCooldown - dt);

        // Stagger expensive congestion & neighbor-car braking scans across 3 frames for zero CPU spikes
        const doAiScan = (ti + this.frameCounter) % 3 === 0 || t.cachedDesiredSpeed === undefined;
        let desiredSpeed = t.cachedDesiredSpeed ?? t.sp;
        let hazard = t.cachedHazard ?? false;
        let czMaxSpeed = t.cachedCzMaxSpeed ?? 0;

        if (doAiScan) {
          const cz = getCongestionAt(p.x, p.z);
          czMaxSpeed = cz ? cz.maxSpeedMs : 0;
          desiredSpeed = t.sp;
          hazard = false;
          if (czMaxSpeed > 0) {
            const wave = THREE.MathUtils.clamp(0.72 + 0.34 * Math.sin(now * 0.65 + ti * 0.45), 0.28, 1.05);
            desiredSpeed = Math.min(desiredSpeed, czMaxSpeed * (0.74 + (ti % 4) * 0.08) * wave);
          }

          // Scan ahead for player or slower nearby active traffic in same lane & elevation level
          if (Math.abs(this.visualRideY - p.y) < 3.2 && distSqToPlayer < 1200) {
            const playerFwd = dxToPlayer * tfx + dzToPlayer * tfz;
            const playerLat = Math.abs(dxToPlayer * -tfz + dzToPlayer * tfx);
            const brakeGap = czMaxSpeed > 0 ? (t.isTruck ? 21 : 15.5) : (t.isTruck ? 30 : 22);
            if (playerFwd > 0 && playerFwd < brakeGap && playerLat < 2.8) {
              desiredSpeed = playerFwd < 9.5 ? 0 : Math.min(desiredSpeed, Math.max(0, (playerFwd - 8.5) * 0.68));
              hazard = true;
              if (playerFwd < 12.5 && t.curSpeed > 6.5 && t.hornCooldown <= 0 && distSqToPlayer < 46 * 46) {
                t.hornCooldown = 4.5 + Math.random() * 4.5;
                const beepKind = t.spec.id.includes('tuktuk')
                  ? 'tuktuk'
                  : t.isTruck || t.spec.id === 'ford_e450_ambulance_2003' || t.spec.id === 'brisbane_metro_bus_25'
                  ? 'heavy'
                  : 'sedan';
                this.audio.playTrafficBeep(beepKind);
              }
            }
          }
          for (let aoi = 0; aoi < this.activeTrafficIndices.length; aoi++) {
            const oi = this.activeTrafficIndices[aoi];
            if (oi === ti) continue;
            const otherCar = this.traffic[oi];
            const other = otherCar.car.group.position;
            if (Math.abs(other.y - p.y) > 3.2) continue;
            const ox = other.x - p.x;
            const oz = other.z - p.z;
            if (ox * ox + oz * oz > 900) continue;
            const fwd = ox * tfx + oz * tfz;
            const safeDist = czMaxSpeed > 0
              ? (t.isTruck || otherCar.isTruck ? 16 : 11.5)
              : (t.isTruck || otherCar.isTruck ? 24 : 18);
            if (fwd > 0 && fwd < safeDist && Math.abs(ox * -tfz + oz * tfx) < 2.4) {
              const minGap = t.isTruck || otherCar.isTruck ? 10.5 : 7.2;
              desiredSpeed = Math.min(desiredSpeed, fwd < minGap ? 0 : otherCar.curSpeed * 0.9);
              hazard = true;
              break;
            }
          }
          t.cachedDesiredSpeed = desiredSpeed;
          t.cachedHazard = hazard;
          t.cachedCzMaxSpeed = czMaxSpeed;
        }
        const czActive = czMaxSpeed > 0;

        const road = EGYPT_ROADS[t.roadIdx];
        // Smooth overtaking lane change when catching slower traffic or blocked on multi-lane roads
        if (hazard && !t.isTruck && t.laneSwitchCooldown <= 0 && !czActive && road.width >= 20) {
          const otherLane = t.laneTrack === 0 ? 1 : 0;
          let otherClear = true;
          const rg = ROAD_GRAPH[t.roadIdx];
          for (let aoi = 0; aoi < this.activeTrafficIndices.length; aoi++) {
            const oi = this.activeTrafficIndices[aoi];
            if (oi === ti) continue;
            const oc = this.traffic[oi];
            if (oc.roadIdx === t.roadIdx && oc.d === t.d && oc.laneTrack === otherLane) {
              if (Math.abs((oc.t - t.t) * rg.length) < 22) {
                otherClear = false;
                break;
              }
            }
          }
          if (otherClear && distSqToPlayer < 900) {
            const latShift = (otherLane - t.laneTrack) * (road.width * 0.145);
            const pShiftLat = (dxToPlayer * -tfz + dzToPlayer * tfx) - latShift;
            const pShiftFwd = dxToPlayer * tfx + dzToPlayer * tfz;
            if (Math.abs(pShiftLat) < 3.2 && pShiftFwd > -12 && pShiftFwd < 22) {
              otherClear = false;
            }
          }
          if (otherClear) {
            t.laneTrack = otherLane;
            t.laneSwitchCooldown = 4.5 + Math.random() * 3.5;
          }
        }

        const g = ROAD_GRAPH[t.roadIdx];
        t.t += (t.curSpeed * dt * t.d) / g.length;

        // Junction transition onto connected Egyptian highway
        if (t.t >= 0.99 || t.t <= 0.01) {
          const atEnd1 = t.t >= 0.99;
          const jx = atEnd1 ? road.x2 : road.x1;
          const jz = atEnd1 ? road.z2 : road.z1;
          const neighbors = atEnd1 ? g.end1Neighbors : g.end0Neighbors;
          if (neighbors.length > 0 && t.turnCooldown <= 0) {
            const nextIdx = neighbors[Math.floor(Math.random() * neighbors.length)];
            const nr = EGYPT_ROADS[nextIdx];
            const ng = ROAD_GRAPH[nextIdx];
            const dEnd0 = Math.hypot(nr.x1 - jx, nr.z1 - jz);
            const dEnd1 = Math.hypot(nr.x2 - jx, nr.z2 - jz);
            t.roadIdx = nextIdx;
            if (dEnd0 <= dEnd1) {
              t.t = 0.015;
              t.d = 1;
            } else {
              t.t = 0.985;
              t.d = -1;
            }
            t.targetHeading = Math.atan2(-(ng.ux * t.d), -(ng.uz * t.d));
            t.turnCooldown = 1.6;
          } else {
            t.t = THREE.MathUtils.clamp(t.t, 0.02, 0.98);
            t.d = (t.d === 1 ? -1 : 1) as 1 | -1;
            t.targetHeading = Math.atan2(-(g.ux * t.d), -(g.uz * t.d));
            t.turnCooldown = 1.6;
          }
        }

        const curRoad = EGYPT_ROADS[t.roadIdx];
        const curG = ROAD_GRAPH[t.roadIdx];
        const segFx = curG.ux * t.d;
        const segFz = curG.uz * t.d;
        t.targetHeading = Math.atan2(-segFx, -segFz);

        const prevSpd = t.curSpeed;
        const hdgErr = wrapAngle(t.targetHeading - t.heading);
        const turnCornerCap = Math.abs(hdgErr) > 0.25 ? Math.min(desiredSpeed, 13.5) : desiredSpeed;
        t.curSpeed = THREE.MathUtils.damp(t.curSpeed, turnCornerCap, hazard || czActive ? 5.2 : 2.8, dt);
        const tAccel = (t.curSpeed - prevSpd) / Math.max(0.005, dt);
        t.braking = tAccel < -1.8 || (hazard && t.curSpeed < 3.5) || (czActive && t.curSpeed < czMaxSpeed * 0.72);

        const turnRate = THREE.MathUtils.clamp(hdgErr * 3.8, -1.75, 1.75) * Math.min(1, t.curSpeed / 5);
        t.heading = wrapAngle(t.heading + turnRate * dt);

        // Multi-lane target coordinate across wide 44-52m Ring Road & Egyptian expressways
        t.laneBlend = THREE.MathUtils.damp(t.laneBlend, t.laneTrack, 3.2, dt);
        const laneOffset =
          curRoad.width >= 30
            ? curRoad.width * (0.165 + t.laneBlend * 0.145)
            : curRoad.width * (0.175 + t.laneBlend * 0.155);
        const laneTargetX = curRoad.x1 + (curRoad.x2 - curRoad.x1) * t.t + -segFz * laneOffset;
        const laneTargetZ = curRoad.z1 + (curRoad.z2 - curRoad.z1) * t.t + segFx * laneOffset;

        t.knockVx *= Math.exp(-dt * 2.5);
        t.knockVz *= Math.exp(-dt * 2.5);
        t.spinVel *= Math.exp(-dt * 3.8);
        t.spin += t.spinVel * dt;
        t.spin *= Math.exp(-dt * 1.5);

        p.x += (laneTargetX - p.x) * Math.min(1, dt * 6.5) + t.knockVx * dt;
        p.z += (laneTargetZ - p.z) * Math.min(1, dt * 6.5) + t.knockVz * dt;
        p.y = getRoadElevationAt(p.x, p.z, p.y, curRoad.id);
        tBaseVx = segFx * t.curSpeed;
        tBaseVz = segFz * t.curSpeed;

        const laneChangeSteer = THREE.MathUtils.clamp((t.laneTrack - t.laneBlend) * 0.48, -0.28, 0.28);
        t.steer = THREE.MathUtils.damp(t.steer, THREE.MathUtils.clamp(turnRate * 0.28 + laneChangeSteer, -0.42, 0.42), 10, dt);
        t.pitch = THREE.MathUtils.damp(t.pitch, THREE.MathUtils.clamp(tAccel * 0.0028, -0.045, 0.045), 8, dt);
        t.roll = THREE.MathUtils.damp(t.roll, THREE.MathUtils.clamp(-turnRate * 0.036 - laneChangeSteer * 0.11, -0.052, 0.052), 8, dt);
      }

      const tHeading = t.heading + t.spin;
      t.car.group.rotation.y = tHeading;
      t.car.bodyTiltGroup.rotation.x = t.pitch;
      t.car.bodyTiltGroup.rotation.z = t.roll;
      t.car.tailMaterial.emissiveIntensity = t.braking ? 5.6 : 1.5;
      t.car.setTailGlow?.(t.braking ? 4.6 : 0.35);

      const isVis = distSqToPlayer < visibleSq || isActivePursuit;
      t.car.group.visible = isVis;
      t.car.group.matrixWorldAutoUpdate = isVis;
      t.car.group.userData.roadBounce =
        isVis && t.curSpeed > 4 ? Math.sin(now * 18 + ti * 1.9) * 0.0045 * Math.min(1, t.curSpeed / 20) : 0;

      if (t.car.policeLights && isVis) {
        const strobeRate = isActivePursuit ? 18 : 11;
        const strobe = Math.sin(now * strobeRate + ti * 1.3) > 0;
        t.car.policeLights.red.emissiveIntensity = strobe ? 7.5 : 0.35;
        t.car.policeLights.blue.emissiveIntensity = strobe ? 0.35 : 7.5;
        const haloStrength = isActivePursuit ? 0.96 : 0.38;
        (t.car.policeLights.redHalo.material as THREE.SpriteMaterial).opacity = strobe ? haloStrength : 0.06;
        (t.car.policeLights.blueHalo.material as THREE.SpriteMaterial).opacity = strobe ? 0.06 : haloStrength;
        const ww = isActivePursuit ? 0.72 : 0.0;
        (t.car.policeLights.wigwagL.material as THREE.SpriteMaterial).opacity = strobe ? ww : 0;
        (t.car.policeLights.wigwagR.material as THREE.SpriteMaterial).opacity = strobe ? 0 : ww;
      }

      if (Math.abs(this.visualRideY - p.y) < 3.2 && distSqToPlayer < (t.isTruck ? 180 : 64)) {
        const thw = t.halfW ?? t.spec.width * 0.62 * CAR_SCALE;
        const thl = t.halfL ?? 2.35 * LONG_STRETCH * CAR_SCALE;
        const hit = this.resolveOBB(px, pz, carHalfW, carHalfLen, this.heading, p.x, p.z, thw, thl, tHeading);
        if (hit) {
          const pPush = t.isTruck ? 0.85 : 0.6;
          px += hit.nx * hit.pen * pPush;
          pz += hit.nz * hit.pen * pPush;
          p.x -= hit.nx * hit.pen * (1 - pPush);
          p.z -= hit.nz * hit.pen * (1 - pPush);

          const tvx = tBaseVx + t.knockVx;
          const tvz = tBaseVz + t.knockVz;
          const relVx = this.vx - tvx;
          const relVz = this.vz - tvz;
          const relVn = relVx * hit.nx + relVz * hit.nz;

          if (relVn < 0) {
            const mPlayer = this.playerSpec.massKg;
            const mTraffic = t.isTruck ? 14500 : t.spec.massKg;
            const invMassSum = 1 / mPlayer + 1 / mTraffic;
            const restitution = 0.34;
            const impulse = (-(1 + restitution) * relVn) / invMassSum;

            this.vx += (impulse / mPlayer) * hit.nx;
            this.vz += (impulse / mPlayer) * hit.nz;
            this.vx *= 0.88;
            this.vz *= 0.88;

            t.knockVx -= (impulse / mTraffic) * hit.nx;
            t.knockVz -= (impulse / mTraffic) * hit.nz;

            const impactSpeed = Math.abs(relVn);
            const crossArm = ((p.x - px) * hit.nz - (p.z - pz) * hit.nx) / Math.max(1, carHalfLen);
            this.angularVel -= THREE.MathUtils.clamp(crossArm * impactSpeed * 0.08, -2.2, 2.2);
            t.spinVel += THREE.MathUtils.clamp(crossArm * impactSpeed * (t.isTruck ? 0.04 : 0.14), -4.0, 4.0);

            if (impactSpeed > 3.2) {
              this.heaveVel -= Math.min(1.4, impactSpeed * 0.05);
              this.crash(Math.min(1.5, impactSpeed / 32 + 0.25), (px + p.x) * 0.5, (pz + p.z) * 0.5);
              if (t.isPolice || impactSpeed > 18) {
                this.triggerPolicePursuit('crash', playerSpeedKmh);
              }
            }
          }
        } else if (
          !t.isPolice &&
          playerSpeedKmh > 95 &&
          distSqToPlayer > 7.5 &&
          distSqToPlayer < 36.0 &&
          now - this.lastNearMissAt > 1.75
        ) {
          this.lastNearMissAt = now;
          this.nearMissStreak = Math.min(8, this.nearMissStreak + 1);
          const bonusEgp = 250 + this.nearMissStreak * 100;
          this.xp += 18;
          this.onEarnEgp?.(bonusEgp, 'تجاوز خطير');
          this.onXpGain?.(18);
          this.audio.playNearMissWhoosh(Math.min(1.25, sv / 42));
          this.say(`⚡ تجاوز خطير ×${this.nearMissStreak} · +${bonusEgp} ج.م`, 1600);
        }
      }
      if (distSqToPlayer <= 80 * 80) {
        const twr = t.wheelR ?? t.spec.wheelRadius * CAR_SCALE;
        const tSpd = Math.abs(t.curSpeed);
        const tWheels = t.car.wheels;
        for (let wi = 0; wi < tWheels.length; wi++) {
          const w = tWheels[wi];
          const effTwr = w.actualRadius ? w.actualRadius * CAR_SCALE : twr;
          w.spinGroup.rotation.x =
            (w.spinGroup.rotation.x - (t.curSpeed * dt) / effTwr) % (Math.PI * 2);
          w.blurDisc.visible = false;
          w.blurMat.opacity = 0;
          if (w.isFront) {
            const isInner = w.side * -t.steer > 0;
            const ackermann = Math.abs(t.steer) > 0.02 ? (isInner ? 1.12 : 0.88) : 1.0;
            w.steerPivot.rotation.y = t.steer * ackermann;
            w.suspPivot.rotation.z = w.side * 0.012 + w.steerPivot.rotation.y * 0.04;
          } else {
            w.suspPivot.rotation.z = w.side * 0.014;
          }
        }
      }
    }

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

    // Gears, RPM, Exhaust Backfire Pops, Blow-off/Crackle, Live Dashboard & Audio
    const band = (maxMs / 6) * 0.96;
    const gear: string | number =
      this.vf < -0.5 ? 'R' : Math.min(6, 1 + Math.floor(Math.max(this.vf, 0) / band));
    const redline = effSpec.redlineRpm;
    const gearRatio =
      gear === 'R'
        ? Math.min(1, -this.vf / 15)
        : gear === 6
        ? THREE.MathUtils.clamp((this.vf - 5 * band) / (vm - 5 * band), 0, 1)
        : (Math.max(this.vf, 0) - ((gear as number) - 1) * band) / band;
    this.downshiftBlip = Math.max(0, this.downshiftBlip - dt * 3.2);
    const targetRpm = 900 + gearRatio * (redline - 1200) + (driveThrottle ? 380 : 0) + this.downshiftBlip * 1150;
    this.rpm = THREE.MathUtils.damp(this.rpm, targetRpm, 11, dt);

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
      engKind === 'v8_sc';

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
      this.roadWetness
    );

    // Detect driving under an elevated flyover/bridge deck for exhaust reverb echo
    let overheadDeckY = 0;
    for (let fi = 0; fi < RING_FLYOVERS.length; fi++) {
      const res = evalFlyoverDeckY(RING_FLYOVERS[fi], px, pz);
      if (res.onSpan && res.y > overheadDeckY) {
        overheadDeckY = res.y;
      }
    }
    this.inTunnel = overheadDeckY > 4.2 && this.visualRideY < overheadDeckY - 2.5;
    this.tunnelEchoSmooth = THREE.MathUtils.damp(this.tunnelEchoSmooth, this.inTunnel ? 1.0 : 0.0, 5.5, dt);
    this.audio.setTunnelEcho(this.tunnelEchoSmooth);

    // Urban Speed Bumps (physical suspension heave jolt & deep damper thump)
    if (this.speedBumpCooldown > 0) this.speedBumpCooldown -= dt;
    else if (this.city.speedBumps && sv > 5 && this.visualRideY < 1.2) {
      for (let bi = 0; bi < this.city.speedBumps.length; bi++) {
        const b = this.city.speedBumps[bi];
        const bdx = px - b.x;
        const bdz = pz - b.z;
        if (bdx * bdx + bdz * bdz < b.radius * b.radius) {
          this.speedBumpCooldown = 0.7;
          const jolt = Math.min(2.6, sv * 0.085);
          this.heaveVel += jolt;
          this.pitchVel -= jolt * 0.14;
          this.audio.playSuspensionThump(Math.min(1.1, 0.35 + sv / 42));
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
            this.say(`⚡ ${g.labelAr} · ${Math.round(speedKmh)} كم/س (+${bonus.toLocaleString('en-US')} ج.م)`, 2600);
          } else if (g.kind === 'drift' && (isDrifting || slipSpeed > 5.5)) {
            this.gateCooldowns.set(g.id, 18);
            const bonus = 1800;
            this.onEarnEgp?.(bonus, g.labelAr);
            this.xp += 95;
            this.onXpGain?.(95);
            this.audio.playCheckpointChime();
            this.say(`🔥 ${g.labelAr} ناجح! (+${bonus.toLocaleString('en-US')} ج.م)`, 2600);
          }
        }
      }
    }

    // Smoothly interpolate live multiplayer friend cars on the track & spin/steer their wheels
    if (this.remoteRacers.size > 0) {
      const k = 1 - Math.exp(-dt * 11);
      this.remoteRacers.forEach((entry) => {
        const gp = entry.car.group.position;
        const prevX = gp.x;
        const prevZ = gp.z;
        gp.x += (entry.targetX - gp.x) * k;
        gp.y += (entry.targetY - gp.y) * k;
        gp.z += (entry.targetZ - gp.z) * k;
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

    // Everyone else: stand on the road surface, wheels planted while the body leans
    for (let i = 0; i < this.rivals.length; i++) this.seatCar(this.rivals[i].car, dt);
    for (let ai = 0; ai < this.activeTrafficIndices.length; ai++) {
      this.seatCar(this.traffic[this.activeTrafficIndices[ai]].car, dt);
    }
    this.remoteRacers.forEach((entry) => this.seatCar(entry.car, dt));

    // City update & Sun follow (texel-snapped when shadows are active to prevent shadow shimmer)
    const reflectionStrength = this.roadWetness * 0.35;
    this.city.update(dt, now, reflectionStrength, px, pz, this.roadWetness);
    this.coins ||= createCoinTrail(this.scene);
    const coinsGot = this.coins.update(dt, px, this.visualRideY, pz);
    if (coinsGot > 0) {
      const amount = coinsGot * COIN_VALUE_EGP;
      this.onEarnEgp?.(amount, 'عملة ذهب');
      this.nitro = Math.min(100, this.nitro + 6 * coinsGot);
      this.audio.playCheckpointChime();
      this.say(`🪙 +${amount} ج.م`, 900);
    }
    this.clutter?.update(px, pz);
    this.horizon?.update(px, pz);
    this.palms?.update(px, pz);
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
      this.rimLight.position.set(
        snapX - this._sunDir.x * 260,
        150,
        snapZ - this._sunDir.z * 260
      );
      this.rimLight.target.position.set(snapX, 0, snapZ);
    }

    // Camera choreography (4 modes — natural velocity-aligned lag + G-force weight + spring smoothness)
    const desiredCamHdg = this.heading;
    const camDiff = wrapAngle(desiredCamHdg - this.camHeading);
    this.camHeading = wrapAngle(this.camHeading + camDiff * (1 - Math.exp(-dt * 3.0)));

    const sh = Math.sin(this.heading);
    const ch = Math.cos(this.heading);
    const csh = Math.sin(this.camHeading);
    const cch = Math.cos(this.camHeading);
    let targetCamX = px;
    let targetCamY = 4;
    let targetCamZ = pz;
    let lookX = px;
    let lookY = 1.2;
    let lookZ = pz;

    const lenExtra = Math.max(0, getCarTargetLength(this.playerSpec) - 4.8);
    if (this.camMode === 0) {
      // Wider chase framing: keep the complete rear of the car visible and
      // reveal enough road and city ahead instead of filling the screen with the body.
      const speedFactor = THREE.MathUtils.clamp(Math.max(0, speedKmh) / 220, 0, 1);
      const d = 7.2 - speedFactor * 0.35 + lenExtra * 0.22;
      const latOffset = THREE.MathUtils.clamp(-vl * 0.0012, -0.03, 0.03);
      const smoothAirY = this.airHeight * 0.32;
      targetCamX = px + csh * d + cch * latOffset;
      targetCamY = this.visualRideY + smoothAirY + 2.65 + lenExtra * 0.05;
      targetCamZ = pz + cch * d - csh * latOffset;
      lookX = px - sh * 2.8;
      lookY = this.visualRideY + smoothAirY + 0.9;
      lookZ = pz - ch * 2.8;
    } else if (this.camMode === 1) {
      const [glassZ, glassY] = this.playerSpec.cabinProfile[0];
      const camFwd = (0.05 - glassZ * LONG_STRETCH) * CAR_SCALE;
      targetCamX = px - sh * camFwd;
      targetCamY = this.visualRideY + this.airHeight + (glassY + 0.38) * CAR_SCALE;
      targetCamZ = pz - ch * camFwd;
      lookX = px - sh * 16;
      lookY = this.visualRideY + this.airHeight + 0.92;
      lookZ = pz - ch * 16;
    } else if (this.camMode === 2) {
      this.playerCar.cockpitAnchor.getWorldPosition(this._v3a);
      targetCamX = this._v3a.x;
      targetCamY = this._v3a.y;
      targetCamZ = this._v3a.z;
      const rxh = ch;
      const rzh = -sh;
      lookX = targetCamX - sh * 14 + rxh * 0.2;
      lookY = targetCamY - 0.32;
      lookZ = targetCamZ - ch * 14 + rzh * 0.2;
    } else {
      targetCamX = px + 8.5 + lenExtra * 0.55;
      targetCamY = this.visualRideY + 4.4 + lenExtra * 0.2;
      targetCamZ = pz + 10.0 + lenExtra * 0.65;
      lookX = px;
      lookY = this.visualRideY + 0.72 + lenExtra * 0.06;
      lookZ = pz - 4;
    }

    if (this.snapCam || this.camMode === 1 || this.camMode === 2) {
      this.cam.position.set(targetCamX, targetCamY, targetCamZ);
      this._v3CamLook.set(lookX, lookY, lookZ);
      this.snapCam = false;
    } else {
      this._v3b.set(targetCamX, targetCamY, targetCamZ);
      this.cam.position.lerp(this._v3b, 1 - Math.exp(-dt * 6.5));
      this._v3b.set(lookX, lookY, lookZ);
      this._v3CamLook.lerp(this._v3b, 1 - Math.exp(-dt * 7.0));
    }

    // الكاميرا الخارجية لا تدخل داخل الكثيب
    if ((this.camMode === 0 || this.camMode === 3) && getDuneFieldAt(this.cam.position.x, this.cam.position.z)) {
      const floorY = getEgyptTerrainHeight(this.cam.position.x, this.cam.position.z) + 1.1;
      if (this.cam.position.y < floorY) this.cam.position.y = floorY;
    }

    // Zero screen shake / zero road-buzz camera jitter for crystal-stable driving view
    this.shake = 0;

    if (this.camMode === 0) {
      this.cam.lookAt(this._v3CamLook);
    } else {
      this.cam.lookAt(lookX, lookY, lookZ);
    }
    // ميل طفيف وناعم جداً للكاميرا في المنعطفات بدون أي اهتزاز
    if (this.camMode === 0) {
      const lean = 0;
      this.camLean += (lean - this.camLean) * (1 - Math.exp(-dt * 5));
      this.cam.rotateZ(this.camLean);
    }

    // الشاشة الطولية تحتاج زاوية أوسع قليلاً حتى يظل الطريق ظاهراً
    const baseFov = this.camMode === 0 ? (this.cam.aspect < 0.8 ? 46 : 50) : this.camMode === 2 ? 78 : this.cam.aspect < 0.8 ? 48 : 42;
    // Keep a stable, wider external view on mobile and landscape screens.
    const speedZoom = this.camMode === 0 ? Math.min(1.5, Math.max(0, speedKmh) * 0.008) : 0;
    const targetFov = baseFov - speedZoom + (this.camMode === 2 ? sv * 0.1 : 0) + (nt ? (this.camMode === 2 ? 5 : 0) : 0);
    if (Math.abs(targetFov - this.cam.fov) > 0.005) {
      this.cam.fov += (targetFov - this.cam.fov) * Math.min(1, dt * 4.5);
      this.cam.updateProjectionMatrix();
    }

    // Update 3D Rain Streaks around Camera (Zero-GC in-place BufferAttribute update)
    if (this.rainLines && this.rainPosAttr && this.rainSeeds && this.rainMat) {
      const showRain = this.rainIntensity > 0.03;
      this.rainLines.visible = showRain;
      if (showRain) {
        this.rainMat.opacity = this.rainIntensity * 0.42;
        const arr = this.rainPosAttr.array as Float32Array;
        const cx = this.cam.position.x;
        const cy = this.cam.position.y;
        const cz = this.cam.position.z;
        const windX = -this.vx * 0.025 + 0.18;
        const windZ = -this.vz * 0.025 + 0.12;
        const activeDrops =
          this.adaptiveLevel >= 2 ? Math.floor(this.rainCount * 0.5) : this.rainCount;
        this.rainGeo?.setDrawRange(0, activeDrops * 2);
        for (let i = 0; i < activeDrops; i++) {
          const sIdx = i * 4;
          const ox = this.rainSeeds[sIdx];
          let oy = this.rainSeeds[sIdx + 1] - dt * 24 * this.rainSeeds[sIdx + 3];
          if (oy < -5) oy += 22;
          this.rainSeeds[sIdx + 1] = oy;
          const oz = this.rainSeeds[sIdx + 2];
          const pIdx = i * 6;
          const x0 = cx + ox;
          const y0 = cy - 4 + oy;
          const z0 = cz + oz;
          arr[pIdx] = x0;
          arr[pIdx + 1] = y0;
          arr[pIdx + 2] = z0;
          arr[pIdx + 3] = x0 + windX;
          arr[pIdx + 4] = y0 + 0.95;
          arr[pIdx + 5] = z0 + windZ;
        }
        this.rainPosAttr.needsUpdate = true;
      }
    }

    // Update 3D Desert Sandstorm & Dune Wind-Blown Sand Wisps (Zero-GC)
    if (this.sandPoints && this.sandPosAttr && this.sandSeeds && this.sandMat) {
      const inDunesCam = getDuneFieldAt(this.cam.position.x, this.cam.position.z) !== null;
      const effectiveSand = Math.max(this.sandIntensity, inDunesCam ? 0.32 : 0);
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

    // Update atmospheric sky dome, drifting volumetric clouds, flying Boeing 747 jet & living world
    this.skySystem.update(now, this.cam.position);
    this.skyPlane?.update(dt, now, this.dayCycleNightBlend);
    this.worldLife?.update(dt, now, this.cam.position.x, this.cam.position.z);

    // Desktop uses single-pass Clarity + Filmic Color Grading; mobile/software GL stays direct MSAA
    this.renderSceneFrame();

    const perfNow = performance.now();

    // Draw minimap (~20fps throttle to keep CPU overhead minimal)
    if (this.minimapCtx && perfNow - this.lastMinimapDraw > 48) {
      this.lastMinimapDraw = perfNow;
      const MM = 240;
      const mg = this.minimapCtx;
      const mapMinX = this.londonWorldActive ? -820 : WORLD_MIN_X;
      const mapMaxX = this.londonWorldActive ? 820 : WORLD_MAX_X;
      const mapMinZ = this.londonWorldActive ? -1490 : WORLD_MIN_Z;
      const mapMaxZ = this.londonWorldActive ? 590 : WORLD_MAX_Z;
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
      const rColors = ['#14a8ff', '#ffc22e', '#9a5cff', '#ffffff'];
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

    // Emit HUD state at ~20fps to keep React lightweight and zero-stutter
    if (perfNow - this.lastHudEmit > 80) {
      this.lastHudEmit = perfNow;
      const distName = getLocationLabelAr(px, pz, this.visualRideY);
      const czNow = getCongestionAt(px, pz);
      let speedLimitKmh = czNow ? Math.max(60, Math.round(czNow.maxSpeedMs * 3.6 + 15)) : 120;
      for (let cpi = 0; cpi < this.city.checkpoints.length; cpi++) {
        const cp = this.city.checkpoints[cpi];
        if (Math.abs(px - cp.x) < 220 && Math.abs(pz - cp.z) < 220) {
          speedLimitKmh = Math.min(speedLimitKmh, cp.speedLimit);
          break;
        }
      }
      const absActive = (brk && !gas && sv > 6) || isFrontLockup;
      const lightsOn = this.getEffectiveLightsOn();
      const overspeedAlert = speedKmh > speedLimitKmh;
      const totalMins = Math.floor(this.dayPhase * 1440) % 1440;
      const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
      const mm = String(totalMins % 60).padStart(2, '0');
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
        speedFxOpacity: nt ? 0.85 : THREE.MathUtils.clamp((sv - 45) / 70, 0, 0.52),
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
        dayClockLabel: `${hh}:${mm}`,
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
          this.xp >= 5000 ? 'أسطورة مصر' : this.xp >= 2500 ? 'ملك الطرق السريعة' : this.xp >= 1000 ? 'سائق محترف' : 'سائق جديد',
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

  public dispose() {
    this.coins?.dispose();
    this.clutter?.dispose();
    this.horizon?.dispose();
    this.palms?.dispose();
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.audio.dispose();
    this.skySystem?.dispose();
    this.skyPlane?.dispose();
    this.worldLife?.dispose();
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
    this.traffic.forEach((t) => {
      t.car.dispose();
    });
    this.composer?.dispose();
    this.composer = null;
    this.bloomPass = null;
    this.clarityPass = null;
    this.envTex?.dispose();
    this.envTex = null;
    this.ghostMat?.dispose();
    this.fxSparks.forEach((s) => (s.material as THREE.Material).dispose());
    this.fxSmoke.forEach((s) => (s.material as THREE.Material).dispose());
    this.fxExhaust.forEach((s) => (s.material as THREE.Material).dispose());
    this.fxWake.forEach((s) => (s.material as THREE.Material).dispose());
    this.rainGeo?.dispose();
    this.rainMat?.dispose();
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
    if (this.carAssets) {
      disposeSharedCarAssets(this.carAssets);
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
