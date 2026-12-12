/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useEffect, useRef, useState } from 'react';
import { CARS_CATALOG } from './game/carsCatalog';
import { FaresRacingEngine } from './game/engine';
import {
  CarUpgrades,
  DEFAULT_CAR_UPGRADES,
  GraphicsSettings,
  HudState,
  getGraphicsPresetOverrides,
} from './game/types';
import { HudOverlay } from './components/HudOverlay';
import { GarageModal } from './components/GarageModal';
import { GovernoratesModal } from './components/GovernoratesModal';
import { SettingsModal } from './components/SettingsModal';

const STORAGE_KEY = 'fares_racing_state_v3';
const LEGACY_STORAGE_KEY = 'fares_racing_state_v2';

interface SavedPrefs {
  carId: string;
  colorHex: string;
  rimFinish: 'silver' | 'black' | 'gold';
  upgrades: CarUpgrades;
  bestRaceTime: number | null;
  settings: GraphicsSettings;
}

const DEFAULT_SETTINGS: GraphicsSettings = {
  ...getGraphicsPresetOverrides('high'),
  weatherMode: 'auto',
  steeringUi: 'buttons',
};

function sanitizeSettings(rawSettings: Record<string, unknown> | undefined): GraphicsSettings {
  const raw = rawSettings || {};
  const rawQuality = typeof raw.quality === 'string' && ['low', 'medium', 'high', 'ultra', 'extreme'].includes(raw.quality)
    ? (raw.quality as GraphicsSettings['quality'])
    : DEFAULT_SETTINGS.quality;

  const baseForPreset: GraphicsSettings = {
    ...getGraphicsPresetOverrides(rawQuality),
    weatherMode: 'auto',
    steeringUi: 'buttons',
  };

  const merged = { ...baseForPreset, ...raw } as GraphicsSettings & {
    bloom?: unknown;
    timeOfDay?: unknown;
  };
  delete merged.bloom;
  delete merged.timeOfDay;

  if (!['off', 'low', 'medium', 'high'].includes(merged.shadowQuality)) {
    merged.shadowQuality = baseForPreset.shadowQuality;
  }
  if (!['off', 'low', 'medium', 'high'].includes(merged.reflectionQuality)) {
    merged.reflectionQuality = baseForPreset.reflectionQuality;
  }
  if (!['low', 'medium', 'high'].includes(merged.lightingQuality)) {
    merged.lightingQuality = baseForPreset.lightingQuality;
  }
  if (!['low', 'medium', 'high'].includes(merged.textureQuality)) {
    merged.textureQuality = baseForPreset.textureQuality;
  }
  if (!['low', 'medium', 'high'].includes(merged.trafficDensity)) {
    merged.trafficDensity = baseForPreset.trafficDensity;
  }
  if (!['short', 'medium', 'far'].includes(merged.drawDistance)) {
    merged.drawDistance = baseForPreset.drawDistance;
  }
  if (!['auto', 'clear', 'rain'].includes(merged.weatherMode)) {
    merged.weatherMode = 'auto';
  }
  merged.targetFps = merged.targetFps === 30 || merged.targetFps === 120 ? merged.targetFps : 60;
  merged.adaptiveQuality = typeof merged.adaptiveQuality === 'boolean' ? merged.adaptiveQuality : true;
  merged.steeringUi = merged.steeringUi === 'wheel' ? 'wheel' : 'buttons';
  merged.shadows = merged.shadowQuality !== 'off';
  merged.reflections = merged.reflectionQuality !== 'off';
  return merged;
}

function loadPrefs(): SavedPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        carId: parsed.carId || CARS_CATALOG[0].id,
        colorHex: parsed.colorHex || CARS_CATALOG[0].defaultColor,
        rimFinish: parsed.rimFinish || 'silver',
        upgrades: { ...DEFAULT_CAR_UPGRADES, ...(parsed.upgrades || {}) },
        bestRaceTime: typeof parsed.bestRaceTime === 'number' ? parsed.bestRaceTime : null,
        settings: sanitizeSettings(parsed.settings),
      };
    }
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      return {
        carId: CARS_CATALOG[0].id,
        colorHex: CARS_CATALOG[0].defaultColor,
        rimFinish: 'silver',
        upgrades: { ...DEFAULT_CAR_UPGRADES },
        bestRaceTime: typeof legacy.bestRaceTime === 'number' ? legacy.bestRaceTime : null,
        settings: sanitizeSettings(legacy.settings),
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    carId: CARS_CATALOG[0].id,
    colorHex: CARS_CATALOG[0].defaultColor,
    rimFinish: 'silver',
    upgrades: { ...DEFAULT_CAR_UPGRADES },
    bestRaceTime: null,
    settings: DEFAULT_SETTINGS,
  };
}

export default function App() {
  const initialPrefs = useRef<SavedPrefs>(loadPrefs());
  const mountRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FaresRacingEngine | null>(null);

  const [ready, setReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState(5);
  const [loadStage, setLoadStage] = useState(
    'جاري تجهيز خريطة مصر وليبيا والسودان والحدود المفتوحة والطرق السريعة...'
  );
  const [engineError, setEngineError] = useState<string | null>(null);
  const [selectedCarId, setSelectedCarId] = useState(initialPrefs.current.carId);
  const [selectedColor, setSelectedColor] = useState(initialPrefs.current.colorHex);
  const [selectedRim, setSelectedRim] = useState<'silver' | 'black' | 'gold'>(
    initialPrefs.current.rimFinish
  );
  const [selectedUpgrades, setSelectedUpgrades] = useState<CarUpgrades>(
    initialPrefs.current.upgrades
  );
  const [settings, setSettings] = useState<GraphicsSettings>(initialPrefs.current.settings);
  const [garageOpen, setGarageOpen] = useState(false);
  const [governoratesOpen, setGovernoratesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [hud, setHud] = useState<HudState>({
    speedKmh: 0,
    gear: 1,
    rpm: 900,
    redlineRpm: 8500,
    nitro: 100,
    fuel: 100,
    placeText: 'تجول حر',
    timerText: '',
    countdownText: '',
    raceStatus: 'free',
    toastText: '',
    cameraLabel: 'كاميرا مطاردة',
    muted: false,
    isDrifting: false,
    isNitroActive: false,
    speedFxOpacity: 0,
    districtName: 'محافظة القاهرة · القاهرة - وسط البلد',
    bestRaceTime: initialPrefs.current.bestRaceTime,
    wantedLevel: 0,
    pursuitCount: 0,
    radarSpeedKmh: 0,
    absActive: false,
    lightsOn: true,
    overspeedAlert: false,
    speedLimitKmh: 120,
    cruiseActive: false,
    cruiseTargetKmh: 0,
    dayClockLabel: '15:50',
    playerX: 152,
    playerZ: -880,
    playerHeading: 0,
    rivalsPositions: [],
  });

  // Persist user preferences & best race record
  useEffect(() => {
    try {
      const payload: SavedPrefs = {
        carId: selectedCarId,
        colorHex: selectedColor,
        rimFinish: selectedRim,
        upgrades: selectedUpgrades,
        bestRaceTime: hud.bestRaceTime,
        settings,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }, [selectedCarId, selectedColor, selectedRim, selectedUpgrades, hud.bestRaceTime, settings]);

  // Mount Three.js engine once (async progressive boot so UI stays responsive)
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let aborted = false;
    let activeEngine: FaresRacingEngine | null = null;

    const onResize = () => activeEngine?.onResize();
    const keys: Record<string, boolean> = {};
    const syncKeys = () => {
      activeEngine?.setInputs({
        gas: Boolean(keys['w'] || keys['arrowup']),
        brake: Boolean(keys['s'] || keys['arrowdown']),
        left: Boolean(keys['a'] || keys['arrowleft']),
        right: Boolean(keys['d'] || keys['arrowright']),
        hb: Boolean(keys[' ']),
        nitro: Boolean(keys['shift']),
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeEngine) return;
      activeEngine.initAudio();
      const k = e.key.toLowerCase();
      if (e.key === ' ' || e.key.startsWith('Arrow')) e.preventDefault();
      if (k === 'c' && !e.repeat) {
        activeEngine.cycleCamera();
        return;
      }
      if (k === 'k' && !e.repeat) {
        activeEngine.toggleCruiseControl();
        return;
      }
      keys[k] = true;
      syncKeys();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.key.toLowerCase()] = false;
      syncKeys();
    };
    const onPointerDown = () => activeEngine?.initAudio();

    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onPointerDown);

    FaresRacingEngine.create(
      container,
      initialPrefs.current.carId,
      initialPrefs.current.colorHex,
      initialPrefs.current.settings,
      initialPrefs.current.bestRaceTime,
      (nextHud) => {
        if (!aborted) setHud(nextHud);
      },
      initialPrefs.current.rimFinish,
      (pct, stageAr) => {
        if (!aborted) {
          setLoadProgress(pct);
          setLoadStage(stageAr);
        }
      },
      () => aborted,
      initialPrefs.current.upgrades
    )
      .then((engine) => {
        if (aborted) {
          engine.dispose();
          return;
        }
        activeEngine = engine;
        engineRef.current = engine;
        engine.attachMinimap(minimapRef.current);
        setReady(true);
      })
      .catch((err) => {
        if (aborted) return;
        console.error('Failed to initialize 3D engine:', err);
        setEngineError(
          'تعذر تشغيل محرك الرسومات ثلاثي الأبعاد (WebGL). تأكد من تفعيل تسريع الرسومات في المتصفح ثم أعد المحاولة.'
        );
      });

    return () => {
      aborted = true;
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerdown', onPointerDown);
      activeEngine?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Re-attach minimap canvas whenever available
  useEffect(() => {
    engineRef.current?.attachMinimap(minimapRef.current);
  }, [ready]);

  const activeCar = CARS_CATALOG.find((c) => c.id === selectedCarId) || CARS_CATALOG[0];

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#060e18]">
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {/* Loading / Error Backdrop */}
      {!ready && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-gradient-to-br from-[#07111d] to-[#142c43] text-center p-6">
          <div className="max-w-md">
            <h1 className="text-5xl sm:text-6xl font-black text-[#42d9ff] drop-shadow-[0_0_24px_rgba(0,170,255,0.65)]">
              FARES RACING
            </h1>
            {engineError ? (
              <div className="mt-5 space-y-4">
                <p className="text-rose-300 text-sm leading-relaxed">{engineError}</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-5 py-2.5 rounded-xl bg-[#0ea5e9] hover:bg-[#0284c7] text-white font-bold text-xs cursor-pointer"
                >
                  إعادة المحاولة
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="text-slate-300 text-sm">{loadStage}</p>
                <div className="w-72 sm:w-80 mx-auto h-2 bg-white/10 rounded-full overflow-hidden" dir="ltr">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#0ea5e9] via-[#38bdf8] to-[#7dd3fc] transition-[width] duration-200"
                    style={{ width: `${loadProgress}%` }}
                  />
                </div>
                <div className="font-telemetry text-xs text-[#7dd3fc] tracking-wider" dir="ltr">
                  {loadProgress}%
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* HUD */}
      <HudOverlay
        hud={hud}
        carLabel={`${activeCar.brand} ${activeCar.model}`}
        steeringUi={settings.steeringUi}
        onInput={(partial) => engineRef.current?.setInputs(partial)}
        onStartRace={() => engineRef.current?.startStreetRace()}
        onCycleCamera={() => engineRef.current?.cycleCamera()}
        onToggleMute={() => {
          const muted = engineRef.current?.toggleMute() ?? false;
          setHud((prev) => ({ ...prev, muted }));
        }}
        onOpenGarage={() => setGarageOpen(true)}
        onOpenGovernorates={() => setGovernoratesOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onEmergencyRefuel={() => engineRef.current?.emergencyRefuel()}
        onToggleCruise={() => engineRef.current?.toggleCruiseControl()}
        minimapRef={minimapRef}
      />

      {/* Garage & Car Showroom Modal */}
      <GarageModal
        open={garageOpen}
        selectedCarId={selectedCarId}
        selectedColor={selectedColor}
        selectedRim={selectedRim}
        selectedUpgrades={selectedUpgrades}
        onSelect={(carId, colorHex, rimFinish, upgrades) => {
          setSelectedCarId(carId);
          setSelectedColor(colorHex);
          setSelectedRim(rimFinish);
          setSelectedUpgrades(upgrades);
          engineRef.current?.selectCar(carId, colorHex, rimFinish, upgrades);
        }}
        onClose={() => setGarageOpen(false)}
      />

      {/* Full Interactive World Map & Quick-Travel Modal */}
      <GovernoratesModal
        open={governoratesOpen}
        currentDistrict={hud.districtName}
        playerX={hud.playerX}
        playerZ={hud.playerZ}
        playerHeading={hud.playerHeading}
        rivalsPositions={hud.rivalsPositions}
        pois={
          engineRef.current?.getMapPois() || {
            fuelStations: [],
            checkpoints: [],
          }
        }
        onTeleport={(x, z, labelAr, heading) => {
          engineRef.current?.teleportTo(x, z, labelAr, heading ?? 0);
        }}
        onClose={() => setGovernoratesOpen(false)}
      />

      {/* Graphics & Atmosphere Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onChange={(next) => {
          setSettings(next);
          engineRef.current?.updateSettings(next);
        }}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
