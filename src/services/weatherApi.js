import { HISTORY_HOURS } from './landscape.js';
import { weatherHistory } from './weatherHistory.js';

let previousHours;

const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const OPEN_METEO_GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const NOAA_KP_INDEX_URL =
  'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';

function requestData(url, options = {}) {
  return fetch(url, {
    ...options,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
  });
}

const KP_CACHE_TTL_MS = 10 * 60 * 1000;
const KP_FALLBACK_VALUE = 1.5;

let kpCache = {
  value: null,
  expiresAt: 0,
};

const CORE_WEATHER_FIELDS = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'precipitation',
  'rain',
  'showers',
  'snowfall',
  'weather_code',
  'cloud_cover',
  'surface_pressure',
  'wind_speed_10m',
  'wind_gusts_10m',
  'wind_direction_10m',
  'is_day',
];

const EXTENDED_WEATHER_FIELDS = [
  ...CORE_WEATHER_FIELDS,
  'dew_point_2m',
  'cape',
  'visibility',
  'shortwave_radiation',
  'snow_depth',
  'soil_temperature_0cm',
];

const WMO_LABELS_LT = {
  0: 'Giedra',
  1: 'Daugiausia giedra',
  2: 'Nepastoviai debesuota',
  3: 'Debesuota',
  45: 'Rūkas',
  48: 'Šerkšno rūkas',
  51: 'Silpna dulksna',
  53: 'Vidutinė dulksna',
  55: 'Smarki dulksna',
  56: 'Silpna lijundra',
  57: 'Smarki lijundra',
  61: 'Silpnas lietus',
  63: 'Vidutinis lietus',
  65: 'Smarkus lietus',
  66: 'Silpnas šąlantis lietus',
  67: 'Smarkus šąlantis lietus',
  71: 'Silpnas snygis',
  73: 'Vidutinis snygis',
  75: 'Smarkus snygis',
  77: 'Sniego kruopos',
  80: 'Silpna liūtis',
  81: 'Vidutinė liūtis',
  82: 'Smarki liūtis',
  85: 'Silpnas sniego šuoras',
  86: 'Smarkus sniego šuoras',
  95: 'Perkūnija',
  96: 'Perkūnija su kruša',
  99: 'Smarki perkūnija su kruša',
};

const SEASON_LABELS_LT = {
  winter: 'Žiema',
  spring: 'Pavasaris',
  summer: 'Vasara',
  autumn: 'Ruduo',
};

const VALID_SEASONS = new Set(['winter', 'spring', 'summer', 'autumn']);

export function getWmoLabelLt(code) {
  const numeric = Number(code);
  if (!Number.isFinite(numeric)) {
    return 'Nepastovūs orai';
  }
  const rounded = Math.round(numeric);
  if (Object.prototype.hasOwnProperty.call(WMO_LABELS_LT, rounded)) {
    return WMO_LABELS_LT[rounded];
  }
  if (rounded >= 95) return 'Perkūnija';
  if (rounded >= 85) return 'Sniego šuoras';
  if (rounded >= 80) return 'Liūtis';
  if (rounded >= 70) return 'Snygis';
  if (rounded >= 60) return 'Lietus';
  if (rounded >= 50) return 'Dulksna';
  if (rounded >= 40) return 'Rūkas';
  if (rounded >= 1 && rounded <= 3) return 'Debesuota';
  return 'Nepastovūs orai';
}

export function getGeomagneticLabelLt(kpIndex) {
  const kp = Number(kpIndex);
  if (!Number.isFinite(kp) || kp < 2.5) return 'Ramus laukas';
  if (kp < 4.5) return 'Vidutinis aktyvumas';
  if (kp < 6.0) return 'Aktyvus laukas';
  if (kp < 7.5) return 'Geomagnetinė audra';
  return 'Stipri geomagnetinė audra';
}

export function getSeasonFromDate(timestamp, lat = 55.9349) {
  let month = new Date().getMonth();
  if (timestamp) {
    const parsed = new Date(timestamp);
    if (Number.isFinite(parsed.getTime())) {
      month = parsed.getMonth();
    }
  }

  let season = 'winter';
  if (month >= 2 && month <= 4) {
    season = 'spring';
  } else if (month >= 5 && month <= 7) {
    season = 'summer';
  } else if (month >= 8 && month <= 10) {
    season = 'autumn';
  }

  const numericLat = Number(lat);
  if (Number.isFinite(numericLat) && numericLat < 0) {
    const flipped = {
      winter: 'summer',
      summer: 'winter',
      spring: 'autumn',
      autumn: 'spring',
    };
    return flipped[season];
  }
  return season;
}

export function getSeasonLabelLt(season) {
  return SEASON_LABELS_LT[season] || SEASON_LABELS_LT.winter;
}

export const CURATED_LOCATIONS = [
  {
    id: 'siauliai',
    name: 'Šiauliai',
    country: 'Lietuva',
    region: 'Šiaulių apskritis',
    lat: 55.9349,
    lon: 23.3137,
  },
  {
    id: 'klaipeda',
    name: 'Klaipėda',
    country: 'Lietuva',
    region: 'Klaipėdos apskritis',
    lat: 55.7033,
    lon: 21.1443,
  },
  {
    id: 'vilnius',
    name: 'Vilnius',
    country: 'Lietuva',
    region: 'Vilniaus apskritis',
    lat: 54.6872,
    lon: 25.2797,
  },
  {
    id: 'reykjavik',
    name: 'Reikjavikas',
    country: 'Islandija',
    region: 'Höfuðborgarsvæðið',
    lat: 64.1466,
    lon: -21.9426,
  },
  {
    id: 'bergen',
    name: 'Bergenas',
    country: 'Norvegija',
    region: 'Vestland',
    lat: 60.3913,
    lon: 5.3221,
  },
  {
    id: 'tromso',
    name: 'Tromsė',
    country: 'Norvegija',
    region: 'Troms',
    lat: 69.6492,
    lon: 18.9553,
  },
  {
    id: 'tokyo',
    name: 'Tokijas',
    country: 'Japonija',
    region: 'Kanto',
    lat: 35.6762,
    lon: 139.6503,
  },
  {
    id: 'zurich',
    name: 'Ciurichas',
    country: 'Šveicarija',
    region: 'Zürich',
    lat: 47.3769,
    lon: 8.5417,
  },
];

function num(value, fallback = 0) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round1(value) {
  return Math.round(num(value, 0) * 10) / 10;
}

function round2(value) {
  return Math.round(num(value, 0) * 100) / 100;
}

function deriveHailFromCode(code) {
  if (code === 99) return 0.92;
  if (code === 96) return 0.72;
  if (code === 77) return 0.38;
  return 0;
}

function estimateDewPoint(temp, humidity) {
  const safeH = clamp(num(humidity, 65), 5, 100);
  return round1(num(temp, 10) - (100 - safeH) / 5);
}

function isLiquidPrecipCode(code) {
  return (
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    code === 95 ||
    code === 96 ||
    code === 99
  );
}

function getFreezingRainGlazeFloor(code) {
  if (code === 67) return 0.96;
  if (code === 57) return 0.86;
  if (code === 66) return 0.82;
  if (code === 56) return 0.65;
  if (code === 48) return 0.28;
  return 0;
}

function deriveGroundCover({
  code,
  temperature,
  soilTemperature,
  humidity,
  combinedRain,
  recentRain3h,
  snowfall,
  snowDepthCm,
  hail,
  explicitWetness,
  explicitIceGlaze,
  explicitHailCover,
}) {
  const hasExplicitWetness =
    explicitWetness !== undefined && explicitWetness !== null;
  let groundWetness = 0;

  if (hasExplicitWetness) {
    groundWetness = clamp(num(explicitWetness, 0), 0, 1);
  } else {
    const currentLiquid =
      combinedRain > 0
        ? clamp(0.22 + (combinedRain / 4.2) * 0.78, 0.22, 1)
        : isLiquidPrecipCode(code)
          ? 0.38
          : 0;
    const recentWet =
      recentRain3h > 0
        ? clamp(Math.pow(recentRain3h / 6.0, 0.72), 0.14, 0.95)
        : 0;
    const humidFogWet =
      temperature > 0.5 && (humidity >= 92 || code === 45)
        ? clamp(((humidity - 88) / 14) * (code === 45 ? 0.55 : 0.38), 0, 0.48)
        : 0;
    const meltingSnowWet =
      snowDepthCm >= 1 && temperature >= 1.2
        ? clamp((temperature - 1.0) / 5.0, 0.12, 0.45)
        : 0;

    groundWetness = Math.max(currentLiquid, recentWet, humidFogWet, meltingSnowWet);
    if (snowDepthCm >= 10 && temperature <= 0 && combinedRain <= 0.1) {
      groundWetness *= 0.15;
    }
  }
  groundWetness = round2(clamp(groundWetness, 0, 1));

  const hasExplicitIce =
    explicitIceGlaze !== undefined && explicitIceGlaze !== null;
  let iceGlaze = 0;

  if (hasExplicitIce) {
    iceGlaze = clamp(num(explicitIceGlaze, 0), 0, 1);
  } else {
    const codeGlaze = getFreezingRainGlazeFloor(code);
    const freezingSurface = temperature <= 0.5 || soilTemperature <= 0;
    const wetFreezeGlaze =
      groundWetness > 0.12 && freezingSurface
        ? clamp(
            groundWetness *
              0.92 *
              clamp((1.2 - Math.min(temperature, soilTemperature)) / 3.0, 0.4, 1),
            0,
            0.94,
          )
        : 0;
    iceGlaze = Math.max(codeGlaze, wetFreezeGlaze);
  }
  iceGlaze = round2(clamp(iceGlaze, 0, 1));

  const hailCover = round2(
    clamp(
      explicitHailCover !== undefined && explicitHailCover !== null
        ? num(explicitHailCover, 0)
        : num(hail, 0),
      0,
      1,
    ),
  );

  let surfaceCoverType = 'dry';
  let surfaceCoverLabelLt = 'Sausa danga';

  if (snowDepthCm >= 8) {
    surfaceCoverType = 'deep-snow';
    surfaceCoverLabelLt = `Sniegas ${Math.round(snowDepthCm)} cm`;
  } else if (iceGlaze >= 0.4) {
    surfaceCoverType = 'ice-glaze';
    surfaceCoverLabelLt = 'Ledas ir plikledis';
  } else if (hailCover >= 0.35) {
    surfaceCoverType = 'hail';
    surfaceCoverLabelLt = 'Krušos danga';
  } else if (snowDepthCm >= 0.5) {
    surfaceCoverType = 'light-snow';
    const displayCm =
      snowDepthCm < 2 ? round1(snowDepthCm) : Math.round(snowDepthCm);
    surfaceCoverLabelLt = `Plonas sniegas ${displayCm} cm`;
  } else if (groundWetness >= 0.25) {
    surfaceCoverType = 'wet';
    surfaceCoverLabelLt = 'Šlapia danga';
  } else if (
    (temperature <= 0.5 && humidity >= 78) ||
    code === 48 ||
    (soilTemperature <= -1.0 && humidity >= 70) ||
    (snowfall > 0 && temperature <= 0.5)
  ) {
    surfaceCoverType = 'frost';
    surfaceCoverLabelLt = 'Šerkšno danga';
  }

  return {
    groundWetness,
    iceGlaze,
    hailCover,
    surfaceCoverType,
    surfaceCoverLabelLt,
  };
}

function buildWeatherState({
  locationName,
  country,
  lat,
  lon,
  timestamp,
  utcOffsetSeconds = 0,
  isDay,
  temperature,
  apparentTemperature,
  humidity,
  dewPoint,
  soilTemperature,
  cloudCover,
  pressure,
  pressureDelta3h = 0,
  visibility = 20000,
  shortwaveRadiation = 0,
  snowDepth,
  snowDepthCm,
  allowSnowDustingEstimate = true,
  recentRain3h = 0,
  groundWetness,
  iceGlaze,
  hailCover,
  windSpeed,
  windGusts,
  windDirection,
  precipitation,
  rain,
  showers = 0,
  snowfall,
  hail,
  weatherCode,
  cape,
  kpIndex = KP_FALLBACK_VALUE,
  geomagneticLabelLt,
  season,
  seasonLabelLt,
  thunderOverride,
  conditionLabel,
  source,
}) {
  const code = Math.round(num(weatherCode, 0));
  const safeLat = num(lat, 55.9349);
  const safeLon = num(lon, 23.3137);
  const safeTimestamp = timestamp || new Date().toISOString();
  const safeTemp = round1(temperature);
  const safeSoilTemp =
    soilTemperature !== undefined && soilTemperature !== null
      ? round1(soilTemperature)
      : safeTemp;
  const safeHumidity = Math.round(clamp(num(humidity, 60), 0, 100));
  const combinedRain = round1(Math.max(0, num(rain, 0)) + Math.max(0, num(showers, 0)));
  const safeSnowfall = round1(Math.max(0, num(snowfall, 0)));
  const safePrecip = round1(Math.max(0, num(precipitation, combinedRain + safeSnowfall)));
  const safeWind = round1(Math.max(0, num(windSpeed, 0)));
  const safeGusts = round1(Math.max(safeWind, num(windGusts, safeWind)));
  const safeHail = round2(
    clamp(
      hail !== undefined && hail !== null ? num(hail, 0) : deriveHailFromCode(code),
      0,
      1,
    ),
  );
  const safeKp = round2(clamp(num(kpIndex, KP_FALLBACK_VALUE), 0, 9));
  const safeVisibility = Math.round(Math.max(50, num(visibility, 20000)));
  const safeRadiation = Math.round(Math.max(0, num(shortwaveRadiation, 0)));
  const safeRecentRain3h = round1(Math.max(0, num(recentRain3h, combinedRain)));

  let resolvedSnowDepthCm = 0;
  if (snowDepthCm !== undefined && snowDepthCm !== null) {
    resolvedSnowDepthCm = round1(Math.max(0, num(snowDepthCm, 0)));
  } else if (snowDepth !== undefined && snowDepth !== null) {
    resolvedSnowDepthCm = round1(Math.max(0, num(snowDepth, 0) * 100));
  }

  if (
    allowSnowDustingEstimate &&
    resolvedSnowDepthCm <= 0 &&
    safeSnowfall > 0 &&
    safeTemp <= 0.5
  ) {
    resolvedSnowDepthCm = round1(clamp(0.5 + safeSnowfall * 0.45, 0.5, 2.0));
  }
  const safeSnowDepthMeters = round2(resolvedSnowDepthCm / 100);

  const safeDewPoint =
    dewPoint !== undefined && dewPoint !== null
      ? round1(dewPoint)
      : estimateDewPoint(safeTemp, safeHumidity);

  const resolvedSeason = VALID_SEASONS.has(season)
    ? season
    : getSeasonFromDate(safeTimestamp, safeLat);
  const resolvedSeasonLabelLt = seasonLabelLt || getSeasonLabelLt(resolvedSeason);

  const cover = deriveGroundCover({
    code,
    temperature: safeTemp,
    soilTemperature: safeSoilTemp,
    humidity: safeHumidity,
    combinedRain,
    recentRain3h: safeRecentRain3h,
    snowfall: safeSnowfall,
    snowDepthCm: resolvedSnowDepthCm,
    hail: safeHail,
    explicitWetness: groundWetness,
    explicitIceGlaze: iceGlaze,
    explicitHailCover: hailCover,
  });

  const state = {
    locationName: locationName || 'Nežinoma vietovė',
    country: country || '',
    lat: safeLat,
    lon: safeLon,
    timestamp: safeTimestamp,
    utcOffsetSeconds,
    isDay: Boolean(isDay),
    temperature: safeTemp,
    apparentTemperature: round1(apparentTemperature ?? safeTemp),
    humidity: safeHumidity,
    dewPoint: safeDewPoint,
    soilTemperature: safeSoilTemp,
    cloudCover: Math.round(clamp(num(cloudCover, 0), 0, 100)),
    pressure: Math.round(num(pressure, 1013)),
    pressureDelta3h: round1(pressureDelta3h),
    visibility: safeVisibility,
    shortwaveRadiation: safeRadiation,
    snowDepth: safeSnowDepthMeters,
    snowDepthCm: resolvedSnowDepthCm,
    recentRain3h: safeRecentRain3h,
    groundWetness: cover.groundWetness,
    iceGlaze: cover.iceGlaze,
    hailCover: cover.hailCover,
    surfaceCoverType: cover.surfaceCoverType,
    surfaceCoverLabelLt: cover.surfaceCoverLabelLt,
    season: resolvedSeason,
    seasonLabelLt: resolvedSeasonLabelLt,
    windSpeed: safeWind,
    windGusts: safeGusts,
    windDirection: Math.round(((num(windDirection, 0) % 360) + 360) % 360),
    precipitation: safePrecip,
    rain: combinedRain,
    snowfall: safeSnowfall,
    hail: safeHail,
    weatherCode: code,
    cape: Math.round(Math.max(0, num(cape, 0))),
    kpIndex: safeKp,
    geomagneticLabelLt: geomagneticLabelLt || getGeomagneticLabelLt(safeKp),
    conditionLabel: conditionLabel || getWmoLabelLt(code),
    source: source || 'live',
  };

  if (thunderOverride !== undefined && thunderOverride !== null) {
    state.thunderOverride = round2(clamp(num(thunderOverride, 0), 0, 1));
  }

  return state;
}

export const SIMULATION_PRESETS = [
  {
    id: 'calm-sun',
    label: 'Giedra ramybė',
    description: 'Pavasario rytas. Virš ežero girdėti paukščiai ir lengvas vėjas.',
    weather: buildWeatherState({
      locationName: 'Giedra ramybė',
      country: 'Orų laboratorija',
      lat: 55.9349,
      lon: 23.3137,
      isDay: true,
      season: 'spring',
      temperature: 20.0,
      apparentTemperature: 19.8,
      soilTemperature: 17.5,
      humidity: 54,
      dewPoint: 10.4,
      cloudCover: 14,
      pressure: 1022,
      pressureDelta3h: 0.4,
      visibility: 24000,
      shortwaveRadiation: 520,
      snowDepthCm: 0,
      recentRain3h: 0,
      groundWetness: 0,
      windSpeed: 6,
      windGusts: 10,
      windDirection: 215,
      precipitation: 0,
      rain: 0,
      snowfall: 0,
      hail: 0,
      weatherCode: 1,
      cape: 40,
      kpIndex: 1.4,
      source: 'simulation',
    }),
  },
  {
    id: 'summer-heat',
    label: 'Vasaros kaitra',
    description: 'Karšta vasaros diena. Šlama sausa žolė, krantą skalauja bangelės.',
    weather: buildWeatherState({
      locationName: 'Vasaros kaitra',
      country: 'Orų laboratorija',
      lat: 54.6872,
      lon: 25.2797,
      isDay: true,
      season: 'summer',
      temperature: 32.0,
      apparentTemperature: 33.4,
      soilTemperature: 34.0,
      humidity: 32,
      dewPoint: 13.2,
      cloudCover: 8,
      pressure: 1018,
      pressureDelta3h: -0.2,
      visibility: 22000,
      shortwaveRadiation: 880,
      snowDepthCm: 0,
      recentRain3h: 0,
      groundWetness: 0,
      windSpeed: 10,
      windGusts: 16,
      windDirection: 175,
      precipitation: 0,
      rain: 0,
      snowfall: 0,
      hail: 0,
      weatherCode: 0,
      cape: 260,
      kpIndex: 1.7,
      source: 'simulation',
    }),
  },
  {
    id: 'morning-fog',
    label: 'Rūko rytas',
    description: 'Rudens rytas. Rūke girdėti tik artimos bangelės ir silpnas vėjas.',
    weather: buildWeatherState({
      locationName: 'Rūko rytas',
      country: 'Orų laboratorija',
      lat: 55.9349,
      lon: 23.3137,
      isDay: true,
      season: 'autumn',
      temperature: 7.0,
      apparentTemperature: 6.4,
      soilTemperature: 6.5,
      humidity: 98,
      dewPoint: 6.7,
      cloudCover: 86,
      pressure: 1016,
      pressureDelta3h: 0.2,
      visibility: 320,
      shortwaveRadiation: 95,
      snowDepthCm: 0,
      recentRain3h: 0.4,
      groundWetness: 0.34,
      windSpeed: 4,
      windGusts: 6,
      windDirection: 120,
      precipitation: 0,
      rain: 0,
      snowfall: 0,
      hail: 0,
      weatherCode: 45,
      cape: 0,
      kpIndex: 1.2,
      source: 'simulation',
    }),
  },
  {
    id: 'fine-drizzle',
    label: 'Smulki dulksna',
    description: 'Rudeninė dulksna. Smulkūs lašai krinta ant šlapių lapų.',
    weather: buildWeatherState({
      locationName: 'Smulki dulksna',
      country: 'Orų laboratorija',
      lat: 60.3913,
      lon: 5.3221,
      isDay: true,
      season: 'autumn',
      temperature: 9.0,
      apparentTemperature: 7.8,
      soilTemperature: 8.2,
      humidity: 93,
      dewPoint: 7.9,
      cloudCover: 94,
      pressure: 1009,
      pressureDelta3h: -0.6,
      visibility: 3800,
      shortwaveRadiation: 110,
      snowDepthCm: 0,
      recentRain3h: 2.2,
      groundWetness: 0.65,
      windSpeed: 11,
      windGusts: 17,
      windDirection: 245,
      precipitation: 0.7,
      rain: 0.7,
      snowfall: 0,
      hail: 0,
      weatherCode: 53,
      cape: 25,
      kpIndex: 1.6,
      source: 'simulation',
    }),
  },
  {
    id: 'heavy-downpour',
    label: 'Smarki liūtis',
    description: 'Liūtis ir stiprūs vasaros vėjo gūsiai.',
    weather: buildWeatherState({
      locationName: 'Smarki liūtis',
      country: 'Orų laboratorija',
      lat: 60.3913,
      lon: 5.3221,
      isDay: false,
      season: 'summer',
      temperature: 13.0,
      apparentTemperature: 10.8,
      soilTemperature: 13.5,
      humidity: 96,
      dewPoint: 12.3,
      cloudCover: 100,
      pressure: 996,
      pressureDelta3h: -3.2,
      visibility: 2200,
      shortwaveRadiation: 0,
      snowDepthCm: 0,
      recentRain3h: 24.0,
      groundWetness: 1.0,
      windSpeed: 34,
      windGusts: 54,
      windDirection: 260,
      precipitation: 16.0,
      rain: 16.0,
      snowfall: 0,
      hail: 0,
      weatherCode: 82,
      cape: 340,
      kpIndex: 2.0,
      source: 'simulation',
    }),
  },
  {
    id: 'freezing-rain',
    label: 'Lijundra ir šerkšnas',
    description: 'Prie -1,5 °C lietus šąla ant šakų ir žemės.',
    weather: buildWeatherState({
      locationName: 'Lijundra ir šerkšnas',
      country: 'Orų laboratorija',
      lat: 55.9349,
      lon: 23.3137,
      isDay: true,
      season: 'winter',
      temperature: -1.5,
      apparentTemperature: -6.2,
      soilTemperature: -2.4,
      humidity: 94,
      dewPoint: -2.3,
      cloudCover: 98,
      pressure: 1005,
      pressureDelta3h: -1.4,
      visibility: 2800,
      shortwaveRadiation: 55,
      snowDepthCm: 4,
      recentRain3h: 4.5,
      groundWetness: 0.72,
      iceGlaze: 0.9,
      windSpeed: 16,
      windGusts: 26,
      windDirection: 75,
      precipitation: 2.4,
      rain: 2.4,
      snowfall: 0,
      hail: 0,
      weatherCode: 66,
      cape: 0,
      kpIndex: 1.8,
      source: 'simulation',
    }),
  },
  {
    id: 'hail-squall',
    label: 'Krušos škvalas',
    description: 'Vėjo gūsiai ir krušos ledėkų bildesys.',
    weather: buildWeatherState({
      locationName: 'Krušos škvalas',
      country: 'Orų laboratorija',
      lat: 47.3769,
      lon: 8.5417,
      isDay: true,
      season: 'summer',
      temperature: 11.0,
      apparentTemperature: 6.8,
      soilTemperature: 13.0,
      humidity: 90,
      dewPoint: 9.4,
      cloudCover: 100,
      pressure: 994,
      pressureDelta3h: -4.1,
      visibility: 1800,
      shortwaveRadiation: 80,
      snowDepthCm: 0,
      recentRain3h: 11.0,
      groundWetness: 0.85,
      hail: 0.9,
      hailCover: 0.9,
      windSpeed: 44,
      windGusts: 70,
      windDirection: 285,
      precipitation: 8.0,
      rain: 8.0,
      snowfall: 0,
      weatherCode: 96,
      cape: 1400,
      kpIndex: 2.3,
      source: 'simulation',
    }),
  },
  {
    id: 'arctic-freeze',
    label: 'Speigas ir snygis',
    description: 'Speigas, -18,5 °C. Per apsnigtą ežerą vėjas neša sniegą.',
    weather: buildWeatherState({
      locationName: 'Speigas ir snygis',
      country: 'Orų laboratorija',
      lat: 69.6492,
      lon: 18.9553,
      isDay: false,
      season: 'winter',
      temperature: -18.5,
      apparentTemperature: -26.2,
      soilTemperature: -14.2,
      humidity: 84,
      dewPoint: -20.5,
      cloudCover: 64,
      pressure: 1024,
      pressureDelta3h: 1.6,
      visibility: 4200,
      shortwaveRadiation: 0,
      snowDepthCm: 44,
      recentRain3h: 0,
      groundWetness: 0,
      windSpeed: 16,
      windGusts: 25,
      windDirection: 28,
      precipitation: 2.2,
      rain: 0,
      snowfall: 2.2,
      hail: 0,
      weatherCode: 73,
      cape: 0,
      kpIndex: 3.2,
      source: 'simulation',
    }),
  },
  {
    id: 'geomagnetic-aurora',
    label: 'Geomagnetinė audra',
    description: 'Giedra žiemos naktis. Po pašvaiste girdėti tik žiemiškas vėjas ir pakrantė.',
    weather: buildWeatherState({
      locationName: 'Geomagnetinė audra',
      country: 'Orų laboratorija',
      lat: 69.6492,
      lon: 18.9553,
      isDay: false,
      season: 'winter',
      temperature: -4.0,
      apparentTemperature: -7.8,
      soilTemperature: -5.4,
      humidity: 72,
      dewPoint: -8.3,
      cloudCover: 12,
      pressure: 1019,
      pressureDelta3h: 0.5,
      visibility: 20000,
      shortwaveRadiation: 0,
      snowDepthCm: 32,
      recentRain3h: 0,
      groundWetness: 0,
      windSpeed: 9,
      windGusts: 14,
      windDirection: 15,
      precipitation: 0,
      rain: 0,
      snowfall: 0,
      hail: 0,
      weatherCode: 0,
      cape: 0,
      kpIndex: 7.6,
      conditionLabel: 'Giedra naktis - pašvaistė',
      source: 'simulation',
    }),
  },
  {
    id: 'night-storm',
    label: 'Naktinė audra',
    description: 'Vasaros naktis. Per liūtį po žaibo atsklinda griaustinis.',
    weather: buildWeatherState({
      locationName: 'Naktinė audra',
      country: 'Orų laboratorija',
      lat: 55.9349,
      lon: 23.3137,
      isDay: false,
      season: 'summer',
      temperature: 16.0,
      apparentTemperature: 14.2,
      soilTemperature: 16.2,
      humidity: 94,
      dewPoint: 15.0,
      cloudCover: 100,
      pressure: 988,
      pressureDelta3h: -5.4,
      visibility: 2400,
      shortwaveRadiation: 0,
      snowDepthCm: 0,
      recentRain3h: 19.5,
      groundWetness: 0.95,
      windSpeed: 50,
      windGusts: 78,
      windDirection: 230,
      precipitation: 14.0,
      rain: 14.0,
      snowfall: 0,
      hail: 0,
      weatherCode: 95,
      cape: 2200,
      kpIndex: 2.1,
      thunderOverride: 0.95,
      source: 'simulation',
    }),
  },
];

function inferWeatherCode({
  rain,
  snowfall,
  hail,
  thunderOverride,
  visibility,
  temperature,
  humidity,
  cloudCover,
}) {
  if (hail >= 0.45 && thunderOverride >= 0.35) return 96;
  if (hail >= 0.45) return 77;
  if (thunderOverride >= 0.35) return 95;
  if (rain > 0.1 && temperature <= 0.6) return rain >= 3 ? 67 : 66;
  if (rain >= 7) return 82;
  if (rain >= 2.2) return 63;
  if (rain > 0.1 && rain <= 1.4) return 53;
  if (rain > 0.1) return 61;
  if (snowfall >= 3.2) return 75;
  if (snowfall >= 1.2) return 73;
  if (snowfall > 0.05) return 71;
  if (visibility <= 900) return temperature <= 0 ? 48 : 45;
  if (humidity >= 95 && visibility <= 1800) return temperature <= 0 ? 48 : 45;
  if (cloudCover >= 75) return 3;
  if (cloudCover >= 35) return 2;
  return 0;
}

export function createSimulationWeather(presetId, overrides = {}) {
  const preset =
    SIMULATION_PRESETS.find((item) => item.id === presetId) || SIMULATION_PRESETS[0];

  const base = preset.weather;
  const hasOverrides = overrides && Object.keys(overrides).length > 0;
  if (!hasOverrides) {
    return buildWeatherState({
      ...base,
      timestamp: new Date().toISOString(),
      source: 'simulation',
    });
  }

  const next = {
    ...base,
    ...overrides,
  };

  if (overrides.season === 'auto' || overrides.season === undefined) {
    next.season = overrides.season === 'auto' ? getSeasonFromDate(null, next.lat) : base.season;
    next.seasonLabelLt = getSeasonLabelLt(next.season);
  } else if (VALID_SEASONS.has(overrides.season)) {
    next.season = overrides.season;
    next.seasonLabelLt = getSeasonLabelLt(overrides.season);
  }

  if (overrides.windSpeed !== undefined && overrides.windGusts === undefined) {
    next.windGusts = round1(Math.max(0, num(overrides.windSpeed, 0)) * 1.45);
  }

  if (overrides.rain !== undefined && overrides.precipitation === undefined) {
    next.precipitation = round1(
      Math.max(0, num(overrides.rain, 0)) + Math.max(0, num(next.snowfall, 0)),
    );
  }

  if (overrides.snowfall !== undefined && overrides.precipitation === undefined) {
    next.precipitation = round1(
      Math.max(0, num(next.rain, 0)) + Math.max(0, num(overrides.snowfall, 0)),
    );
  }

  if (overrides.snowDepthCm !== undefined) {
    next.snowDepthCm = round1(clamp(num(overrides.snowDepthCm, 0), 0, 80));
    next.snowDepth = round2(next.snowDepthCm / 100);
    next.allowSnowDustingEstimate = false;
  }

  if (
    overrides.temperature !== undefined &&
    overrides.shortwaveRadiation === undefined
  ) {
    const tempVal = num(overrides.temperature, base.temperature);
    if (next.isDay && tempVal >= 24) {
      next.shortwaveRadiation = Math.round(clamp(460 + (tempVal - 24) * 52, 460, 960));
    } else if (!next.isDay) {
      next.shortwaveRadiation = 0;
    }
  }

  if (overrides.temperature !== undefined && overrides.soilTemperature === undefined) {
    next.soilTemperature = round1(num(overrides.temperature, base.temperature));
  }

  if (overrides.kpIndex !== undefined && overrides.geomagneticLabelLt === undefined) {
    next.geomagneticLabelLt = getGeomagneticLabelLt(overrides.kpIndex);
  }

  const surfaceInputsOverridden =
    overrides.rain !== undefined ||
    overrides.snowfall !== undefined ||
    overrides.snowDepthCm !== undefined ||
    overrides.hail !== undefined ||
    overrides.visibility !== undefined ||
    overrides.humidity !== undefined ||
    overrides.temperature !== undefined;

  if (surfaceInputsOverridden) {
    if (overrides.groundWetness === undefined) {
      next.groundWetness = undefined;
    }
    if (overrides.iceGlaze === undefined) {
      next.iceGlaze = undefined;
    }
    if (overrides.hailCover === undefined) {
      next.hailCover = undefined;
    }
    if (overrides.rain !== undefined && overrides.recentRain3h === undefined) {
      next.recentRain3h = round1(Math.max(0, num(overrides.rain, 0)) * 1.4);
    }
  }

  const phenomenaOverridden =
    surfaceInputsOverridden || overrides.thunderOverride !== undefined;

  if (phenomenaOverridden && overrides.weatherCode === undefined) {
    const inferredCode = inferWeatherCode({
      rain: num(next.rain, 0),
      snowfall: num(next.snowfall, 0),
      hail: num(next.hail, 0),
      thunderOverride:
        overrides.thunderOverride !== undefined
          ? num(overrides.thunderOverride, 0)
          : num(base.thunderOverride, 0),
      visibility: num(next.visibility, 20000),
      temperature: num(next.temperature, 12),
      humidity: num(next.humidity, 60),
      cloudCover: num(next.cloudCover, 40),
    });
    next.weatherCode = inferredCode;
    if (overrides.conditionLabel === undefined) {
      next.conditionLabel = getWmoLabelLt(inferredCode);
    }
  }

  if (overrides.thunderOverride !== undefined && overrides.cape === undefined) {
    const tVal = clamp(num(overrides.thunderOverride, 0), 0, 1);
    next.cape = tVal > 0.1 ? Math.round(500 + tVal * 1900) : 0;
  }

  return buildWeatherState({
    ...next,
    timestamp: new Date().toISOString(),
    source: 'simulation',
  });
}

function parseLatestKpFromNoaa(payload) {
  if (!Array.isArray(payload) || payload.length === 0) {
    return null;
  }

  for (let i = payload.length - 1; i >= 0; i -= 1) {
    const entry = payload[i];
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const rawKp = entry.Kp ?? entry.kp ?? entry.kp_index;
      const parsed = Number(rawKp);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 9) {
        return {
          kpIndex: round2(parsed),
          updatedAt: entry.time_tag || new Date().toISOString(),
        };
      }
    } else if (Array.isArray(entry) && entry.length >= 2) {
      const parsed = Number(entry[1]);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 9) {
        return {
          kpIndex: round2(parsed),
          updatedAt: String(entry[0] || new Date().toISOString()),
        };
      }
    }
  }
  return null;
}

export async function fetchGeomagneticKp({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && kpCache.value && now < kpCache.expiresAt) {
    return kpCache.value;
  }

  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), 4500)
    : null;

  try {
    const response = await requestData(NOAA_KP_INDEX_URL, {
      signal: controller ? controller.signal : undefined,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`NOAA Kp HTTP ${response.status}`);
    }
    const payload = await response.json();
    const latest = parseLatestKpFromNoaa(payload);
    if (!latest) {
      throw new Error('NOAA Kp payload had no valid entries');
    }
    const result = {
      kpIndex: latest.kpIndex,
      geomagneticLabelLt: getGeomagneticLabelLt(latest.kpIndex),
      updatedAt: latest.updatedAt,
      source: 'noaa',
    };
    kpCache = {
      value: result,
      expiresAt: now + KP_CACHE_TTL_MS,
    };
    return result;
  } catch {
    if (kpCache.value) {
      return kpCache.value;
    }
    return {
      kpIndex: KP_FALLBACK_VALUE,
      geomagneticLabelLt: getGeomagneticLabelLt(KP_FALLBACK_VALUE),
      updatedAt: new Date().toISOString(),
      source: 'fallback',
    };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

function computePressureDelta3h(pressures, index, currentPressure) {
  if (!Array.isArray(pressures) || pressures.length === 0) return 0;
  const basePressure = currentPressure ?? pressures[index];
  const prior = pressures[index - 3];
  return Number.isFinite(basePressure) && Number.isFinite(prior)
    ? round1(basePressure - prior) : 0;
}

function computeRecentRain3h(hourlyRain, hourlyShowers, index, currentLiquidOverride = null) {
  const start = Math.max(0, index - 2);
  let total = 0;
  for (let j = start; j <= index; j += 1) {
    const r = Array.isArray(hourlyRain) ? Math.max(0, num(hourlyRain[j], 0)) : 0;
    const s = Array.isArray(hourlyShowers) ? Math.max(0, num(hourlyShowers[j], 0)) : 0;
    if (j === index && currentLiquidOverride !== null) {
      total += Math.max(r + s, Math.max(0, num(currentLiquidOverride, 0)));
    } else {
      total += r + s;
    }
  }
  return round1(total);
}

export async function fetchWeatherForLocation(location) {
  const target = location || CURATED_LOCATIONS[0];
  const lat = num(target.lat, CURATED_LOCATIONS[0].lat);
  const lon = num(target.lon, CURATED_LOCATIONS[0].lon);
  const locationName = target.name || target.locationName || 'Šiauliai';
  const country = target.country || '';

  const key = [lat, lon].join(',');
  const cache = previousHours?.key === key && Date.now() - previousHours.savedAt < 3 * 3600000
    ? previousHours.data : null;
  const buildUrl = (fields, pastHours, soil) => {
    const params = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      current: fields.join(','),
      hourly: soil ? [...fields, 'soil_moisture_3_to_9cm'].join(',') : fields.join(','),
      timezone: 'auto',
      timeformat: 'unixtime',
      forecast_hours: '24',
      past_hours: String(pastHours),
    });
    return `${OPEN_METEO_FORECAST_URL}?${params.toString()}`;
  };

  const fetchOpenMeteo = async () => {
    const hours = cache ? 5 : HISTORY_HOURS;
    let response = await requestData(buildUrl(EXTENDED_WEATHER_FIELDS, hours, true));
    // A backend without soil history must still be able to serve live weather.
    if (response.status === 400) response = await requestData(buildUrl(EXTENDED_WEATHER_FIELDS, hours, false));
    if (response.status === 400 || response.status >= 500) {
      response = await requestData(buildUrl(CORE_WEATHER_FIELDS, 5, false));
    }
    if (!response.ok) {
      throw new Error(`Nepavyko gauti orų duomenų (HTTP ${response.status})`);
    }
    return response.json();
  };

  const [data, kpData] = await Promise.all([fetchOpenMeteo(), fetchGeomagneticKp()]);
  const c = data.current || {};
  if (!Number.isFinite(c.time) || !Number.isFinite(c.temperature_2m) || !Number.isFinite(c.weather_code)) {
    throw new Error('Negauti dabartinių orų duomenys.');
  }
  const { h, start: startIndex, clocks, states, currentTime, history, past, pastHours } = weatherHistory(data, cache);
  if (past) previousHours = { key, savedAt: Date.now(), data: past };
  else if (cache) previousHours = null;
  const pickCurrentOrHourly = (key, fallback = 0) => {
    if (c[key] !== undefined && c[key] !== null) return c[key];
    if (Array.isArray(h[key]) && h[key][startIndex] !== undefined && h[key][startIndex] !== null) {
      return h[key][startIndex];
    }
    return fallback;
  };

  const currentPressureDelta3h = computePressureDelta3h(
    h.surface_pressure,
    startIndex,
    c.surface_pressure,
  );
  const currentLiquid = Math.max(0, num(c.rain, 0)) + Math.max(0, num(c.showers, 0));
  const currentRecentRain3h = computeRecentRain3h(
    h.rain,
    h.showers,
    startIndex,
    currentLiquid,
  );

  // Open-Meteo current sumos yra už interval sekundžių, o skalė ir
  // prognozės valandos pateiktos mm/h ir cm/h.
  const hourlyRate = (value) => c.interval > 0 && value != null ? value * 3600 / c.interval : value;
  const current = buildWeatherState({
    locationName,
    country,
    lat,
    lon,
    ...currentTime,
    isDay: c.is_day === 1 || c.is_day === true,
    temperature: c.temperature_2m,
    apparentTemperature: c.apparent_temperature,
    humidity: c.relative_humidity_2m,
    dewPoint: pickCurrentOrHourly('dew_point_2m', null),
    soilTemperature: pickCurrentOrHourly('soil_temperature_0cm', null),
    cloudCover: c.cloud_cover,
    pressure: c.surface_pressure,
    pressureDelta3h: currentPressureDelta3h,
    visibility: pickCurrentOrHourly('visibility', 20000),
    shortwaveRadiation: pickCurrentOrHourly('shortwave_radiation', 0),
    snowDepth: pickCurrentOrHourly('snow_depth', (states[startIndex]?.snowCm ?? 0) / 100),
    recentRain3h: currentRecentRain3h,
    windSpeed: c.wind_speed_10m,
    windGusts: c.wind_gusts_10m,
    windDirection: c.wind_direction_10m,
    precipitation: hourlyRate(c.precipitation),
    rain: hourlyRate(c.rain),
    showers: hourlyRate(c.showers),
    snowfall: hourlyRate(c.snowfall),
    weatherCode: c.weather_code,
    cape: pickCurrentOrHourly('cape', 0),
    kpIndex: kpData.kpIndex,
    geomagneticLabelLt: kpData.geomagneticLabelLt,
    source: 'live',
  });

  // Imame tik iki pasirinkto momento žinomą šilumos foną. Nepilnos
  // savaitės nelaikome patikima užuomina apie klimato sąlygas.
  const meanTemperature = i => {
    const values = h.temperature_2m.slice(Math.max(0, i + 1 - HISTORY_HOURS), i + 1).filter(Number.isFinite);
    return values.length < 168 ? undefined : values.reduce((sum, t) => sum + t, 0) / values.length;
  };
  current.recentMeanTemperature = meanTemperature(startIndex);
  current.landscape = states[startIndex];
  const atHour = (i, source) => {
    const recorded = source === 'history';
    const rain = h.rain?.[i] == null && h.showers?.[i] == null && h.temperature_2m[i] > 1
      ? h.precipitation?.[i] ?? 0 : (h.rain?.[i] ?? 0) + (h.showers?.[i] ?? 0);
    const code = h.weather_code?.[i] ?? inferWeatherCode({
      temperature: h.temperature_2m[i], rain, snowfall: h.snowfall?.[i] ?? 0,
      visibility: h.visibility?.[i] ?? 20000, humidity: h.relative_humidity_2m?.[i],
      cloudCover: h.cloud_cover?.[i] ?? 50, hail: 0, thunderOverride: 0,
    });
    const weather = buildWeatherState({
      locationName, country, lat, lon,
      ...clocks[i],
      isDay: h.is_day?.[i] === 1 || h.is_day?.[i] === true,
      temperature: h.temperature_2m?.[i],
      apparentTemperature: h.apparent_temperature?.[i],
      humidity: h.relative_humidity_2m?.[i],
      dewPoint: h.dew_point_2m?.[i],
      soilTemperature: h.soil_temperature_0cm?.[i],
      cloudCover: h.cloud_cover?.[i] ?? 50,
      pressure: h.surface_pressure?.[i],
      pressureDelta3h: computePressureDelta3h(h.surface_pressure, i),
      visibility: h.visibility?.[i] ?? 20000,
      shortwaveRadiation: h.shortwave_radiation?.[i] ?? 0,
      snowDepth: h.snow_depth?.[i] ?? states[i].snowCm / 100,
      recentRain3h: computeRecentRain3h(h.rain, h.showers, i),
      windSpeed: h.wind_speed_10m?.[i],
      windGusts: h.wind_gusts_10m?.[i],
      windDirection: h.wind_direction_10m?.[i],
      precipitation: h.precipitation?.[i],
      rain,
      snowfall: h.snowfall?.[i],
      weatherCode: code,
      conditionLabel: h.weather_code?.[i] == null && h.cloud_cover?.[i] == null && code < 4
        ? 'Nėra orų aprašo' : undefined,
      cape: h.cape?.[i] ?? 0,
      // NOAA supplies the current activity only. Do not replay today's aurora in the past.
      kpIndex: recorded ? 0 : kpData.kpIndex,
      geomagneticLabelLt: recorded ? 'Nėra duomenų' : kpData.geomagneticLabelLt,
      source,
    });
    return { ...weather, landscape: states[i], recentMeanTemperature: meanTemperature(i) };
  };
  const hourly = [];
  for (let i = startIndex; i >= 0 && i < Math.min(h.time.length, startIndex + 24); i++) {
    if (Number.isFinite(h.temperature_2m?.[i])) hourly.push(atHour(i, 'forecast'));
  }
  return {
    current,
    hourly,
    pastHours,
    history: history.map(i => atHour(i, 'history')),
    timezone: data.timezone || 'UTC',
    updatedAt: new Date().toISOString(),
  };
}

export async function searchLocations(query, language = 'en') {
  const trimmed = String(query || '').trim();
  if (trimmed.length < 2) {
    return [];
  }

  const params = new URLSearchParams({
    name: trimmed,
    language: language === 'lt' ? 'lt' : 'en',
    count: '8',
    format: 'json',
  });

  const response = await requestData(`${OPEN_METEO_GEOCODE_URL}?${params.toString()}`);
  if (!response.ok) {
    throw new Error(`Vietovių paieška nepavyko (HTTP ${response.status})`);
  }

  const data = await response.json();
  if (!Array.isArray(data.results)) {
    return [];
  }

  return data.results.map((item) => ({
    id: `${item.id || `${item.latitude}_${item.longitude}`}`,
    name: item.name,
    country: item.country || item.country_code || '',
    region: item.admin1 || '',
    lat: num(item.latitude, 0),
    lon: num(item.longitude, 0),
  }));
}

// Round on the device before storing a location or requesting the forecast.
export function approximateLocation(latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new RangeError('Netinkamos koordinatės');
  }
  const lat = Number(latitude.toFixed(2));
  const lon = Number(longitude.toFixed(2));
  return { id: 'gps', name: 'Mano vieta', country: '', region: '', lat, lon };
}
