import { lighting } from '../visuals/lighting.js';

export const PERIODS = { dawn: 'Rytas', day: 'Diena', dusk: 'Vakaras', night: 'Naktis' };
export const DEFAULT_MIXER = Object.freeze({
  master: .78, wind: .76, water: .67, wildlife: .54,
  rain: .82, ice: .76, thunder: .74, music: 0,
});

export const CHANNELS = {
  pines: 'wind', wind: 'wind', gusts: 'wind', grass: 'wind', leaves: 'wind',
  water: 'water', waves: 'water', birds: 'wildlife', frogs: 'wildlife',
  drizzle: 'rain', rain: 'rain', shower: 'rain',
  sleet: 'ice', snow: 'ice', hail: 'ice', ice: 'ice',
};

const unit = x => Math.max(0, Math.min(1, x));
function ramp(a, b, x) {
  const t = unit((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function localPeriod(w) {
  const light = w.isDay ?? true;
  if (w.source === 'simulation') {
    if (Object.hasOwn(PERIODS, w.period)) return w.period;
    return light ? 'day' : 'night';
  }
  const stamp = w.timestamp || '';
  const local = !/(Z|[+-]\d\d:\d\d)$/i.test(stamp);
  const ms = Date.parse(local ? stamp + 'Z' : stamp);
  if (!Number.isFinite(ms)) return light ? 'day' : 'night';
  const date = new Date(ms + (local ? 0 : (w.utcOffsetSeconds || 0) * 1000));
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60;
  // Saulės aukštis leidžia rytui slinkti kartu su metų laiku. Poliarinę
  // dieną ir naktį žema vidurdienio saulė neturi reikšti nuolatinio ryto.
  if (Number.isFinite(w.lat) && Number.isFinite(w.lon) && Number.isFinite(w.utcOffsetSeconds)) {
    const { elevation } = lighting({ ...w, source: 'forecast' });
    if (elevation > -4 && elevation < 12 && hour >= 2 && hour < 11) return 'dawn';
    if (elevation > -4 && elevation < 12 && hour >= 14 && hour < 24) return 'dusk';
  } else if (light) {
    if (hour < 9) return 'dawn';
    if (hour >= 18) return 'dusk';
  }
  return light ? 'day' : 'night';
}

// Vietos klimato užuomina iš platumos ir paskutinių savaičių šilumos.
// Drėgmė, sausra ir ledas gaunami iš to paties modelio kaip ir vaizdas.
export function soundscape(p, w) {
  const period = localPeriod(w);
  const { winter, spring, summer, autumn } = p.seasonWeights;
  const lat = Math.abs(w.lat ?? 55.93);
  const t = p.temperature;
  const humid = (w.humidity ?? 65) / 100;
  const warmth = w.recentMeanTemperature ?? t;
  const tropics = ramp(32, 12, lat) * ramp(12, 23, warmth);
  const polar = ramp(58, 76, lat) * ramp(16, 3, warmth);
  const snow = p.snowFrostIntensity;
  const frozen = p.lakeIce;
  const arid = Math.max(p.leafDryness, ramp(.47, .18, humid) * ramp(17, 32, warmth));
  const growing = Math.max(tropics, (spring + summer + autumn * .31) * (1 - polar));
  const air = { dawn: .96, day: 1, dusk: .82, night: .62 }[period];
  const wind = p.windIntensity;
  const gust = p.gustiness;
  const fog = p.fogIntensity;
  const hail = p.hailIntensity;
  const frostRain = p.freezingRainIntensity;
  const thunder = p.thunderIntensity;
  // Tikslius mm/h naudojame pirmiausia. Kai turime tik WMO kodą,
  // pasirenkame atitinkamo stiprumo lietaus įrašą.
  const rate = p.rainRate || (p.drizzleIntensity ? p.drizzleIntensity :
    p.downpourIntensity ? p.downpourIntensity * 14 : p.rainIntensity ** 2 * 13);
  const wet = unit((rate / 20) ** .39);
  const cover = Math.max(p.snowCoverIntensity, snow);
  const blustery = ramp(.13, .84, wind + gust * .25);
  const calm = (1 - ramp(.12, .56, wind)) * (1 - ramp(.025, .48, wet)) *
    (1 - ramp(0, .25, Math.max(hail, snow, thunder, frostRain))) * (1 - .62 * fog);
  const wildlife = ramp(1, 12, t) * (1 - ramp(28, 37, t)) * (1 - ramp(0, .2, cover)) *
    (1 - arid * .82) * growing * calm;
  const open = (1 - frozen) ** 1.6;
  const bare = (1 - ramp(0, 3, p.snowDepthCm)) * ramp(-3, 4, t);
  const rustle = ramp(0, .12, wind) * bare * (1 - cover) * (1 - .46 * wet) * (1 - .46 * fog);
  const dry = Math.max(autumn * (1 - tropics), arid);
  // Vienodo galingumo perėjimai. Keičiantis lašų tankiui garsas
  // stiprėja ir ten, kur vieną įrašą palaipsniui pakeičia kitas.
  const body = .38 + .96 * ramp(.13, 3.2, rate);
  const sheet = 1.30 * ramp(3.7, 13.8, rate);
  const drops = wet * Math.cos(body) * Math.cos(sheet);
  const drizzleTail = !rate ? .065 * Math.max(p.lakeThaw * frozen,
    p.groundWetness * ramp(0, 6, t)) * (1 - cover) : 0;
  const force = Math.max(wind, wet, hail, thunder, snow);
  const mix = {
    pines: (.23 + .13 * wind) * air * (1 - .36 * fog) * (1 - .33 * cover) * (1 - .36 * force),
    wind: .83 * wind ** .78 * (1 - blustery * .36),
    gusts: (.22 * gust * ramp(.06,.4,wind) + .59 * blustery) * (1 - .18 * snow),
    leaves: rustle * dry * (.17 + .38 * wind) * (1 - .62 * p.groundWetness),
    grass: rustle * growing * (.12 + .23 * wind) * (1 - .72 * dry) * air,
    // Tylus vanduo lieka už paukščių ir lašų. Per audrą girdimos bangos.
    water: open * (.092 + .20 * Math.sqrt(wind)) * (1 - .64 * blustery) * (1 - .72 * wet) * air,
    waves: open * (.48 + .11 * gust) * blustery * (1 - .53 * wet),
    ice: frozen * (.08 + .18 * p.lakeThaw + .09 * wind + .07 * p.severeFreezeIntensity),
    snow: (.12 + .27 * wind) * snow + .12 * wind * p.snowCoverIntensity * ramp(-.2, -5, t),
    drizzle: drops * (1 - .72 * frostRain) + drizzleTail,
    rain: wet * Math.sin(body) * Math.cos(sheet) * (1 - .55 * hail),
    shower: wet * Math.sin(sheet) * (1 - .46 * hail),
    sleet: Math.max(.52 * frostRain, .56 * hail),
    hail: .43 * hail,
    birds: wildlife * (spring * .17 + .13) * ({dawn: 1, day: .54, dusk: .20, night: 0}[period]),
    frogs: wildlife * ramp(10, 18, t) * ramp(.32, .82, humid) * open *
      ({dawn: .045, day: 0, dusk: .20, night: .125}[period]),
  };
  const levels = {};
  for (const [id, gain] of Object.entries(mix)) {
    if (gain >= .025 && w.source !== 'pending') levels[id] = Math.min(1, gain);
  }
  const label = w.source === 'pending' ? '' : hail > .1 ? 'Krušos bildesys' :
    thunder >= .12 ? (rate >= 7 ? 'Liūtis ir griaustinis' : 'Griaustinis') :
    frostRain > .18 ? 'Šąlantys lašai' : rate >= 7 ? 'Smarkus lietus' :
    snow > .08 ? (wind > .45 ? 'Pustomas sniegas' : 'Krintantis sniegas') :
    rate > 0 && rate <= 1.4 ? 'Smulkūs lašai' : rate > 0 ? 'Lietaus šniokštimas' :
    wind > .49 ? 'Vėjo gūsiai' : frozen > .88 ? 'Užšalęs ežeras' : frozen > .45 ? 'Ledas pakrantėje' :
    fog > .35 ? 'Tyli pakrantė' : p.snowDepthCm >= 1 ? 'Vėjas pušyne' : levels.frogs > .045 ? 'Varlės pakrantėje' :
    levels.birds > .055 ? 'Miško paukščiai' : levels.leaves > .055 ? 'Lapų šnaresys' :
    levels.grass ? 'Žolės šnaresys' : levels.water ? 'Ežero bangelės' : 'Pušynas';
  return {
    period, periodLabelLt: PERIODS[period], soundLabelLt: label, levels,
    // Pianino frazės remiasi tik žemiškais orais. Kp keičia vien dangų.
    piano: { minor: winter + autumn > .5 || wet > .30 || period === 'night',
      space: (period === 'night' ? 1.35 : 1) * (1 + .35 * winter - .18 * force),
      gain: (.72 - .32 * force) * (w.source === 'pending' ? 0 : 1) },
  };
}
