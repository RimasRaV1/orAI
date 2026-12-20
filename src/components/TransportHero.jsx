import { useLanguage } from '../lang/Language.jsx';
import React, { useMemo } from 'react';
import {
  IconPlayerPlay,
  IconPlayerPause,
  IconWind,
  IconDroplet,
  IconDroplets,
  IconDropletHalf2,
  IconCloud,
  IconCloudFog,
  IconCloudRain,
  IconGauge,
  IconSnowflake,
  IconSparkles,
  IconTemperatureSnow,
  IconSun,
  IconSunHigh,
  IconMist,
  IconDiamond,
  IconBolt,
  IconWaveSine,
  IconActivityHeartbeat,
  IconPlanet,
  IconLeaf,
  IconSeeding,
  IconRipple,
} from '@tabler/icons-react';

function fmtNumber(val, digits = 0) {
  if (typeof val !== 'number' || Number.isNaN(val)) {
    return '--';
  }
  return val.toFixed(digits);
}

const SEASON_LABELS_LT = {
  winter: 'Žiema',
  spring: 'Pavasaris',
  summer: 'Vasara',
  autumn: 'Ruduo',
};

function getSurfaceSummary(weather, profile, t) {
  const coverType = profile?.surfaceCoverType || weather?.surfaceCoverType || 'dry';
  const coverLabel = profile?.surfaceCoverLabelLt || weather?.surfaceCoverLabelLt || '';
  const snowCm = Number(profile?.snowDepthCm ?? weather?.snowDepthCm ?? 0);
  const season = profile?.season || weather?.season || 'winter';
  const seasonLabel =
    profile?.seasonLabelLt || weather?.seasonLabelLt || SEASON_LABELS_LT[season] || 'Žiema';

  if (coverType === 'deep-snow' || coverType === 'light-snow' || snowCm >= 1) {
    return {
      icon: IconSnowflake,
      title: 'Sniego ir žemės danga',
      text: coverLabel || `Sniegas ${Math.round(snowCm)} cm`,
    };
  }
  if (coverType === 'ice-glaze') {
    return {
      icon: IconSparkles,
      title: 'Žemės danga',
      text: coverLabel || 'Plikledis',
    };
  }
  if (coverType === 'hail') {
    return {
      icon: IconDiamond,
      title: 'Žemės danga',
      text: coverLabel || 'Krušos danga',
    };
  }
  if (coverType === 'frost') {
    return {
      icon: IconSparkles,
      title: 'Žemės danga',
      text: coverLabel || 'Šerkšno danga',
    };
  }
  if (coverType === 'wet') {
    return {
      icon: IconRipple,
      title: 'Žemės danga',
      text: coverLabel || 'Šlapia danga',
    };
  }

  let SeasonIcon = IconSun;
  if (season === 'winter') SeasonIcon = IconSnowflake;
  else if (season === 'spring') SeasonIcon = IconSeeding;
  else if (season === 'autumn') SeasonIcon = IconLeaf;

  return {
    icon: SeasonIcon,
    title: `${t('Sezonas ir danga')} - ${t(coverLabel || 'Sausa danga')}`,
    text: seasonLabel,
  };
}

const PHENOMENON_META = {
  wind: { icon: IconWind, label: 'Vėjas', kind: 'kind-wind' },
  drizzle: { icon: IconMist, label: 'Dulksna', kind: 'kind-rain' },
  rain: { icon: IconDroplet, label: 'Lietus', kind: 'kind-rain' },
  downpour: { icon: IconDroplets, label: 'Liūtis', kind: 'kind-rain' },
  freezingRain: { icon: IconDropletHalf2, label: 'Lijundra', kind: 'kind-ice' },
  hail: { icon: IconDiamond, label: 'Kruša', kind: 'kind-ice' },
  snow: { icon: IconSnowflake, label: 'Sniegas', kind: 'kind-ice' },
  hoarfrost: { icon: IconSparkles, label: 'Šerkšnas', kind: 'kind-ice' },
  severeFreeze: { icon: IconTemperatureSnow, label: 'Speigas', kind: 'kind-ice' },
  heat: { icon: IconSunHigh, label: 'Karštis', kind: 'kind-heat' },
  fog: { icon: IconCloudFog, label: 'Rūkas', kind: 'kind-wind' },
  thunder: { icon: IconBolt, label: 'Perkūnija', kind: 'kind-thunder' },
  geomagnetic: { icon: IconPlanet, label: 'Geomagnetinės bangos', kind: 'kind-geomagnetic' },
};

export default function TransportHero({
  weather,
  profile,
  isPlaying,
  isAudioStarting,
  onTogglePlay,
  mode,
  activePresetLabel,
  clockText,
}) {
  const { t } = useLanguage();
  const tempText =
    typeof weather?.temperature === 'number'
      ? `${weather.temperature.toFixed(1)}°`
      : '--°';

  const feelsLikeText =
    typeof weather?.apparentTemperature === 'number'
      ? `${t('Jaučiasi')} ${Math.round(weather.apparentTemperature)}°`
      : '';

  const locationTitle =
    mode === 'simulation' && activePresetLabel
      ? activePresetLabel
      : weather?.locationName || 'Šiauliai';

  const conditionText = weather?.conditionLabel || 'Kraunami orų duomenys';
  const seasonLabel =
    profile?.seasonLabelLt ||
    weather?.seasonLabelLt ||
    SEASON_LABELS_LT[profile?.season || weather?.season] ||
    '';

  const windSpeed = weather?.windSpeed ?? 0;
  const precipitation = weather?.precipitation ?? 0;
  const cloudCover = weather?.cloudCover ?? 0;
  const pressure = weather?.pressure ?? 1013;
  const kpIndex =
    typeof profile?.kpIndex === 'number'
      ? profile.kpIndex
      : typeof weather?.kpIndex === 'number'
        ? weather.kpIndex
        : 1.5;
  const isGeoElevated = kpIndex >= 4;

  const surfaceSummary = useMemo(
    () => getSurfaceSummary(weather, profile, t),
    [weather, profile, t]
  );
  const SurfaceIcon = surfaceSummary.icon;

  const visiblePhenomena = useMemo(() => {
    const raw = Array.isArray(profile?.activePhenomena) ? profile.activePhenomena : [];
    const normalized = raw.map((item) => {
      const meta = PHENOMENON_META[item.id] || {
        icon: IconCloudRain,
        label: item.labelLt || item.id,
        kind: 'kind-wind',
      };
      const level = Math.max(0, Math.min(1, Number(item.intensity ?? 0)));
      return {
        id: item.id,
        label: item.labelLt || meta.label,
        level,
        active: Boolean(item.active) || level >= 0.08,
        icon: meta.icon,
        kind: meta.kind,
      };
    });

    const activeOnes = normalized
      .filter((item) => item.active)
      .sort((a, b) => b.level - a.level);

    if (activeOnes.length >= 3) {
      return activeOnes.slice(0, 6);
    }

    const picked = [...activeOnes];
    const pickedIds = new Set(picked.map((item) => item.id));
    const baselineOrder = ['wind', 'geomagnetic', 'rain', 'snow', 'heat', 'fog'];

    for (const baseId of baselineOrder) {
      if (picked.length >= 4) break;
      if (pickedIds.has(baseId)) continue;
      const found = normalized.find((item) => item.id === baseId);
      if (found) {
        picked.push(found);
        pickedIds.add(baseId);
      } else {
        const meta = PHENOMENON_META[baseId];
        if (meta) {
          picked.push({
            id: baseId,
            label: meta.label,
            level: 0,
            active: false,
            icon: meta.icon,
            kind: meta.kind,
          });
          pickedIds.add(baseId);
        }
      }
    }

    return picked;
  }, [profile]);

  return (
    <section className="transport-hero-wrap" aria-label={t('Atmosferos valdymas ir telemetrija')}>
      <div className="hero-eyebrow">
        <span>{t(locationTitle)}</span>
        <span className="hero-eyebrow-sep" aria-hidden="true">
          ·
        </span>
        <span>{t(conditionText)}</span>
        {seasonLabel && (
          <>
            <span className="hero-eyebrow-sep" aria-hidden="true">
              ·
            </span>
            <span>{t(seasonLabel)}</span>
          </>
        )}
        {clockText && (
          <>
            <span className="hero-eyebrow-sep" aria-hidden="true">
              ·
            </span>
            <span className="tabular">{t(clockText)}</span>
          </>
        )}
      </div>

      <div className="hero-sculptural-row">
        <div className="hero-temp-block">
          <div className="hero-temp">{tempText}</div>
          {feelsLikeText && <div className="hero-feels tabular">{feelsLikeText}</div>}
        </div>

        <div className="play-orb-wrap">
          <button
            type="button"
            className={`play-orb-btn ${isPlaying ? 'is-playing' : ''}`}
            onClick={onTogglePlay}
            disabled={isAudioStarting}
            aria-label={isPlaying ? t('Pristabdyti atmosferą') : t('Groti atmosferą')}
          >
            <span className="play-orb-ring" aria-hidden="true" />
            {isPlaying ? (
              <IconPlayerPause size={29} stroke={1.8} />
            ) : (
              <IconPlayerPlay size={29} stroke={1.8} style={{ marginLeft: 3 }} />
            )}
          </button>
          <span className="play-orb-label">
            {isPlaying ? t('Pristabdyti') : t('Groti atmosferą')}
          </span>
        </div>
      </div>

      <div
        className="unified-telemetry-bar glass-surface"
        aria-label={t('Meteorologiniai, dangos ir geomagnetiniai rodikliai')}
      >
        <span className="telemetry-cell" title={t('Vėjo greitis')}>
          <IconWind size={14} stroke={1.8} />
          <span>{t('Vėjas')}</span>
          <span className="telemetry-cell-val">{fmtNumber(windSpeed, 1)} km/h</span>
        </span>

        <span className="telemetry-cell" title={t('Krituliai')}>
          <IconDroplet size={14} stroke={1.8} />
          <span>{t('Krituliai')}</span>
          <span className="telemetry-cell-val">{fmtNumber(precipitation, 1)} mm/h</span>
        </span>

        <span className="telemetry-cell" title={t('Debesuotumas')}>
          <IconCloud size={14} stroke={1.8} />
          <span>{t('Debesys')}</span>
          <span className="telemetry-cell-val">{fmtNumber(cloudCover, 0)}%</span>
        </span>

        <span className="telemetry-cell" title={t('Atmosferos slėgis')}>
          <IconGauge size={14} stroke={1.8} />
          <span>{t('Slėgis')}</span>
          <span className="telemetry-cell-val">{fmtNumber(pressure, 0)} hPa</span>
        </span>

        <span className="telemetry-cell" title={t(surfaceSummary.title)}>
          <SurfaceIcon size={14} stroke={1.8} />
          <span className="telemetry-cell-val">{t(surfaceSummary.text)}</span>
        </span>

        <span
          className={`telemetry-cell ${isGeoElevated ? 'is-geomagnetic-active' : ''}`}
          title={t('NOAA SWPC planetinis geomagnetinis Kp indeksas')}
        >
          <IconActivityHeartbeat size={14} stroke={1.8} />
          <span className="telemetry-cell-val">Kp {fmtNumber(kpIndex, 1)}</span>
        </span>
      </div>

      {profile?.soundLabelLt && (
        <div className="hero-music-whisper" aria-live="polite">
          <IconWaveSine size={15} stroke={1.9} />
          {weather.source !== 'simulation' && <>
            <span>{t(profile.periodLabelLt)}</span>
            <span className="telemetry-dot" aria-hidden="true">·</span>
          </>}
          <strong>{t(profile.soundLabelLt)}</strong>
        </div>
      )}

      <div className="phenomena-row" aria-label={t('Aktyvūs oro ir geomagnetiniai reiškiniai')}>
        {visiblePhenomena.map((item) => {
          const IconComponent = item.icon;
          const pct = Math.round(item.level * 100);
          return (
            <div
              key={item.id}
              className={`phenomenon-chip ${item.kind} ${item.active ? 'is-active' : ''}`}
              title={`${t(item.label)}: ${pct}%`}
            >
              <IconComponent size={13} stroke={1.9} />
              <span>{t(item.label)}</span>
              <span className="phenomenon-meter" aria-hidden="true">
                <span
                  className="phenomenon-meter-fill"
                  style={{ width: `${Math.max(item.active ? 12 : 0, pct)}%` }}
                />
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
