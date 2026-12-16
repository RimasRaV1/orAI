// Vienas žingsnis - viena pasibaigusi valanda. Parametrai valdo meninį
// peizažą. Ledo kiekis yra vaizdo koeficientas, ne ledo storio matavimas.
const unit = n => Math.max(0, Math.min(1, n));
const ramp = (a, b, n) => unit((n - a) / (b - a));
const toward = (value, target, hours) => value + (target - value) * (1 - Math.exp(-1 / hours));

export const HISTORY_DAYS = 30;
export const HISTORY_HOURS = HISTORY_DAYS * 24;

export function initialLandscape() {
  return {
    moisture: .58, dryness: 0, growth: .38, frost: 0,
    snowCm: 0, snowOnIce: 0, thaw: 0, cold: 0, lakeIce: 0,
  };
}

export function advanceLandscape(prev, hour) {
  const t = hour.temperature;
  if (!Number.isFinite(t)) return prev;
  const rain = Math.max(0, hour.rain ?? 0);
  const sun = unit((hour.shortwaveRadiation ?? 0) / 800);
  const humid = unit((hour.humidity ?? 72) / 100);
  const wind = unit((hour.windSpeed ?? 8) / 50);
  const snow = Math.max(0, hour.snowfall ?? 0);
  const heat = ramp(12, 33, t);

  // Jei žinomas sniego gylis, jis svarbesnis už skaičiuojamą sankaupą.
  const melt = Math.max(0, t) * (.009 + .014 * sun) + rain * .12;
  const snowCm = Number.isFinite(hour.snowDepthCm)
    ? Math.max(0, hour.snowDepthCm)
    : Math.max(0, prev.snowCm + snow - melt);
  const thawWater = Math.min(Math.max(0, prev.snowCm - snowCm), melt * 2);

  // Dirvožemis po lietaus atsigauna anksčiau už lapus ir žolę.
  const evaporation = (.25 + 1.45 * sun + heat * (2.2 + 2 * sun) + wind)
    * (.44 + 1.12 * (1 - humid)) * ramp(-1, 10, t);
  let moisture = unit(prev.moisture + (Math.min(14, rain + thawWater) - evaporation / 24) / 43);
  if (Number.isFinite(hour.soilMoisture) && t > 0) {
    const observed = ramp(.055, .385, hour.soilMoisture);
    moisture = toward(moisture, observed, 36);
  }
  moisture -= Math.max(0, moisture - .77) / 110;
  const stress = ramp(.45, .055, moisture) * ramp(6, 23, t);
  const drying = stress > prev.dryness;
  const dryness = toward(prev.dryness, stress, drying ? 132 - 48 * heat : 330 - 196 * moisture);
  const shoots = ramp(3, 16, t) * ramp(.11, .69, moisture) * (1 - dryness) * (1 - ramp(0, 6, snowCm));
  const growth = toward(prev.growth, shoots, shoots > prev.growth ? 110 : 168);
  const crystals = ramp(.35, -2.5, t) * ramp(.6, .93, humid) * (1 - .65 * wind);
  const frost = toward(prev.frost, crystals, t > 1 ? 2 : 5);

  // Šalčio atsarga kaupiasi kelias paras. Vėjuotą dieną atviras
  // vanduo stingsta lėčiau, o po speigo ledo tirpsmas vėluoja.
  const chill = Math.max(0, -t - .28) * (1 - wind * .53 * (1 - prev.lakeIce));
  const warmth = Math.max(0, t - .12) * (1.32 + .52 * sun) + rain * 1.8;
  const cold = Math.min(105, Math.max(0, prev.cold + (chill - warmth) / 24));
  const lakeIce = Math.pow(ramp(3.2, 59, cold), .78);
  const thaw = toward(prev.thaw, ramp(.35, 6, t), t > 0 ? 15 : 8);
  // Ant naujai užšalusio vandens nėra anksčiau ant kranto iškritusio sniego.
  const dilution = lakeIce > 0 ? Math.min(1, prev.lakeIce / lakeIce) : 0;
  const snowOnIce = lakeIce === 0 ? 0 : Math.min(32,
    Math.max(0, prev.snowOnIce * dilution + snow - melt * 1.24));
  return { moisture, dryness, growth, frost, snowCm, snowOnIce, cold, lakeIce, thaw };
}

export function landscapeLabel(state) {
  if (!state) return '';
  if (state.lakeIce > .04 && state.thaw > .26) return 'Atodrėkis';
  if (state.lakeIce > .94) return 'Užšalęs ežeras';
  if (state.lakeIce > .42) return 'Dalį ežero dengia ledas';
  if (state.lakeIce > .025) return 'Ledas prie krantų';
  if (state.snowCm > 0 && state.thaw > .3) return 'Tirpsta sniegas';
  if (state.snowCm >= .5) return 'Apsnigta pakrantė';
  if (state.frost > .2) return 'Šerkšnas';
  if (state.dryness > .08 && state.moisture > .53) return 'Atsigauna žaluma';
  if (state.dryness > .38) return 'Išdžiūvusi pakrantė';
  if (state.dryness > .14) return 'Gelsta žolė';
  if (state.growth > .58) return 'Sodri žaluma';
  if (state.moisture > .77) return 'Drėgna pakrantė';
  return 'Atviras vanduo';
}

// Laboratorija naudoja tą patį valandinį modelį. Dienos temperatūra
// apibūdina popietę, kritulių slankiklio vertė - trumpą dienos epizodą.
export function simulateDay(state, weather) {
  for (let h = 0; h < 24; h++) {
    const light = Math.max(0, Math.cos((h - 12) * Math.PI / 14));
    const pulse = h >= 11 && h <= 13;
    state = advanceLandscape(state, {
      temperature: weather.temperature - Math.max(0, weather.temperature / 3) * (1 - light),
      humidity: weather.humidity,
      windSpeed: weather.windSpeed,
      shortwaveRadiation: light * (800 - 6.5 * weather.cloudCover),
      rain: pulse ? weather.rain : 0,
      snowfall: pulse ? weather.snowfall : 0,
    });
  }
  return state;
}

export function simulateLandscape(weather, days) {
  let state = initialLandscape();
  for (let i = 0; i < days; i++) state = simulateDay(state, weather);
  // Laboratorijoje žemės dangą atskirai nustato sniego slankiklis.
  return { ...state, snowCm: weather.snowDepthCm };
}
