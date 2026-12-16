import WeatherCredit from './WeatherCredit.jsx';
import React from 'react';
import {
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
  const isSimulation = mode === 'simulation';
  const isForecast = mode === 'forecast';

  let statusLabel = weatherStatus || 'Gyvi orai';
  let dotClass = 'status-dot';
  if (isSimulation) {
    statusLabel = 'Simuliacija';
    dotClass = 'status-dot is-simulation';
  } else if (isForecast) {
    statusLabel = selectedForecastLabel ? `Prognozė ${selectedForecastLabel}` : 'Prognozė';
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
            {statusLabel}
          </span>
          <WeatherCredit />
        </div>
      </div>

      <div className="top-bar-actions">
        <button
          type="button"
          className="location-pill glass-surface"
          onClick={onOpenLocationModal}
          aria-label="Pasirinkti vietovę"
        >
          <IconMapPin size={16} stroke={1.8} />
          <span>{locationName || 'Šiauliai'}</span>
          <span className="location-pill-temp">{formatTempShort(temperature)}</span>
        </button>

        <button
          type="button"
          className="icon-pill-btn icon-only glass-surface"
          onClick={onRefreshWeather}
          disabled={isLoading}
          title="Atnaujinti gyvus orus"
          aria-label="Atnaujinti gyvus orus"
        >
          <IconRefresh size={17} stroke={1.8} className={isLoading ? 'spin' : ''} />
        </button>

        {isDesktopControl ? (
          <>
            <div
              className="desktop-view-switch glass-surface"
              role="group"
              aria-label="Darbalaukio vaizdas"
            >
              <button
                type="button"
                className={`desktop-view-btn ${preferredWallpaperView === 'wallpaper-clean' ? 'is-active' : ''}`}
                onClick={() => onSelectDesktopView?.('wallpaper-clean')}
                title="Tik švari vizualizacija darbalaukyje"
              >
                <IconEyeOff size={14} stroke={1.8} />
                <span>Švari</span>
              </button>
              <button
                type="button"
                className={`desktop-view-btn ${preferredWallpaperView === 'wallpaper-center' ? 'is-active' : ''}`}
                onClick={() => onSelectDesktopView?.('wallpaper-center')}
                title="Centrinis macOS stiliaus vaizdas be fono"
              >
                <IconFocusCentered size={14} stroke={1.8} />
                <span>Centrinis</span>
              </button>
              <button
                type="button"
                className={`desktop-view-btn ${preferredWallpaperView === 'wallpaper-hud' ? 'is-active' : ''}`}
                onClick={() => onSelectDesktopView?.('wallpaper-hud')}
                title="Kompaktiškas rodiklis viršutiniame dešiniajame kampe"
              >
                <IconEye size={14} stroke={1.8} />
                <span>Kampe</span>
              </button>
            </div>

            <button
              type="button"
              className="desktop-exit-btn"
              onClick={onExitDesktopControl}
              title="Grįžti į gyvą darbalaukio režimą (Esc)"
              aria-label="Grįžti į darbalaukį"
            >
              <IconDeviceDesktop size={16} stroke={1.8} />
              <span>Grįžti į darbalaukį</span>
              <span className="kbd-hint">Esc</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            className="icon-pill-btn glass-surface"
            onClick={onToggleZen}
            title="Fokusavimo režimas - paslėpti valdiklius"
            aria-label="Įjungti fokusavimo režimą"
          >
            <IconMaximize size={16} stroke={1.8} />
            <span>Fokusas</span>
          </button>
        )}
      </div>
    </header>
  );
}
