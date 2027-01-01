export type CarBrand =
  | 'Lamborghini'
  | 'Ferrari'
  | 'Porsche'
  | 'BMW'
  | 'Mercedes'
  | 'Audi'
  | 'Nissan'
  | 'Toyota'
  | 'Dodge'
  | 'McLaren'
  | 'Chevrolet'
  | 'Renault'
  | 'Ford'
  | 'Lotus'
  | 'Aston Martin'
  | 'Jeep'
  | 'HESS'
  | 'Tuk-Tuk';

export type EngineType =
  | 'v12'
  | 'v10'
  | 'v8_fp'
  | 'v8_sc'
  | 'flat6'
  | 'i6_tt'
  | 'v6_tt'
  | 'tuktuk_2s'
  | 'diesel_turbo'
  | 'ev_metro';

export type HornType = 'sport' | 'tuktuk' | 'microbus' | 'heavy' | 'emergency';

export type RimStyle = 'y_spoke' | 'multi_mesh' | 'five_spoke' | 'turbine' | 'deep_muscle';

export type HeadlightStyle = 'ferrari_458' | 'y_led' | 'sleek_blade' | 'round_porsche' | 'bmw_angel' | 'merc_angry' | 'audi_laser' | 'gtr_slash' | 'supra_tri' | 'dodge_quad' | 'mclaren_eye';

export type TaillightStyle = 'single_rings' | 'y_bar' | 'quad_rings' | 'full_bar' | 'l_blades' | 'slit_bar' | 'gtr_rings' | 'supra_curve' | 'dodge_racetrack' | 'mclaren_arc';

export type WingStyle = 'gt_swan' | 'active_wedge' | 'ducktail' | 'muscle_lip' | 'none' | 'gt3_wing';

export interface CarSpec {
  id: string;
  brand: CarBrand;
  model: string;
  arLabel: string;
  year: number;
  category: string;
  engineLabel: string;
  engineType: EngineType;
  hornType?: HornType;
  horsepower: number;
  maxSpeedKmh: number;
  accelRate: number; // m/s^2 base
  handling: number; // 0.85 - 1.25
  driftBias: number; // 0.85 - 1.25
  braking: number; // m/s^2
  massKg: number;
  redlineRpm: number;
  defaultColor: string;
  palette: { name: string; hex: string }[];
  caliperColor: string;
  rimStyle: RimStyle;
  headlightStyle: HeadlightStyle;
  taillightStyle: TaillightStyle;
  wingStyle: WingStyle;
  bodyProfile: [number, number][]; // 2D side silhouette (z, y)
  cabinProfile: [number, number][];
  width: number;
  cabinWidth: number;
  wheelBaseFront: number;
  wheelBaseRear: number;
  wheelRadius: number;
  targetLengthM?: number;
  wheelCount?: 3 | 4 | 6;
  sideBlades?: boolean;
  hoodScoop?: boolean;
  panamericanaGrille?: boolean;
  kidneyGrille?: boolean;
  quadExhaust?: boolean;
  centerExhaust?: boolean;
  tripleExhaust?: boolean;
  racingStripe?: boolean;
  isBedouin4x4?: boolean;
  bedouinStyle?: 'pickup' | 'suv';
  desertGripBonus?: number;
  /** GLB under public/ that replaces the procedural body. Nodes: body, wheel_0..3. */
  modelUrl?: string;
  /** Keep imported GLB materials and colors exactly as authored. */
  preserveOriginalMaterials?: boolean;
}

export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra' | 'extreme';
export type ShadowQuality = 'off' | 'low' | 'high';
export type ReflectionQuality = 'off' | 'medium' | 'high';
export type LightingQuality = 'low' | 'high' | 'ultra';
export type TextureQuality = 'low' | 'medium' | 'high';
export type TrafficDensity = 'low' | 'medium' | 'high';
export type DrawDistance = 'short' | 'medium' | 'far';
export type WeatherMode = 'auto' | 'clear' | 'rain' | 'sandstorm' | 'fog';
export type TargetFps = 30 | 60;
export type TimeOfDay = 'golden' | 'night' | 'day';
export type CameraMode = 0 | 1 | 2; // 0: Chase, 1: Close-up Detail, 2: Cockpit Interior
export type SteeringUiMode = 'buttons' | 'wheel';

export type AeroKit = 'stock' | 'carbon_track' | 'wide_gt';
export type HeadlightTint = 'xenon' | 'ice_blue' | 'amber_gt';
export type UnderglowColor = 'none' | 'cyan' | 'red' | 'gold' | 'purple' | 'green';
export type WindowTint = 'clear' | 'smoke' | 'limo';
export type PhotoFilterId = 'none' | 'cinema' | 'golden' | 'neon' | 'bw';

export type SpeedStage = 0 | 1 | 2 | 3 | 4 | 5;
/** Paid top-speed classes: 1 = 400, 2 = 500, 3 = 700 km/h. */
export type TurboTier = 0 | 1 | 2 | 3;
/** Paid top-speed classes, bought with Egyptian pounds and open to every player. */
export const TURBO_TIERS: Record<1 | 2 | 3, { kmh: number; pounds: number; accel: number }> = {
  1: { kmh: 400, pounds: 10, accel: 1.35 },
  2: { kmh: 500, pounds: 20, accel: 1.75 },
  3: { kmh: 700, pounds: 40, accel: 2.35 },
};

export interface CarUpgrades {
  engineStage: 0 | 1 | 2 | 3;
  handlingStage: 0 | 1 | 2 | 3;
  nitroStage: 0 | 1 | 2 | 3;
  /** Extra top-speed packs, each one must be bought with coins before it can be equipped. */
  speedStage?: SpeedStage;
  /** Top-speed class bought with Egyptian pounds (400 / 500 / 700 km/h). */
  turboTier?: TurboTier;
  aeroKit: AeroKit;
  headlightTint: HeadlightTint;
  underglowColor?: UnderglowColor;
  caliperColor?: string;
  windowTint?: WindowTint;
  customPlate?: string;
}

export const DEFAULT_CAR_UPGRADES: CarUpgrades = {
  engineStage: 0,
  handlingStage: 0,
  nitroStage: 0,
  speedStage: 0,
  turboTier: 0,
  aeroKit: 'stock',
  headlightTint: 'xenon',
  underglowColor: 'none',
  caliperColor: '',
  windowTint: 'smoke',
  customPlate: 'FARES 01',
};

export interface GraphicsSettings {
  quality: QualityPreset;
  shadowQuality: ShadowQuality;
  reflectionQuality: ReflectionQuality;
  lightingQuality: LightingQuality;
  textureQuality: TextureQuality;
  trafficDensity: TrafficDensity;
  drawDistance: DrawDistance;
  targetFps: TargetFps;
  adaptiveQuality: boolean;
  weatherMode: WeatherMode;
  reflections: boolean;
  shadows: boolean;
  steeringUi: SteeringUiMode;
}

export function getGraphicsPresetOverrides(
  quality: QualityPreset
): Omit<GraphicsSettings, 'steeringUi' | 'weatherMode'> {
  if (quality === 'low') {
    return {
      quality: 'low',
      shadowQuality: 'off',
      reflectionQuality: 'off',
      lightingQuality: 'low',
      textureQuality: 'low',
      trafficDensity: 'low',
      drawDistance: 'short',
      targetFps: 60,
      adaptiveQuality: true,
      reflections: false,
      shadows: false,
    };
  }
  if (quality === 'high' || quality === 'ultra' || quality === 'extreme') {
    return {
      quality,
      shadowQuality: 'high',
      reflectionQuality: 'high',
      lightingQuality: quality === 'high' ? 'high' : 'ultra',
      textureQuality: 'high',
      trafficDensity: 'high',
      drawDistance: 'far',
      targetFps: 60,
      adaptiveQuality: quality !== 'extreme',
      reflections: true,
      shadows: true,
    };
  }
  return {
    quality: 'medium',
    shadowQuality: 'low',
    reflectionQuality: 'medium',
    lightingQuality: 'high',
    textureQuality: 'medium',
    trafficDensity: 'medium',
    drawDistance: 'medium',
    targetFps: 60,
    adaptiveQuality: true,
    reflections: true,
    shadows: true,
  };
}

export type RaceDifficulty = 'easy' | 'medium' | 'hard';
export type RaceStatus = 'free' | 'cd' | 'go' | 'fin';

export interface ButtonOffset {
  x: number;
  y: number;
}

export interface ControlSettings {
  buttonScale: number; // 0.85 - 1.45
  wheelSensitivity: number; // 0.5 - 2.0
  offsets: {
    steer: ButtonOffset;
    pedals: ButtonOffset;
    actions: ButtonOffset;
  };
}

export interface PhysicsAssistSettings {
  absEnabled: boolean;
  tcsEnabled: boolean;
  escEnabled: boolean;
  /** 0 = pure physics, 1 = mild mobile-friendly stabilization */
  steerAssist: number;
  manualTransmission: boolean;
}

export const DEFAULT_PHYSICS_ASSIST_SETTINGS: PhysicsAssistSettings = {
  absEnabled: true,
  tcsEnabled: true,
  escEnabled: true,
  steerAssist: 0.25,
  manualTransmission: false,
};

export const DEFAULT_CONTROL_SETTINGS: ControlSettings = {
  buttonScale: 1.0,
  wheelSensitivity: 1.0,
  offsets: {
    steer: { x: 0, y: 0 },
    pedals: { x: 0, y: 0 },
    actions: { x: 0, y: 0 },
  },
};

export interface RaceResultSummary {
  trackId: string;
  trackNameAr: string;
  difficulty: RaceDifficulty;
  position: number;
  timeSec: number;
  isNewRecord: boolean;
  baseReward: number;
  difficultyBonus: number;
  recordBonus: number;
  totalEgp: number;
}

export interface ActiveMissionHud {
  id: string;
  titleAr: string;
  checkpointIndex: number;
  checkpointTotal: number;
  targetLabelAr: string;
  targetX: number;
  targetZ: number;
  distanceM: number;
  bearingRelRad: number; // angle relative to player heading (0 = straight ahead)
  timeLeftSec: number;
  rewardEgp: number;
}

export interface MissionResultSummary {
  missionId: string;
  titleAr: string;
  success: boolean;
  rewardEgp: number;
  timeLeftSec: number;
  isReplay: boolean;
}

export interface HudState {
  speedKmh: number;
  gear: string | number;
  rpm: number;
  redlineRpm: number;
  nitro: number;
  fuel: number;
  placeText: string;
  timerText: string;
  countdownText: string;
  raceStatus: RaceStatus;
  toastText: string;
  cameraLabel: string;
  muted: boolean;
  isDrifting: boolean;
  isNitroActive: boolean;
  speedFxOpacity: number;
  districtName: string;
  bestRaceTime: number | null;
  wantedLevel: number;
  pursuitCount: number;
  radarSpeedKmh: number;
  absActive: boolean;
  tcsActive?: boolean;
  escActive?: boolean;
  manualTransmission?: boolean;
  devTelemetry?: import('./physics/vehiclePhysics').PhysicsTelemetry | null;
  lightsOn: boolean;
  overspeedAlert: boolean;
  speedLimitKmh: number;
  cruiseActive: boolean;
  cruiseTargetKmh: number;
  dayClockLabel: string;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  rivalsPositions: { x: number; z: number }[];
  fps: number;
  activeMission: ActiveMissionHud | null;
  raceTargetX: number | null;
  raceTargetZ: number | null;
  raceTargetDistM: number;
  raceTargetBearingRelRad: number;
  activeTrackNameAr: string;
  carHealth?: number;
  carDust?: number;
  driftScore?: number;
  driftBest?: number;
  driftMultiplier?: number;
  xp?: number;
  driverLevel?: number;
  driverTitleAr?: string;
  weatherLabelAr?: string;
  radioStation?: RadioStationId;
  helicopterActive?: boolean;
  inTunnel?: boolean;
  photoMode?: boolean;
  photoFilter?: PhotoFilterId;
  radarBestKmh?: number;
  ghostActive?: boolean;
  dailyStreak?: number;
  dailyClaimable?: boolean;
}

export type RadioStationId = 0 | 1 | 2 | 3;

export interface GhostSample {
  t: number;
  x: number;
  z: number;
  h: number;
}

export interface ControlInputs {
  gas: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  hb: boolean;
  nitro: boolean;
  speedBoost: boolean;
  wheelAngle: number; // -110 to 110
  wheelDragging: boolean;
}
