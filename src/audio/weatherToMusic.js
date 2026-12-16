import { soundscape } from './soundscape.js';
import { getSeasonFromDate, getSeasonLabelLt } from '../services/weatherApi.js';

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

function num(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

const VALID_SEASONS = new Set(['winter', 'spring', 'summer', 'autumn']);

function computeSeasonWeights(season, timestamp, lat, isSimulation) {
  if (isSimulation || !timestamp) {
    return {
      winter: season === 'winter' ? 1 : 0,
      spring: season === 'spring' ? 1 : 0,
      summer: season === 'summer' ? 1 : 0,
      autumn: season === 'autumn' ? 1 : 0,
    };
  }

  const parsed = new Date(timestamp);
  if (!Number.isFinite(parsed.getTime())) {
    return {
      winter: season === 'winter' ? 1 : 0,
      spring: season === 'spring' ? 1 : 0,
      summer: season === 'summer' ? 1 : 0,
      autumn: season === 'autumn' ? 1 : 0,
    };
  }

  const startOfYear = new Date(parsed.getFullYear(), 0, 0);
  const dayOfYear = (parsed - startOfYear) / (1000 * 60 * 60 * 24);
  const numericLat = Number(lat);
  const shiftedDay =
    Number.isFinite(numericLat) && numericLat < 0
      ? (dayOfYear + 182.5) % 365
      : dayOfYear % 365;

  // Peak centers in Northern Hemisphere day-of-year:
  // winter: Jan 15 (15), spring: Apr 15 (105), summer: Jul 16 (197), autumn: Oct 15 (288)
  const peaks = {
    winter: 15,
    spring: 105,
    summer: 197,
    autumn: 288,
  };

  const raw = {};
  let sum = 0;
  for (const key of Object.keys(peaks)) {
    const diff = Math.abs(shiftedDay - peaks[key]);
    const wrapDiff = Math.min(diff, 365 - diff);
    // Raised cosine kernel with 92-day half-width -> crisp core season with smooth boundary blend
    const w = wrapDiff >= 92 ? 0 : Math.pow(Math.cos((wrapDiff / 92) * (Math.PI / 2)), 2);
    raw[key] = w;
    sum += w;
  }

  if (sum <= 0.0001) {
    return {
      winter: season === 'winter' ? 1 : 0,
      spring: season === 'spring' ? 1 : 0,
      summer: season === 'summer' ? 1 : 0,
      autumn: season === 'autumn' ? 1 : 0,
    };
  }

  const winter = round3(raw.winter / sum);
  const spring = round3(raw.spring / sum);
  const summer = round3(raw.summer / sum);
  const autumn = round3(Math.max(0, 1 - winter - spring - summer));
  return { winter, spring, summer, autumn };
}

function getDrizzleCodeFloor(code) {
  switch (code) {
    case 51:
      return 0.45;
    case 53:
      return 0.72;
    case 55:
      return 0.92;
    case 56:
      return 0.48;
    case 57:
      return 0.68;
    default:
      return 0;
  }
}

function getRainCodeFloor(code, precipitation) {
  switch (code) {
    case 51:
      return 0.16;
    case 53:
      return 0.26;
    case 55:
    case 56:
    case 57:
      return 0.38;
    case 61:
    case 80:
      return 0.34;
    case 63:
    case 66:
    case 81:
      return 0.56;
    case 65:
    case 67:
    case 82:
      return 0.86;
    case 95:
      return precipitation > 0 ? 0.44 : 0;
    case 96:
      return 0.66;
    case 99:
      return 0.88;
    default:
      return 0;
  }
}

function getDownpourCodeFloor(code) {
  switch (code) {
    case 65:
      return 0.78;
    case 81:
      return 0.58;
    case 82:
      return 0.94;
    case 99:
      return 0.84;
    default:
      return 0;
  }
}

function getFreezingRainCodeFloor(code) {
  switch (code) {
    case 56:
      return 0.55;
    case 57:
      return 0.8;
    case 66:
      return 0.78;
    case 67:
      return 0.96;
    default:
      return 0;
  }
}

function getHailCodeFloor(code) {
  switch (code) {
    case 77:
      return 0.42;
    case 96:
      return 0.78;
    case 99:
      return 0.95;
    default:
      return 0;
  }
}

function getSnowCodeFloor(code) {
  switch (code) {
    case 71:
    case 85:
      return 0.38;
    case 73:
      return 0.66;
    case 75:
    case 86:
      return 0.9;
    default:
      return 0;
  }
}

function getThunderCodeIntensity(code) {
  switch (code) {
    case 95:
      return 0.72;
    case 96:
      return 0.84;
    case 99:
      return 0.98;
    default:
      return 0;
  }
}

export function mapWeatherToMusic(weather) {
  const w = weather || {};

  const isDay = w.isDay !== undefined ? Boolean(w.isDay) : true;
  const temperature = num(w.temperature, 12);
  const humidity = clamp(num(w.humidity, 62), 0, 100);
  const cloudCover = clamp(num(w.cloudCover, 25), 0, 100);
  const visibility = Math.max(50, num(w.visibility, 20000));
  const shortwaveRadiation = Math.max(0, num(w.shortwaveRadiation, 0));
  const windSpeed = Math.max(0, num(w.windSpeed, 8));
  const windGusts = Math.max(windSpeed, num(w.windGusts, windSpeed * 1.2));
  const windDirection = Math.round(((num(w.windDirection, 210) % 360) + 360) % 360);
  const precipitation = Math.max(0, num(w.precipitation, 0));
  const rainRate = Math.max(0, num(w.rain, 0));
  const snowfall = Math.max(0, num(w.snowfall, 0));
  const hailInput = w.hail !== undefined && w.hail !== null ? clamp01(num(w.hail, 0)) : 0;
  const weatherCode = Math.round(num(w.weatherCode, 0));
  const kpIndex = round3(clamp(num(w.kpIndex, 1.5), 0, 9));
  const hasThunderOverride =
    w.thunderOverride !== undefined && w.thunderOverride !== null;
  const thunderOverride = hasThunderOverride ? clamp01(num(w.thunderOverride, 0)) : 0;

  // 1. Wind and gustiness
  const speedNorm = clamp01(windSpeed / 65);
  const gustNorm = clamp01(windGusts / 95);
  const windIntensity = round3(clamp01(speedNorm * 0.72 + gustNorm * 0.28));
  const gustDelta = Math.max(0, windGusts - windSpeed);
  const gustiness = round3(clamp01((gustDelta / 35) * (0.7 + 0.3 * speedNorm)));

  // 2. Drizzle, Rain, Downpour, Freezing Rain
  const snowOnly = getSnowCodeFloor(weatherCode) > 0 || weatherCode === 77;
  const effectiveRainRate = rainRate > 0 ? rainRate : !snowOnly && snowfall <= 0 &&
    !(weatherCode >= 96 && w.rain === 0) ? precipitation : 0;
  const rainCodeFloor = hasThunderOverride && weatherCode >= 95 ? 0 : getRainCodeFloor(weatherCode, precipitation);
  const rainRateCurve =
    effectiveRainRate > 0 ? Math.pow(clamp01(effectiveRainRate / 14), 0.72) : 0;
  const rainIntensity = round3(clamp01(Math.max(rainRateCurve, rainCodeFloor)));

  const drizzleCodeFloor = getDrizzleCodeFloor(weatherCode);
  const drizzleRateCurve =
    effectiveRainRate > 0 && effectiveRainRate <= 1.8
      ? clamp01(effectiveRainRate / 0.85) * clamp01((1.8 - effectiveRainRate) / 0.75)
      : 0;
  const drizzleIntensity = round3(
    clamp01(Math.max(drizzleCodeFloor, drizzleRateCurve)),
  );

  const downpourCodeFloor = hasThunderOverride && weatherCode >= 95 ? 0 : getDownpourCodeFloor(weatherCode);
  const downpourRateCurve =
    effectiveRainRate > 5.5 ? clamp01((effectiveRainRate - 5.5) / 10.5) : 0;
  const downpourIntensity = round3(
    clamp01(Math.max(downpourCodeFloor, downpourRateCurve)),
  );

  const freezingRainCodeFloor = getFreezingRainCodeFloor(weatherCode);
  const freezingRainThermal =
    (effectiveRainRate > 0.08 || rainCodeFloor > 0.15) && temperature <= 0.6
      ? clamp01((1.1 - temperature) / 3.0) *
        clamp01(Math.max(effectiveRainRate / 3.0, rainCodeFloor))
      : 0;
  const freezingRainIntensity = round3(
    clamp01(Math.max(freezingRainCodeFloor, freezingRainThermal)),
  );

  // 3. Hail
  const hailCodeFloor = getHailCodeFloor(weatherCode);
  const hailIntensity = round3(w.hail == null ? hailCodeFloor : hailInput);

  // 4. Frost factor, Snow, Hoarfrost, Severe Freeze (speigas)
  const thermalFrost = clamp01((2 - temperature) / 17);
  const freezingCodeFloor =
    weatherCode === 48 ||
    weatherCode === 56 ||
    weatherCode === 57 ||
    weatherCode === 66 ||
    weatherCode === 67
      ? 0.5
      : 0;
  const frostFactor = round3(clamp01(Math.max(thermalFrost, freezingCodeFloor)));

  const snowRateCurve = snowfall > 0 ? Math.pow(clamp01(snowfall / 6), .52) : 0;
  const snowCodeFloor = getSnowCodeFloor(weatherCode);
  const snowFrostIntensity = round3(
    snowRateCurve || snowCodeFloor,
  );

  const rimeFogFloor = weatherCode === 48 ? 0.88 : 0;
  const humidFrost =
    temperature <= 0.5 && humidity >= 78
      ? clamp01((1.2 - temperature) / 5.5) * clamp01((humidity - 72) / 22)
      : 0;
  const hoarfrostIntensity = round3(
    clamp01(
      Math.max(rimeFogFloor, humidFrost, freezingRainIntensity * 0.65),
    ),
  );

  const severeFreezeIntensity = round3(clamp01((-8 - temperature) / 14));

  // 5. Heat (karstis / kaitra)
  const baseHeat = clamp01((temperature - 24) / 12);
  const radiationBoost =
    temperature > 22
      ? clamp01((shortwaveRadiation - 420) / 520) * 0.18
      : 0;
  const dryAirBoost =
    temperature > 24 ? clamp01((55 - humidity) / 35) * 0.12 : 0;
  const heatIntensity = round3(
    clamp01(baseHeat > 0 ? baseHeat + radiationBoost + dryAirBoost : 0),
  );

  // 6. Fog / Mist (rukas / migla)
  const fogCodeFloor = weatherCode === 48 ? 0.92 : weatherCode === 45 ? 0.88 : 0;
  const visibilityFog =
    visibility < 2000 ? clamp01((2000 - visibility) / 1750) : 0;
  const calmHumidFog =
    humidity >= 93 && windSpeed < 12
      ? clamp01((humidity - 92) / 7) * clamp01((12 - windSpeed) / 10) * 0.65
      : 0;
  const fogIntensity = round3(
    clamp01(Math.max(fogCodeFloor, visibilityFog, calmHumidFog)),
  );

  // 7. Thunder
  const thunderCode = getThunderCodeIntensity(weatherCode);
  // CAPE rodo tik sąlygas konvekcijai. Vien jo griaustiniui nepakanka.
  const thunderIntensity = hasThunderOverride ? thunderOverride : thunderCode;

  // 8. Geomagnetic waves (NOAA Kp 0..9)
  let geomagneticRaw = 0;
  if (kpIndex > 2.0) {
    if (kpIndex < 2.5) {
      geomagneticRaw = ((kpIndex - 2.0) / 0.5) * 0.08;
    } else {
      geomagneticRaw = 0.08 + ((kpIndex - 2.5) / 5.0) * 0.92;
    }
  }
  const geomagneticIntensity = round3(clamp01(geomagneticRaw));

  // 9. Season & ground precipitation cover
  const season = VALID_SEASONS.has(w.season)
    ? w.season
    : getSeasonFromDate(w.timestamp, w.lat);
  const seasonLabelLt = w.seasonLabelLt || getSeasonLabelLt(season);
  const isSimulation = w.source === 'simulation';
  const seasonWeights = computeSeasonWeights(season, w.timestamp, w.lat, isSimulation);

  const snowDepthCm = round1(
    Math.max(
      0,
      w.snowDepthCm !== undefined && w.snowDepthCm !== null
        ? num(w.snowDepthCm, 0)
        : num(w.snowDepth, 0) * 100,
    ),
  );
  const snowCoverIntensity =
    snowDepthCm <= 0
      ? 0
      : round3(clamp(Math.pow(snowDepthCm / 50, 0.72), 0.08, 1));

  const groundWetness = round3(
    clamp01(
      w.groundWetness !== undefined && w.groundWetness !== null
        ? num(w.groundWetness, 0)
        : Math.max(rainIntensity * 0.85, fogIntensity * 0.28),
    ),
  );
  const iceGlazeIntensity = round3(
    clamp01(
      w.iceGlaze !== undefined && w.iceGlaze !== null
        ? num(w.iceGlaze, 0)
        : freezingRainIntensity,
    ),
  );
  const hailCoverIntensity = round3(
    clamp01(
      w.hailCover !== undefined && w.hailCover !== null
        ? num(w.hailCover, 0)
        : hailIntensity,
    ),
  );

  let surfaceCoverType = w.surfaceCoverType;
  let surfaceCoverLabelLt = w.surfaceCoverLabelLt;
  if (!surfaceCoverType || !surfaceCoverLabelLt) {
    if (snowDepthCm >= 8) {
      surfaceCoverType = 'deep-snow';
      surfaceCoverLabelLt = `Sniegas ${Math.round(snowDepthCm)} cm`;
    } else if (iceGlazeIntensity >= 0.4) {
      surfaceCoverType = 'ice-glaze';
      surfaceCoverLabelLt = 'Ledas ir plikledis';
    } else if (hailCoverIntensity >= 0.35) {
      surfaceCoverType = 'hail';
      surfaceCoverLabelLt = 'Krušos danga';
    } else if (snowDepthCm >= 0.5) {
      surfaceCoverType = 'light-snow';
      surfaceCoverLabelLt = `Plonas sniegas ${snowDepthCm < 2 ? round1(snowDepthCm) : Math.round(snowDepthCm)} cm`;
    } else if (groundWetness >= 0.25) {
      surfaceCoverType = 'wet';
      surfaceCoverLabelLt = 'Šlapia danga';
    } else if (hoarfrostIntensity >= 0.2 || severeFreezeIntensity >= 0.2) {
      surfaceCoverType = 'frost';
      surfaceCoverLabelLt = 'Šerkšno danga';
    } else {
      surfaceCoverType = 'dry';
      surfaceCoverLabelLt = 'Sausa danga';
    }
  }

  const cloudFactor = round3(clamp01(cloudCover / 100));

  // Combined storm / atmospheric energy (0..1)
  const primaryPhenomenon = Math.max(
    windIntensity * 0.82,
    rainIntensity * 0.82,
    downpourIntensity * 0.92,
    freezingRainIntensity * 0.68,
    hailIntensity * 0.94,
    snowFrostIntensity * 0.7,
    severeFreezeIntensity * 0.62,
    heatIntensity * 0.52,
    fogIntensity * 0.32,
    geomagneticIntensity * 0.64,
    thunderIntensity,
  );
  const synergySum = clamp01(
    windIntensity * 0.3 +
      rainIntensity * 0.28 +
      downpourIntensity * 0.22 +
      freezingRainIntensity * 0.18 +
      hailIntensity * 0.42 +
      snowFrostIntensity * 0.24 +
      severeFreezeIntensity * 0.2 +
      heatIntensity * 0.14 +
      geomagneticIntensity * 0.26 +
      thunderIntensity * 0.5 +
      gustiness * 0.14 +
      cloudFactor * 0.06,
  );
  const stormEnergy = round3(clamp01(primaryPhenomenon * 0.48 + synergySum * 0.52));

  const activePhenomena = [
    {
      id: 'wind',
      labelLt: 'Vėjas',
      intensity: windIntensity,
      active: windIntensity >= 0.14,
      group: 'air',
    },
    {
      id: 'drizzle',
      labelLt: 'Dulksna',
      intensity: drizzleIntensity,
      active: drizzleIntensity >= 0.15,
      group: 'rain',
    },
    {
      id: 'rain',
      labelLt: 'Lietus',
      intensity: rainIntensity,
      active: rainIntensity >= 0.15,
      group: 'rain',
    },
    {
      id: 'downpour',
      labelLt: 'Liūtis',
      intensity: downpourIntensity,
      active: downpourIntensity >= 0.15,
      group: 'rain',
    },
    {
      id: 'freezingRain',
      labelLt: 'Lijundra',
      intensity: freezingRainIntensity,
      active: freezingRainIntensity >= 0.15,
      group: 'ice',
    },
    {
      id: 'hail',
      labelLt: 'Kruša',
      intensity: hailIntensity,
      active: hailIntensity >= 0.12,
      group: 'ice',
    },
    {
      id: 'snow',
      labelLt: 'Sniegas',
      intensity: snowFrostIntensity,
      active: snowFrostIntensity >= 0.14,
      group: 'ice',
    },
    {
      id: 'hoarfrost',
      labelLt: 'Šerkšnas',
      intensity: hoarfrostIntensity,
      active: hoarfrostIntensity >= 0.18,
      group: 'ice',
    },
    {
      id: 'severeFreeze',
      labelLt: 'Speigas',
      intensity: severeFreezeIntensity,
      active: severeFreezeIntensity >= 0.14,
      group: 'ice',
    },
    {
      id: 'heat',
      labelLt: 'Karštis',
      intensity: heatIntensity,
      active: heatIntensity >= 0.14,
      group: 'thermal',
    },
    {
      id: 'fog',
      labelLt: 'Rūkas',
      intensity: fogIntensity,
      active: fogIntensity >= 0.16,
      group: 'air',
    },
    {
      id: 'thunder',
      labelLt: 'Perkūnija',
      intensity: thunderIntensity,
      active: thunderIntensity >= 0.12,
      group: 'storm',
    },
    {
      id: 'geomagnetic',
      labelLt: 'Geomagnetika',
      intensity: geomagneticIntensity,
      active: geomagneticIntensity >= 0.15,
      group: 'space',
    },
  ];

  const profile = {
    windIntensity,
    gustiness,
    rainRate: effectiveRainRate,
    drizzleIntensity,
    rainIntensity,
    downpourIntensity,
    freezingRainIntensity,
    hailIntensity,
    snowFrostIntensity,
    hoarfrostIntensity,
    severeFreezeIntensity,
    frostFactor,
    heatIntensity,
    fogIntensity,
    thunderIntensity,
    geomagneticIntensity,
    kpIndex,
    season,
    seasonLabelLt,
    seasonWeights,
    snowDepthCm,
    snowCoverIntensity,
    lakeIce: clamp01(num(w.landscape?.lakeIce, 0)),
    lakeThaw: clamp01(num(w.landscape?.thaw, 0)),
    leafDryness: clamp01(num(w.landscape?.dryness, 0)),
    groundWetness,
    iceGlazeIntensity,
    hailCoverIntensity,
    surfaceCoverType,
    surfaceCoverLabelLt,
    stormEnergy,
    cloudFactor,
    isDay,
    temperature,
    windDirection,
    activePhenomena,
  };
  return { ...profile, ...soundscape(profile, w) };
}
