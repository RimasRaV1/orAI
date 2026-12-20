import { useLanguage } from '../lang/Language.jsx';
import WeatherCredit from './WeatherCredit.jsx';
import React from 'react';
import {
  IconLanguage,
  IconMapPin,
  IconRefresh,
  IconMaximize,
  IconWaveSine,
  IconDeviceDesktop,
  IconEye,
  IconEyeOff,
  IconFocusCentered,
} from '@tabler/icons-react';

function formatTempShort(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '--';
  }
  const rounded = Math.round(value * 10) / 10;
  return `${rounded.toFixed(1)}°`;
}

export default function TopBar({
  weatherStatus,
  locationName,
  temperature,
  mode,
  selectedForecastLabel,
  isLoading,
  onOpenLocationModal,
  onRefreshWeather,
  onToggleZen,
  isDesktopControl = false,
  preferredWallpaperView = 'wallpaper-center',
  onSelectDesktopView,
  onExitDesktopControl,
}) {
  const { t, language, setLanguage } = useLanguage();
  const isSimulation = mode === 'simulation';
  const isForecast = mode === 'forecast';

  let statusLabel = weatherStatus || 'Gyvi orai';
  let dotClass = 'status-dot';
  if (isSimulation) {
    statusLabel = 'Simuliacija';
    dotClass = 'status-dot is-simulation';
  } else if (isForecast) {
    statusLabel = selectedForecastLabel ? `${t('Prognozė')} ${selectedForecastLabel}` : 'Prognozė';
    dotClass = 'status-dot is-forecast';
  }

  return (
    <header className="top-bar">
      <div className="brand-lockup glass-surface">
        <span className="brand-mark" aria-hidden="true">
          <IconWaveSine size={17} stroke={1.9} />
        </span>
        <div className="brand-text">
          <span className="brand-title">orAI</span>
          <span className="status-badge">
            <span className={dotClass} aria-hidden="true" />
            {t(statusLabel)}
          </span>
          <WeatherCredit />
        </div>
      </div>

      <div className="top-bar-actions">
        <label className="language-picker glass-surface" title={t('Kalba')}>
          <IconLanguage size={17} stroke={1.8} aria-hidden="true" />
          <span aria-hidden="true">{language.toUpperCase()}</span>
          <select aria-label={t('Kalba')} value={language} onChange={e => setLanguage(e.target.value)}>
            <option value="en" lang="en">English</option>
            <option value="lt" lang="lt">Lietuvių</option>
          </select>
        </label>
        <button
          type="button"
          className="location-pill glass-surface"
          onClick={onOpenLocationModal}
          aria-label={t('Pasirinkti vietovę')}
        >
          <IconMapPin size={16} stroke={1.8} />
          <span>{t(locationName || 'Šiauliai')}</span>
          <span className="location-pill-temp">{formatTempShort(temperature)}</span>
        </button>

        <button
          type="button"
          className="icon-pill-btn icon-only glass-surface"
          onClick={onRefreshWeather}
          disabled={isLoading}
          title={t('Atnaujinti gyvus orus')}
          aria-label={t('Atnaujinti gyvus orus')}
        >
          <IconRefresh size={17} stroke={1.8} className={isLoading ? 'spin' : ''} />
        </button>

        {isDesktopControl ? (
          <>
            <div
              className="desktop-view-switch glass-surface"
              role="group"
              aria-label={t('Darbalaukio vaizdas')}
            >
              <button
                type="button"
                className={`desktop-view-btn ${preferredWallpaperView === 'wallpaper-clean' ? 'is-active' : ''}`}
                onClick={() => onSelectDesktopView?.('wallpaper-clean')}
                title={t('Tik švari vizualizacija darbalaukyje')}
              >
                <IconEyeOff size={14} stroke={1.8} />
                <span>{t('Švari')}</span>
              </button>
              <button
                type="button"
                className={`desktop-view-btn ${preferredWallpaperView === 'wallpaper-center' ? 'is-active' : ''}`}
                onClick={() => onSelectDesktopView?.('wallpaper-center')}
                title={t('Orų rodiklis ekrano centre')}
              >
                <IconFocusCentered size={14} stroke={1.8} />
                <span>{t('Centrinis')}</span>
              </button>
              <button
                type="button"
                className={`desktop-view-btn ${preferredWallpaperView === 'wallpaper-hud' ? 'is-active' : ''}`}
                onClick={() => onSelectDesktopView?.('wallpaper-hud')}
                title={t('Kompaktiškas rodiklis viršutiniame dešiniajame kampe')}
              >
                <IconEye size={14} stroke={1.8} />
                <span>{t('Kampe')}</span>
              </button>
            </div>

            <button
              type="button"
              className="desktop-exit-btn"
              onClick={onExitDesktopControl}
              title={t('Grįžti į gyvą darbalaukio režimą (Esc)')}
              aria-label={t('Grįžti į darbalaukį')}
            >
              <IconDeviceDesktop size={16} stroke={1.8} />
              <span>{t('Grįžti į darbalaukį')}</span>
              <span className="kbd-hint">Esc</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            className="icon-pill-btn glass-surface"
            onClick={onToggleZen}
            title={t('Fokusavimo režimas - paslėpti valdiklius')}
            aria-label={t('Įjungti fokusavimo režimą')}
          >
            <IconMaximize size={16} stroke={1.8} />
            <span>{t('Fokusas')}</span>
          </button>
        )}
      </div>
    </header>
  );
}
