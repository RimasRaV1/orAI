import { useLanguage } from '../lang/Language.jsx';
import WeatherCredit from './WeatherCredit.jsx';
import React, { useEffect, useRef, useState } from 'react';
import {
  IconHistory, IconPlayerPlayFilled, IconPlayerPauseFilled, IconVolume,
  IconVolumeOff, IconX, IconSnowflake, IconSunHigh,
} from '@tabler/icons-react';
import { DEMO_TITLES } from '../services/landscapeDemos.js';
import { landscapeLabel } from '../services/landscape.js';

const dateFormat = language => new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'lt-LT', {month: 'long', day: 'numeric', timeZone: 'UTC'});

export function ReplayOptions({ history, pending, onStart }) {
  const { t } = useLanguage();
  const place = history?.at(-1)?.locationName;
  return (
    <div className="replay-options">
      <div>
        <strong>{t('30 dienų per 30 sekundžių')}</strong>
        <span>{place ? t('Orai vidurdienį. Ledas ir augmenija modeliuojami.')
          : pending ? t('Kraunama vietovės istorija') : t('Trūksta vietovės istorijos. Galite išbandyti simuliacijas.')}</span>
      </div>
      <div className="replay-actions">
        <button type="button" className="secondary-pill-btn replay-local" disabled={!place}
          onClick={() => onStart('history')}>
          <IconHistory size={16} stroke={1.8} /><span>{t(place || 'Vietovės istorija')}</span>
        </button>
        <span className="replay-demo-label">{t('Simuliacijos')}</span>
        {Object.entries(DEMO_TITLES).map(([id, title]) => {
          const Icon = id === 'winter' ? IconSnowflake : IconSunHigh;
          return <button key={id} type="button" className="secondary-pill-btn"
            onClick={() => onStart(id)}>
            <Icon size={15} stroke={1.8} /><span>{t(title)}</span>
          </button>;
        })}
      </div>
    </div>
  );
}

export default function LandscapeReplay({ frame, index, length, suspended, onSeek, onExit, sound, onSound }) {
  const { t, language } = useLanguage();
  const [paused, setPaused] = useState(false);
  const elapsed = useRef(0);
  const isHistory = frame.source === 'history';
  const date = isHistory ? dateFormat(language).format(new Date(frame.timestamp + 'Z')) : language === 'en' ? `Day ${index + 1}` : `${index + 1} diena`;
  const when = isHistory ? `${date} · ${frame.timestamp.slice(11,16)}` : date;
  const temp = Math.round(frame.temperature);
  const label = paused ? t('Tęsti peržiūrą') : t('Pristabdyti peržiūrą');

  // Viena sekundė skirta vienai dienai. Garso ir orų profilį keičiame
  // tik pereidami į kitą dieną.
  useEffect(() => {
    if (paused || suspended) return;
    let raf, previous = performance.now();
    const tick = now => {
      const from = Math.floor(elapsed.current);
      elapsed.current += Math.max(0, now - previous) / 1000;
      previous = now;
      if (elapsed.current >= length) {
        onExit();
        return;
      }
      const day = Math.floor(elapsed.current);
      if (from !== day) onSeek(day);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused, suspended, length, onSeek, onExit]);

  const seek = event => {
    const next = Number(event.target.value) - 1;
    setPaused(true);
    elapsed.current = next;
    onSeek(next);
  };

  return (
    <section className="landscape-replay" aria-label={t('Kraštovaizdžio peržiūra')}>
      <div className="replay-caption">
        <span>{isHistory ? t('Orų istorija') : t('Simuliacija')} · {t(frame.locationName)}</span>
        <strong>{when}</strong>
        {isHistory && <WeatherCredit />}
        <div className="tabular">{temp > 0 ? '+' : ''}{temp} °C · {t(frame.conditionLabel)} · {t(landscapeLabel(frame.landscape))}</div>
      </div>
      <div className="replay-player glass-surface">
        <button type="button" className="replay-play" aria-label={label}
          title={label} autoFocus onClick={() => setPaused(prev => !prev)}>
          {paused ? <IconPlayerPlayFilled size={17}/> : <IconPlayerPauseFilled size={17}/>}
        </button>
        <span className="tabular">{index + 1} / {length}</span>
        <input style={{'--progress': (100 * index / (length - 1)) + '%'}} aria-label={t('Peržiūros diena')} aria-valuetext={when}
          type="range" min="1" max={length} step="1" value={index+1}
          onChange={seek} />
        <button type="button" onClick={onSound} aria-label={sound ? t('Išjungti garsą') : t('Įjungti garsą')}>
          {sound ? <IconVolume size={19}/> : <IconVolumeOff size={19}/>}
        </button>
        <button type="button" onClick={onExit} aria-label={t('Grįžti į gyvus orus')} title={t('Grįžti į gyvus orus (Esc)')}>
          <IconX size={19}/>
        </button>
      </div>
    </section>
  );
}
