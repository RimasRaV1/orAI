import { advanceLandscape, HISTORY_DAYS, HISTORY_HOURS, initialLandscape } from './landscape.js';

// Valandiniai UTC taškai unikaliai identifikuoja ir dukart pasikartojančią
// valandą rudenį. Vietos laiką skaičiuojame kiekvienai datai atskirai.
function localClock(timezone, fallbackOffset) {
  let clock;
  try {
    clock = new Intl.DateTimeFormat('sv-SE', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
  } catch { /* Nepažįstamai laiko juostai lieka API poslinkis. */ }
  return time => {
    if (!clock) return {
      timestamp: new Date((time + fallbackOffset) * 1000).toISOString().slice(0, 16),
      utcOffsetSeconds: fallbackOffset,
    };
    const parts = Object.fromEntries(clock.formatToParts(time * 1000).map(p => [p.type, p.value]));
    const timestamp = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
    return { timestamp, utcOffsetSeconds: Date.parse(timestamp + 'Z') / 1000 - time };
  };
}

// Talpykloje laikome tik vienos vietovės praėjusias valandas, be prognozės.
// Per ketvirčio valandos atnaujinimus pakanka papildyti paskutines valandas.
export function mergeHours(hourly, now, cache) {
  const times = hourly.time ?? [];
  const first = times[0];
  const start = times.findLastIndex(t => t <= now);
  const before = cache?.time?.findIndex(t => t >= first) ?? -1;
  if (start < 0 || before <= 0 || cache.time[before - 1] + 3600 !== first) return hourly;
  const from = Math.max(0, before + start - HISTORY_HOURS);
  const merged = {};
  for (const key of new Set([...Object.keys(cache), ...Object.keys(hourly)])) {
    const past = cache[key]?.slice(from, before) ?? Array(before - from).fill(null);
    merged[key] = past.concat(hourly[key] ?? Array(times.length).fill(null));
  }
  return merged;
}

export function weatherHistory(data, cache) {
  const now = data.current.time;
  const h = mergeHours(data.hourly ?? {}, now, cache);
  const times = h.time ?? [];
  const start = times.findLastIndex(t => t <= now);
  const local = localClock(data.timezone, data.utc_offset_seconds ?? 0);
  const noon = [];
  const states = [];
  const clocks = [];
  let state = initialLandscape();
  let pastHours = 0;
  // Po rudens laiko keitimo 30-as vidurdienis gali būti lygiai
  // ties 720 val. intervalo pradžia. Išsaugome ir jo pradinę būseną.
  const boundary = start - HISTORY_HOURS;
  if (boundary >= 0 && Number.isFinite(h.temperature_2m?.[boundary])) {
    clocks[boundary] = local(times[boundary]);
    state.snowCm = Math.max(0, (h.snow_depth?.[boundary] ?? 0) * 100);
    const soil = h.soil_moisture_3_to_9cm?.[boundary];
    if (Number.isFinite(soil)) state.moisture = Math.min(1, Math.max(0, (soil - .055) / .33));
    states[boundary] = state;
    if (clocks[boundary].timestamp.slice(11, 13) === '12') noon.push(boundary);
  }
  for (let i = Math.max(0, boundary + 1); i < Math.min(times.length, start + 24); i++) {
    const temperature = h.temperature_2m?.[i];
    if (Number.isFinite(temperature)) {
      const rain = h.rain?.[i], showers = h.showers?.[i];
      state = advanceLandscape(state, {
        temperature,
        humidity: h.relative_humidity_2m?.[i],
        windSpeed: h.wind_speed_10m?.[i],
        shortwaveRadiation: h.shortwave_radiation?.[i],
        soilMoisture: h.soil_moisture_3_to_9cm?.[i],
        rain: rain == null && showers == null
          ? (temperature > 1 ? h.precipitation?.[i] : 0)
          : (rain ?? 0) + (showers ?? 0),
        snowfall: h.snowfall?.[i],
        snowDepthCm: h.snow_depth?.[i] == null ? null : 100 * h.snow_depth[i],
      });
      if (i <= start) pastHours++;
    }
    states[i] = state;
    clocks[i] = local(times[i]);
    if (i <= start && clocks[i].timestamp.slice(11, 13) === '12' && Number.isFinite(temperature)) {
      noon.push(i);
    }
  }
  const complete = pastHours === HISTORY_HOURS && noon.length >= HISTORY_DAYS;
  const history = complete ? noon.slice(-HISTORY_DAYS) : [];
  const past = complete ? Object.fromEntries(Object.entries(h).map(([key, values]) =>
    [key, values.slice(Math.max(0, boundary), start + 1)])) : null;
  return { h, start, clocks, states, history, past, pastHours, currentTime: local(now) };
}
