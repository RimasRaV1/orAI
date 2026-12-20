import { useLanguage } from '../lang/Language.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import {
  IconClock,
  IconAdjustmentsHorizontal,
  IconFlask,
  IconBolt,
  IconWind,
  IconDroplet,
  IconDroplets,
  IconDropletHalf2,
  IconSnowflake,
  IconTemperatureSnow,
  IconDiamond,
  IconMist,
  IconMusic,
  IconRipple,
  IconFeather,
  IconVolume,
  IconSun,
  IconSunHigh,
  IconMoon,
  IconCloud,
  IconCloudRain,
  IconCloudStorm,
  IconCloudSnow,
  IconCloudFog,
  IconPlanet,
  IconChevronDown,
  IconChevronUp,
  IconRotateClockwise,
} from '@tabler/icons-react';
import { ReplayOptions } from './LandscapeReplay.jsx';
import { PERIODS } from '../audio/soundscape.js';
import { SIMULATION_PRESETS } from '../services/weatherApi.js';
import { mapWeatherToMusic } from '../audio/weatherToMusic.js';

function getWeatherIcon(code, isDay) {
  const numeric = Number(code ?? 0);
  if (numeric >= 95) return IconCloudStorm;
  if ((numeric >= 71 && numeric <= 77) || numeric === 85 || numeric === 86) {
    return IconCloudSnow;
  }
  if ((numeric >= 51 && numeric <= 67) || (numeric >= 80 && numeric <= 82)) {
    return IconCloudRain;
  }
  if (numeric === 45 || numeric === 48) return IconCloudFog;
  if (numeric >= 2 && numeric <= 3) return IconCloud;
  return isDay ? IconSun : IconMoon;
}

function getPresetIcon(presetId) {
  switch (presetId) {
    case 'calm-sun':
      return IconSun;
    case 'summer-heat':
      return IconSunHigh;
    case 'morning-fog':
      return IconCloudFog;
    case 'fine-drizzle':
      return IconMist;
    case 'heavy-downpour':
      return IconDroplets;
    case 'freezing-rain':
      return IconDropletHalf2;
    case 'hail-squall':
      return IconDiamond;
    case 'arctic-freeze':
      return IconTemperatureSnow;
    case 'geomagnetic-aurora':
      return IconPlanet;
    case 'night-storm':
      return IconCloudStorm;
    case 'breezy-coast':
      return IconWind;
    case 'gentle-rain':
      return IconDroplet;
    case 'frost-snow':
      return IconSnowflake;
    default:
      return IconCloud;
  }
}

function getPresetAccentClass(presetId) {
  if (presetId === 'geomagnetic-aurora') return 'preset-aurora';
  if (presetId === 'summer-heat') return 'preset-heat';
  return '';
}

function formatPresetBadge(preset) {
  if (preset.id === 'geomagnetic-aurora' && typeof preset.weather?.kpIndex === 'number') {
    return `Kp ${preset.weather.kpIndex.toFixed(1)}`;
  }
  const t = preset.weather?.temperature;
  if (typeof t !== 'number' || Number.isNaN(t)) return '--';
  const rounded = Math.round(t);
  return `${rounded > 0 ? '+' : ''}${rounded}°C`;
}

function formatHourLabel(timestamp, language) {
  if (!timestamp) return '--:--';
  const str = String(timestamp);
  const match = str.match(/T(\d{2}:\d{2})/);
  if (match) return match[1];
  const date = new Date(str);
  if (!Number.isNaN(date.getTime())) {
    return date.toLocaleTimeString(language === 'en' ? 'en-GB' : 'lt-LT', { hour: '2-digit', minute: '2-digit' });
  }
  return str.slice(11, 16) || '--:--';
}

const SEASON_OPTIONS = [
  { id: 'auto', label: 'Auto' },
  { id: 'winter', label: 'Žiema' },
  { id: 'spring', label: 'Pavasaris' },
  { id: 'summer', label: 'Vasara' },
  { id: 'autumn', label: 'Ruduo' },
];

const MIXER_CHANNELS = [
  { key: 'master', label: 'Bendras garsas', icon: IconVolume },
  { key: 'wind', label: 'Vėjas ir medžiai', icon: IconWind },
  { key: 'water', label: 'Ežeras', icon: IconRipple },
  { key: 'wildlife', label: 'Paukščiai ir varlės', icon: IconFeather, cls: 'channel-wildlife' },
  { key: 'rain', label: 'Lietus ir dulksna', icon: IconDroplet },
  { key: 'ice', label: 'Sniegas ir ledas', icon: IconSnowflake },
  { key: 'thunder', label: 'Griaustinis', icon: IconBolt, cls: 'channel-thunder' },
  { key: 'music', label: 'Pianinas', icon: IconMusic, cls: 'channel-piano' },
];

export default function StudioDock({
  suspended,
  activeTab,
  onTabChange,
  isCollapsed,
  onToggleCollapse,
  mode,
  currentWeather,
  history,
  weatherPending,
  onReplay,
  hourlyForecast,
  selectedForecastIndex,
  onSelectForecastIndex,
  mixer,
  onMixerChange,
  onResetMixer,
  audioEngine,
  isPlaying,
  profile,
  onTriggerThunder,
  activePresetId,
  simControls,
  onEnterLiveMode,
  onEnterSimulationMode,
  onSelectPreset,
  onSimControlChange,
}) {
  const { t, language } = useLanguage();
  const [levels, setLevels] = useState({});

  useEffect(() => {
    if (suspended || isCollapsed || activeTab !== 'mixer') return;
    if (!isPlaying || !audioEngine) {
      setLevels({});
      return;
    }
    const poll = () => {
      const data = audioEngine.getAnalyserData();
      setLevels({ ...data.layerLevels, master: Math.sqrt(data.rms * 2.8) });
    };
    poll();
    const timer = window.setInterval(poll, 80);
    return () => window.clearInterval(timer);
  }, [suspended, isCollapsed, activeTab, audioEngine, isPlaying]);

  const hourlyEntries = useMemo(() => {
    if (!Array.isArray(hourlyForecast)) return [];
    return hourlyForecast.slice(0, 24).map((item, index) => {
      const mapped = mapWeatherToMusic(item);
      return {
        index,
        weather: item,
        hourLabel: formatHourLabel(item.timestamp, language),
        energyPct: Math.max(10, Math.round((mapped.stormEnergy ?? 0) * 100)),
      };
    });
  }, [hourlyForecast, language]);

  const currentEnergyPct = useMemo(() => {
    if (!currentWeather) return 20;
    const mapped = mapWeatherToMusic(currentWeather);
    return Math.max(10, Math.round((mapped.stormEnergy ?? 0) * 100));
  }, [currentWeather]);

  const canShowThunderTrigger =
    mode === 'simulation' || (profile?.thunderIntensity ?? 0) >= 0.1;

  const CurrentIcon = getWeatherIcon(
    currentWeather?.weatherCode,
    currentWeather?.isDay ?? true
  );

  return (
    <section
      className={`studio-dock glass-surface ${isCollapsed ? 'is-collapsed' : ''}`}
      aria-label={t('Studijos valdymo skydelis')}
    >
      <div className="dock-header">
        <div className="dock-tabs" role="tablist" aria-label={t('Valdymo skiltys')}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'forecast'}
            className={`dock-tab ${activeTab === 'forecast' ? 'is-active' : ''}`}
            onClick={() => {
              onTabChange('forecast');
              if (isCollapsed) onToggleCollapse();
            }}
          >
            <IconClock size={16} stroke={1.8} />
            <span>{t('Prognozė (24 val.)')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mixer'}
            className={`dock-tab ${activeTab === 'mixer' ? 'is-active' : ''}`}
            onClick={() => {
              onTabChange('mixer');
              if (isCollapsed) onToggleCollapse();
            }}
          >
            <IconAdjustmentsHorizontal size={16} stroke={1.8} />
            <span>{t('Mikseris')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'lab'}
            className={`dock-tab ${activeTab === 'lab' ? 'is-active' : ''}`}
            onClick={() => {
              onTabChange('lab');
              if (isCollapsed) onToggleCollapse();
            }}
          >
            <IconFlask size={16} stroke={1.8} />
            <span>{t('Orų laboratorija')}</span>
          </button>
        </div>

        <div className="dock-header-right">
          <span className="dock-hint">
            {mode === 'simulation'
              ? t('Laboratorijos režimas')
              : mode === 'forecast'
                ? t('Klausoma prognozės valanda')
                : t('Gyvas atmosferos srautas')}
          </span>
          <button
            type="button"
            className="dock-collapse-btn"
            onClick={onToggleCollapse}
            title={isCollapsed ? t('Išskleisti studijos skydelį') : t('Sutraukti studijos skydelį')}
            aria-label={isCollapsed ? t('Išskleisti studijos skydelį') : t('Sutraukti studijos skydelį')}
          >
            {isCollapsed ? (
              <IconChevronUp size={17} stroke={1.9} />
            ) : (
              <IconChevronDown size={17} stroke={1.9} />
            )}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <div className="dock-body">
          {activeTab === 'forecast' && (
            <div>
              <div className="forecast-toolbar">
                <span className="forecast-caption">
                  {t('Pasirinkite bet kurią paros valandą, kad išgirstumėte jos atmosferą')}
                </span>
                {mode !== 'live' && (
                  <button
                    type="button"
                    className="secondary-pill-btn"
                    onClick={() => onSelectForecastIndex(null)}
                  >
                    {t('Grįžti į dabar')}
                  </button>
                )}
              </div>

              <div className="forecast-strip">
                <button
                  type="button"
                  className={`forecast-card ${mode === 'live' && selectedForecastIndex === null ? 'is-selected' : ''}`}
                  onClick={() => onSelectForecastIndex(null)}
                >
                  <span className="forecast-time">{t('Dabar')}</span>
                  <CurrentIcon size={20} stroke={1.7} />
                  <span className="forecast-temp">
                    {typeof currentWeather?.temperature === 'number'
                      ? `${Math.round(currentWeather.temperature)}°`
                      : '--'}
                  </span>
                  <span
                    className="forecast-energy-track"
                    title={`${t('Atmosferos energija')} ${currentEnergyPct}%`}
                  >
                    <span
                      className="forecast-energy-bar"
                      style={{ width: `${currentEnergyPct}%` }}
                    />
                  </span>
                </button>

                {hourlyEntries.map((entry) => {
                  const HourIcon = getWeatherIcon(
                    entry.weather.weatherCode,
                    entry.weather.isDay
                  );
                  const selected =
                    mode === 'forecast' && selectedForecastIndex === entry.index;
                  return (
                    <button
                      key={`${entry.weather.timestamp}-${entry.index}`}
                      type="button"
                      className={`forecast-card ${selected ? 'is-selected' : ''}`}
                      onClick={() => onSelectForecastIndex(entry.index)}
                      title={`${entry.hourLabel} - ${t(entry.weather.conditionLabel)}`}
                    >
                      <span className="forecast-time">{entry.hourLabel}</span>
                      <HourIcon size={20} stroke={1.7} />
                      <span className="forecast-temp">
                        {Math.round(entry.weather.temperature)}°
                      </span>
                      <span
                        className="forecast-energy-track"
                        title={`${t('Atmosferos energija')} ${entry.energyPct}%`}
                      >
                        <span
                          className="forecast-energy-bar"
                          style={{ width: `${entry.energyPct}%` }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'mixer' && (
            <div>
              <div className="mixer-grid">
                {MIXER_CHANNELS.map((ch) => {
                  const IconComp = ch.icon;
                  const value = mixer[ch.key] ?? 0.78;
                  const levelPct = Math.round(Math.max(0, Math.min(1, levels[ch.key] ?? 0)) * 100);
                  return (
                    <div key={ch.key} className={`mixer-channel ${ch.cls || ''}`}>
                      <div className="mixer-channel-head">
                        <span className="mixer-label" title={t(ch.label)}>
                          <IconComp size={14} stroke={1.8} />
                          <span>{t(ch.label)}</span>
                        </span>
                        <span className="mixer-val">{Math.round(value * 100)}%</span>
                      </div>

                      <div className="mixer-meter-track" aria-hidden="true">
                        <div
                          className="mixer-meter-bar"
                          style={{ width: `${levelPct}%` }}
                        />
                      </div>

                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round(value * 100)}
                        className="studio-slider"
                        aria-label={t(ch.label)}
                        onChange={(event) =>
                          onMixerChange(ch.key, Number(event.target.value) / 100)
                        }
                      />
                    </div>
                  );
                })}
              </div>

              <div className="mixer-footer">
                <button
                  type="button"
                  className="secondary-pill-btn"
                  onClick={onResetMixer}
                >
                  <IconRotateClockwise size={14} stroke={1.8} />
                  <span>{t('Atkurti balansą')}</span>
                </button>

                {canShowThunderTrigger && (
                  <button
                    type="button"
                    className="thunder-btn"
                    onClick={() => onTriggerThunder(0.9)}
                  >
                    <IconBolt size={15} stroke={2} />
                    <span>{t('Paleisti žaibą')}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {activeTab === 'lab' && (
            <div>
              <div className="lab-top-row">
                <div className="mode-switch" role="group" aria-label={t('Duomenų šaltinis')}>
                  <button
                    type="button"
                    className={`mode-switch-btn ${mode !== 'simulation' ? 'is-active' : ''}`}
                    onClick={onEnterLiveMode}
                  >
                    <span>{t('Gyvi orai')}</span>
                  </button>
                  <button
                    type="button"
                    className={`mode-switch-btn ${mode === 'simulation' ? 'is-active' : ''}`}
                    onClick={onEnterSimulationMode}
                  >
                    <IconFlask size={14} stroke={1.8} />
                    <span>{t('Simuliacija')}</span>
                  </button>
                </div>

                {mode === 'simulation' && (
                  <div className="lab-controls-group">
                    <div className="mode-switch" role="group" aria-label={t('Sezonas')}>
                      {SEASON_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`mode-switch-btn season-switch-btn ${(simControls.season || 'auto') === opt.id ? 'is-active' : ''}`}
                          onClick={() => onSimControlChange('season', opt.id)}
                        >
                          <span>{t(opt.label)}</span>
                        </button>
                      ))}
                    </div>

                    <div className="mode-switch" role="group" aria-label={t('Paros metas')}>
                      {Object.entries(PERIODS).map(([period, title]) => (
                        <button key={period} type="button"
                          aria-pressed={simControls.period === period}
                          className={`mode-switch-btn season-switch-btn ${simControls.period === period ? 'is-active' : ''}`}
                          onClick={() => onSimControlChange('period', period)}>
                          {t(title)}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="thunder-btn"
                      onClick={() => onTriggerThunder(0.95)}
                    >
                      <IconBolt size={15} stroke={2} />
                      <span>{t('Paleisti žaibą')}</span>
                    </button>
                  </div>
                )}
              </div>

              <ReplayOptions history={history} pending={weatherPending} onStart={onReplay} />

              <div className="lab-presets-grid">
                {SIMULATION_PRESETS.map((preset) => {
                  const PresetIcon = getPresetIcon(preset.id);
                  const isActive = mode === 'simulation' && activePresetId === preset.id;
                  const accentCls = getPresetAccentClass(preset.id);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`preset-card ${accentCls} ${isActive ? 'is-active' : ''}`}
                      onClick={() => onSelectPreset(preset.id)}
                      title={t(preset.description)}
                    >
                      <div className="preset-card-head">
                        <PresetIcon size={16} stroke={1.8} />
                        <span className="preset-card-temp">{formatPresetBadge(preset)}</span>
                      </div>
                      <span className="preset-card-name">{t(preset.label)}</span>
                    </button>
                  );
                })}
              </div>

              {mode === 'simulation' && (
                <div className="lab-sliders-wrap">
                  <div className="lab-sliders-row-top">
                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Vėjas')}</span>
                        <span className="lab-slider-val">{simControls.windSpeed} km/h</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={75}
                        step={1}
                        value={simControls.windSpeed}
                        className="studio-slider"
                        aria-label={t('Vėjo greitis')}
                        onChange={(event) =>
                          onSimControlChange('windSpeed', Number(event.target.value))
                        }
                      />
                    </div>

                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Lietus / Dulksna')}</span>
                        <span className="lab-slider-val">{simControls.rain.toFixed(1)} mm/h</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={20}
                        step={0.5}
                        value={simControls.rain}
                        className="studio-slider"
                        aria-label={t('Lietaus ir dulksnos intensyvumas')}
                        onChange={(event) =>
                          onSimControlChange('rain', Number(event.target.value))
                        }
                      />
                    </div>

                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Kruša')}</span>
                        <span className="lab-slider-val">{simControls.hailPct}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={simControls.hailPct}
                        className="studio-slider"
                        aria-label={t('Krušos intensyvumas')}
                        onChange={(event) =>
                          onSimControlChange('hailPct', Number(event.target.value))
                        }
                      />
                    </div>

                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Sniegas')}</span>
                        <span className="lab-slider-val">{simControls.snowfall.toFixed(1)} cm/h</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={6}
                        step={0.2}
                        value={simControls.snowfall}
                        className="studio-slider"
                        aria-label={t('Sniego intensyvumas')}
                        onChange={(event) =>
                          onSimControlChange('snowfall', Number(event.target.value))
                        }
                      />
                    </div>

                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Sniego danga')}</span>
                        <span className="lab-slider-val">{Math.round(simControls.snowDepthCm ?? 0)} cm</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={80}
                        step={1}
                        value={Math.round(simControls.snowDepthCm ?? 0)}
                        className="studio-slider"
                        aria-label={t('Sniego danga centimetrais')}
                        onChange={(event) =>
                          onSimControlChange('snowDepthCm', Number(event.target.value))
                        }
                      />
                    </div>
                  </div>

                  <div className="lab-sliders-row-bottom">
                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Temperatūra')}</span>
                        <span className="lab-slider-val">
                          {simControls.temperature > 0 ? '+' : ''}
                          {simControls.temperature}°C
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-25}
                        max={38}
                        step={1}
                        value={simControls.temperature}
                        className="studio-slider"
                        aria-label={t('Temperatūra')}
                        onChange={(event) =>
                          onSimControlChange('temperature', Number(event.target.value))
                        }
                      />
                    </div>

                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Rūkas / Migla')}</span>
                        <span className="lab-slider-val">{simControls.fogPct}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={simControls.fogPct}
                        className="studio-slider"
                        aria-label={t('Rūko tankis')}
                        onChange={(event) =>
                          onSimControlChange('fogPct', Number(event.target.value))
                        }
                      />
                    </div>

                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Perkūnija')}</span>
                        <span className="lab-slider-val">{simControls.thunderPct}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={simControls.thunderPct}
                        className="studio-slider"
                        aria-label={t('Perkūnijos intensyvumas')}
                        onChange={(event) =>
                          onSimControlChange('thunderPct', Number(event.target.value))
                        }
                      />
                    </div>

                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Geomagnetika (Kp)')}</span>
                        <span className="lab-slider-val">Kp {simControls.kpIndex.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={9}
                        step={0.1}
                        value={simControls.kpIndex}
                        className="studio-slider"
                        aria-label={t('Geomagnetinis Kp indeksas')}
                        onChange={(event) =>
                          onSimControlChange('kpIndex', Number(event.target.value))
                        }
                      />
                    </div>
                    <div className="lab-slider-card">
                      <div className="lab-slider-head">
                        <span>{t('Trukmė')}</span>
                        <span className="lab-slider-val">{simControls.durationDays} {language === 'lt' ? 'd.' : simControls.durationDays === 1 ? 'day' : 'days'}</span>
                      </div>
                      <input type="range" min="0" max="30" step="1"
                        className="studio-slider" aria-label={t('Tokių orų trukmė dienomis')}
                        value={simControls.durationDays}
                        onChange={event => onSimControlChange('durationDays', Number(event.target.value))} />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
