import { useLanguage } from '../lang/Language.jsx';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  IconSearch,
  IconCurrentLocation,
  IconMapPin,
  IconX,
} from '@tabler/icons-react';
import {
  CURATED_LOCATIONS,
  searchLocations,
  approximateLocation,
} from '../services/weatherApi.js';

export default function LocationModal({
  isOpen,
  currentLocation,
  onClose,
  onSelectLocation,
}) {
  const { t, language } = useLanguage();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [statusError, setStatusError] = useState('');
  const inputRef = useRef(null);
  const gpsRequest = useRef(0);

  // A location permission prompt can outlive the dialog or a city selection.
  useLayoutEffect(() => {
    if (isOpen) {
      setIsLocating(false);
      setQuery('');
      setResults([]);
    }
    return () => { gpsRequest.current++; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    setStatusError('');
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 40);

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setIsSearching(false);
      return undefined;
    }

    let cancelled = false;
    setIsSearching(true);
    setStatusError('');

    const timer = setTimeout(async () => {
      try {
        const list = await searchLocations(trimmed, language);
        if (!cancelled) {
          setResults(list);
        }
      } catch (err) {
        if (!cancelled) {
          setResults([]);
          setStatusError(err?.message?.startsWith('Vietovių paieška nepavyko (HTTP ') ? err.message : 'Nepavyko atlikti miestų paieškos');
        }
      } finally {
        if (!cancelled) {
          setIsSearching(false);
        }
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, isOpen, language]);

  if (!isOpen) {
    return null;
  }

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setStatusError('Naršyklė nepalaiko vietos nustatymo (GPS).');
      return;
    }

    const request = ++gpsRequest.current;
    setIsLocating(true);
    setStatusError('');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (request !== gpsRequest.current) return;
        try {
          const { latitude, longitude } = position.coords;
          const loc = approximateLocation(latitude, longitude);
          onSelectLocation(loc);
          onClose();
        } catch {
          setStatusError('Nepavyko nustatyti apytikslės vietos.');
        } finally {
          setIsLocating(false);
        }
      },
      (err) => {
        if (request !== gpsRequest.current) return;
        setIsLocating(false);
        if (err.code === 1) {
          setStatusError('Vietos prieiga atmesta. Pasirinkite miestą iš sąrašo arba paieškos.');
        } else {
          setStatusError('Nepavyko nustatyti jūsų buvimo vietos.');
        }
      },
      { enableHighAccuracy: false, timeout: 9000 }
    );
  };

  const handlePick = (loc) => {
    gpsRequest.current++;
    onSelectLocation(loc);
    setQuery('');
    setResults([]);
    onClose();
  };

  const isSameLocation = (loc) => {
    if (!currentLocation) return false;
    if (loc.id && currentLocation.id && loc.id === currentLocation.id) {
      return true;
    }
    return (
      Math.abs((loc.lat ?? 0) - (currentLocation.lat ?? 999)) < 0.02 &&
      Math.abs((loc.lon ?? 0) - (currentLocation.lon ?? 999)) < 0.02
    );
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('Vietovės pasirinkimas')}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 className="modal-title">{t('Pasirinkti vietovę')}</h2>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label={t('Uždaryti langą')}
          >
            <IconX size={18} stroke={1.9} />
          </button>
        </div>

        <div className="search-row">
          <div className="search-input-wrap">
            <IconSearch size={17} stroke={1.8} className="search-input-icon" />
            <input
              ref={inputRef}
              type="text"
              className="search-input"
              placeholder={t('Ieškoti miesto pasaulyje (pvz., Kaunas, Oslas, Londonas)...')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('Ieškoti miesto')}
            />
          </div>

          <button
            type="button"
            className="gps-btn"
            onClick={handleUseGps}
            disabled={isLocating}
            title={t('Nustatyti mano vietą pagal GPS')}
          >
            <IconCurrentLocation size={16} stroke={1.9} />
            <span>{isLocating ? t('Ieškoma...') : t('Mano vieta')}</span>
          </button>
        </div>

        <p className="modal-status-msg">
          {t('„Open-Meteo“ gauna paieškos tekstą ir pasirinktos vietovės koordinates. Pasirinkus „Mano vieta“, koordinatės suapvalinamos iki 0,01°. Paskutinė vietovė išsaugoma šiame įrenginyje.')}
        </p>

        {statusError && (
          <p className="modal-status-msg is-error" role="alert">
            {t(statusError)}
          </p>
        )}

        {query.trim().length >= 2 && (
          <div>
            <p className="modal-section-label">{t('Paieškos rezultatai · GeoNames per Open-Meteo')}</p>
            {isSearching ? (
              <p className="modal-status-msg">{t('Ieškoma vietovių...')}</p>
            ) : results.length > 0 ? (
              <div className="search-results-list">
                {results.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="search-result-item"
                    onClick={() => handlePick(item)}
                  >
                    <div>
                      <div className="search-result-name">{item.name}</div>
                      <div className="search-result-meta">
                        {[item.region, item.country].filter(Boolean).join(', ')}
                      </div>
                    </div>
                    <span className="search-result-meta tabular">
                      {item.lat.toFixed(2)}, {item.lon.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="modal-status-msg">
                {language === 'en' ? `No results for “${query.trim()}”.` : `Vietovių pagal užklausą „${query.trim()}“ nerasta.`}
              </p>
            )}
          </div>
        )}

        <div>
          <p className="modal-section-label">{t('Atrinktos vietovės')}</p>
          <div className="curated-grid">
            {CURATED_LOCATIONS.map((city) => {
              const active = isSameLocation(city);
              return (
                <button
                  key={city.id}
                  type="button"
                  className={`curated-chip ${active ? 'is-active' : ''}`}
                  onClick={() => handlePick(city)}
                >
                  <IconMapPin size={14} stroke={1.8} />
                  <span>{t(city.name)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
