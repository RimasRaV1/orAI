import { useLanguage } from './lang/Language.jsx';
import WeatherCredit from './components/WeatherCredit.jsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconEyeOff,
  IconFocusCentered,
  IconMinimize,
  IconPlayerPause,
  IconPlayerPlay,
  IconWaveSine,
} from '@tabler/icons-react';
import {
  CURATED_LOCATIONS,
  approximateLocation,
  SIMULATION_PRESETS,
  createSimulationWeather,
  fetchWeatherForLocation,
} from './services/weatherApi.js';
import { simulateLandscape } from './services/landscape.js';
import { buildDemo } from './services/landscapeDemos.js';
import LandscapeReplay from './components/LandscapeReplay.jsx';
import { mapWeatherToMusic } from './audio/weatherToMusic.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { DEFAULT_MIXER } from './audio/soundscape.js';
import WeatherCanvas from './visuals/WeatherCanvas.jsx';
import TopBar from './components/TopBar.jsx';
import TransportHero from './components/TransportHero.jsx';
import StudioDock from './components/StudioDock.jsx';
import LocationModal from './components/LocationModal.jsx';

const STORAGE_LOCATION_KEY = 'orai:location:v2';

// A neutral sky while connecting. Do not present invented measurements.
const FALLBACK_WEATHER = {
  source: 'pending',
  cloudCover: 55,
  windSpeed: 0,
  windGusts: 0,
  conditionLabel: 'Kraunami orai',
};

function formatLocalClock() {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function getTauriInvoke() {
  if (typeof window === 'undefined') return null;
  return window.__TAURI_INTERNALS__?.invoke || window.__TAURI__?.core?.invoke || null;
}

function desktopBridge() {
  if (typeof window === 'undefined') return null;
  return window.webkit?.messageHandlers?.oraiDesktop ?? window.chrome?.webview ?? null;
}

function hasNativeDesktopBridge() {
  return Boolean(getTauriInvoke() || desktopBridge());
}

function parseDesktopConfig() {
  if (typeof window === 'undefined') {
    return {
      isDesktopApp: false,
      isSecondaryDisplay: false,
      initialDesktopMode: 'wallpaper-center',
      initialPreferredView: 'wallpaper-center',
    };
  }

  const params = new URLSearchParams(window.location.search);
  const hasNativeBridge = hasNativeDesktopBridge();
  const isDesktopApp = params.get('desktop') === '1' || hasNativeBridge;
  const isSecondaryDisplay = params.get('secondary') === '1';

  if (isSecondaryDisplay) {
    return {
      isDesktopApp,
      isSecondaryDisplay: true,
      initialDesktopMode: 'wallpaper-clean',
      initialPreferredView: 'wallpaper-clean',
    };
  }

  const rawView = (params.get('desktopView') || '').toLowerCase();
  let initialDesktopMode = 'wallpaper-center';
  let initialPreferredView = 'wallpaper-center';

  if (rawView === 'clean' || rawView === 'wallpaper-clean') {
    initialDesktopMode = 'wallpaper-clean';
    initialPreferredView = 'wallpaper-clean';
  } else if (rawView === 'hud' || rawView === 'wallpaper-hud') {
    initialDesktopMode = 'wallpaper-hud';
    initialPreferredView = 'wallpaper-hud';
  } else if (rawView === 'control') {
    initialDesktopMode = 'control';
    initialPreferredView = 'wallpaper-center';
  } else {
    initialDesktopMode = 'wallpaper-center';
    initialPreferredView = 'wallpaper-center';
  }

  return {
    isDesktopApp,
    isSecondaryDisplay: false,
    initialDesktopMode,
    initialPreferredView,
  };
}

function normalizeDesktopMode(rawMode) {
  if (rawMode === 'control') return 'control';
  if (rawMode === 'hud' || rawMode === 'wallpaper-hud') return 'wallpaper-hud';
  if (rawMode === 'clean' || rawMode === 'wallpaper-clean') return 'wallpaper-clean';
  return 'wallpaper-center';
}

function normalizeWallpaperView(rawView) {
  if (rawView === 'hud' || rawView === 'wallpaper-hud') return 'wallpaper-hud';
  if (rawView === 'clean' || rawView === 'wallpaper-clean') return 'wallpaper-clean';
  return 'wallpaper-center';
}

function postToNative(payload) {
  try {
    if (window.webkit?.messageHandlers?.oraiDesktop) {
      window.webkit.messageHandlers.oraiDesktop.postMessage(payload);
      return;
    }
    const tauriInvoke = getTauriInvoke();
    if (typeof tauriInvoke === 'function') {
      void Promise.resolve(tauriInvoke('desktop_message', { payload })).catch(() => {});
      return;
    }
    window.chrome?.webview?.postMessage(payload);
  } catch {
    // Ignore when running outside native desktop host
  }
}

function getSeasonLabelFallback(season) {
  switch (season) {
    case 'winter':
      return 'Žiema';
    case 'spring':
      return 'Pavasaris';
    case 'summer':
      return 'Vasara';
    case 'autumn':
      return 'Ruduo';
    default:
      return '';
  }
}

function getNotableSurfaceWhisper(weather, profile) {
  const snowCm = Number(profile?.snowDepthCm ?? weather?.snowDepthCm ?? 0);
  if (snowCm >= 1) {
    return `Sniegas ${Math.round(snowCm)} cm`;
  }
  const iceGlaze = Number(profile?.iceGlazeIntensity ?? weather?.iceGlaze ?? 0);
  if (iceGlaze > 0.35) {
    return 'Plikledis';
  }
  const hailCover = Number(profile?.hailCoverIntensity ?? weather?.hailCover ?? 0);
  if (hailCover > 0.25) {
    return 'Krušos danga';
  }
  const wetness = Number(profile?.groundWetness ?? weather?.groundWetness ?? 0);
  const rainRate = Number(weather?.rain ?? 0);
  if (wetness > 0.45 && rainRate <= 0.1) {
    return 'Šlapia danga';
  }
  return '';
}

function getGeomagneticLabelLt(kp) {
  const val = Number(kp ?? 0);
  if (val >= 5) return 'Geomagnetinė audra';
  if (val >= 3) return 'Vidutinis aktyvumas';
  return 'Ramus laukas';
}

function getHudPhenomenonKind(id) {
  if (id === 'geomagnetic') return 'kind-geomagnetic';
  if (id === 'heat') return 'kind-heat';
  if (id === 'thunder') return 'kind-thunder';
  if (
    id === 'hail' ||
    id === 'snow' ||
    id === 'hoarfrost' ||
    id === 'severeFreeze' ||
    id === 'freezingRain'
  ) {
    return 'kind-ice';
  }
  return 'kind-wind';
}

function loadSavedLocation() {
  try {
    const raw = window.localStorage.getItem(STORAGE_LOCATION_KEY);
    if (!raw) return CURATED_LOCATIONS[0];
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.name === 'string' &&
      typeof parsed.lat === 'number' &&
      typeof parsed.lon === 'number'
    ) {
      if (typeof parsed.id === 'string' && /^gps(-|$)/.test(parsed.id)) {
        return approximateLocation(parsed.lat, parsed.lon);
      }
      return parsed;
    }
  } catch {
    // Ignore storage read issues
  }
  return CURATED_LOCATIONS[0];
}

function controlsFromWeather(weather, presetId = null) {
  const w = weather || SIMULATION_PRESETS[0].weather;
  const derivedThunder =
    typeof w.thunderOverride === 'number'
      ? Math.round(w.thunderOverride * 100)
      : w.weatherCode >= 99
        ? 95
        : w.weatherCode >= 96
          ? 82
          : w.weatherCode >= 95
            ? 75
            : 0;

  const derivedHail =
    typeof w.hail === 'number' && w.hail > 0
      ? Math.round(Math.min(1, w.hail) * 100)
      : w.weatherCode === 96 || w.weatherCode === 99 || w.weatherCode === 77
        ? 80
        : 0;

  const vis = typeof w.visibility === 'number' ? w.visibility : 15000;
  let derivedFog = 0;
  if (w.weatherCode === 45 || w.weatherCode === 48) {
    derivedFog = Math.max(70, Math.round(Math.min(1, (2200 - Math.min(2200, vis)) / 2000) * 100));
  } else if (vis < 2500) {
    derivedFog = Math.round(((2500 - vis) / 2500) * 100);
  }

  const derivedSnowDepthCm =
    typeof w.snowDepthCm === 'number'
      ? Math.round(Math.min(80, Math.max(0, w.snowDepthCm)))
      : typeof w.snowDepth === 'number'
        ? Math.round(Math.min(80, Math.max(0, w.snowDepth * 100)))
        : 0;

  return {
    presetId,
    durationDays: ({ 'summer-heat': 16, 'arctic-freeze': 10, 'geomagnetic-aurora': 4, 'heavy-downpour': 4 })[presetId] ?? 1,
    season: w.season || 'auto',
    windSpeed: Math.round(Math.min(75, Math.max(0, w.windSpeed ?? 10))),
    rain: Math.round(Math.min(20, Math.max(0, w.rain ?? 0)) * 2) / 2,
    hailPct: Math.min(100, Math.max(0, derivedHail)),
    snowfall: Math.round(Math.min(6, Math.max(0, w.snowfall ?? 0)) * 5) / 5,
    snowDepthCm: derivedSnowDepthCm,
    temperature: Math.round(Math.min(38, Math.max(-25, w.temperature ?? 12))),
    fogPct: Math.min(100, Math.max(0, derivedFog)),
    thunderPct: Math.min(100, Math.max(0, derivedThunder)),
    kpIndex: Math.round(Math.min(9, Math.max(0, w.kpIndex ?? 1.5)) * 10) / 10,
    period: !w.isDay ? 'night' : ['calm-sun', 'morning-fog'].includes(presetId) ? 'dawn' : 'day',
  };
}

function deriveSimulatedWeather(controls, baseLocation) {
  if (controls.presetId) {
    const preset = SIMULATION_PRESETS.find((item) => item.id === controls.presetId);
    if (preset) {
      const overrides = {
        weatherCode: preset.weather.weatherCode,
        kpIndex: controls.kpIndex,
        isDay: controls.period !== 'night',
        snowDepthCm: controls.snowDepthCm,
      };
      if (controls.season) {
        overrides.season = controls.season;
      }
      return createSimulationWeather(preset.id, overrides);
    }
  }

  const windSpeed = controls.windSpeed;
  const rain = controls.rain;
  const hail = Math.round((controls.hailPct / 100) * 100) / 100;
  const snowfall = controls.snowfall;
  const snowDepthCm = Math.round(Math.min(80, Math.max(0, controls.snowDepthCm ?? 0)));
  const temperature = controls.temperature;
  const fogPct = controls.fogPct;
  const thunderPct = controls.thunderPct;
  const kpIndex = controls.kpIndex;
  const isDay = controls.period !== 'night';

  let cloudCover = 14;
  if (thunderPct >= 30 || hail >= 0.3) {
    cloudCover = Math.min(100, Math.round(78 + Math.max(thunderPct, controls.hailPct) * 0.22));
  } else if (rain > 0) {
    cloudCover = Math.min(100, Math.round(68 + Math.min(1, rain / 10) * 32));
  } else if (snowfall > 0) {
    cloudCover = Math.min(100, Math.round(58 + Math.min(1, snowfall / 4) * 38));
  } else if (fogPct >= 25) {
    cloudCover = Math.min(96, Math.round(45 + fogPct * 0.5));
  } else if (windSpeed >= 22) {
    cloudCover = Math.min(92, Math.round(35 + windSpeed * 0.8));
  }

  const visibility =
    fogPct > 0
      ? Math.round(Math.max(120, 2200 * Math.pow(1 - fogPct / 100, 1.7) + 120))
      : rain >= 10
        ? 3800
        : snowfall >= 2
          ? 2600
          : 18000;

  const humidity = Math.min(
    99,
    Math.max(
      28,
      Math.round(
        50 +
          fogPct * 0.48 +
          Math.min(34, rain * 4.5 + snowfall * 7 + (thunderPct / 100) * 18) -
          (temperature >= 26 && rain === 0 && fogPct < 15 ? (temperature - 24) * 2.2 : 0)
      )
    )
  );

  const windChillOffset =
    temperature <= 10 && windSpeed >= 10 ? Math.min(9, windSpeed * 0.14) : 0;
  const apparentTemperature = Math.round((temperature - windChillOffset) * 10) / 10;

  const pressure = Math.round(
    1020 -
      (thunderPct / 100) * 26 -
      hail * 14 -
      Math.min(12, rain * 0.8) -
      Math.min(10, windSpeed * 0.16)
  );

  return createSimulationWeather(SIMULATION_PRESETS[0].id, {
    locationName: 'Orų laboratorija',
    country: 'Simuliacija',
    lat: baseLocation?.lat ?? 55.9349,
    lon: baseLocation?.lon ?? 23.3137,
    isDay,
    season: controls.season || 'auto',
    temperature,
    apparentTemperature,
    humidity,
    visibility,
    cloudCover,
    pressure,
    windSpeed,
    windGusts: Math.round(windSpeed * (windSpeed > 25 ? 1.55 : 1.35)),
    windDirection: 255,
    rain,
    snowfall,
    snowDepthCm,
    hail,
    cape: Math.round(Math.max((thunderPct / 100) * 2100, hail * 1400)),
    thunderOverride: thunderPct / 100,
    kpIndex,
    geomagneticLabelLt: getGeomagneticLabelLt(kpIndex),
  });
}

function formatHourShort(timestamp) {
  if (!timestamp) return '';
  const match = String(timestamp).match(/T(\d{2}:\d{2})/);
  return match ? match[1] : '';
}

function DesktopCenterOverlay({
  readoutRef,
  weather,
  profile,
  isPlaying,
  mode,
  activePresetLabel,
  clockText,
}) {
  const { t } = useLanguage();
  const title =
    mode === 'simulation' && activePresetLabel
      ? activePresetLabel
      : weather?.locationName || 'Šiauliai';
  const conditionText = weather?.conditionLabel || 'Gyvi orai';
  const tempText =
    typeof weather?.temperature === 'number'
      ? `${weather.temperature.toFixed(1)}°`
      : '--°';
  const feelsRounded =
    typeof weather?.apparentTemperature === 'number'
      ? `${Math.round(weather.apparentTemperature)}°`
      : null;
  const windText =
    typeof weather?.windSpeed === 'number'
      ? `${weather.windSpeed.toFixed(1)} km/h`
      : '0.0 km/h';
  const kp = typeof profile?.kpIndex === 'number' ? profile.kpIndex : weather?.kpIndex ?? 1.5;
  const seasonLabel =
    profile?.seasonLabelLt ||
    weather?.seasonLabelLt ||
    getSeasonLabelFallback(profile?.season || weather?.season);
  const surfaceWhisper = getNotableSurfaceWhisper(weather, profile);

  return (
    <section
      ref={readoutRef}
      className="desktop-center-overlay"
      aria-label={t('Centrinis atmosferos rodiklis')}
    >
      <div className="desktop-center-eyebrow">
        {t(title)} · {t(conditionText)}
        {seasonLabel ? ` · ${t(seasonLabel)}` : ''} · <span className="tabular">{t(clockText)}</span>
      </div>

      <div className="desktop-center-temp">{tempText}</div>

      <div className="desktop-center-whisper">
        {isPlaying && (
          <span
            className="desktop-center-pulse-dot"
            aria-label={t('Atmosfera groja')}
          />
        )}
        {feelsRounded && <span className="tabular">{t('Jaučiasi')} {feelsRounded}</span>}
        {feelsRounded && (
          <span className="desktop-center-sep" aria-hidden="true">
            ·
          </span>
        )}
        {surfaceWhisper && (
          <>
            <span className="tabular">{t(surfaceWhisper)}</span>
            <span className="desktop-center-sep" aria-hidden="true">
              ·
            </span>
          </>
        )}
        <span className="tabular">{t('Vėjas')} {windText}</span>
        {isPlaying && profile?.soundLabelLt && <>
          <span className="desktop-center-sep" aria-hidden="true">·</span>
          <span>{t(profile.soundLabelLt)}</span>
        </>}
        {kp >= 4 && (
          <>
            <span className="desktop-center-sep" aria-hidden="true">
              ·
            </span>
            <span className="desktop-center-kp tabular">Kp {kp.toFixed(1)}</span>
          </>
        )}
      </div>
      {mode !== 'simulation' && <WeatherCredit />}
    </section>
  );
}

function DesktopHud({ weather, profile, isPlaying, mode, activePresetLabel, status }) {
  const { t } = useLanguage();
  const title =
    mode === 'simulation' && activePresetLabel
      ? activePresetLabel
      : weather?.locationName || 'Šiauliai';
  const tempText =
    typeof weather?.temperature === 'number'
      ? `${weather.temperature.toFixed(1)}°`
      : '--°';
  const conditionText = weather?.conditionLabel || 'Gyvi orai';
  const kp = typeof profile?.kpIndex === 'number' ? profile.kpIndex : weather?.kpIndex ?? 1.5;

  const chips = useMemo(() => {
    const raw = Array.isArray(profile?.activePhenomena) ? profile.activePhenomena : [];
    const active = raw
      .filter((item) => item.active || (item.intensity ?? 0) >= 0.1)
      .sort((a, b) => (b.intensity ?? 0) - (a.intensity ?? 0))
      .slice(0, 3)
      .map((item) => ({
        id: item.id,
        label: item.labelLt || item.id,
        kind: getHudPhenomenonKind(item.id),
      }));

    if (kp >= 4 && !active.some((item) => item.id === 'geomagnetic')) {
      active.push({
        id: 'kp-alert',
        label: `Kp ${kp.toFixed(1)}`,
        kind: 'kind-geomagnetic',
      });
    }
    return active;
  }, [profile, kp]);

  const statusDotClass =
    mode === 'simulation'
      ? 'status-dot is-simulation'
      : mode === 'forecast'
        ? 'status-dot is-forecast'
        : 'status-dot';

  return (
    <aside className="desktop-hud" aria-label={t('Darbalaukio orų ir garso rodiklis')}>
      <div className="desktop-hud-top">
        <div className="desktop-hud-place">
          <div className="desktop-hud-city-row">
            <span className={statusDotClass} aria-hidden="true" />
            <span className="desktop-hud-city">{t(title)}</span>
          </div>
          <span className="desktop-hud-cond">{t(conditionText)}{status && <><br />{status}</>}</span>
        </div>
        <span className="desktop-hud-temp">{tempText}</span>
      </div>

      <div className="desktop-hud-divider" />

      <div className="desktop-hud-music">
        <div className="desktop-hud-music-left">
          <span
            className={`desktop-hud-audio-dot ${isPlaying ? 'is-playing' : ''}`}
            aria-hidden="true"
          />
          <IconWaveSine size={14} stroke={1.8} />
          <span className="desktop-hud-scene">{t(profile?.soundLabelLt || status)}</span>
        </div>
        <span className="desktop-hud-period">{t(profile?.periodLabelLt)}</span>
      </div>

      {chips.length > 0 && (
        <div className="desktop-hud-chips">
          {chips.map((chip) => (
            <span key={chip.id} className={`desktop-hud-chip ${chip.kind}`}>
              <span className="desktop-hud-chip-dot" aria-hidden="true" />
              <span>{t(chip.label)}</span>
            </span>
          ))}
        </div>
      )}
      {mode !== 'simulation' && <WeatherCredit />}
    </aside>
  );
}

export default function App() {
  const readoutRef = useRef(null);
  const { t, language, setLanguage } = useLanguage();
  const desktopConfig = useMemo(() => parseDesktopConfig(), []);
  const { isDesktopApp, isSecondaryDisplay } = desktopConfig;

  const [desktopMode, setDesktopMode] = useState(desktopConfig.initialDesktopMode);
  const [preferredWallpaperView, setPreferredWallpaperView] = useState(
    desktopConfig.initialPreferredView
  );
  const [fpsLimit, setFpsLimit] = useState(isDesktopApp ? 30 : 60);
  // A native view waits for its own window's first visibility report.
  const [nativePaused, setNativePaused] = useState(() => hasNativeDesktopBridge());
  const [secondaryVisible, setSecondaryVisible] = useState(false);
  const [pageHidden, setPageHidden] = useState(() => document.hidden);
  const renderPaused = nativePaused || pageHidden;
  const allPaused = renderPaused && !secondaryVisible;

  useEffect(() => {
    const update = () => setPageHidden(document.hidden);
    document.addEventListener('visibilitychange', update);
    update();
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const [syncedState, setSyncedState] = useState(null);
  const [clockText, setClockText] = useState(formatLocalClock);

  const [selectedLocation, setSelectedLocation] = useState(loadSavedLocation);
  const [liveBundle, setLiveBundle] = useState(null);
  const [isLoadingWeather, setIsLoadingWeather] = useState(!isSecondaryDisplay);
  const [weatherError, setWeatherError] = useState('');

  const [mode, setMode] = useState('live');
  const [selectedForecastIndex, setSelectedForecastIndex] = useState(null);
  const [simControls, setSimControls] = useState(() =>
    controlsFromWeather(SIMULATION_PRESETS[0].weather, SIMULATION_PRESETS[0].id)
  );

  const [replayFrames, setReplayFrames] = useState([]);
  const [replayIndex, setReplayIndex] = useState(0);
  const replaying = mode === 'replay';
  const startReplay = useCallback(id => {
    const frames = id === 'history' ? liveBundle?.history : buildDemo(id);
    if (!frames?.length) return;
    setReplayFrames(frames);
    setReplayIndex(0);
    setSelectedForecastIndex(null);
    setMode('replay');
  }, [liveBundle]);

  const [activeTab, setActiveTab] = useState('forecast');
  const [isDockCollapsed, setIsDockCollapsed] = useState(false);
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const closeLocationModal = useCallback(() => setIsLocationModalOpen(false), []);
  const [isZenMode, setIsZenMode] = useState(false);
  const [zenCenteredView, setZenCenteredView] = useState(true);

  const [mixer, setMixer] = useState(DEFAULT_MIXER);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAudioStarting, setIsAudioStarting] = useState(false);
  const [lightningEvent, setLightningEvent] = useState(null);
  const [audioEngine, setAudioEngine] = useState(null);

  const lightningSeqRef = useRef(0);
  const visualsActive = useRef(!allPaused);
  visualsActive.current = !allPaused;
  const audioEngineRef = useRef(null);
  const bridgeHandlersRef = useRef({});

  // No clock updates on a hidden or text-free wallpaper.
  useEffect(() => {
    if (renderPaused || isSecondaryDisplay || (isDesktopApp && desktopMode === 'wallpaper-clean')) return;
    let timer;
    function tick() {
      setClockText(formatLocalClock());
      timer = window.setTimeout(tick, 60000 - Date.now() % 60000);
    }
    tick();
    return () => window.clearTimeout(timer);
  }, [renderPaused, isDesktopApp, isSecondaryDisplay, desktopMode]);

  const emitLightning = useCallback((payload = {}) => {
    if (!visualsActive.current) return;
    lightningSeqRef.current += 1;
    setLightningEvent({
      id: lightningSeqRef.current,
      intensity: payload.intensity ?? 0.9,
      xNorm: payload.xNorm ?? 0.18 + Math.random() * 0.64,
      timestamp: Date.now(),
    });
  }, []);

  // StrictMode-safe AudioEngine lifecycle (skipped entirely on secondary displays)
  useEffect(() => {
    if (isSecondaryDisplay) {
      return undefined;
    }

    const engine = new AudioEngine({
      onLightning: (event) => {
        emitLightning(event);
      },
    });
    audioEngineRef.current = engine;
    setAudioEngine(engine);

    return () => {
      engine.dispose();
      if (audioEngineRef.current === engine) {
        audioEngineRef.current = null;
      }
      setAudioEngine(null);
      setIsPlaying(false);
    };
  }, [emitLightning, isSecondaryDisplay]);

  // A slow response for a previous location must never replace the current one.
  const weatherRequest = useRef(0);
  const lastRequestAt = useRef(0);
  const retryWeather = useRef(false);
  const loadWeather = useCallback(async (location) => {
    const request = ++weatherRequest.current;
    lastRequestAt.current = Date.now();
    retryWeather.current = false;
    setIsLoadingWeather(true);
    try {
      const data = await fetchWeatherForLocation(location);
      if (request !== weatherRequest.current) return;
      setLiveBundle(data);
      setWeatherError('');
    } catch (err) {
      if (request !== weatherRequest.current) return;
      retryWeather.current = true;
      setWeatherError(
        err?.message?.startsWith('Nepavyko gauti orų duomenų (HTTP ') ? err.message :
          'Nepavyko gauti gyvų orų duomenų. Patikrinkite ryšį ir bandykite dar kartą.'
      );
    } finally {
      if (request === weatherRequest.current) setIsLoadingWeather(false);
    }
  }, []);

  useEffect(() => {
    if (isSecondaryDisplay) {
      return undefined;
    }
    setLiveBundle(null);
    setWeatherError('');
    loadWeather(selectedLocation);
    try {
      window.localStorage.setItem(
        STORAGE_LOCATION_KEY,
        JSON.stringify(selectedLocation)
      );
    } catch {
      // Ignore storage write issues
    }
    return undefined;
  }, [selectedLocation, loadWeather, isSecondaryDisplay]);

  useEffect(() => {
    if (isSecondaryDisplay || (allPaused && !isPlaying) || mode !== 'live') return;
    const refresh = (event) => {
      const wait = retryWeather.current ? 60000 : 15 * 60000;
      if (Date.now() - lastRequestAt.current >= wait ||
          (retryWeather.current && event?.type === 'online')) loadWeather(selectedLocation);
    };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('online', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
    };
  }, [selectedLocation, loadWeather, isSecondaryDisplay, mode, allPaused, isPlaying]);

  const activeWeather = useMemo(() => {
    if (isSecondaryDisplay) {
      return syncedState?.weather || FALLBACK_WEATHER;
    }
    if (mode === 'replay') return { ...replayFrames[replayIndex], replay: true };
    if (mode === 'simulation') {
      const weather = deriveSimulatedWeather(simControls, selectedLocation);
      return { ...weather, period: simControls.period, landscape: simulateLandscape(weather, simControls.durationDays) };
    }
    if (
      mode === 'forecast' &&
      selectedForecastIndex !== null &&
      liveBundle?.hourly?.[selectedForecastIndex]
    ) {
      return liveBundle.hourly[selectedForecastIndex];
    }
    return liveBundle?.current || {
      ...FALLBACK_WEATHER,
      locationName: selectedLocation?.name || 'Šiauliai',
      country: selectedLocation?.country || 'Lietuva',
      lat: selectedLocation?.lat ?? 55.9349,
      lon: selectedLocation?.lon ?? 23.3137,
    };
  }, [
    isSecondaryDisplay,
    syncedState,
    mode,
    replayFrames,
    replayIndex,
    simControls,
    selectedLocation,
    selectedForecastIndex,
    liveBundle,
  ]);

  const profile = useMemo(() => {
    if (isSecondaryDisplay && syncedState?.profile) {
      return syncedState.profile;
    }
    return mapWeatherToMusic(activeWeather);
  }, [isSecondaryDisplay, syncedState, activeWeather]);

  const effectiveLightningEvent = isSecondaryDisplay
    ? syncedState?.lightningEvent ?? null
    : lightningEvent;

  const effectiveIsPlaying = isSecondaryDisplay
    ? Boolean(syncedState?.isPlaying)
    : isPlaying;

  useEffect(() => {
    if (!isSecondaryDisplay) {
      audioEngine?.updateProfile(profile);
    }
  }, [audioEngine, profile, isSecondaryDisplay]);

  useEffect(() => {
    if (!isSecondaryDisplay) {
      audioEngine?.setMixer(mixer);
    }
  }, [audioEngine, mixer, isSecondaryDisplay]);

  const handleSetPlaying = useCallback(
    async (shouldPlay) => {
      if (isSecondaryDisplay) return;
      const engine = audioEngineRef.current;
      if (!engine) return;

      if (!shouldPlay) {
        engine.stop();
        setIsPlaying(false);
        return;
      }

      if (engine.isPlaying()) {
        setIsPlaying(true);
        return;
      }

      setIsAudioStarting(true);
      try {
        engine.setMixer(mixer);
        await engine.start(profile);
        setIsPlaying(engine.isPlaying());
      } catch {
        setIsPlaying(false);
      } finally {
        setIsAudioStarting(false);
      }
    },
    [isSecondaryDisplay, mixer, profile]
  );

  const handleTogglePlay = useCallback(async () => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    await handleSetPlaying(!engine.isPlaying());
  }, [handleSetPlaying]);

  const handleSelectLocation = useCallback((loc) => {
    setSelectedLocation(loc);
    setMode('live');
    setSelectedForecastIndex(null);
  }, []);

  const handleRefreshWeather = useCallback(() => {
    loadWeather(selectedLocation);
    if (mode !== 'live') {
      setMode('live');
      setSelectedForecastIndex(null);
    }
  }, [loadWeather, selectedLocation, mode]);

  const handleSelectForecastIndex = useCallback((index) => {
    if (index === null) {
      setMode('live');
      setSelectedForecastIndex(null);
    } else {
      setMode('forecast');
      setSelectedForecastIndex(index);
    }
  }, []);

  const handleMixerChange = useCallback((channel, value) => {
    setMixer((prev) => ({
      ...prev,
      [channel]: Math.max(0, Math.min(1, value)),
    }));
  }, []);

  const handleResetMixer = useCallback(() => {
    setMixer(DEFAULT_MIXER);
  }, []);

  const handleEnterLiveMode = useCallback(() => {
    setMode('live');
    setSelectedForecastIndex(null);
  }, []);

  const handleEnterSimulationMode = useCallback(() => {
    setMode('simulation');
    setSelectedForecastIndex(null);
  }, []);

  const handleSelectPreset = useCallback((presetId) => {
    const preset = SIMULATION_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setSimControls(controlsFromWeather(preset.weather, preset.id));
    setMode('simulation');
    setSelectedForecastIndex(null);
  }, []);

  const handleSimControlChange = useCallback((key, value) => {
    setMode('simulation');
    const keepPresetKeys = key === 'period' || key === 'kpIndex' || key === 'season' || key === 'snowDepthCm' || key === 'durationDays';
    setSimControls((prev) => ({
      ...prev,
      presetId: keepPresetKeys ? prev.presetId : null,
      [key]: value,
    }));
  }, []);

  const handleTriggerThunder = useCallback(
    (intensity = 0.9) => {
      const engine = audioEngineRef.current;
      const beforeSeq = lightningSeqRef.current;
      engine?.triggerThunder(intensity);
      if (lightningSeqRef.current === beforeSeq) {
        emitLightning({ intensity });
      }
    },
    [emitLightning]
  );

  const handleSelectDesktopView = useCallback((view) => {
    const normalized = normalizeWallpaperView(view);
    setPreferredWallpaperView(normalized);
    postToNative({ type: 'setDesktopView', view: normalized });
  }, []);

  const handleExitDesktopControl = useCallback(() => {
    setIsLocationModalOpen(false);
    setDesktopMode(preferredWallpaperView);
    postToNative({ type: 'exitControl' });
  }, [preferredWallpaperView]);

  const handleApplySyncedState = useCallback((jsonOrObj) => {
    try {
      const parsed =
        typeof jsonOrObj === 'string' ? JSON.parse(jsonOrObj) : jsonOrObj;
      if (!parsed || typeof parsed !== 'object') return;
      setSyncedState(parsed);
    } catch {
      // Ignore malformed sync payload
    }
  }, []);

  // Keyboard shortcuts: Escape exits Zen mode in browser, or exits Control mode in macOS desktop app
  useEffect(() => {
    if (replaying) {
      const onEscape = event => {
        if (event.key === 'Escape') handleEnterLiveMode();
      };
      window.addEventListener('keydown', onEscape);
      return () => window.removeEventListener('keydown', onEscape);
    }
    if (isDesktopApp) {
      if (desktopMode !== 'control' || isLocationModalOpen) return undefined;
      const onKeyDown = (event) => {
        if (event.key === 'Escape') {
          handleExitDesktopControl();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }

    if (!isZenMode) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsZenMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktopApp, desktopMode, isLocationModalOpen, isZenMode, handleExitDesktopControl, replaying, handleEnterLiveMode]);

  // Keep latest handlers accessible to window.__oraiDesktop bridge
  bridgeHandlersRef.current = {
    togglePlay: () => handleTogglePlay(),
    setPlaying: (shouldPlay) => handleSetPlaying(Boolean(shouldPlay)),
    setDesktopMode: (nextMode) => {
      if (isSecondaryDisplay) {
        setDesktopMode('wallpaper-clean');
        return;
      }
      const normalized = normalizeDesktopMode(nextMode);
      setDesktopMode(normalized);
      if (normalized !== 'control') {
        // A native preset and a display change may arrive in the same turn.
        setMode(current => current === 'replay' ? 'live' : current);
        setPreferredWallpaperView(normalized);
        setIsLocationModalOpen(false);
      }
    },
    selectLiveWeather: () => handleEnterLiveMode(),
    selectPreset: (presetId) => handleSelectPreset(presetId),
    setFpsLimit: (fps) => {
      const numeric = Number(fps);
      if (Number.isFinite(numeric)) {
        setFpsLimit(Math.max(10, Math.min(isDesktopApp ? 30 : 60, Math.round(numeric))));
      }
    },
    setRenderPaused: (paused, otherDisplayVisible) => {
      setNativePaused(Boolean(paused));
      setSecondaryVisible(Boolean(otherDisplayVisible));
    },
    applySyncedState: (jsonOrObj) => handleApplySyncedState(jsonOrObj),
  };

  useEffect(() => {
    window.__oraiDesktop = {
      setLanguage,
      togglePlay: () => bridgeHandlersRef.current.togglePlay?.(),
      setPlaying: (shouldPlay) => bridgeHandlersRef.current.setPlaying?.(shouldPlay),
      setDesktopMode: (nextMode) => bridgeHandlersRef.current.setDesktopMode?.(nextMode),
      selectLiveWeather: () => bridgeHandlersRef.current.selectLiveWeather?.(),
      selectPreset: (presetId) => bridgeHandlersRef.current.selectPreset?.(presetId),
      setFpsLimit: (fps) => bridgeHandlersRef.current.setFpsLimit?.(fps),
      setRenderPaused: (paused, otherVisible) => bridgeHandlersRef.current.setRenderPaused?.(paused, otherVisible),
      applySyncedState: (jsonOrObj) => bridgeHandlersRef.current.applySyncedState?.(jsonOrObj),
    };

    if (isDesktopApp) {
      postToNative({ type: 'ready' });
    }

    return () => {
      delete window.__oraiDesktop;
    };
  }, [isDesktopApp, setLanguage]);

  // With audio off the sound generator has no thunder clock. Share these
  // events over the same bridge, so the other displays flash in sync.
  const storm = profile.thunderIntensity;
  useEffect(() => {
    if (isSecondaryDisplay || allPaused || isPlaying || storm < 0.4) return;
    let timer;
    const schedule = () => {
      timer = window.setTimeout(() => {
        emitLightning({ intensity: storm * (0.64 + Math.random() * 0.33) });
        schedule();
      }, (6500 + Math.random() * 16000) / storm);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [isSecondaryDisplay, allPaused, isPlaying, storm, emitLightning]);

  useEffect(() => {
    if (isDesktopApp && !isSecondaryDisplay) postToNative({ type: 'language', language });
  }, [language, isDesktopApp, isSecondaryDisplay]);

  const waiting = activeWeather.source === 'pending';
  let status = '';
  if (waiting) {
    status = t(weatherError ? 'Orai nepasiekiami' : 'Kraunami orai');
  } else if (replaying) {
    status = activeWeather.source === 'history'
      ? `${t('Istorija')} · ${activeWeather.timestamp.slice(0, 10)}`
      : language === 'en' ? `Simulation · Day ${replayIndex + 1}` : `Simuliacija · ${replayIndex + 1} diena`;
  } else if (mode === 'forecast') {
    status = `${t('Prognozė')} ${formatHourShort(activeWeather.timestamp)}`;
  } else if (mode === 'live' && weatherError) {
    const hour = formatHourShort(activeWeather.timestamp);
    status = language === 'en' ? `Last update ${hour}` : `Duomenys iš ${hour} val.`;
  }

  // Outbound native Menu Bar state updates (primary display only)
  useEffect(() => {
    if (!isDesktopApp || isSecondaryDisplay) return;
    postToNative({
      type: 'state',
      isPlaying,
      locationName: t(activeWeather?.locationName || 'Šiauliai'),
      temperature: activeWeather?.temperature ?? null,
      conditionLabel: status || t(activeWeather?.conditionLabel || ''),
      soundLabelLt: !status && isPlaying ? t(profile.soundLabelLt) : '',
      source: replaying ? 'simulation' : mode,
      presetId: mode === 'simulation' ? simControls.presetId : null,
      desktopMode,
      seasonLabelLt: waiting ? '' : t(profile?.seasonLabelLt || activeWeather?.seasonLabelLt || ''),
      surfaceCoverLabelLt: waiting ? '' :
        t(profile?.surfaceCoverLabelLt || activeWeather?.surfaceCoverLabelLt || ''),
    });
  }, [
    isDesktopApp,
    isSecondaryDisplay,
    isPlaying,
    t,
    status,
    waiting,
    activeWeather?.locationName,
    activeWeather?.temperature,
    activeWeather?.conditionLabel,
    activeWeather?.seasonLabelLt,
    activeWeather?.surfaceCoverLabelLt,
    profile.soundLabelLt,
    profile?.seasonLabelLt,
    profile?.surfaceCoverLabelLt,
    mode,
    simControls.presetId,
    desktopMode,
  ]);

  // Outbound secondary monitor state sync (primary display only; secondary stays clean)
  useEffect(() => {
    if (!isDesktopApp || isSecondaryDisplay) return;
    postToNative({
      type: 'syncSecondary',
      snapshot: {
        weather: activeWeather,
        profile,
        lightningEvent,
        isPlaying,
        desktopView: 'wallpaper-clean',
      },
    });
  }, [
    isDesktopApp,
    isSecondaryDisplay,
    activeWeather,
    profile,
    lightningEvent,
    isPlaying,
  ]);

  const selectedForecastLabel = useMemo(() => {
    if (mode !== 'forecast' || selectedForecastIndex === null) return '';
    return formatHourShort(liveBundle?.hourly?.[selectedForecastIndex]?.timestamp);
  }, [mode, selectedForecastIndex, liveBundle]);

  const activePresetLabel = useMemo(() => {
    if (mode !== 'simulation') return '';
    const preset = SIMULATION_PRESETS.find((item) => item.id === simControls.presetId);
    return preset ? preset.label : 'Orų laboratorija';
  }, [mode, simControls.presetId]);

  const isDayTheme = Boolean(activeWeather?.isDay);
  const placeClock = mode === 'simulation' ? profile.periodLabelLt :
    Number.isFinite(activeWeather.utcOffsetSeconds)
      ? new Date(Date.now() + activeWeather.utcOffsetSeconds * 1000).toISOString().slice(11, 16)
      : clockText;
  const isWallpaperClean = isSecondaryDisplay || (isDesktopApp && desktopMode === 'wallpaper-clean');
  const isWallpaperCenter = !isSecondaryDisplay && isDesktopApp && desktopMode === 'wallpaper-center';
  const isWallpaperHud = !isSecondaryDisplay && isDesktopApp && desktopMode === 'wallpaper-hud';
  const isDesktopControl = !isSecondaryDisplay && isDesktopApp && desktopMode === 'control';
  const showStudioUi = !isDesktopApp || isDesktopControl;
  const showBrowserZenCenter = !isDesktopApp && isZenMode && zenCenteredView;

  return (
    <div
      data-paused={renderPaused}
      className={`app-root ${isDayTheme ? 'theme-day' : 'theme-night'} ${isZenMode || isWallpaperClean || isWallpaperCenter ? 'zen-mode' : ''} ${isDesktopControl ? 'desktop-control' : ''}`}
    >
      <WeatherCanvas
        readoutRef={readoutRef}
        weather={activeWeather}
        profile={profile}
        audioEngine={isSecondaryDisplay ? null : audioEngine}
        isPlaying={effectiveIsPlaying}
        lightningEvent={effectiveLightningEvent}
        fpsLimit={fpsLimit}
        renderPaused={renderPaused}
      />

      {showStudioUi && !isZenMode && !replaying && <div className="app-scrim" aria-hidden="true" />}
      {replaying && (
        <LandscapeReplay
          frame={activeWeather}
          index={replayIndex}
          length={replayFrames.length}
          suspended={renderPaused}
          onSeek={setReplayIndex}
          onExit={handleEnterLiveMode}
          sound={isPlaying}
          onSound={handleTogglePlay}
        />
      )}

      {waiting && (isWallpaperCenter || showBrowserZenCenter || isWallpaperHud) && (
        <div ref={isWallpaperHud ? null : readoutRef} className={isWallpaperHud ? 'desktop-hud' : 'desktop-center-overlay'} role="status">
          <span className="desktop-center-eyebrow">{t(activeWeather.locationName)} · {status}</span>
        </div>
      )}

      {!waiting && (isWallpaperCenter || showBrowserZenCenter) && (
        <DesktopCenterOverlay
          readoutRef={readoutRef}
          weather={activeWeather}
          profile={profile}
          isPlaying={effectiveIsPlaying}
          mode={mode}
          activePresetLabel={activePresetLabel}
          clockText={status || placeClock}
        />
      )}

      {!waiting && isWallpaperHud && (
        <DesktopHud
          status={status}
          weather={activeWeather}
          profile={profile}
          isPlaying={effectiveIsPlaying}
          mode={mode}
          activePresetLabel={activePresetLabel}
        />
      )}

      {showStudioUi && !replaying && (
        <>
          {!isDesktopApp && isZenMode ? (
            <div className="zen-controls">
              <div
                className="desktop-view-switch glass-surface"
                role="group"
                aria-label={t('Fokusavimo rodinys')}
              >
                <button
                  type="button"
                  className={`desktop-view-btn ${!zenCenteredView ? 'is-active' : ''}`}
                  onClick={() => setZenCenteredView(false)}
                  title={t('Tik švari vizualizacija')}
                >
                  <IconEyeOff size={14} stroke={1.8} />
                  <span>{t('Švari')}</span>
                </button>
                <button
                  type="button"
                  className={`desktop-view-btn ${zenCenteredView ? 'is-active' : ''}`}
                  onClick={() => setZenCenteredView(true)}
                  title={t('Centrinis vaizdas')}
                >
                  <IconFocusCentered size={14} stroke={1.8} />
                  <span>{t('Centrinis')}</span>
                </button>
              </div>

              <button
                type="button"
                className="icon-pill-btn icon-only glass-surface"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? t('Pristabdyti atmosferą') : t('Groti atmosferą')}
                title={isPlaying ? t('Pristabdyti atmosferą') : t('Groti atmosferą')}
              >
                {isPlaying ? (
                  <IconPlayerPause size={17} stroke={1.9} />
                ) : (
                  <IconPlayerPlay size={17} stroke={1.9} />
                )}
              </button>

              <button
                type="button"
                className="icon-pill-btn glass-surface"
                onClick={() => setIsZenMode(false)}
                aria-label={t('Išjungti fokusavimo režimą')}
              >
                <IconMinimize size={16} stroke={1.8} />
                <span>{t('Grąžinti valdiklius')}</span>
              </button>
            </div>
          ) : (
            <div className="app-shell">
              <TopBar
                weatherStatus={status}
                locationName={
                  mode === 'simulation'
                    ? selectedLocation?.name || 'Šiauliai'
                    : activeWeather?.locationName
                }
                temperature={activeWeather?.temperature}
                mode={mode}
                selectedForecastLabel={selectedForecastLabel}
                isLoading={isLoadingWeather}
                onOpenLocationModal={() => setIsLocationModalOpen(true)}
                onRefreshWeather={handleRefreshWeather}
                onToggleZen={() => setIsZenMode(true)}
                isDesktopControl={isDesktopControl}
                preferredWallpaperView={preferredWallpaperView}
                onSelectDesktopView={handleSelectDesktopView}
                onExitDesktopControl={handleExitDesktopControl}
              />

              {mode === 'live' && weatherError && (
                <div className="error-banner" role="alert">
                  <span>{t(weatherError)}</span>
                  <button
                    type="button"
                    className="error-retry-btn"
                    onClick={() => loadWeather(selectedLocation)}
                  >
                    {t('Bandyti dar kartą')}
                  </button>
                </div>
              )}

              {waiting ? (
                <div className="transport-hero-wrap" role="status">{status}</div>
              ) : <TransportHero
                weather={activeWeather}
                profile={profile}
                isPlaying={isPlaying}
                isAudioStarting={isAudioStarting}
                onTogglePlay={handleTogglePlay}
                mode={mode}
                activePresetLabel={activePresetLabel}
                clockText={status || placeClock}
              />}

              <StudioDock
                suspended={renderPaused}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                isCollapsed={isDockCollapsed}
                onToggleCollapse={() => setIsDockCollapsed((prev) => !prev)}
                mode={mode}
                currentWeather={liveBundle?.current || activeWeather}
                history={liveBundle?.history}
                weatherPending={isLoadingWeather}
                onReplay={startReplay}
                hourlyForecast={liveBundle?.hourly || []}
                selectedForecastIndex={selectedForecastIndex}
                onSelectForecastIndex={handleSelectForecastIndex}
                mixer={mixer}
                onMixerChange={handleMixerChange}
                onResetMixer={handleResetMixer}
                audioEngine={audioEngine}
                isPlaying={isPlaying}
                profile={profile}
                onTriggerThunder={handleTriggerThunder}
                activePresetId={simControls.presetId}
                simControls={simControls}
                onEnterLiveMode={handleEnterLiveMode}
                onEnterSimulationMode={handleEnterSimulationMode}
                onSelectPreset={handleSelectPreset}
                onSimControlChange={handleSimControlChange}
              />
            </div>
          )}

          <LocationModal
            isOpen={isLocationModalOpen}
            currentLocation={selectedLocation}
            onClose={closeLocationModal}
            onSelectLocation={handleSelectLocation}
          />
        </>
      )}
    </div>
  );
}
