const rad = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Open-Meteo forecast times are civil times at the selected place. Never
// interpret them in the timezone of the display running the wallpaper.
export function observationTime(weather, now) {
  if (weather.source !== 'forecast' && weather.source !== 'history') return now;
  const stamp = weather.timestamp || '';
  const local = !/(Z|[+-]\d\d:\d\d)$/i.test(stamp);
  const time = Date.parse(local ? stamp + 'Z' : stamp);
  if (!Number.isFinite(time)) return now;
  return time - (local ? (weather.utcOffsetSeconds ?? 0) * 1000 : 0);
}

// Approximate apparent solar elevation. Compress the arc into the fixed
// camera's field of view, leaving the upper centre free for the readout.
export function lighting(weather = {}, now = Date.now()) {
  const time = observationTime(weather, now);
  const days = time / 86400000 - 10957.5;
  const anomaly = (357.529 + 0.98560028 * days) * rad;
  const longitude = (280.459 + 0.98564736 * days +
    1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * rad;
  const obliquity = 23.439 * rad;
  const dec = Math.asin(Math.sin(obliquity) * Math.sin(longitude));
  const asc = Math.atan2(Math.cos(obliquity) * Math.sin(longitude), Math.cos(longitude));
  const angle = (280.46 + 360.98564737 * days + (weather.lon ?? 23.31)) * rad - asc;
  const lat = (weather.lat ?? 55.93) * rad;
  const altitude = Math.asin(Math.sin(lat) * Math.sin(dec) +
    Math.cos(lat) * Math.cos(dec) * Math.cos(angle)) / rad;
  const demo = weather.source === 'simulation';
  const twilight = demo && (weather.period === 'dawn' || weather.period === 'dusk');
  const elevation = twilight ? (weather.period === 'dawn' ? 3 : -.8) : demo ? (weather.isDay ? 27 + (weather.temperature > 25 ? 20 : 0) : -22) : altitude;
  const horizon = clamp((elevation + 10) / 16, 0, 1);
  const threshold = clamp((66 - Math.abs(weather.lat ?? 0)) / 3.4, 1.8, 9);
  // Approximate the lunar path on the ecliptic. This is a framed view of
  // the sky, so angles are compressed just like the solar arc.
  const phase = ((time / 86400000 - 10962.76) / 29.53059) % 1;
  const moonLon = longitude + phase * Math.PI * 2;
  const moonDec = Math.asin(Math.sin(obliquity) * Math.sin(moonLon));
  const moonAngle = angle + asc - Math.atan2(Math.cos(obliquity) * Math.sin(moonLon), Math.cos(moonLon));
  const moonAlt = Math.asin(Math.sin(lat) * Math.sin(moonDec) +
    Math.cos(lat) * Math.cos(moonDec) * Math.cos(moonAngle)) / rad;
  return {
    dayFactor: horizon * horizon * (3 - 2 * horizon),
    elevation,
    sunX: twilight ? (weather.period === 'dawn' ? .29 : .76) : demo ? 0.716 : 0.72 + 0.075 * Math.sin(angle),
    moonPhase: demo ? 0.38 : phase,
    moonX: demo ? .238 : .231 + .085 * Math.sin(moonAngle),
    moonY: demo ? .41 : clamp(moonAlt * .0135, -.13, .568),
    aurora: demo ? 1 : clamp(((weather.kpIndex ?? 0) - threshold + 0.5) / 1.8, 0, 1),
  };
}
