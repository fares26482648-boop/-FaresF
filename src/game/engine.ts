import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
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
  createReflectionEnvTexture,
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
import { buildCityWorld, BuildingCollider, CityWorld } from './cityBuilder';
import { buildHeavyTruck, buildMediumCargoTruck } from './truckBuilder';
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
import { mergeCarMeshes } from './optimize';
import { SkidMarkSystem } from './skidMarks';
import { RacingAudioEngine } from './audio';

const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedFactor: { value: 0.0 },
    uNitro: { value: 0.0 },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.7) },
    uSunVisible: { value: 0.0 },
    uAoStrength: { value: 1.0 },
    uImpactFlash: { value: 0.0 },
    uRadarFlash: { value: 0.0 },
    uColorBoost: { value: 1.0 },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uSharpness: { value: 0.46 },
    uGodRays: { value: 0.0 },
    uChromatic: { value: 0.0 },
    uBlurTaps: { value: 6.0 },
    uRain: { value: 0.0 },
    uTime: { value: 0.0 },
    uCockpitView: { value: 0.0 },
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
    uniform float uSpeedFactor;
    uniform float uNitro;
    uniform vec2 uSunScreenPos;
    uniform float uSunVisible;
    uniform float uAoStrength;
    uniform float uImpactFlash;
    uniform float uRadarFlash;
    uniform float uColorBoost;
    uniform vec2 uResolution;
    uniform float uSharpness;
    uniform float uGodRays;
    uniform float uChromatic;
    uniform float uBlurTaps;
    uniform float uRain;
    uniform float uTime;
    uniform float uCockpitView;
    varying vec2 vUv;

    float rainDropHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
      vec2 sampleUv = vUv;
      float rainGlint = 0.0;
      if (uRain > 0.01) {
        vec2 gridScale = mix(vec2(20.0, 10.0), vec2(26.0, 13.0), uCockpitView);
        vec2 rUv = vUv * gridScale;
        rUv.y += uTime * mix(1.4, 2.3, uCockpitView);
        vec2 cell = floor(rUv);
        vec2 f = fract(rUv) - 0.5;
        float rnd = rainDropHash(cell);
        vec2 dropPos = vec2((rnd - 0.5) * 0.45, sin(uTime * 1.8 + rnd * 6.2831) * 0.18);
        vec2 dVec = f - dropPos;
        dVec.y *= 0.62;
        float rMask = smoothstep(0.22, 0.04, length(dVec)) * step(0.62, rnd) * uRain;
        float refractGain = mix(0.004, 0.015, uCockpitView);
        sampleUv = clamp(sampleUv + dVec * (rMask * refractGain), 0.0, 1.0);
        rainGlint = rMask * mix(0.045, 0.12, uCockpitView);
      }

      vec2 dir = sampleUv - 0.5;
      float dist = length(dir);
      float blurAmt = 0.0;
      float caAmt = uChromatic * (uSpeedFactor * 0.0022 + uNitro * 0.0038) * smoothstep(0.28, 0.92, dist);
      vec3 col;
      if (blurAmt < 0.0005) {
        col = texture2D(tDiffuse, sampleUv).rgb;
        if (caAmt > 0.0002) {
          vec2 caVec = dir * caAmt;
          col.r = texture2D(tDiffuse, sampleUv + caVec).r;
          col.b = texture2D(tDiffuse, sampleUv - caVec).b;
        }
        if (uSharpness > 0.01) {
          vec2 px = 1.0 / max(uResolution, vec2(1.0));
          vec3 blurAvg = (
            texture2D(tDiffuse, sampleUv + vec2(px.x, 0.0)).rgb +
            texture2D(tDiffuse, sampleUv - vec2(px.x, 0.0)).rgb +
            texture2D(tDiffuse, sampleUv + vec2(0.0, px.y)).rgb +
            texture2D(tDiffuse, sampleUv - vec2(0.0, px.y)).rgb
          ) * 0.25;
          col = max(col + (col - blurAvg) * uSharpness, vec3(0.0));
        }
      } else {
        col = vec3(0.0);
        float taps = min(6.0, max(4.0, uBlurTaps));
        for (int i = 0; i < 6; i++) {
          if (float(i) >= taps) break;
          float t = float(i) / (taps - 1.0) - 0.5;
          col += texture2D(tDiffuse, sampleUv + dir * (t * blurAmt)).rgb;
        }
        col /= taps;
        if (caAmt > 0.0002) {
          vec2 caVec = dir * caAmt;
          col.r = mix(col.r, texture2D(tDiffuse, sampleUv + caVec).r, 0.55);
          col.b = mix(col.b, texture2D(tDiffuse, sampleUv - caVec).b, 0.55);
        }
      }

      // Crisp filmic photographic color balance, warm-sun/cool-shadow split & highlight-preserving contrast
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float sat = (maxC - minC) / max(maxC, 0.001);
      col = mix(vec3(luma), col, mix(1.06, 1.2 + (1.0 - sat) * 0.14, uColorBoost));
      float contrastSlope = mix(1.09, 1.18, clamp(uColorBoost - 0.85, 0.0, 1.0));
      col = max((col - 0.5) * contrastSlope + 0.5, vec3(0.0));
      // Deeper blacks + crisp warm-highlight / cool-shadow cinema grading
      col += mix(vec3(-0.016, -0.004, 0.026), vec3(0.036, 0.016, -0.018), smoothstep(0.18, 0.82, luma)) * clamp(uColorBoost, 0.35, 1.0);
      // Smooth photographic highlight rolloff to prevent blown-out sun/chrome clipping
      col = col / (1.0 + col * 0.068);

      // Refined optical sun lens glare + subtle volumetric god rays on High/Ultra
      if (uSunVisible > 0.01) {
        vec2 sunDiff = (vUv - uSunScreenPos) * vec2(1.55, 1.0);
        float sunDist = length(sunDiff);
        float sunCore = exp(-sunDist * 5.2) * 0.14 * uSunVisible;
        col += vec3(1.0, 0.87, 0.64) * sunCore;

        if (uGodRays > 0.01) {
          vec2 deltaUv = (vUv - uSunScreenPos) * 0.042;
          vec2 rayUv = vUv;
          float shaft = 0.0;
          float weight = 1.0;
          for (int g = 0; g < 3; g++) {
            rayUv -= deltaUv;
            vec3 sCol = texture2D(tDiffuse, clamp(rayUv, 0.0, 1.0)).rgb;
            float skyLum = smoothstep(0.6, 1.18, dot(sCol, vec3(0.3, 0.59, 0.11)));
            shaft += skyLum * weight;
            weight *= 0.72;
          }
          float falloff = exp(-sunDist * 2.3) * uSunVisible * uGodRays;
          col += vec3(1.0, 0.85, 0.58) * (shaft * 0.028 * falloff);
        }
      }

      if (rainGlint > 0.001) {
        col += vec3(0.75, 0.88, 1.0) * rainGlint;
      }

      // Impact flash, Speed Radar camera flash & subtle corner depth framing
      col = mix(col, col + vec3(0.24, 0.16, 0.08), uImpactFlash * 0.3);
      col = mix(col, vec3(0.95, 0.98, 1.0), clamp(uRadarFlash * 0.65, 0.0, 0.65));
      float vig = 1.0 - smoothstep(0.55, 1.04, dist) * (0.07 + uAoStrength * 0.055);
      gl_FragColor = vec4(max(col * vig, 0.0), 1.0);
    }
  `,
};

const CAMERA_LABELS = ['كاميرا مطاردة', 'كاميرا أمامية', 'كاميرا داخلية', 'كاميرا سينمائية'];

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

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
  lodGroup?: THREE.Group;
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
  private readonly usePostProcessing: boolean = true;
  private composer: EffectComposer | null = null;
  private composerRT: THREE.WebGLRenderTarget | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private motionBlurPass: ShaderPass | null = null;
  private reflectRT: THREE.WebGLRenderTarget | null = null;
  private reflectCam = new THREE.PerspectiveCamera(62, 16 / 9, 0.25, 4500);
  private reflectMatrix = new THREE.Matrix4();
  private reflectBiasMat = new THREE.Matrix4().set(
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.5, 0.0, 0.5,
    0.0, 0.0, 0.5, 0.5,
    0.0, 0.0, 0.0, 1.0
  );
  private reflectPlane = new THREE.Plane();
  private reflectNormal = new THREE.Vector3(0, 1, 0);
  private reflectOrigin = new THREE.Vector3(0, 0.08, 0);
  private reflectClipPlane = new THREE.Vector4();
  private reflectQ = new THREE.Vector4();
  private reflectView = new THREE.Vector3();
  private reflectTarget = new THREE.Vector3();
  private reflectForward = new THREE.Vector3();
  private reflectUp = new THREE.Vector3();
  private reflectRotMat = new THREE.Matrix4();
  private isSoftwareGl: boolean;
  private anisotropy: number;

  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private impactLight: THREE.PointLight;
  private skySystem!: SkyCloudSystem;
  private envDayTex: THREE.Texture | null = null;
  private envGoldenTex: THREE.Texture | null = null;
  private envNightTex: THREE.Texture | null = null;
  private envTex: THREE.Texture | null = null;
  private activeEnvBand: 'day' | 'golden' | 'night' | '' = '';
  private pmrem: THREE.PMREMGenerator;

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
  private roadWetness = 0.88;
  private sandPoints: THREE.Points | null = null;
  private sandGeo: THREE.BufferGeometry | null = null;
  private sandMat: THREE.PointsMaterial | null = null;
  private sandPosAttr: THREE.BufferAttribute | null = null;
  private sandSeeds: Float32Array | null = null;
  private readonly sandCount = 260;
  private sandIntensity = 0;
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
  private traffic: TrafficEntity[] = [];
  private activeTrafficIndices: number[] = [];
  private trafficLodBodyGeo: THREE.BoxGeometry | null = null;
  private trafficLodCabinGeo: THREE.BoxGeometry | null = null;
  private trafficLodGlassMat: THREE.MeshBasicMaterial | null = null;
  private trafficLodTailMat: THREE.MeshBasicMaterial | null = null;
  private trafficLodTailGeo: THREE.BoxGeometry | null = null;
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

  // Live 3D Showroom Camera state (active while Garage is open)
  private showroomMode = false;
  private showroomYaw = 0.72;
  private showroomPitch = 0.24;
  private showroomDist = 6.2;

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
  private _cSandFog = new THREE.Color(0xd2a46a);
  private _cDawnFog = new THREE.Color(0xdeb99a);

  // 3D Glowing Checkpoint Beacon (shared for Races & Missions)
  private beaconGroup: THREE.Group;
  private beaconRing: THREE.Mesh;
  private beaconPillar: THREE.Mesh;
  private beaconMatPillar: THREE.MeshBasicMaterial;
  private beaconMatRing: THREE.MeshBasicMaterial;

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
  private dayPhase = 0.48; // Sunlit bright blue sky with crisp cumulus clouds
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
  private mergedCarGeos: THREE.BufferGeometry[] = [];
  private visualRideY = 0;
  private dunePitch = 0;
  private duneRoll = 0;
  private prevRideBaseY = 0;
  private brakeHeat = 0;
  private suspOffsets = [0, 0, 0, 0];
  private camHeading = 0;
  private rpm = 900;
  private vf = 0;
  private prevAccel = 0;
  private prevGear: string | number = 1;
  private prevGas = false;
  private backfireTimer = 0;
  private shiftKick = 0;
  private impactFlash = 0;
  private angularVel = 0;
  private yawRate = 0;
  private reverseHoldTimer = 0;
  private shake = 0;
  private lastHitTime = -9;
  private lastImpactSoundTime = -9;
  private lastScrapeTime = -9;
  private camMode: CameraMode = 0;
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
  private _sunDir = new THREE.Vector3(240, 240, -210).normalize();
  private _q1 = new THREE.Quaternion();
  private _cDayHemiSky = new THREE.Color(0x9fd0f8);
  private _cDayHemiGnd = new THREE.Color(0x5c584e);
  private _cDaySun = new THREE.Color(0xfff8ec);
  private _cDayRim = new THREE.Color(0xa8d2f8);
  private _cGoldHemiSky = new THREE.Color(0x9bb7dc);
  private _cGoldHemiGnd = new THREE.Color(0x56483b);
  private _cGoldSun = new THREE.Color(0xffdca8);
  private _cGoldRim = new THREE.Color(0x96bde6);
  private _cNightHemiSky = new THREE.Color(0x405a82);
  private _cNightHemiGnd = new THREE.Color(0x141820);
  private _cNightSun = new THREE.Color(0xb8d0ee);
  private _cNightRim = new THREE.Color(0x5288c4);
  private _cRotorCool = new THREE.Color(0xff2a0a);
  private _cRotorHot = new THREE.Color(0xff8e2b);
  private seenBuildings = new Set<object>();
  private safePx = 152;
  private safePz = -880;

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
        this.applyRendererQuality();
        this.setupPostProcessing();
        if (this.skySystem) {
          this.bakeEnvironmentMaps();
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
        antialias: this.settings.quality !== 'low',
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
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyRendererQuality();
    this.renderer.setSize(viewW, viewH);
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);

    this.scene = new THREE.Scene();
    const aspect = viewW / viewH;
    this.cam = new THREE.PerspectiveCamera(62, aspect, 0.25, 9200);
    this.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    // Lighting rig (Sun + Cool Sky Rim Fill for crisp sculpted body highlights)
    this.hemiLight = new THREE.HemisphereLight(0xb9a6d8, 0x6b5a4a, 1.3);
    this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xffc88a, 3.6);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.bias = -0.0002;
    this.sunLight.shadow.normalBias = 0.022;
    this.sunLight.shadow.camera.near = 40;
    this.sunLight.shadow.camera.far = 950;
    this.scene.add(this.sunLight, this.sunLight.target);
    this.applyRendererQuality();

    this.rimLight = new THREE.DirectionalLight(0x8ec8ff, 1.15);
    this.scene.add(this.rimLight, this.rimLight.target);

    this.impactLight = new THREE.PointLight(0xff8c28, 0, 18, 1.8);
    this.impactLight.visible = false; // every extra light is paid for on every pixel
    this.scene.add(this.impactLight);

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
    const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    onProgress?.(10, 'جاري تهيئة السماء التلقائية والسحاب والمؤثرات الجوية...');
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    const maxGpuTex = this.renderer.capabilities.maxTextureSize || 2048;
    setMaxTextureSize(this.isMobileViewport() && this.settings.textureQuality !== 'high' ? Math.min(maxGpuTex, 1024) : Math.min(maxGpuTex, 2048));
    const texScale =
      this.isSoftwareGl || this.settings.textureQuality === 'low'
        ? 0.5
        : this.settings.textureQuality === 'medium'
          ? 0.75
          : 1.0;
    setTextureDetailScale(texScale);

    const softGlow = createSoftGlowTexture();
    const initAniso =
      this.settings.textureQuality === 'low'
        ? Math.min(2, this.anisotropy)
        : this.settings.textureQuality === 'medium'
          ? Math.min(4, this.anisotropy)
          : this.anisotropy;
    this.carAssets = createSharedCarAssets(initAniso);
    this.dashCluster = new DynamicDashboardCluster(initAniso);
    this.scene.background = new THREE.Color(0xdcd0be);
    this.scene.fog = new THREE.Fog(0xdcd0be, 460, 5200);
    this.skySystem = new SkyCloudSystem(this.scene, this.dayPhase);
    this.skySystem.setQuality(
      this.settings.quality === 'ultra' || this.settings.quality === 'extreme',
      this.settings.quality !== 'low' && this.settings.lightingQuality !== 'low'
    );
    this.bakeEnvironmentMaps();
    this.updateDayNightCycle(this.dayPhase, true);

    onProgress?.(32, 'جاري بناء مدن مصر والحارات الشعبية والطرق...');
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    const findCar = (id: string) => CARS_CATALOG.find((c) => c.id === id) || CARS_CATALOG[1];
    this.city = buildCityWorld(
      this.scene,
      softGlow,
      initAniso,
      () =>
        buildDetailedCar(findCar('dodge_hellcat'), this.carAssets, {
          policeLivery: true,
          detailedInterior: false,
          withLights: false,
          lightweightPaint: true,
        }),
      this.isSoftwareGl || this.settings.quality === 'low'
    );
    this.city.setDrawDistance(this.settings.drawDistance);
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    const uniqueColliders = new Set<BuildingCollider>();
    for (const arr of Object.values(this.city.solids)) {
      for (const b of arr) uniqueColliders.add(b);
    }
    this.worldLife = createWorldLifeSystem(this.scene, Array.from(uniqueColliders));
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

    // Shared Ultra-Lightweight Traffic LOD Proxy Assets (2-3 simple meshes vs ~25 per car beyond 105m)
    this.trafficLodBodyGeo = new THREE.BoxGeometry(1.96, 0.68, 4.45);
    this.trafficLodCabinGeo = new THREE.BoxGeometry(1.56, 0.54, 2.05);
    this.trafficLodTailGeo = new THREE.BoxGeometry(1.55, 0.16, 0.1);
    this.trafficLodGlassMat = new THREE.MeshBasicMaterial({ color: 0x101c2c });
    this.trafficLodTailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    this.buildMinimapBase();

    onProgress?.(56, 'جاري تجهيز سيارتك الفائقة والمنافسين...');
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    const foundSpec = CARS_CATALOG.find((c) => c.id === initialCarId) || CARS_CATALOG[0];
    this.playerSpec = foundSpec;
    this.playerEffectiveSpec = applyCarUpgrades(foundSpec, this.playerUpgrades);
    this.playerRearTipDist =
      (Math.max(...foundSpec.bodyProfile.map((pt) => pt[0])) * LONG_STRETCH + 0.04) * CAR_SCALE;
    this.playerColor = initialColor || foundSpec.defaultColor;
    this.playerCar = buildDetailedCar(this.playerSpec, this.carAssets, {
      colorHex: this.playerColor,
      detailedInterior: true,
      withLights: true,
      dashboardCluster: this.dashCluster,
      rimFinish: this.playerRimFinish,
      upgrades: this.playerUpgrades,
    });
    this.playerCar.group.position.set(152, 0, -880);
    this.playerCar.setEnvMap(this.settings.reflections ? this.envTex : null);
    this.updateDayNightCycle(this.dayPhase);
    this.scene.add(this.playerCar.group);
    this.audio.setEngineType(this.playerSpec.engineType);

    const rivalSpecs = [
      findCar('ferrari_sf90'),
      findCar('porsche_gt3rs'),
      findCar('mercedes_amg_gt'),
      findCar('mclaren_765lt'),
    ];
    const rivalRims: ('silver' | 'black' | 'gold')[] = ['gold', 'black', 'silver', 'gold'];
    this.rivals = rivalSpecs.map((spec, idx) => {
      const car = buildDetailedCar(spec, this.carAssets, {
        colorHex: spec.defaultColor,
        detailedInterior: false,
        withLights: false,
        rimFinish: rivalRims[idx],
      });
      car.setEnvMap(this.settings.reflections ? this.envTex : null);
      car.group.visible = false;
      this.scene.add(car.group);
      return {
        spec,
        car,
        x0: [-5.4, -2.6, 2.6, 5.4][idx],
        baseSpeed: [46, 49, 52, 55][idx],
        v: 0,
        vxOff: 0,
        spin: 0,
        heading: 0,
        steer: 0,
        pitch: 0,
        roll: 0,
        wpIndex: 1,
        laneOffset: [-5.4, -2.6, 2.6, 5.4][idx],
        nitroTimer: 0,
        nitroCooldown: 4 + idx * 1.5,
        distAlongTrack: 0,
      };
    });

    // Spawn Realistic Egyptian Vehicles: Heavy Semi-Trucks (تريلا), Medium Cargo Trucks (نقل جامبو),
    // Cairo White/Black Taxis, Bedouin Desert 4x4s (شاص وباترول البدو), Police Interceptors & City Cars
    const trafficSpecs = [
      findCar('bmw_m4'),
      findCar('nissan_gtr'),
      findCar('toyota_supra'),
      findCar('dodge_hellcat'),
      findCar('audi_r8'),
      findCar('mercedes_amg_gt'),
    ];
    const bedouinSpecs = [findCar('bedouin_shas_pickup'), findCar('bedouin_patrol_safari')];
    const bedouinPalette = ['#d4b886', '#f3efe6', '#556146', '#c9a466', '#6e2629'];
    const taxiSpecs = [findCar('bmw_m4'), findCar('mercedes_amg_gt'), findCar('dodge_hellcat')];
    const policeSpecs = [
      findCar('dodge_hellcat'),
      findCar('bmw_m4'),
      findCar('mercedes_amg_gt'),
      findCar('nissan_gtr'),
    ];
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
      '#3f6212',
    ];
    const trafficRims: ('silver' | 'black' | 'gold')[] = ['silver', 'black', 'gold'];

    const totalTraffic = this.isSoftwareGl
      ? 30
      : this.settings.trafficDensity === 'low'
        ? 36
        : this.settings.trafficDensity === 'medium'
          ? 56
          : 80;
    let heavyTruckCount = 0;
    let mediumTruckCount = 0;
    let taxiCount = 0;
    let bedouinCount = 0;
    for (let batchStart = 0; batchStart < totalTraffic; batchStart += 20) {
      onProgress?.(68 + Math.round((batchStart / totalTraffic) * 24), 'جاري تشغيل حركة المرور الكثيفة والشرطة والتاكسي وسيارات البدو...');
      await yieldFrame();
      if (this.destroyed || isAborted?.()) return;

      const batchEnd = Math.min(totalTraffic, batchStart + 20);
      for (let i = batchStart; i < batchEnd; i++) {
        const isPolice = i % 15 === 0; // 12 Police Interceptors
        const isHeavyTruck = !isPolice && i % 9 === 1 && heavyTruckCount < 14; // 14 Heavy 40ft Semi-Trucks
        const isMediumTruck = !isPolice && !isHeavyTruck && i % 7 === 2 && mediumTruckCount < 18; // 18 Medium Cargo Trucks
        const isTaxi = !isPolice && !isHeavyTruck && !isMediumTruck && i % 4 === 3 && taxiCount < 28; // 28 Cairo White/Black Taxis
        const isBedouin =
          !isPolice &&
          !isHeavyTruck &&
          !isMediumTruck &&
          !isTaxi &&
          (i % 5 === 4 || i % 7 === 5) &&
          bedouinCount < 28; // 28 Bedouin Desert 4x4s
        const isTruck = isHeavyTruck || isMediumTruck;

        const tSpec = isPolice
          ? policeSpecs[Math.floor(i / 15) % policeSpecs.length]
          : isTaxi
          ? taxiSpecs[taxiCount % taxiSpecs.length]
          : isBedouin
          ? bedouinSpecs[bedouinCount % bedouinSpecs.length]
          : trafficSpecs[i % trafficSpecs.length];

        if (isTaxi) taxiCount++;
        if (isBedouin) bedouinCount++;

        const car = isHeavyTruck
          ? buildHeavyTruck(this.carAssets, heavyTruckCount++, this.anisotropy)
          : isMediumTruck
          ? buildMediumCargoTruck(this.carAssets, mediumTruckCount++, this.anisotropy)
          : buildDetailedCar(i % 3 === 0 && !isBedouin ? { ...tSpec, modelUrl: findCar('chevrolet_camaro_1le').modelUrl } : tSpec, this.carAssets, {
              colorHex: isPolice
                ? '#f4f7fb'
                : isTaxi
                ? '#f8fafc'
                : isBedouin
                ? bedouinPalette[bedouinCount % bedouinPalette.length]
                : trafficPalette[i % trafficPalette.length],
              detailedInterior: false,
              withLights: false,
              lightweightPaint: true,
              rimFinish: isPolice || isTaxi || isBedouin ? 'black' : trafficRims[i % trafficRims.length],
              policeLivery: isPolice,
              taxiLivery: isTaxi,
            });
        car.setEnvMap(this.settings.reflections ? this.envTex : null);
        mergeCarMeshes(car.group, (g) => this.mergedCarGeos.push(g));
        this.scene.add(car.group);

        // Build ultra-lightweight painted aerodynamic LOD proxy for distant traffic (>105m)
        let lodGroup: THREE.Group | undefined;
        if (
          !isTruck &&
          this.trafficLodBodyGeo &&
          this.trafficLodCabinGeo &&
          this.trafficLodTailGeo &&
          this.trafficLodGlassMat &&
          this.trafficLodTailMat
        ) {
          const lColor = isPolice
            ? '#f4f7fb'
            : isTaxi
            ? '#facc15'
            : isBedouin
            ? bedouinPalette[bedouinCount % bedouinPalette.length]
            : trafficPalette[i % trafficPalette.length];
          const lg = new THREE.Group();
          const lBodyMat = new THREE.MeshBasicMaterial({ color: lColor });
          const lBody = new THREE.Mesh(this.trafficLodBodyGeo, lBodyMat);
          lBody.position.y = 0.66;
          const lCab = new THREE.Mesh(this.trafficLodCabinGeo, this.trafficLodGlassMat);
          lCab.position.set(0, 1.18, 0.12);
          const lTail = new THREE.Mesh(this.trafficLodTailGeo, this.trafficLodTailMat);
          lTail.position.set(0, 0.72, 2.24);
          lg.add(lBody, lCab, lTail);
          lg.visible = false;
          this.scene.add(lg);
          lodGroup = lg;
        }

        const baseSpd = isHeavyTruck
          ? 11 + Math.random() * 5
          : isMediumTruck
          ? 13 + Math.random() * 6
          : isPolice
          ? 12 + Math.random() * 5
          : isTaxi
          ? 14 + Math.random() * 7
          : isBedouin
          ? 15 + Math.random() * 9
          : 16 + Math.random() * 10;

        this.traffic.push({
          spec: tSpec,
          car,
          lodGroup,
          sp: baseSpd,
          curSpeed: baseSpd,
          d: 1,
          roadIdx: 0,
          t: 0.5,
          laneTrack: isTruck ? 1 : ((i % 2) as 0 | 1),
          isPolice,
          isTruck,
          halfW: isHeavyTruck ? 1.27 : isMediumTruck ? 1.09 : undefined,
          halfL: isHeavyTruck ? 7.45 : isMediumTruck ? 3.45 : undefined,
          wheelR: isHeavyTruck ? 0.52 : isMediumTruck ? 0.41 : undefined,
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
    }

    onProgress?.(95, 'جاري تحسين الإضاءة والانطلاق...');
    await yieldFrame();
    if (this.destroyed || isAborted?.()) return;

    this.setupPostProcessing();
    this.cam.position.set(152, 1.56, -875.3);
    this.cam.lookAt(152, 0.88, -886);
    this.skySystem.update(0, this.cam.position);
    this.updateDayNightCycle(this.dayPhase);
    this.sunLight.position.set(152 + this._sunDir.x * 420, Math.max(85, this._sunDir.y * 420), -880 + this._sunDir.z * 420);
    this.sunLight.target.position.set(152, 0, -880);
    if (!this.isSoftwareGl && !this.isMobileViewport()) {
      // Pre-warm hidden shaders on desktop GPUs so zero lazy WebGL shader-compile stutters happen mid-drive.
      // Skipped on mobile/tablet touch devices to avoid massive GPU memory spikes & driver watchdogs.
      const hiddenPoolSamples = [this.fxSparks[0], this.fxSmoke[0], this.fxExhaust[0], this.fxWake[0]].filter(Boolean);
      const restoreVis: { obj: THREE.Object3D; vis: boolean }[] = [];
      const showTemp = (obj: THREE.Object3D | undefined) => {
        if (!obj) return;
        restoreVis.push({ obj, vis: obj.visible });
        obj.visible = true;
      };
      this.rivals.forEach((r) => showTemp(r.car.group));
      this.playerCar.flames.forEach(showTemp);
      this.playerCar.backfireFlashes.forEach(showTemp);
      this.playerCar.headGroundPools.forEach(showTemp);
      if (this.playerCar.tailGroundGlow) showTemp(this.playerCar.tailGroundGlow);
      this.playerCar.wheels.forEach((w) => showTemp(w.blurDisc));
      hiddenPoolSamples.forEach(showTemp);
      this.playerCar.setInteriorView(true);

      try {
        this.renderer.compile(this.scene, this.cam);
      } catch {
        // Non-fatal: shaders will compile lazily on first draw if pre-warm hits driver limits
      }

      this.playerCar.setInteriorView(false);
      for (let i = 0; i < restoreVis.length; i++) {
        restoreVis[i].obj.visible = restoreVis[i].vis;
      }
    }

    onProgress?.(100, 'جاهز للانطلاق!');
    this.lastFrameMs = performance.now();
    this.frameId = requestAnimationFrame(this.tick);
  }

  private buildMinimapBase() {
    const MM = 240;
    const mb = this.minimapBase.getContext('2d')!;
    const worldW = WORLD_MAX_X - WORLD_MIN_X;
    const worldH = WORLD_MAX_Z - WORLD_MIN_Z;
    const mmScaleX = MM / worldW;
    const mmScaleZ = MM / worldH;
    const toMMX = (x: number) => (x - WORLD_MIN_X) * mmScaleX;
    const toMMZ = (z: number) => (z - WORLD_MIN_Z) * mmScaleZ;

    // Paint the physical geography of Egypt
    const stepPx = 2;
    for (let py = 0; py < MM; py += stepPx) {
      const wz = WORLD_MIN_Z + (py + 1) / mmScaleZ;
      for (let px = 0; px < MM; px += stepPx) {
        const wx = WORLD_MIN_X + (px + 1) / mmScaleX;
        if (isWaterAt(wx, wz)) {
          mb.fillStyle = '#0d6e9e';
        } else if (wx > 2050 && wz < -480) {
          mb.fillStyle = '#563925'; // Sinai Mountains
        } else if (
          (wz < -1420 && wx > -960 && wx < 1120) ||
          (wz >= -1420 && wx > -1500 && Math.abs(wx - getNileCenterX(wz)) < 190)
        ) {
          mb.fillStyle = '#1e522e'; // Nile Delta & Valley
        } else if (wx > 960) {
          mb.fillStyle = '#453323'; // Eastern Desert & Red Sea Hills
        } else {
          mb.fillStyle = '#362b1d'; // Sahara Desert
        }
        mb.fillRect(px, py, stepPx, stepPx);
      }
    }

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
    if (tq === 'low') return Math.min(2, this.anisotropy);
    if (tq === 'medium') return Math.min(4, this.anisotropy);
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

  private getEffectiveDrawDistance(): 'short' | 'medium' | 'far' {
    if (this.isSoftwareGl) return 'short';
    if (this.adaptiveLevel === 2) {
      return this.isMobileViewport() ? 'short' : this.settings.drawDistance === 'far' ? 'medium' : 'short';
    }
    if (this.isMobileViewport() && this.adaptiveLevel === 1 && this.settings.drawDistance === 'far') return 'medium';
    return this.settings.drawDistance;
  }

  private applyRuntimeQualityState() {
    const q = this.settings.quality;
    // High-density rendering headroom for capable desktop displays.
    let maxPr = q === 'low' ? 1 : q === 'medium' ? 1.25 : q === 'high' ? 1.5 : q === 'ultra' ? 1.85 : 2;
    const mobileViewport = this.isMobileViewport();
    const viewWidth = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
    const viewHeight = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
    // Preserve mobile/tablet frame pacing and prevent huge Retina tablet FBO allocation
    if (mobileViewport) {
      maxPr = Math.min(maxPr, q === 'low' ? 1.0 : q === 'medium' ? 1.3 : q === 'high' ? 1.6 : 1.85);
    }
    if (this.settings.targetFps === 30) maxPr = Math.min(maxPr, 1.05);
    if (this.adaptiveLevel === 1) maxPr = Math.min(maxPr, 1.35);
    else if (this.adaptiveLevel >= 2) maxPr = Math.min(maxPr, 1.15);

    // Respect the GPU's maximum viewport dimensions before allocating the drawing buffer.
    const gl = this.renderer.getContext();
    const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const hardwarePixelRatioCap = Math.min(
      (maxViewport?.[0] || 2048) / viewWidth,
      (maxViewport?.[1] || 2048) / viewHeight
    );
    maxPr = Math.max(0.5, Math.min(maxPr, hardwarePixelRatioCap));
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, maxPr));

    const effDraw = this.getEffectiveDrawDistance();
    if (this.cam) {
      const targetFar = effDraw === 'short' ? 4000 : effDraw === 'medium' ? 6200 : 8800;
      if (Math.abs(this.cam.far - targetFar) > 10) {
        this.cam.far = targetFar;
        this.cam.updateProjectionMatrix();
      }
    }
    this.city?.setDrawDistance(effDraw);

    if (this.rimLight) {
      this.rimLight.visible = this.settings.lightingQuality !== 'low';
    }
    if (this.bloomPass) {
      const bloomAllowed =
        this.settings.lightingQuality !== 'low' &&
        (q === 'high' || q === 'ultra' || q === 'extreme') &&
        this.adaptiveLevel <= 1;
      this.bloomPass.enabled = bloomAllowed;
      this.bloomPass.strength = 0.25;
    }
    if (this.motionBlurPass) {
      this.motionBlurPass.uniforms.uAoStrength.value =
        this.settings.ambientOcclusion && this.adaptiveLevel < 2 ? 1.0 : 0.0;
      this.motionBlurPass.uniforms.uGodRays.value =
        this.settings.lightingQuality === 'high' &&
        this.adaptiveLevel === 0 &&
        (q === 'ultra' || q === 'extreme')
          ? q === 'extreme'
            ? 0.72
            : 0.48
          : 0.0;
      this.motionBlurPass.uniforms.uBlurTaps.value = this.adaptiveLevel >= 1 ? 4.0 : 6.0;
    }
    if (this.sunLight) {
      const shQ = this.settings.shadowQuality;
      const frustumBase = shQ === 'high' ? 26 : shQ === 'medium' ? 20 : 14;
      const frustum = this.adaptiveLevel >= 2 ? Math.min(frustumBase, 14) : frustumBase;
      if (this.sunLight.shadow.camera.right !== frustum) {
        this.sunLight.shadow.camera.left = -frustum;
        this.sunLight.shadow.camera.right = frustum;
        this.sunLight.shadow.camera.top = frustum;
        this.sunLight.shadow.camera.bottom = -frustum;
        this.sunLight.shadow.camera.updateProjectionMatrix();
      }
      this.sunLight.shadow.radius = this.adaptiveLevel >= 1 ? 1.0 : 1.2;
    }
    if (this.playerCar) {
      const allowSpots = this.settings.lightingQuality !== 'low';
      this.playerCar.headSpots.forEach((s) => {
        s.visible = allowSpots;
      });
    }
  }

  private applyRendererQuality() {
    const shQ = this.settings.shadowQuality;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.settings.shadows && shQ !== 'off';
    if (this.sunLight) {
      const glMaxTex = this.renderer.capabilities.maxTextureSize || 2048;
      const highShadow = glMaxTex >= 2048 ? 2048 : 1024;
      const shadowRes = this.isSoftwareGl
        ? 1024
        : this.isMobileViewport()
          ? 1024
          : shQ === 'high'
            ? highShadow
            : shQ === 'medium'
              ? 1024
              : 512;
      if (this.sunLight.shadow.mapSize.x !== shadowRes) {
        this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
      }
    }
    this.applyRuntimeQualityState();
  }

  private setupPlanarReflectionTarget() {
    this.reflectRT?.dispose();
    this.reflectRT = null;
    if (this.isSoftwareGl || !this.settings.reflections || this.settings.reflectionQuality === 'off') {
      return;
    }
    try {
      const gl = this.renderer.getContext();
      const supportsHalfFloatRT = Boolean(
        gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
      );
      const w = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
      const h = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
      const scale =
        this.isMobileViewport()
          ? 0.38
          : this.settings.reflectionQuality === 'low'
            ? 0.38
            : this.settings.reflectionQuality === 'medium'
              ? 0.48
              : 0.56;
      const rw = Math.max(256, Math.floor(w * scale));
      const rh = Math.max(144, Math.floor(h * scale));
      this.reflectRT = new THREE.WebGLRenderTarget(rw, rh, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        type: supportsHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 0,
      });
    } catch {
      this.reflectRT?.dispose();
      this.reflectRT = null;
    }
  }

  private renderPlanarReflections(planarMix: number) {
    if (
      !this.reflectRT ||
      !this.city ||
      planarMix <= 0.02 ||
      this.camMode === 2 ||
      this.visualRideY >= 1.1 ||
      this.showroomMode
    ) {
      this.city?.setPlanarReflection(null, this.reflectMatrix, 0);
      return;
    }

    const planeY = 0.08;
    this.reflectView.copy(this.cam.position);
    this.reflectCam.position.set(this.reflectView.x, 2 * planeY - this.reflectView.y, this.reflectView.z);

    this.reflectForward.set(0, 0, -1);
    this.reflectRotMat.extractRotation(this.cam.matrixWorld);
    this.reflectForward.applyMatrix4(this.reflectRotMat);
    this.reflectTarget.copy(this.reflectView).add(this.reflectForward);
    this.reflectTarget.y = 2 * planeY - this.reflectTarget.y;

    this.reflectUp.set(0, 1, 0).applyMatrix4(this.reflectRotMat);
    this.reflectUp.reflect(this.reflectNormal);

    this.reflectCam.up.copy(this.reflectUp);
    this.reflectCam.lookAt(this.reflectTarget);
    this.reflectCam.fov = this.cam.fov;
    this.reflectCam.aspect = this.cam.aspect;
    this.reflectCam.near = this.cam.near;
    this.reflectCam.far = Math.min(this.cam.far, 4200);
    this.reflectCam.updateMatrixWorld();
    this.reflectCam.projectionMatrix.copy(this.cam.projectionMatrix);

    // Build projective lookup matrix BEFORE oblique clip modifies projectionMatrix rows
    this.reflectMatrix.copy(this.reflectBiasMat);
    this.reflectMatrix.multiply(this.reflectCam.projectionMatrix);
    this.reflectMatrix.multiply(this.reflectCam.matrixWorldInverse);

    // Oblique near-clip plane in reflection camera space (clips sub-asphalt geometry)
    this.reflectPlane.setFromNormalAndCoplanarPoint(this.reflectNormal, this.reflectOrigin);
    this.reflectPlane.applyMatrix4(this.reflectCam.matrixWorldInverse);
    this.reflectClipPlane.set(
      this.reflectPlane.normal.x,
      this.reflectPlane.normal.y,
      this.reflectPlane.normal.z,
      this.reflectPlane.constant
    );
    const proj = this.reflectCam.projectionMatrix;
    this.reflectQ.x = (Math.sign(this.reflectClipPlane.x) + proj.elements[8]) / proj.elements[0];
    this.reflectQ.y = (Math.sign(this.reflectClipPlane.y) + proj.elements[9]) / proj.elements[5];
    this.reflectQ.z = -1.0;
    this.reflectQ.w = (1.0 + proj.elements[10]) / proj.elements[14];
    const denom = this.reflectClipPlane.dot(this.reflectQ);
    if (Math.abs(denom) > 1e-5) {
      this.reflectClipPlane.multiplyScalar(2.0 / denom);
      proj.elements[2] = this.reflectClipPlane.x;
      proj.elements[6] = this.reflectClipPlane.y;
      proj.elements[10] = this.reflectClipPlane.z + 1.0 - 0.003;
      proj.elements[14] = this.reflectClipPlane.w;
    }

    const prevTarget = this.renderer.getRenderTarget();
    const prevAutoShadow = this.renderer.shadowMap.autoUpdate;
    try {
      this.city.setGroundRoadsVisible(false);
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.setRenderTarget(this.reflectRT);
      this.renderer.clear();
      this.renderer.render(this.scene, this.reflectCam);
      this.city.setPlanarReflection(this.reflectRT.texture, this.reflectMatrix, planarMix);
    } catch {
      this.city.setPlanarReflection(null, this.reflectMatrix, 0);
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      this.renderer.shadowMap.autoUpdate = prevAutoShadow;
      this.city.setGroundRoadsVisible(true);
    }
  }

  private setupPostProcessing() {
    this.composerRT?.dispose();
    this.composer?.dispose();
    this.composerRT = null;
    this.composer = null;
    this.bloomPass = null;
    this.motionBlurPass = null;
    this.setupPlanarReflectionTarget();

    const q = this.settings.quality;
    const mobileViewport = this.isMobileViewport();
    // On phones/tablets, skip heavy offscreen EffectComposer FBOs unless Ultra/Extreme is explicitly requested
    if (!this.usePostProcessing || this.isSoftwareGl || q === 'low' || (mobileViewport && q !== 'ultra' && q !== 'extreme')) {
      return;
    }
    try {
      const gl = this.renderer.getContext();
      const supportsHalfFloatRT = Boolean(
        gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
      );
      const w = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
      const h = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
      const pr = this.renderer.getPixelRatio();
      const rw = Math.max(1, Math.floor(w * pr));
      const rh = Math.max(1, Math.floor(h * pr));
      // Use samples: 0 on HalfFloat render targets to eliminate MSAA resolve stalls on tablets & mobile GPUs
      const rt = new THREE.WebGLRenderTarget(rw, rh, {
        type: supportsHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType,
        samples: 0,
      });
      this.composerRT = rt;

      const composer = new EffectComposer(this.renderer, rt);
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      composer.addPass(new RenderPass(this.scene, this.cam));

      if ((q === 'high' || q === 'ultra' || q === 'extreme') && !mobileViewport) {
        const bw = Math.max(1, Math.floor(w * 0.34));
        const bh = Math.max(1, Math.floor(h * 0.34));
        const bloom = new UnrealBloomPass(
          new THREE.Vector2(bw, bh),
          0.25,
          0.42,
          0.86
        );
        composer.addPass(bloom);
        this.bloomPass = bloom;
      }

      const motionBlur = new ShaderPass(CinematicPostShader);
      motionBlur.enabled = true;
      motionBlur.uniforms.uAoStrength.value = this.settings.ambientOcclusion ? 1.0 : 0.0;
      motionBlur.uniforms.uColorBoost.value = q === 'extreme' ? 1.2 : q === 'ultra' ? 1.12 : q === 'high' ? 1.06 : 1.0;
      motionBlur.uniforms.uResolution.value.set(rw, rh);
      motionBlur.uniforms.uSharpness.value = q === 'extreme' ? 0.28 : q === 'ultra' ? 0.24 : q === 'high' ? 0.2 : 0.12;
      motionBlur.uniforms.uGodRays.value = q === 'extreme' ? 0.9 : q === 'ultra' ? 0.65 : q === 'high' ? 0.4 : 0.0;
      motionBlur.uniforms.uChromatic.value = 0.0;
      motionBlur.uniforms.uBlurTaps.value = 6.0;
      composer.addPass(motionBlur);
      this.motionBlurPass = motionBlur;

      composer.addPass(new OutputPass());
      this.composer = composer;
      this.applyRuntimeQualityState();
    } catch {
      this.composerRT?.dispose();
      this.composer?.dispose();
      this.composerRT = null;
      this.composer = null;
      this.bloomPass = null;
      this.motionBlurPass = null;
    }
  }

  private bakeEnvironmentMaps() {
    this.envDayTex?.dispose();
    this.envGoldenTex?.dispose();
    this.envNightTex?.dispose();
    const reflQ = this.settings.reflectionQuality;
    const compactEnv = this.isSoftwareGl || this.settings.quality === 'low' || reflQ === 'low' || reflQ === 'off';
    const highResEnv =
      !this.isSoftwareGl && reflQ === 'high' && (this.settings.quality === 'ultra' || this.settings.quality === 'extreme');

    for (const tod of ['day', 'golden', 'night'] as const) {
      const refl = createReflectionEnvTexture(tod, this.anisotropy, compactEnv, highResEnv);
      const tex = this.pmrem.fromEquirectangular(refl).texture;
      refl.dispose();
      if (tod === 'day') this.envDayTex = tex;
      else if (tod === 'golden') this.envGoldenTex = tex;
      else this.envNightTex = tex;
    }
    this.activeEnvBand = '';
  }

  private getEnvIntensityForSettings(): number {
    if (!this.settings.reflections || this.settings.reflectionQuality === 'off') return 0.0;
    if (this.settings.reflectionQuality === 'low') return 0.78;
    if (this.settings.reflectionQuality === 'medium') return 1.18;
    return this.settings.quality === 'extreme' ? 1.55 : 1.38;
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
        this.scene.background.lerp(this._cSandFog, this.sandIntensity * 0.72);
      }
      // Subtle dawn mist warmth around 06:00-08:00 (phase ~0.24 - 0.34)
      const dawnMask = Math.max(0, 1 - Math.abs(phase - 0.28) / 0.075);
      if (dawnMask > 0.01) {
        this.scene.background.lerp(this._cDawnFog, dawnMask * 0.32);
      }
    }
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(st.fogColor);
      const dawnMask = Math.max(0, 1 - Math.abs(phase - 0.28) / 0.075);
      if (dawnMask > 0.01) {
        this.scene.fog.color.lerp(this._cDawnFog, dawnMask * 0.36);
      }
      if (this.sandIntensity > 0.01) {
        this.scene.fog.color.lerp(this._cSandFog, this.sandIntensity * 0.78);
      }
      const effDraw = this.getEffectiveDrawDistance();
      const fogScale = effDraw === 'short' ? 0.58 : effDraw === 'medium' ? 0.84 : 1.08;
      this.scene.fog.near =
        (950 * db + 800 * gb + 640 * nb) *
        (effDraw === 'short' ? 0.72 : 1.0) *
        (1 - this.sandIntensity * 0.62 - dawnMask * 0.22);
      this.scene.fog.far =
        (5600 * db + 5000 * gb + 3600 * nb) *
        fogScale *
        (1 - this.rainIntensity * 0.28 - this.sandIntensity * 0.58 - dawnMask * 0.18);
    }

    setMixed(this.hemiLight.color, this._cDayHemiSky, this._cGoldHemiSky, this._cNightHemiSky);
    setMixed(this.hemiLight.groundColor, this._cDayHemiGnd, this._cGoldHemiGnd, this._cNightHemiGnd);
    this.hemiLight.intensity = 1.3 * db + 1.22 * gb + 0.86 * nb;

    setMixed(this.sunLight.color, this._cDaySun, this._cGoldSun, this._cNightSun);
    this.sunLight.intensity = (3.55 * db + 3.45 * gb + 1.5 * nb) * (1 - this.rainIntensity * 0.32);

    setMixed(this.rimLight.color, this._cDayRim, this._cGoldRim, this._cNightRim);
    this.rimLight.intensity = 0.85 * db + 0.92 * gb + 0.7 * nb;

    this.renderer.toneMappingExposure = 1.06 * db + 1.09 * gb + 1.12 * nb;

    const band: 'day' | 'golden' | 'night' = nb > 0.5 ? 'night' : gb > 0.35 ? 'golden' : 'day';
    const reflOn = this.settings.reflections && this.settings.reflectionQuality !== 'off';
    if (band !== this.activeEnvBand) {
      this.activeEnvBand = band;
      this.envTex = band === 'night' ? this.envNightTex : band === 'golden' ? this.envGoldenTex : this.envDayTex;
      // Updating scene.environment swaps IBL smoothly across all cars & roads with ZERO shader recompiles!
      this.scene.environment = reflOn ? this.envTex : null;
      this.scene.environmentIntensity = this.getEnvIntensityForSettings();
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
    const autoSpot = 40 + nb * 420 + gb * 180 + this.rainIntensity * 110;
    const beamFactor =
      this.headlightsOverride === false
        ? 0
        : this.headlightsOverride === true
          ? Math.max(autoBeam, 0.9)
          : autoBeam;
    const spotInt =
      this.headlightsOverride === false
        ? 0
        : this.headlightsOverride === true
          ? Math.max(autoSpot, 380)
          : autoSpot;
    const allowSpots = this.settings.lightingQuality !== 'low';
    this.playerCar?.headSpots.forEach((s) => {
      s.visible = allowSpots && this.headlightsOverride !== false;
      s.intensity = spotInt;
    });
    this.playerCar?.setNightBeamIntensity(beamFactor);
  }

  public updateSettings(next: GraphicsSettings) {
    const reflOnPrev = this.settings.reflections && this.settings.reflectionQuality !== 'off';
    const reflOnNext = next.reflections && next.reflectionQuality !== 'off';
    const reflChanged = reflOnPrev !== reflOnNext || next.reflectionQuality !== this.settings.reflectionQuality;
    const qualityChanged = next.quality !== this.settings.quality;
    const texChanged = next.textureQuality !== this.settings.textureQuality;
    const shadowsChanged = next.shadows !== this.settings.shadows || next.shadowQuality !== this.settings.shadowQuality;

    this.settings = { ...next };
    if (!next.adaptiveQuality) {
      this.adaptiveLevel = 0;
    }
    this.applyRendererQuality();
    if (qualityChanged || shadowsChanged) {
      this.skySystem?.setQuality(
        next.quality === 'ultra' || next.quality === 'extreme',
        next.quality !== 'low' && next.lightingQuality !== 'low'
      );
      this.setupPostProcessing();
      if (qualityChanged || reflChanged) {
        this.bakeEnvironmentMaps();
      }
      this.updateDayNightCycle(this.dayPhase, true);
    } else if (next.lightingQuality) {
      this.skySystem?.setQuality(
        next.quality === 'ultra' || next.quality === 'extreme',
        next.quality !== 'low' && next.lightingQuality !== 'low'
      );
    }

    if (texChanged) {
      const aniso = this.getEffectiveAnisotropy();
      this.city?.setTextureAnisotropy(aniso);
      if (this.carAssets) {
        setSharedCarTextureAnisotropy(this.carAssets, aniso);
      }
    }

    if (reflChanged || qualityChanged) {
      const targetEnv = reflOnNext ? this.envTex : null;
      this.scene.environment = targetEnv;
      this.scene.environmentIntensity = this.getEnvIntensityForSettings();
      setSharedCarEnvMap(this.carAssets, targetEnv);
      this.playerCar?.setEnvMap(targetEnv);
      this.rivals.forEach((r) => r.car.setEnvMap(targetEnv));
      this.traffic.forEach((t) => t.car.setEnvMap(targetEnv));
      this.setupPlanarReflectionTarget();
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
    const pos = this.playerCar.group.position.clone();
    const rotY = this.heading;

    this.scene.remove(this.playerCar.group);
    this.playerCar.dispose();

    this.playerSpec = spec;
    this.playerUpgrades = { ...upgrades };
    this.playerEffectiveSpec = applyCarUpgrades(spec, this.playerUpgrades);
    this.playerRearTipDist =
      (Math.max(...spec.bodyProfile.map((pt) => pt[0])) * LONG_STRETCH + 0.04) * CAR_SCALE;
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
    this.backfireTimer = 0;

    this.playerCar = buildDetailedCar(spec, this.carAssets, {
      colorHex: this.playerColor,
      detailedInterior: true,
      withLights: true,
      dashboardCluster: this.dashCluster,
      rimFinish,
      upgrades: this.playerUpgrades,
    });
    this.playerCar.group.position.copy(pos);
    this.dunePitch = 0;
    this.duneRoll = 0;
    this.playerCar.group.rotation.set(0, rotY, 0);
    this.playerCar.setEnvMap(this.settings.reflections ? this.envTex : null);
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
    const allowSpots = this.settings.lightingQuality !== 'low';
    const nb = this.dayCycleNightBlend;
    const gb = this.dayCycleGoldenBlend * (1 - nb);
    const autoBeam = THREE.MathUtils.clamp(nb * 1.0 + this.dayCycleGoldenBlend * 0.42 + this.rainIntensity * 0.45, 0, 1);
    const autoSpot = 40 + nb * 420 + gb * 180 + this.rainIntensity * 110;
    const beamFactor = next ? Math.max(autoBeam, 0.9) : 0;
    const spotInt = next ? Math.max(autoSpot, 380) : 0;
    this.playerCar?.headSpots.forEach((s) => {
      s.visible = allowSpots && next;
      s.intensity = spotInt;
    });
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

  public setRadioStation(station: 0 | 1 | 2 | 3) {
    this.audio.init();
    this.audio.setRadioStation(station);
    const names = ['إيقاف الراديو', '🎵 راديو شرقي · إيقاع حجاز', '🏜️ راديو الصحراء', '⚡ راديو الليل سينث'];
    this.say(names[station], 1600);
  }

  public honkHorn() {
    this.audio.init();
    this.audio.playHorn(true);
  }

  public setShowroomMode(active: boolean) {
    this.showroomMode = active;
    if (active) {
      this.showroomYaw = this.heading + 0.65;
      this.showroomPitch = 0.16;
      this.showroomDist = 4.6;
    } else {
      this.cam.clearViewOffset();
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
      if (!this.isSoftwareGl && this.settings.quality !== 'low' && this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.cam);
      }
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
    const track = RACE_TRACKS.find((t) => t.id === trackId) || RACE_TRACKS[0];
    const diffCfg = DIFFICULTY_CONFIGS[difficulty];
    this.audio.init();
    this.activeTrack = track;
    this.raceDifficulty = difficulty;
    this.activeMission = null;
    this.raceStatus = 'cd';
    this.lastCountdownInt = 4;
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
        sm.position.set(x + (Math.random() - 0.5) * 0.24, y + 0.16, z + (Math.random() - 0.5) * 0.24);
        sm.userData.baseScale = (onDirt ? 1.05 : 0.78) + intensity * 0.58 + Math.random() * 0.44;
        sm.userData.rotSpeed = (Math.random() - 0.5) * 2.2;
        sm.userData.maxOpacity = (onDirt ? 0.34 : 0.26) + intensity * 0.24;
        const smMat = sm.material as THREE.SpriteMaterial;
        smMat.rotation = Math.random() * Math.PI * 2;
        if (onDirt) {
          smMat.color.setHex(intensity > 0.65 ? 0xd4bc94 : 0xb89d74);
        } else {
          smMat.color.setHex(intensity > 0.72 ? 0xe4e9f0 : 0xc8d0da);
        }
        sm.scale.setScalar(sm.userData.baseScale);
        sm.userData.life = 0.84 + Math.random() * 0.46;
        const outPush = 1.1 + intensity * 1.45;
        sm.userData.vel.set(
          wakeVx * 0.24 + latDirX * outPush + (Math.random() - 0.5) * 1.9,
          1.35 + intensity * 1.25 + Math.random() * 0.9,
          wakeVz * 0.24 + latDirZ * outPush + (Math.random() - 0.5) * 1.9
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
        wk.position.set(x + (Math.random() - 0.5) * 0.2, y + 0.11, z + (Math.random() - 0.5) * 0.2);
        wk.userData.baseScale = onDirt ? 0.72 : wetSpray ? 0.62 : 0.48;
        wk.scale.setScalar(wk.userData.baseScale);
        wk.userData.life = wetSpray ? 0.42 + Math.random() * 0.18 : 0.34 + Math.random() * 0.16;
        wk.userData.vel.set(
          (Math.random() - 0.5) * 1.5,
          (wetSpray ? 1.25 : 0.8) + Math.random() * 0.9,
          (Math.random() - 0.5) * 1.5
        );
        (wk.material as THREE.SpriteMaterial).color.setHex(
          onDirt ? 0x9b8c74 : wetSpray ? 0xd9ecff : 0xaebbc9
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
    this.shake = Math.max(this.shake, Math.min(1.8, strength));
    this.impactFlash = Math.max(this.impactFlash, Math.min(1.0, strength * 0.85));
    const p = this.playerCar.group.position;
    this.impactLight.position.set(hitX ?? p.x, 1.2, hitZ ?? p.z);
    this.impactLight.intensity = Math.min(28, 10 + strength * 16);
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
    for (let attempt = 0; attempt < 8; attempt++) {
      const useDesertPool = Boolean(t.spec.isBedouin4x4) && desertRoadCandidates.length > 0 && Math.random() < 0.72;
      const useCongestionPool = !useDesertPool && !t.isTruck && congestionCandidates.length > 0 && Math.random() < 0.44;
      const useRingPool = !useDesertPool && !useCongestionPool && ringCandidates.length > 0 && Math.random() < 0.55;
      const pool = useDesertPool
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
      const along = (Math.random() < 0.5 ? -1 : 1) * (65 + Math.random() * 380);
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
      if (distP > 60 && distP < 1100) break;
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
      this.bloomPass?.setSize(Math.max(1, Math.floor(w * 0.34)), Math.max(1, Math.floor(h * 0.34)));
      if (this.motionBlurPass?.uniforms.uResolution) {
        this.motionBlurPass.uniforms.uResolution.value.set(Math.max(1, w * pr), Math.max(1, h * pr));
      }
    }
    this.setupPlanarReflectionTarget();
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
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
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.destroyed || this.contextLost) return;
    const nowMs = performance.now();
    // Clean frame pacing tolerance so 60Hz displays never skip into 30Hz judder
    const minFrameMs = this.settings.targetFps === 30 ? 31.0 : this.settings.targetFps === 60 ? 10.5 : 0;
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

    // Adaptive Graphics Monitor (keeps Android / lower-spec GPUs silky smooth)
    const instFps = Math.min(120, 1 / Math.max(0.008, rawDt));
    this.fpsEma += (instFps - this.fpsEma) * 0.08;
    if (this.settings.adaptiveQuality && !this.isSoftwareGl) {
      this.adaptiveCheckTimer += dt;
      // Only lower quality to protect a smooth 60; never just to chase 120
      const targetFps = Math.min(this.settings.targetFps, 60);
      if (this.fpsEma > targetFps * 0.93) {
        this.adaptiveGoodTimer += dt;
      } else {
        this.adaptiveGoodTimer = 0;
      }
      if (this.adaptiveCheckTimer >= 1.6) {
        this.adaptiveCheckTimer = 0;
        const dropThreshold = this.isMobileViewport() ? 0.86 : 0.78;
        if (this.fpsEma < targetFps * dropThreshold && this.adaptiveLevel < 2) {
          this.adaptiveLevel = (this.adaptiveLevel + 1) as 0 | 1 | 2;
          this.qualityDrops++;
          this.applyRuntimeQualityState();
          this.adaptiveGoodTimer = 0;
        } else if (this.adaptiveGoodTimer >= (this.isMobileViewport() ? 10 : 8) && this.adaptiveLevel > 0 && this.qualityDrops < 3) {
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
      // The garage panel covers the left of the screen: centre the car in the free space beside it,
      // and stand only as far back as needed for the whole car to fit there.
      const viewW = Math.max(1, this.container.clientWidth || window.innerWidth);
      const viewH = Math.max(1, this.container.clientHeight || window.innerHeight);
      const panelW = Math.min(viewW, window.innerWidth >= 1024 ? window.innerWidth * 0.54 : 672) + 16;
      const freeW = viewW - panelW;
      const beside = freeW > 200;
      this.cam.fov = 42;
      if (beside) this.cam.setViewOffset(viewW, viewH, -panelW / 2, 0, viewW, viewH);
      else this.cam.clearViewOffset();
      this.cam.updateProjectionMatrix();
      const fitW = beside ? freeW : viewW;
      const fitDist = THREE.MathUtils.clamp((5.0 * viewH) / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * fitW), 4.4, 8);
      const dist = fitDist * (this.showroomDist / 4.6);
      const cx = target.x + Math.sin(this.showroomYaw) * Math.cos(this.showroomPitch) * dist;
      const cy = target.y + 0.6 + Math.sin(this.showroomPitch) * dist;
      const cz = target.z + Math.cos(this.showroomYaw) * Math.cos(this.showroomPitch) * dist;
      this.cam.position.set(cx, cy, cz);
      this.cam.lookAt(target.x, target.y + 0.6, target.z);
      this.skySystem.update(now, this.cam.position);
      const usePostShow = !this.isSoftwareGl && this.settings.quality !== 'low' && Boolean(this.composer);
      if (usePostShow) {
        try {
          this.composer!.render();
        } catch {
          this.composer?.dispose();
          this.composerRT?.dispose();
          this.composer = null;
          this.composerRT = null;
          this.bloomPass = null;
          this.motionBlurPass = null;
          this.renderer.render(this.scene, this.cam);
        }
      } else {
        this.renderer.render(this.scene, this.cam);
      }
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
      const usePostPhoto = !this.isSoftwareGl && this.settings.quality !== 'low' && Boolean(this.composer);
      if (usePostPhoto) {
        try {
          this.composer!.render();
        } catch {
          this.composer?.dispose();
          this.composerRT?.dispose();
          this.composer = null;
          this.composerRT = null;
          this.bloomPass = null;
          this.motionBlurPass = null;
          this.renderer.render(this.scene, this.cam);
        }
      } else {
        this.renderer.render(this.scene, this.cam);
      }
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
      const wetFloor =
        this.settings.reflections &&
        this.settings.reflectionQuality !== 'off' &&
        this.settings.weatherMode !== 'sandstorm'
          ? this.settings.weatherMode === 'clear'
            ? 0.56
            : 0.78
          : 0.0;
      this.roadWetness = Math.max(wetFloor, this.roadWetness - dt * 0.018);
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

    this.dayPhase = (this.dayPhase + dt / 220) % 1;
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
    const offRoad = initRoadDist > 1.8;

    const effSpec = this.playerEffectiveSpec;
    const nitroStage = this.playerUpgrades.nitroStage ?? 0;
    const maxMs = effSpec.maxSpeedKmh / 3.6;
    const vm = nt ? maxMs * (1.12 + nitroStage * 0.03) : maxMs;
    const sv = Math.abs(this.vf);
    // Speed-proportional aerodynamic downforce + gravitational road load pressing tires into street asphalt
    const downforce = 1.0 + Math.min(0.75, (sv * sv) / 5200);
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

    // Longitudinal acceleration, Cruise Control speed lock & progressive ABS braking
    if (gas) {
      this.reverseHoldTimer = 0;
      if (this.vf < -0.5) {
        a = effSpec.braking * 0.96;
      } else {
        const launchBoost = 1 + 0.14 * Math.exp(-sv / 18);
        const nitroBoost = 1.38 + nitroStage * 0.08;
        const accelBase = nt ? effSpec.accelRate * nitroBoost : effSpec.accelRate * launchBoost;
        a = accelBase * Math.max(0, 1 - Math.pow(Math.max(this.vf, 0) / vm, 2.25));
      }
    } else if (cruiseEngaged) {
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
        // Progressive ABS threshold braking aided by aerodynamic downforce
        const absMod = 1 - Math.abs(this.steer) * 0.12;
        a =
          -effSpec.braking *
          (0.9 + 0.18 * Math.min(1, sv / 22)) *
          (1 + (downforce - 1) * 0.42) *
          absMod;
      } else if (this.vf > -0.25 && !gas) {
        // Hold smoothly at 0 for a brief moment before engaging Reverse gear
        this.vf = 0;
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer >= 0.2) {
          a = -8.5;
        }
      } else {
        a = -8.5;
      }
    } else if (!driveThrottle) {
      this.reverseHoldTimer = 0;
    }

    // Dynamic front/rear weight transfer (trail braking increases front bite, throttle squats rear)
    const frontLoad = THREE.MathUtils.clamp(0.5 - this.prevAccel * 0.012, 0.26, 0.76);
    const rearLoad = 1.0 - frontLoad;

    if (!this.inputs.wheelDragging) {
      this.inputs.wheelAngle *= Math.exp(-dt * 11.5);
    }
    const targetSteer = THREE.MathUtils.clamp(
      (rg ? 1 : 0) - (lf ? 1 : 0) + (this.inputs.wheelAngle * this.wheelSensitivity) / 80,
      -1,
      1
    );
    const steerSpeed = hb ? 13.0 : 9.8;
    this.steer += (targetSteer - this.steer) * (1 - Math.exp(-dt * steerSpeed));

    const offRoadMult = offRoad ? (effSpec.desertGripBonus ?? 0.85) : 1.0;
    const gripFactor = effSpec.handling * offRoadMult;
    const driftFactor = effSpec.driftBias;

    // Speed-dependent Ackerman turn authority + aerodynamic downforce bite on street corners
    const speedSteerAuthority = 1 / (1 + Math.pow(sv / 46, 1.24));
    const counterSteerBonus =
      this.steer * vl < -0.5 ? 1 + Math.min(0.48, Math.abs(vl) * 0.036) : 1.0;

    // Throttle-on oversteer kick at mid speeds + front-axle load responsiveness
    const powerOversteer =
      gas && sv > 8 && sv < 40 && Math.abs(this.steer) > 0.45
        ? 1 + 0.11 * (driftFactor - 0.9)
        : 1.0;

    const targetYawRate =
      this.steer *
      2.42 *
      gripFactor *
      (0.84 + frontLoad * 0.34) *
      speedSteerAuthority *
      counterSteerBonus *
      powerOversteer *
      Math.min(1, sv / 3.4) *
      (hb ? 1.54 * driftFactor : 1) *
      (this.vf < -0.2 ? -1 : 1);

    // Crisp yaw damping plants street turns quickly while keeping physical chassis weight
    this.yawRate = THREE.MathUtils.damp(this.yawRate, targetYawRate, 19.5, dt);

    // Gravity + downforce planted lateral tire grip curve (carves street corners cleanly without floating)
    const corneringLoad = Math.abs(this.steer) * sv * 0.042;
    const throttleSlip = gas && sv < 28 && Math.abs(this.steer) > 0.55 && !hb ? 0.94 : 1.0;
    const baseGrip = hb
      ? 1.75 / driftFactor
      : Math.max(
          4.8,
          12.8 * gripFactor * downforce * throttleSlip * (0.85 + rearLoad * 0.26) -
            Math.min(3.4, corneringLoad)
        );
    const recoveryBoost = Math.abs(this.steer) < 0.18 || this.steer * vl < 0 ? 1.48 : 1.0;
    vl *= Math.exp(-baseGrip * recoveryBoost * dt);

    // Aerodynamic drag + rolling resistance + cornering scrub + handbrake rear lock drag
    const cornerScrub = Math.abs(vl) * 0.36 + Math.abs(this.yawRate) * sv * 0.036;
    const rollDrag = offRoad && !effSpec.isBedouin4x4 ? 1.65 : 0.95;
    a -= Math.sign(this.vf) * (rollDrag + 0.0011 * this.vf * this.vf + cornerScrub + (hb ? 5.8 : 0));

    // الجاذبية على منحدرات الكثبان: أبطأ في الطلوع وأسرع في النزول
    a -= 5.2 * Math.sin(this.dunePitch);
    this.prevAccel = THREE.MathUtils.damp(this.prevAccel, a, 12, dt);
    this.vf += a * dt;
    if (this.vf < -12.5) this.vf = -12.5;
    if (!driveThrottle && !brk) {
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
    const carHalfLen = 2.35 * LONG_STRETCH * CAR_SCALE;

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

          const hit = this.resolveOBB(px, pz, carHalfW, carHalfLen, this.heading, b.x, b.z, b.hw, b.hd, 0);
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
              this.angularVel -= THREE.MathUtils.clamp(torqueArm * impactMag * 0.09, -2.4, 2.4);

              const contactX = px - hit.nx * (carHalfW * 0.8);
              const contactZ = pz - hit.nz * (carHalfW * 0.8);
              if (impactMag > 4.2) {
                this.heaveVel -= Math.min(1.6, impactMag * 0.06);
                this.crash(Math.min(1.5, impactMag / 34 + 0.28), contactX, contactZ);
              } else if (Math.abs(vt) > 7 && now - this.lastScrapeTime > 0.09) {
                this.lastScrapeTime = now;
                this.emitImpactSparks(contactX, 0.75, contactZ, 4);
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
              if (Math.abs(this.vz) > 5) this.emitImpactSparks(px, this.visualRideY + 0.7, pz + sign * carHalfW, 5);
              this.vz *= -0.28;
            }
          } else {
            px = clamped;
            if (sign * this.vx > 0) {
              if (Math.abs(this.vx) > 5) this.emitImpactSparks(px + sign * carHalfW, this.visualRideY + 0.7, pz, 5);
              this.vx *= -0.28;
            }
          }
        }
      }
    }

    // Map perimeter
    if (px < PLAY_MIN_X) {
      px = PLAY_MIN_X;
      if (this.vx < 0) this.vx *= -0.25;
      this.say('حدود خريطة مصر', 900);
    } else if (px > PLAY_MAX_X) {
      px = PLAY_MAX_X;
      if (this.vx > 0) this.vx *= -0.25;
      this.say('حدود خريطة مصر', 900);
    }
    if (pz < PLAY_MIN_Z) {
      pz = PLAY_MIN_Z;
      if (this.vz < 0) this.vz *= -0.25;
      this.say('حدود خريطة مصر', 900);
    } else if (pz > PLAY_MAX_Z) {
      pz = PLAY_MAX_Z;
      if (this.vz > 0) this.vz *= -0.25;
      this.say('حدود خريطة مصر', 900);
    }
    // Coastal Sea & Nile River Water Guard (bridges over highways stay seamlessly drivable!)
    const { dist: currRoadDist } = getMinRoadDistance(px, pz);
    const onPavedRoad = currRoadDist < 2.5;
    if (!onPavedRoad && isWaterAt(px, pz)) {
      px = this.safePx;
      pz = this.safePz;
      this.vx *= -0.3;
      this.vz *= -0.3;
      this.say('🌊 منطقة مياه — اعبر من الكوبري أو الطريق الساحلي!', 1400);
    } else if (!isWaterAt(px, pz) || onPavedRoad) {
      this.safePx = px;
      this.safePz = pz;
    }

    // Smooth Egypt Terrain + Elevated Ring Road Flyover Height & Second-Order Spring-Damper Suspension
    const flyoverY = getRoadElevationAt(px, pz, this.visualRideY);
    const rideBaseY = flyoverY > 0.05 ? flyoverY : onPavedRoad ? 0.0 : Math.max(0, getEgyptTerrainHeight(px, pz));
    const inDunes = !onPavedRoad && flyoverY <= 0.05 && getDuneFieldAt(px, pz) !== null;
    if (!inDunes && Math.abs(rideBaseY - this.prevRideBaseY) > 0.25 && flyoverY <= 0.05) {
      const stepDelta = rideBaseY - this.prevRideBaseY;
      this.heaveVel += THREE.MathUtils.clamp(stepDelta > 0 ? -1.1 : 0.9, -1.6, 1.6);
    }
    this.prevRideBaseY = rideBaseY;
    this.visualRideY = THREE.MathUtils.damp(this.visualRideY, rideBaseY, flyoverY > 0.05 ? 28 : inDunes ? 60 : 18, dt);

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
    this.dunePitch = THREE.MathUtils.damp(this.dunePitch, targetDunePitch, 12, dt);
    this.duneRoll = THREE.MathUtils.damp(this.duneRoll, targetDuneRoll, 12, dt);

    const roadTexture =
      sv > 4
        ? (Math.sin(now * 26 + px * 0.55 + pz * 0.55) * 0.65 + Math.sin(now * 43 + pz * 0.8) * 0.35) *
          Math.min(1, sv / 25) *
          (!onPavedRoad ? 0.022 : 0.0065)
        : 0;

    // 2nd-order damped harmonic springs for realistic body squat, brake dive, corner roll & curb bounce
    const targetPitch = THREE.MathUtils.clamp(a * 0.0028 + this.shiftKick * 0.025, -0.068, 0.068);
    const latForce = this.steer * Math.min(1, sv / 22) * 0.056 + vl * 0.0036;
    const targetRoll = THREE.MathUtils.clamp(-latForce, -0.075, 0.075);

    this.pitchVel += ((targetPitch - this.pitch) * 68 - this.pitchVel * 11.5) * dt;
    this.pitch += this.pitchVel * dt;

    this.rollVel += ((targetRoll - this.roll) * 74 - this.rollVel * 12.0) * dt;
    this.roll += this.rollVel * dt;

    this.heaveVel += (-this.heave * 115 - this.heaveVel * 13.5) * dt;
    this.heave = THREE.MathUtils.clamp(this.heave + this.heaveVel * dt, -0.14, 0.14);

    this.playerCar.group.position.set(px, this.visualRideY, pz);
    this.playerCar.group.rotation.order = 'YXZ';
    this.playerCar.group.rotation.set(this.dunePitch, this.heading, this.duneRoll);

    this.playerCar.bodyTiltGroup.rotation.x = this.pitch;
    this.playerCar.bodyTiltGroup.rotation.z = this.roll;
    this.playerCar.bodyTiltGroup.position.y = this.heave + roadTexture;

    // Lifelike 4-wheel kinematics: Ackermann steering, caster/camber lean, handbrake rear lockup,
    // ABS braking cadence, independent 4-corner curb compliance & high-speed radial spoke blur
    const wr = this.playerSpec.wheelRadius * CAR_SCALE;
    const isLaunchBurnout = gas && !locked && sv < 16 && this.vf >= -0.2;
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

      w.spinGroup.rotation.x -= (wheelSpeed * dt) / wr;

      // Speed-based radial motion blur disc (eliminates spoke strobe above ~48 km/h)
      const absWheelSpd = Math.abs(wheelSpeed);
      w.blurDisc.visible = absWheelSpd > 13.5;
      w.blurMat.opacity = THREE.MathUtils.clamp((absWheelSpd - 13.5) / 28, 0, 0.72);

      // Ackermann front wheel steering (inner wheel cuts sharper than outer wheel) + caster/camber lean
      if (w.isFront) {
        const isInner = w.side * this.steer > 0;
        const ackermann = Math.abs(this.steer) > 0.02 ? (isInner ? 1.13 : 0.87) : 1.0;
        const steerAng = -this.steer * 0.48 * ackermann;
        w.steerPivot.rotation.y = steerAng;
        w.suspPivot.rotation.z = w.side * 0.014 + steerAng * 0.14;
      } else {
        w.suspPivot.rotation.z = w.side * 0.018;
      }

      // Independent 4-corner terrain & micro-bump compliance (fast path skips 4 spatial queries when centered on paved road)
      const wx = px + (w.xLocal * cosH + w.zLocal * sinH) * CAR_SCALE;
      const wz = pz + (-w.xLocal * sinH + w.zLocal * cosH) * CAR_SCALE;
      let wheelGroundY = 0;
      if (this.visualRideY > 0.05 || currRoadDist > -1.8) {
        const wOnRoad = currRoadDist < -1.8 ? true : getMinRoadDistance(wx, wz).dist < 2.5;
        const wFlyY = this.visualRideY > 0.25 ? getRoadElevationAt(wx, wz, this.visualRideY) : 0;
        wheelGroundY = wFlyY > 0.05 ? wFlyY : wOnRoad ? 0.0 : Math.max(0, getEgyptTerrainHeight(wx, wz));
      }
      const slopeY =
        this.visualRideY +
        (-w.zLocal * Math.tan(this.dunePitch) + w.xLocal * Math.tan(this.duneRoll)) * CAR_SCALE;
      const curbDelta = THREE.MathUtils.clamp((wheelGroundY - slopeY) / CAR_SCALE, -0.35, 0.35);
      const cornerBump =
        sv > 4
          ? Math.sin(now * 31 + wx * 0.7 + wz * 0.65) * 0.0065 * Math.min(1, sv / 24)
          : 0;
      const cornerComp = -w.side * this.steer * Math.min(1, sv / 24) * 0.018;
      const downforceSquat = -Math.min(0.014, (sv * sv) / 280000);
      this.suspOffsets[idx] = THREE.MathUtils.damp(
        this.suspOffsets[idx],
        curbDelta + cornerBump + cornerComp + downforceSquat,
        22,
        dt
      );
      w.suspPivot.position.y = this.suspOffsets[idx];
    }

    // Animated cockpit steering wheel
    this.playerCar.steeringWheel.rotation.z = -this.steer * 1.15;

    // Taillights, Dynamic Red Ground Spill, Glowing Brake Rotors, Active Wing, Nitro & Exhaust Backfire
    const brakingNow = brk || hb;
    this.playerCar.tailMaterial.emissiveIntensity = brakingNow ? 6.8 : 2.2;
    this.playerCar.setTailGlow?.(brakingNow ? 5.8 : 2.3);
    if (this.playerCar.tailPointLight) {
      const targetTailLight = brakingNow ? 11.0 : 1.35 + this.dayCycleNightBlend * 2.5;
      this.playerCar.tailPointLight.intensity = THREE.MathUtils.damp(
        this.playerCar.tailPointLight.intensity,
        targetTailLight,
        14,
        dt
      );
    }
    if (this.playerCar.tailGroundGlow) {
      const tggMat = this.playerCar.tailGroundGlow.material as THREE.MeshBasicMaterial;
      const targetTailGround = brakingNow
        ? 0.42 + this.roadWetness * 0.16 + this.dayCycleNightBlend * 0.18
        : 0.16 + this.roadWetness * 0.15 + this.dayCycleNightBlend * 0.12 + this.dayCycleGoldenBlend * 0.04;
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

    // Drift / Burnout / ABS Lockup / Offroad Desert Dust, Skid Marks & Billowing Tire Plumes
    const slipSpeed = Math.abs(vl);
    const isFrontLockup = brk && sv > 26 && Math.abs(this.steer) > 0.28;
    const isDrifting = (slipSpeed > 2.6 && sv > 7) || (hb && sv > 8) || (isLaunchBurnout && sv > 1.2);
    const isOffroadDust = !onPavedRoad && sv > 9 && (slipSpeed > 1.2 || sv > 18);

    // Accumulate desert dust when driving off-road or in a sandstorm
    if (!onPavedRoad && sv > 6) {
      this.carDust = Math.min(100, this.carDust + dt * (2.6 + sv * 0.09));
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

    if (isDrifting || isFrontLockup || isOffroadDust) {
      const inten = Math.min(
        1,
        (slipSpeed + (hb ? 6.5 : 0) + (isLaunchBurnout ? 5.5 : 0) + (isFrontLockup ? 4 : 0) + (isOffroadDust ? 3.5 : 0)) /
          16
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
        this.smokeTimer = isOffroadDust ? 0.032 : 0.026;
        if (isDrifting || isOffroadDust) {
          this.emitTireSmoke(lx, this.visualRideY, lz, this.vx, this.vz, -rx, -rz, inten, !onPavedRoad);
          this.emitTireSmoke(rxp, this.visualRideY, rzp, this.vx, this.vz, rx, rz, inten, !onPavedRoad);
        }
        if (isFrontLockup) {
          const flx = px - rx * hwRear - fx * frontDist;
          const flz = pz - rz * hwRear - fz * frontDist;
          const frx = px + rx * hwRear - fx * frontDist;
          const frz = pz + rz * hwRear - fz * frontDist;
          this.emitTireSmoke(flx, this.visualRideY, flz, this.vx, this.vz, -rx, -rz, 0.38, !onPavedRoad);
          this.emitTireSmoke(frx, this.visualRideY, frz, this.vx, this.vz, rx, rz, 0.38, !onPavedRoad);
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

    if (sv > 20 || (!onPavedRoad && sv > 8) || (this.roadWetness > 0.25 && sv > 14)) {
      this.wakeTimer -= dt;
      if (this.wakeTimer <= 0) {
        const wetSpray = onPavedRoad && this.roadWetness > 0.25;
        this.wakeTimer = !onPavedRoad ? 0.045 : wetSpray ? 0.038 : 0.065;
        this.emitWheelWake(lx, this.visualRideY, lz, !onPavedRoad, wetSpray);
        this.emitWheelWake(rxp, this.visualRideY, rzp, !onPavedRoad, wetSpray);
      }
    }

    // Update 3D Sparks, Turbulent Tire Smoke, Exhaust Vapor, Wheel Wake & Impact Flash Light
    this.impactLight.intensity = THREE.MathUtils.damp(this.impactLight.intensity, 0, 12, dt);
    this.impactLight.visible = this.impactLight.intensity > 0.15;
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
      placeText = '5 / 5';
      if (this.cd <= 0) {
        this.raceStatus = 'go';
        this.audio.playCountdownBeep(true);
        this.say('🏁 انطلق!', 1100);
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

      // Advance player waypoint
      const pTargetWp = waypoints[Math.min(totalWps - 1, this.playerWpIndex)];
      const pDistToWp = Math.hypot(pTargetWp.x - px, pTargetWp.z - pz);
      if (this.raceStatus === 'go' && this.playerWpIndex < totalWps - 1 && pDistToWp < 42) {
        this.playerWpIndex++;
        this.audio.playCheckpointChime();
        this.say(`✓ نقطة ${this.playerWpIndex - 1} / ${totalWps - 2}`, 1200);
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
        if (r.wpIndex < totalWps - 1 && dWp < 38) {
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

        r.steer = THREE.MathUtils.damp(r.steer, THREE.MathUtils.clamp(turnStep * 0.25, -0.45, 0.45), 9, dt);
        r.pitch = THREE.MathUtils.damp(r.pitch, THREE.MathUtils.clamp(rAccel * 0.0024, -0.045, 0.045), 7, dt);
        r.roll = THREE.MathUtils.damp(r.roll, THREE.MathUtils.clamp(-turnStep * 0.036, -0.048, 0.048), 7, dt);

        r.car.group.rotation.y = r.heading + r.spin;
        r.car.bodyTiltGroup.rotation.x = r.pitch;
        r.car.bodyTiltGroup.rotation.z = r.roll;
        r.car.tailMaterial.emissiveIntensity = rAccel < -3.0 ? 5.8 : 1.7;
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
            const rhl = 2.35 * LONG_STRETCH * CAR_SCALE;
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
          w.spinGroup.rotation.x -= (r.v * dt) / rwr;
          w.blurDisc.visible = rSpd > 13.5;
          w.blurMat.opacity = THREE.MathUtils.clamp((rSpd - 13.5) / 28, 0, 0.68);
          if (w.isFront) {
            const isInner = w.side * -r.steer > 0;
            const ackermann = Math.abs(r.steer) > 0.02 ? (isInner ? 1.12 : 0.88) : 1.0;
            w.steerPivot.rotation.y = r.steer * ackermann;
          }
        }
      }

      let aheadCount = 0;
      for (let i = 0; i < this.rivals.length; i++) {
        if (this.rivals[i].distAlongTrack > playerProgress) aheadCount++;
      }
      const pos = 1 + aheadCount;
      placeText = `${pos} / 5`;
      timerText = `${this.raceTimer.toFixed(1)} ث`;

      const finWp = waypoints[totalWps - 1];
      if (
        this.raceStatus === 'go' &&
        this.playerWpIndex >= totalWps - 1 &&
        Math.hypot(finWp.x - px, finWp.z - pz) < 42
      ) {
        this.raceStatus = 'fin';
        this.finTimer = 5.0;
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
    const baseCivLimit =
      this.settings.trafficDensity === 'low'
        ? 42
        : this.settings.trafficDensity === 'medium'
          ? 76
          : 115;
    const civilianLimit =
      this.adaptiveLevel >= 2 ? Math.max(32, Math.floor(baseCivLimit * 0.6)) : baseCivLimit;
    const activeSimSq = this.adaptiveLevel >= 2 ? 260 * 260 : 360 * 360;
    const visibleSq =
      this.settings.drawDistance === 'short' || this.adaptiveLevel >= 2
        ? 290 * 290
        : this.settings.drawDistance === 'medium'
          ? 380 * 380
          : 440 * 440;
    const lodDetailSq = this.adaptiveLevel >= 2 ? 72 * 72 : 105 * 105;
    this.activeTrafficIndices.length = 0;

    for (let ti = 0; ti < this.traffic.length; ti++) {
      const t = this.traffic[ti];
      if (!t.ready) this.placeTraffic(t);
      if (!t.isPolice) {
        civilianShown++;
        if (civilianShown > civilianLimit) {
          t.car.group.visible = false;
          t.car.group.matrixWorldAutoUpdate = false;
          if (t.lodGroup) t.lodGroup.visible = false;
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
        // Off-screen distant traffic: lightweight road progress & skip expensive AI/matrix updates
        t.car.group.visible = false;
        t.car.group.matrixWorldAutoUpdate = false;
        if (t.lodGroup) t.lodGroup.visible = false;
        if (
          q > 620 * 620 ||
          p.x < PLAY_MIN_X ||
          p.x > PLAY_MAX_X ||
          p.z < PLAY_MIN_Z ||
          p.z > PLAY_MAX_Z
        ) {
          this.placeTraffic(t);
        } else {
          const g = ROAD_GRAPH[t.roadIdx];
          t.t += (t.sp * dt * t.d) / g.length;
          if (t.t >= 0.99 || t.t <= 0.01) {
            t.t = THREE.MathUtils.clamp(t.t, 0.02, 0.98);
            t.d = (t.d === 1 ? -1 : 1) as 1 | -1;
          }
          const curRoad = EGYPT_ROADS[t.roadIdx];
          const segFx = g.ux * t.d;
          const segFz = g.uz * t.d;
          const laneOffset =
            curRoad.width >= 30
              ? t.laneTrack === 0
                ? curRoad.width * 0.165
                : curRoad.width * 0.31
              : t.laneTrack === 0
              ? curRoad.width * 0.175
              : curRoad.width * 0.33;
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
        const laneOffset = curRoad.width >= 30 ? (t.laneTrack === 0 ? curRoad.width * 0.165 : curRoad.width * 0.31) : (t.laneTrack === 0 ? curRoad.width * 0.175 : curRoad.width * 0.33);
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

        t.steer = THREE.MathUtils.damp(t.steer, THREE.MathUtils.clamp(turnRate * 0.28, -0.42, 0.42), 10, dt);
        t.pitch = THREE.MathUtils.damp(t.pitch, THREE.MathUtils.clamp(tAccel * 0.0028, -0.045, 0.045), 8, dt);
        t.roll = THREE.MathUtils.damp(t.roll, THREE.MathUtils.clamp(-turnRate * 0.036, -0.048, 0.048), 8, dt);
      }

      const tHeading = t.heading + t.spin;
      t.car.group.rotation.y = tHeading;
      t.car.bodyTiltGroup.rotation.x = t.pitch;
      t.car.bodyTiltGroup.rotation.z = t.roll;
      t.car.tailMaterial.emissiveIntensity = t.braking ? 5.6 : 1.5;

      const isVis = distSqToPlayer < visibleSq || isActivePursuit;
      const useHighLod = isVis && (!t.lodGroup || distSqToPlayer < lodDetailSq || isActivePursuit);
      t.car.group.visible = useHighLod;
      t.car.group.matrixWorldAutoUpdate = useHighLod;
      if (t.lodGroup) {
        const useProxy = isVis && !useHighLod;
        t.lodGroup.visible = useProxy;
        if (useProxy) {
          t.lodGroup.position.set(p.x, p.y, p.z);
          t.lodGroup.rotation.y = tHeading;
        }
      }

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
        }
      }
      if (distSqToPlayer <= 80 * 80) {
        const twr = t.wheelR ?? t.spec.wheelRadius * CAR_SCALE;
        const tSpd = Math.abs(t.curSpeed);
        const tWheels = t.car.wheels;
        for (let wi = 0; wi < tWheels.length; wi++) {
          const w = tWheels[wi];
          w.spinGroup.rotation.x -= (t.curSpeed * dt) / twr;
          w.blurDisc.visible = tSpd > 13.5;
          w.blurMat.opacity = THREE.MathUtils.clamp((tSpd - 13.5) / 28, 0, 0.65);
          if (w.isFront) {
            const isInner = w.side * -t.steer > 0;
            const ackermann = Math.abs(t.steer) > 0.02 ? (isInner ? 1.12 : 0.88) : 1.0;
            w.steerPivot.rotation.y = t.steer * ackermann;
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

    // Gears, RPM, Exhaust Backfire Pops, Live Dashboard & Audio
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
    const targetRpm = 900 + gearRatio * (redline - 1200) + (driveThrottle ? 380 : 0);
    this.rpm = THREE.MathUtils.damp(this.rpm, targetRpm, 11, dt);

    // Exhaust backfire pop on upshift or high-RPM throttle lift-off!
    const upshift = typeof gear === 'number' && typeof this.prevGear === 'number' && gear > this.prevGear && gas;
    const liftOffPop = this.prevGas && !gas && this.rpm > redline * 0.64 && sv > 14;
    if (upshift) {
      this.backfireTimer = 0.11;
      this.shiftKick = 0.45;
      this.audio.playShiftPop(0.75);
    } else if (liftOffPop) {
      this.backfireTimer = 0.085;
      this.audio.playShiftPop(0.45);
    }
    this.prevGear = gear;
    this.prevGas = gas;
    this.backfireTimer = Math.max(0, this.backfireTimer - dt);
    this.shiftKick = THREE.MathUtils.damp(this.shiftKick, 0, 9, dt);

    const bfActive = !nt && this.backfireTimer > 0;
    const bfs = this.playerCar.backfireFlashes;
    for (let bi = 0; bi < bfs.length; bi++) {
      const bf = bfs[bi];
      bf.visible = bfActive && Math.random() > 0.22;
      if (bf.visible) {
        bf.scale.set(0.8 + Math.random() * 0.6, 0.7 + Math.random() * 0.85, 0.8 + Math.random() * 0.6);
      }
    }
    if (this.playerCar.exhaustPointLight) {
      if (nt) {
        this.playerCar.exhaustPointLight.color.setHex(0x2ebdff);
        this.playerCar.exhaustPointLight.intensity = 15 + Math.random() * 6;
      } else if (bfActive) {
        this.playerCar.exhaustPointLight.color.setHex(0xff7d1e);
        this.playerCar.exhaustPointLight.intensity = 14 + Math.random() * 5;
      } else {
        this.playerCar.exhaustPointLight.intensity = THREE.MathUtils.damp(
          this.playerCar.exhaustPointLight.intensity,
          0,
          18,
          dt
        );
      }
    }

    const speedKmh = sv * 3.6;
    if (this.camMode === 2) {
      this.dashCluster.update(speedKmh, this.rpm, redline, gear);
    }
    this.audio.update(
      this.rpm,
      driveThrottle,
      nt,
      isDrifting ? Math.min(1, slipSpeed / 14) : 0,
      brk && !gas,
      sv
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

    // Urban Speed Bumps (physical suspension heave jolt & subtle thump)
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
          this.shake = Math.max(this.shake, Math.min(0.45, sv * 0.012));
          this.audio.playImpact(0.26);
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

    // City update & Texel-Snapped Sun/Rim follow (aligned with SkyCloudSystem azimuth)
    const baseReflStrength =
      !this.settings.reflections || this.settings.reflectionQuality === 'off'
        ? 0.0
        : this.settings.reflectionQuality === 'low'
          ? 0.55
          : this.settings.reflectionQuality === 'medium'
            ? 0.96
            : this.settings.quality === 'extreme'
              ? 1.3
              : 1.1;
    const reflectionStrength =
      baseReflStrength <= 0
        ? 0.0
        : this.roadWetness > 0.08
          ? baseReflStrength + this.roadWetness * 0.65
          : Math.min(baseReflStrength, 0.6);
    this.city.update(dt, now, reflectionStrength, px, pz);
    const snapX = Math.round(px * 2) * 0.5;
    const snapZ = Math.round(pz * 2) * 0.5;
    const sunDist = 420;
    this.sunLight.position.set(
      snapX + this._sunDir.x * sunDist,
      Math.max(82, this._sunDir.y * sunDist),
      snapZ + this._sunDir.z * sunDist
    );
    this.sunLight.target.position.set(snapX, 0, snapZ);
    this.rimLight.position.set(snapX - this._sunDir.x * 280, 150, snapZ + 220);
    this.rimLight.target.position.set(snapX, 0, snapZ);

    // Camera choreography (4 modes — natural velocity-aligned lag + G-force weight + spring smoothness)
    const velHeading = sv > 5 && this.vf > 1 ? Math.atan2(-this.vx, -this.vz) : this.heading;
    const desiredCamHdg = this.heading + wrapAngle(velHeading - this.heading) * 0.38;
    const camDiff = wrapAngle(desiredCamHdg - this.camHeading);
    this.camHeading = wrapAngle(this.camHeading + camDiff * (1 - Math.exp(-dt * 5.6)));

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

    if (this.camMode === 0) {
      const accelPull = THREE.MathUtils.clamp(this.prevAccel * 0.022, -0.35, 0.48);
      const d = 4.65 + sv * 0.014 + this.shiftKick * 0.36 + accelPull;
      const latOffset = THREE.MathUtils.clamp(-vl * 0.022, -0.48, 0.48);
      const cornerLookAhead = -this.steer * Math.min(2.1, sv * 0.034);
      targetCamX = px + csh * d + cch * latOffset;
      targetCamY = this.visualRideY + 1.56 + sv * 0.003 - this.pitch * 0.85;
      targetCamZ = pz + cch * d - csh * latOffset;
      lookX = px - sh * 6.2 + rx * cornerLookAhead;
      lookY = this.visualRideY + 0.88;
      lookZ = pz - ch * 6.2 + rz * cornerLookAhead;
    } else if (this.camMode === 1) {
      const [glassZ, glassY] = this.playerSpec.cabinProfile[0];
      const camFwd = (0.05 - glassZ * LONG_STRETCH) * CAR_SCALE;
      targetCamX = px - sh * camFwd;
      targetCamY = this.visualRideY + (glassY + 0.38) * CAR_SCALE + this.heave * 0.45;
      targetCamZ = pz - ch * camFwd;
      lookX = px - sh * 16;
      lookY = this.visualRideY + 0.92;
      lookZ = pz - ch * 16;
    } else if (this.camMode === 2) {
      this.playerCar.cockpitAnchor.getWorldPosition(this._v3a);
      targetCamX = this._v3a.x;
      targetCamY = this._v3a.y;
      targetCamZ = this._v3a.z;
      // Frame steering wheel, turbine AC vents, center console shifter & gloved hands alongside windshield road view
      const rxh = ch;
      const rzh = -sh;
      lookX = targetCamX - sh * 14 + rxh * 0.35;
      lookY = targetCamY - 0.7;
      lookZ = targetCamZ - ch * 14 + rzh * 0.35;
    } else {
      targetCamX = px + 8.5;
      targetCamY = this.visualRideY + 4.4;
      targetCamZ = pz + 10.0;
      lookX = px;
      lookY = this.visualRideY + 0.72;
      lookZ = pz - 4;
    }

    if (this.snapCam || this.camMode === 1 || this.camMode === 2) {
      this.cam.position.set(targetCamX, targetCamY, targetCamZ);
      this._v3CamLook.set(lookX, lookY, lookZ);
      this.snapCam = false;
    } else {
      this._v3b.set(targetCamX, targetCamY, targetCamZ);
      this.cam.position.lerp(this._v3b, 1 - Math.pow(0.0008, dt));
      this._v3b.set(lookX, lookY, lookZ);
      this._v3CamLook.lerp(this._v3b, 1 - Math.exp(-dt * 15));
    }

    // الكاميرا الخارجية لا تدخل داخل الكثيب
    if ((this.camMode === 0 || this.camMode === 3) && getDuneFieldAt(this.cam.position.x, this.cam.position.z)) {
      const floorY = getEgyptTerrainHeight(this.cam.position.x, this.cam.position.z) + 1.1;
      if (this.cam.position.y < floorY) this.cam.position.y = floorY;
    }

    this.shake = Math.max(0, this.shake - dt * 2.8);
    const roadBuzz = sv > 36 ? Math.sin(now * 46) * ((sv - 36) / 360) * (nt ? 2.1 : 0.85) : 0;
    const sa = this.shake * 0.42;
    if (this.camMode !== 2) {
      this.cam.position.x += (Math.random() - 0.5) * sa;
      this.cam.position.y += roadBuzz + (Math.random() - 0.5) * sa;
    }

    if (this.camMode === 0) {
      this.cam.lookAt(this._v3CamLook);
    } else {
      this.cam.lookAt(lookX, lookY, lookZ);
    }
    if (this.camMode === 2) {
      this._q1.setFromAxisAngle(this._v3b.set(0, 0, 1), -this.roll * 0.45);
      this.cam.quaternion.multiply(this._q1);
    }

    const baseFov = this.camMode === 2 ? 78 : 62;
    const targetFov = baseFov + sv * (this.camMode === 2 ? 0.1 : 0.18) + (nt ? (this.camMode === 2 ? 5 : 9) : 0);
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

    // Update 3D Desert Sandstorm Blowing Particle Cloud (Zero-GC)
    if (this.sandPoints && this.sandPosAttr && this.sandSeeds && this.sandMat) {
      const showSand = this.sandIntensity > 0.04;
      this.sandPoints.visible = showSand;
      if (showSand) {
        this.sandMat.opacity = this.sandIntensity * 0.42;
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

    // Update atmospheric sky dome, drifting volumetric clouds & living city pedestrians/Giza camels
    this.skySystem.update(now, this.cam.position);
    this.worldLife?.update(dt, now, this.cam.position.x, this.cam.position.z);

    // Real-time wet asphalt planar reflection pass (rendered before post-processing / screen render)
    const planarMix =
      !this.isSoftwareGl && this.settings.reflections && this.settings.reflectionQuality !== 'off'
        ? this.settings.reflectionQuality === 'low'
          ? 0.45
          : this.settings.reflectionQuality === 'medium'
            ? 0.72
            : 0.92
        : 0.0;
    this.renderPlanarReflections(planarMix);

    // Consistent zero-hitch render pipeline (never switches FBOs mid-drive!)
    const usePost = !this.isSoftwareGl && this.settings.quality !== 'low' && Boolean(this.composer);

    if (usePost && this.motionBlurPass) {
      this.motionBlurPass.uniforms.uSpeedFactor.value =
        this.settings.motionBlur && sv >= 20 ? THREE.MathUtils.clamp((sv - 20) / 72, 0, 1) : 0.0;
      this.motionBlurPass.uniforms.uNitro.value = this.settings.motionBlur && nt ? 1.0 : 0.0;
      this.motionBlurPass.uniforms.uAoStrength.value =
        this.settings.ambientOcclusion && this.adaptiveLevel < 2 ? 1.0 : 0.0;
      this.motionBlurPass.uniforms.uImpactFlash.value = this.impactFlash;
      this.motionBlurPass.uniforms.uRadarFlash.value = this.radarFlash;
      this.motionBlurPass.uniforms.uRain.value = this.rainIntensity;
      this.motionBlurPass.uniforms.uTime.value = now;
      this.motionBlurPass.uniforms.uCockpitView.value = this.camMode === 2 ? 1.0 : 0.0;

      if (this.dayCycleNightBlend < 0.72) {
        this.cam.getWorldDirection(this._v3b);
        const toSunDot = this._v3b.dot(
          this._v3a.set(
            this.sunLight.position.x - this.cam.position.x,
            this.sunLight.position.y - this.cam.position.y,
            this.sunLight.position.z - this.cam.position.z
          ).normalize()
        );
        this._v3a.copy(this.sunLight.position).project(this.cam);
        this.motionBlurPass.uniforms.uSunScreenPos.value.set(
          this._v3a.x * 0.5 + 0.5,
          this._v3a.y * 0.5 + 0.5
        );
        this.motionBlurPass.uniforms.uSunVisible.value =
          THREE.MathUtils.clamp((toSunDot - 0.55) / 0.45, 0, 1) * (1 - this.dayCycleNightBlend / 0.72);
      } else {
        this.motionBlurPass.uniforms.uSunVisible.value = 0.0;
      }
      try {
        this.composer!.render();
      } catch {
        this.composer?.dispose();
        this.composerRT?.dispose();
        this.composer = null;
        this.composerRT = null;
        this.bloomPass = null;
        this.motionBlurPass = null;
        this.renderer.render(this.scene, this.cam);
      }
    } else {
      this.renderer.render(this.scene, this.cam);
    }

    const perfNow = performance.now();

    // Draw minimap (~20fps throttle to keep CPU overhead minimal)
    if (this.minimapCtx && perfNow - this.lastMinimapDraw > 48) {
      this.lastMinimapDraw = perfNow;
      const MM = 240;
      const mg = this.minimapCtx;
      const mmScaleX = MM / (WORLD_MAX_X - WORLD_MIN_X);
      const mmScaleZ = MM / (WORLD_MAX_Z - WORLD_MIN_Z);
      mg.drawImage(this.minimapBase, 0, 0);
      // Draw glowing active Mission / Race beacon on minimap
      const beaconTarget = missionHud
        ? { x: missionHud.targetX, z: missionHud.targetZ, color: '#ffd24a' }
        : this.raceStatus === 'go' && raceTargetX !== null && raceTargetZ !== null
        ? { x: raceTargetX, z: raceTargetZ, color: '#38bdf8' }
        : null;
      if (beaconTarget) {
        const bx = (beaconTarget.x - WORLD_MIN_X) * mmScaleX;
        const bz = (beaconTarget.z - WORLD_MIN_Z) * mmScaleZ;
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
            (r.car.group.position.x - WORLD_MIN_X) * mmScaleX,
            (r.car.group.position.z - WORLD_MIN_Z) * mmScaleZ,
            4.2,
            0,
            Math.PI * 2
          );
          mg.fill();
        }
      }
      mg.save();
      mg.translate((px - WORLD_MIN_X) * mmScaleX, (pz - WORLD_MIN_Z) * mmScaleZ);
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
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.audio.dispose();
    this.skySystem?.dispose();
    this.worldLife?.dispose();
    this.city?.dispose();
    this.mergedCarGeos.forEach((g) => g.dispose());
    this.skidMarks?.dispose();
    this.dashCluster?.dispose();
    this.playerCar?.dispose();
    this.rivals.forEach((r) => r.car.dispose());
    this.traffic.forEach((t) => {
      t.car.dispose();
      if (t.lodGroup) {
        t.lodGroup.children.forEach((ch) => {
          const m = ch as THREE.Mesh;
          if (m.material && m.material !== this.trafficLodGlassMat && m.material !== this.trafficLodTailMat) {
            (m.material as THREE.Material).dispose();
          }
        });
      }
    });
    this.trafficLodBodyGeo?.dispose();
    this.trafficLodCabinGeo?.dispose();
    this.trafficLodTailGeo?.dispose();
    this.trafficLodGlassMat?.dispose();
    this.trafficLodTailMat?.dispose();
    this.ghostMat?.dispose();
    this.fxSparks.forEach((s) => (s.material as THREE.Material).dispose());
    this.fxSmoke.forEach((s) => (s.material as THREE.Material).dispose());
    this.fxExhaust.forEach((s) => (s.material as THREE.Material).dispose());
    this.fxWake.forEach((s) => (s.material as THREE.Material).dispose());
    this.rainGeo?.dispose();
    this.rainMat?.dispose();
    this.sandGeo?.dispose();
    this.sandMat?.dispose();
    this.beaconPillar.geometry.dispose();
    this.beaconRing.geometry.dispose();
    this.beaconMatPillar.dispose();
    this.beaconMatRing.dispose();
    if (this.carAssets) {
      disposeSharedCarAssets(this.carAssets);
    }
    this.reflectRT?.dispose();
    this.composerRT?.dispose();
    this.envDayTex?.dispose();
    this.envGoldenTex?.dispose();
    this.envNightTex?.dispose();
    this.pmrem.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
