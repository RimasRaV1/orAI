// Atmospheric Nordic color palettes and smooth color interpolation utilities
// for orAI generative weather canvas (Phase 2: 13 meteorological & geophysical phenomena).

function clamp(val, min = 0, max = 1) {
  return val < min ? min : val > max ? max : val;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Parse a hex color string (#rrggbb or #rgb) or [r, g, b] array into [r, g, b].
 */
export function parseColor(color) {
  if (Array.isArray(color) && color.length >= 3) {
    return [color[0], color[1], color[2]];
  }
  if (typeof color !== 'string') {
    return [18, 28, 42];
  }
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    let hex = trimmed.slice(1);
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    const num = parseInt(hex, 16);
    if (!Number.isNaN(num)) {
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }
  }
  const rgbMatch = trimmed.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  return [18, 28, 42];
}

/**
 * Convert [r, g, b] to #rrggbb hex string.
 */
export function rgbToHex(rgb) {
  const r = Math.round(clamp(rgb[0], 0, 255));
  const g = Math.round(clamp(rgb[1], 0, 255));
  const b = Math.round(clamp(rgb[2], 0, 255));
  return (
    '#' +
    ((1 << 24) + (r << 16) + (g << 8) + b)
      .toString(16)
      .slice(1)
  );
}

/**
 * Format [r, g, b] array (or hex string) into an rgba() CSS string.
 */
export function rgbaString(color, alpha = 1) {
  const rgb = Array.isArray(color) ? color : parseColor(color);
  const a = clamp(alpha, 0, 1);
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${a.toFixed(4)})`;
}

/**
 * Interpolate two [r, g, b] arrays smoothly.
 */
export function lerpRgb(a, b, t) {
  const k = clamp(t, 0, 1);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

/**
 * Smoothly interpolate two colors (hex, rgb() string, or [r, g, b]) and return #rrggbb.
 */
export function lerpColor(colorA, colorB, t) {
  const rgbA = parseColor(colorA);
  const rgbB = parseColor(colorB);
  return rgbToHex(lerpRgb(rgbA, rgbB, t));
}

// Curated Nordic minimalist atmospheric archetypes.
// Designed for calm gallery depth and crisp UI legibility across all 13 weather phenomena.
const ARCHETYPES = {
  clearDay: {
    skyTop: '#243f5c',
    skyUpper: '#3f6382',
    skyMid: '#7697b0',
    horizon: '#d4c5b0',
    horizonGlow: '#e7c598',
    groundTop: '#2f4557',
    groundBottom: '#182633',
    mist: '#eae0d2',
    wavePrimary: '#f2e8da',
    waveSecondary: '#b2cbe0',
    waveAccent: '#e6bc8a',
    particle: '#f5efe6',
    accent: '#dcb180',
    flash: '#fff8ec',
    frostTint: '#d6e6f2',
    starTint: '#eef5fc',
    auroraA: '#2df5be',
    auroraB: '#8462ff',
  },
  clearNight: {
    skyTop: '#060b14',
    skyUpper: '#0c1626',
    skyMid: '#15253c',
    horizon: '#233b52',
    horizonGlow: '#39687a',
    groundTop: '#122030',
    groundBottom: '#060c14',
    mist: '#7da8bd',
    wavePrimary: '#add7e6',
    waveSecondary: '#5f8ba6',
    waveAccent: '#7dc9c4',
    particle: '#cde5f0',
    accent: '#7cc2ca',
    flash: '#dcefff',
    frostTint: '#b9dbf0',
    starTint: '#e6f0fa',
    auroraA: '#2df5be',
    auroraB: '#8462ff',
  },
  summerHeatDay: {
    skyTop: '#284a6b',
    skyUpper: '#4b7494',
    skyMid: '#8ea3ad',
    horizon: '#e2c191',
    horizonGlow: '#f2c579',
    groundTop: '#3c4b52',
    groundBottom: '#1e282e',
    mist: '#f5e1bf',
    wavePrimary: '#faebd0',
    waveSecondary: '#c7b59a',
    waveAccent: '#f0c070',
    particle: '#fce6b8',
    accent: '#ebb86a',
    flash: '#fff7e0',
    frostTint: '#efe0c4',
    starTint: '#fff5de',
    auroraA: '#e8c47a',
    auroraB: '#d99f6c',
  },
  summerHeatNight: {
    skyTop: '#101220',
    skyUpper: '#1c1f34',
    skyMid: '#2f2d45',
    horizon: '#52444d',
    horizonGlow: '#826150',
    groundTop: '#23202b',
    groundBottom: '#0f1018',
    mist: '#b59684',
    wavePrimary: '#edd2b4',
    waveSecondary: '#8e7e99',
    waveAccent: '#e6b77e',
    particle: '#f5dec0',
    accent: '#dba974',
    flash: '#fff0d6',
    frostTint: '#d6c2b0',
    starTint: '#f7ebd4',
    auroraA: '#55c7ab',
    auroraB: '#8e7be6',
  },
  fogDay: {
    skyTop: '#41505c',
    skyUpper: '#5f6f7a',
    skyMid: '#8796a0',
    horizon: '#b5c0c7',
    horizonGlow: '#cfd8de',
    groundTop: '#3c4a54',
    groundBottom: '#212b33',
    mist: '#e1e8ec',
    wavePrimary: '#eff4f7',
    waveSecondary: '#a3b3bd',
    waveAccent: '#cdd9e0',
    particle: '#e8eff2',
    accent: '#b6c7d1',
    flash: '#f2f7fa',
    frostTint: '#d7e4ec',
    starTint: '#e3ecf2',
    auroraA: '#70b8b0',
    auroraB: '#8b95c4',
  },
  fogNight: {
    skyTop: '#121922',
    skyUpper: '#1d2935',
    skyMid: '#2d3e4c',
    horizon: '#445866',
    horizonGlow: '#5d7382',
    groundTop: '#1c2832',
    groundBottom: '#0d131a',
    mist: '#94aab8',
    wavePrimary: '#cedce4',
    waveSecondary: '#738999',
    waveAccent: '#9eb6c4',
    particle: '#d7e4ec',
    accent: '#98b2c2',
    flash: '#e1ecf5',
    frostTint: '#b4cbd9',
    starTint: '#dce8f2',
    auroraA: '#50b5a8',
    auroraB: '#777dc4',
  },
  overcastDay: {
    skyTop: '#2e3c48',
    skyUpper: '#475764',
    skyMid: '#6e7e8a',
    horizon: '#99a5ae',
    horizonGlow: '#b2bcc4',
    groundTop: '#2c3944',
    groundBottom: '#19222b',
    mist: '#c9d3da',
    wavePrimary: '#dfe6eb',
    waveSecondary: '#8fa2b0',
    waveAccent: '#b8c8d4',
    particle: '#e4ebf0',
    accent: '#a9bcc9',
    flash: '#edf4fa',
    frostTint: '#cee0eb',
    starTint: '#dce6f0',
    auroraA: '#54b8a8',
    auroraB: '#7d87bd',
  },
  overcastNight: {
    skyTop: '#0e141c',
    skyUpper: '#18212c',
    skyMid: '#26323f',
    horizon: '#354552',
    horizonGlow: '#485b6b',
    groundTop: '#16202a',
    groundBottom: '#090e14',
    mist: '#7c90a0',
    wavePrimary: '#b8c9d6',
    waveSecondary: '#657a8a',
    waveAccent: '#8ea6b8',
    particle: '#cad8e3',
    accent: '#8ca5b8',
    flash: '#dce8f5',
    frostTint: '#aac4d6',
    starTint: '#d8e4f0',
    auroraA: '#45b8a8',
    auroraB: '#767ec4',
  },
  rainDay: {
    skyTop: '#192934',
    skyUpper: '#263c48',
    skyMid: '#3b5661',
    horizon: '#5b7680',
    horizonGlow: '#78939c',
    groundTop: '#1f313b',
    groundBottom: '#101b22',
    mist: '#9ab3bc',
    wavePrimary: '#d0e3e8',
    waveSecondary: '#6b98a6',
    waveAccent: '#a2cbd4',
    particle: '#d7e8ef',
    accent: '#91bec9',
    flash: '#e4f2f7',
    frostTint: '#bddae6',
    starTint: '#d8ebf2',
    auroraA: '#46bfa8',
    auroraB: '#7384c9',
  },
  rainNight: {
    skyTop: '#081118',
    skyUpper: '#0f1f2a',
    skyMid: '#18303d',
    horizon: '#264552',
    horizonGlow: '#3a6170',
    groundTop: '#112029',
    groundBottom: '#070f15',
    mist: '#6d95a6',
    wavePrimary: '#bad8e0',
    waveSecondary: '#4b7b8c',
    waveAccent: '#86b8c4',
    particle: '#cee5ed',
    accent: '#76aab8',
    flash: '#d9f0fa',
    frostTint: '#a5cfe0',
    starTint: '#d2e8f2',
    auroraA: '#3ec7b0',
    auroraB: '#6e7dd4',
  },
  snowDay: {
    skyTop: '#2b4359',
    skyUpper: '#476780',
    skyMid: '#7c9db5',
    horizon: '#c2d6e3',
    horizonGlow: '#ddebf4',
    groundTop: '#3e576b',
    groundBottom: '#213342',
    mist: '#e5f0f7',
    wavePrimary: '#f0f7fc',
    waveSecondary: '#9bc1d9',
    waveAccent: '#c8e4f5',
    particle: '#f4f9fd',
    accent: '#b7daf0',
    flash: '#f5fbff',
    frostTint: '#d9effc',
    starTint: '#eff8ff',
    auroraA: '#4ad4bc',
    auroraB: '#8584e0',
  },
  snowNight: {
    skyTop: '#0a1522',
    skyUpper: '#14263b',
    skyMid: '#213c57',
    horizon: '#3c607c',
    horizonGlow: '#6d99b8',
    groundTop: '#182b3d',
    groundBottom: '#0a141f',
    mist: '#9ec3db',
    wavePrimary: '#d7ecf9',
    waveSecondary: '#71a0bf',
    waveAccent: '#a9d5f0',
    particle: '#ecf6fd',
    accent: '#97c7e6',
    flash: '#e6f5ff',
    frostTint: '#bfe0f5',
    starTint: '#e8f4ff',
    auroraA: '#40d6ba',
    auroraB: '#7d78eb',
  },
  arcticFreezeDay: {
    skyTop: '#163252',
    skyUpper: '#264f78',
    skyMid: '#4f80a8',
    horizon: '#a3cde6',
    horizonGlow: '#d1ecfc',
    groundTop: '#213c54',
    groundBottom: '#102133',
    mist: '#d9effc',
    wavePrimary: '#f0faff',
    waveSecondary: '#7bb4db',
    waveAccent: '#a8dfff',
    particle: '#f5fbff',
    accent: '#9ad4fa',
    flash: '#f2faff',
    frostTint: '#daf4ff',
    starTint: '#f0f9ff',
    auroraA: '#3de0b8',
    auroraB: '#7d6bff',
  },
  arcticFreezeNight: {
    skyTop: '#050d1c',
    skyUpper: '#0a1b33',
    skyMid: '#133052',
    horizon: '#275278',
    horizonGlow: '#5994bd',
    groundTop: '#0f2338',
    groundBottom: '#06101c',
    mist: '#8fc2e3',
    wavePrimary: '#dcf3ff',
    waveSecondary: '#5b96c4',
    waveAccent: '#8cd0fa',
    particle: '#eef8ff',
    accent: '#82c5f0',
    flash: '#e8f6ff',
    frostTint: '#bce6ff',
    starTint: '#e8f5ff',
    auroraA: '#3de0b8',
    auroraB: '#7d6bff',
  },
  hailStorm: {
    skyTop: '#0c121c',
    skyUpper: '#172233',
    skyMid: '#28384d',
    horizon: '#42566e',
    horizonGlow: '#617a96',
    groundTop: '#192433',
    groundBottom: '#0a1018',
    mist: '#94adc4',
    wavePrimary: '#ddebf7',
    waveSecondary: '#7494b3',
    waveAccent: '#a8cdf0',
    particle: '#f0f7ff',
    accent: '#9fc5e8',
    flash: '#eef6ff',
    frostTint: '#cbe3fa',
    starTint: '#e4f0fc',
    auroraA: '#43d1b8',
    auroraB: '#7b7be8',
  },
  storm: {
    skyTop: '#090b13',
    skyUpper: '#141726',
    skyMid: '#23263a',
    horizon: '#363950',
    horizonGlow: '#525373',
    groundTop: '#191c2a',
    groundBottom: '#080a11',
    mist: '#8286a6',
    wavePrimary: '#d2d3eb',
    waveSecondary: '#7a7ea8',
    waveAccent: '#abb6e6',
    particle: '#dce1f2',
    accent: '#a2a9d9',
    flash: '#ebf0ff',
    frostTint: '#bcc6e6',
    starTint: '#e0e5fa',
    auroraA: '#45cfa8',
    auroraB: '#7d6bff',
  },
  geomagneticNight: {
    skyTop: '#040914',
    skyUpper: '#081424',
    skyMid: '#0f2338',
    horizon: '#1b3d4f',
    horizonGlow: '#2c7075',
    groundTop: '#0d222e',
    groundBottom: '#040b12',
    mist: '#6fb5b3',
    wavePrimary: '#a6ebdc',
    waveSecondary: '#628bb8',
    waveAccent: '#5fe0c4',
    particle: '#c9f2eb',
    accent: '#57d9be',
    flash: '#d8fff6',
    frostTint: '#b4ebea',
    starTint: '#e6f7f5',
    auroraA: '#2df5be',
    auroraB: '#8462ff',
  },
};

const PALETTE_KEYS = Object.keys(ARCHETYPES.clearDay);

// Pre-parsed RGB archetypes for zero-allocation blending
const RGB_ARCHETYPES = {};
for (const [name, pal] of Object.entries(ARCHETYPES)) {
  const rgbMap = {};
  for (const key of PALETTE_KEYS) {
    rgbMap[key] = parseColor(pal[key]);
  }
  RGB_ARCHETYPES[name] = rgbMap;
}

function blendRgbPalettes(palA, palB, t) {
  const k = clamp(t, 0, 1);
  if (k <= 0) return palA;
  if (k >= 1) return palB;
  const out = {};
  for (let i = 0; i < PALETTE_KEYS.length; i++) {
    const key = PALETTE_KEYS[i];
    out[key] = lerpRgb(palA[key], palB[key], k);
  }
  return out;
}

/**
 * In-place exponential smoothing between two RGB palettes for 60fps canvas animation.
 */
export function stepRgbPalette(currentRgb, targetRgb, alpha) {
  const k = clamp(alpha, 0, 1);
  for (let i = 0; i < PALETTE_KEYS.length; i++) {
    const key = PALETTE_KEYS[i];
    const c = currentRgb[key];
    const tgt = targetRgb[key];
    c[0] += (tgt[0] - c[0]) * k;
    c[1] += (tgt[1] - c[1]) * k;
    c[2] += (tgt[2] - c[2]) * k;
  }
}

/**
 * Clone an RGB palette object so canvas state owns its mutable buffer.
 */
export function cloneRgbPalette(rgbPalette) {
  const clone = {};
  for (let i = 0; i < PALETTE_KEYS.length; i++) {
    const key = PALETTE_KEYS[i];
    const c = rgbPalette[key];
    clone[key] = [c[0], c[1], c[2]];
  }
  return clone;
}

/**
 * Resolve normalized seasonal weights { winter, spring, summer, autumn } summing to 1.0
 * from MusicalProfile or WeatherState with defensive fallback.
 */
export function resolveSeasonWeights(weather, profile) {
  const sw = profile?.seasonWeights;
  if (sw && typeof sw === 'object') {
    const w = Math.max(0, Number(sw.winter) || 0);
    const sp = Math.max(0, Number(sw.spring) || 0);
    const su = Math.max(0, Number(sw.summer) || 0);
    const au = Math.max(0, Number(sw.autumn) || 0);
    const sum = w + sp + su + au;
    if (sum > 0.001) {
      return { winter: w / sum, spring: sp / sum, summer: su / sum, autumn: au / sum };
    }
  }

  const season = profile?.season || weather?.season;
  if (season === 'winter') return { winter: 1, spring: 0, summer: 0, autumn: 0 };
  if (season === 'spring') return { winter: 0, spring: 1, summer: 0, autumn: 0 };
  if (season === 'summer') return { winter: 0, spring: 0, summer: 1, autumn: 0 };
  if (season === 'autumn') return { winter: 0, spring: 0, summer: 0, autumn: 1 };

  // Calendar fallback when season is not explicitly supplied
  const month = new Date().getMonth(); // 0..11
  if (month === 11 || month <= 1) return { winter: 1, spring: 0, summer: 0, autumn: 0 };
  if (month >= 2 && month <= 4) return { winter: 0, spring: 1, summer: 0, autumn: 0 };
  if (month >= 5 && month <= 7) return { winter: 0, spring: 0, summer: 1, autumn: 0 };
  return { winter: 0, spring: 0, summer: 0, autumn: 1 };
}

/**
 * Compute a refined atmospheric palette driven by live weather and MusicalProfile
 * covering all 13 real-world meteorological & geophysical phenomena, 4 seasons,
 * and real ground precipitation cover.
 * Returns both hex color strings (top-level keys) and numeric RGB arrays under `.rgb`.
 */
export function getAtmosphericPalette(weather, profile) {
  const isDayRaw = profile?.isDay ?? weather?.isDay;
  const isDay = isDayRaw === undefined || isDayRaw === null ? true : Boolean(isDayRaw);

  const cloudFactor = clamp(
    profile?.cloudFactor ?? (typeof weather?.cloudCover === 'number' ? weather.cloudCover / 100 : 0.25),
    0,
    1
  );
  const drizzleIntensity = clamp(profile?.drizzleIntensity ?? 0, 0, 1);
  const rainIntensity = clamp(profile?.rainIntensity ?? 0, 0, 1);
  const downpourIntensity = clamp(profile?.downpourIntensity ?? 0, 0, 1);
  const freezingRainIntensity = clamp(profile?.freezingRainIntensity ?? 0, 0, 1);
  const hailIntensity = clamp(profile?.hailIntensity ?? 0, 0, 1);
  const snowFrostIntensity = clamp(profile?.snowFrostIntensity ?? 0, 0, 1);
  const hoarfrostIntensity = clamp(profile?.hoarfrostIntensity ?? 0, 0, 1);
  const severeFreezeIntensity = clamp(profile?.severeFreezeIntensity ?? 0, 0, 1);
  const frostFactor = clamp(profile?.frostFactor ?? 0, 0, 1);
  const heatIntensity = clamp(profile?.heatIntensity ?? 0, 0, 1);
  const fogIntensity = clamp(profile?.fogIntensity ?? 0, 0, 1);
  const thunderIntensity = clamp(profile?.thunderIntensity ?? 0, 0, 1);
  const geomagneticIntensity = clamp(profile?.geomagneticIntensity ?? 0, 0, 1);
  const snowDepthCm = Math.max(0, Number(profile?.snowDepthCm ?? weather?.snowDepthCm ?? 0) || 0);
  const snowCoverIntensity = clamp(
    profile?.snowCoverIntensity ?? (snowDepthCm <= 0 ? 0 : Math.pow(snowDepthCm / 50, 0.72)),
    0,
    1
  );
  const seasonWeights = resolveSeasonWeights(weather, profile);
  const temperature =
    typeof profile?.temperature === 'number'
      ? profile.temperature
      : typeof weather?.temperature === 'number'
        ? weather.temperature
        : 12;

  // 1. Base clear sky (day vs night)
  let rgb = isDay ? RGB_ARCHETYPES.clearDay : RGB_ARCHETYPES.clearNight;

  // 2. Overcast atmospheric pewter blend
  const overcastWeight = smoothstep(0.24, 0.92, cloudFactor) * 0.88;
  if (overcastWeight > 0.001) {
    rgb = blendRgbPalettes(
      rgb,
      isDay ? RGB_ARCHETYPES.overcastDay : RGB_ARCHETYPES.overcastNight,
      overcastWeight
    );
  }

  // 3. Summer heat golden-amber Nordic palette
  const heatWeight = clamp(heatIntensity * 1.1, 0, 1) * (1 - thunderIntensity * 0.65);
  if (heatWeight > 0.001) {
    rgb = blendRgbPalettes(
      rgb,
      isDay ? RGB_ARCHETYPES.summerHeatDay : RGB_ARCHETYPES.summerHeatNight,
      heatWeight
    );
  }

  // 4. Fog / mist luminous silver-pearl blend
  const fogWeight = clamp(fogIntensity * 0.95, 0, 0.92);
  if (fogWeight > 0.001) {
    rgb = blendRgbPalettes(
      rgb,
      isDay ? RGB_ARCHETYPES.fogDay : RGB_ARCHETYPES.fogNight,
      fogWeight
    );
  }

  // 5. Drizzle / Rain / Downpour / Freezing Rain Baltic slate-teal blend
  const wetWeight = clamp(
    Math.max(
      rainIntensity * 1.1,
      drizzleIntensity * 0.72,
      downpourIntensity * 1.15,
      freezingRainIntensity * 0.9
    ),
    0,
    1
  );
  if (wetWeight > 0.001) {
    rgb = blendRgbPalettes(
      rgb,
      isDay ? RGB_ARCHETYPES.rainDay : RGB_ARCHETYPES.rainNight,
      wetWeight
    );
  }

  // 6. Snow / hoarfrost glacial ice-blue & silver-white blend
  const snowWeight = clamp(
    Math.max(
      snowFrostIntensity * 1.1,
      hoarfrostIntensity * 0.7,
      frostFactor * 0.55,
      freezingRainIntensity * 0.45
    ),
    0,
    1
  );
  if (snowWeight > 0.001) {
    rgb = blendRgbPalettes(
      rgb,
      isDay ? RGB_ARCHETYPES.snowDay : RGB_ARCHETYPES.snowNight,
      snowWeight
    );
  }

  // 7. Severe arctic freeze (speigas) deep sapphire glacial clarity
  const freezeWeight = clamp(severeFreezeIntensity * 1.05, 0, 0.95);
  if (freezeWeight > 0.001) {
    rgb = blendRgbPalettes(
      rgb,
      isDay ? RGB_ARCHETYPES.arcticFreezeDay : RGB_ARCHETYPES.arcticFreezeNight,
      freezeWeight
    );
  }

  // 8. Hail squall cold steel-cyan storm slate
  const hailWeight = clamp(hailIntensity * 0.95, 0, 0.92);
  if (hailWeight > 0.001) {
    rgb = blendRgbPalettes(rgb, RGB_ARCHETYPES.hailStorm, hailWeight);
  }

  // 9. Thunderstorm charcoal & deep violet-slate blend
  const stormWeight = clamp(thunderIntensity * 1.12, 0, 1);
  if (stormWeight > 0.001) {
    rgb = blendRgbPalettes(rgb, RGB_ARCHETYPES.storm, stormWeight);
  }

  // 10. Geomagnetic aurora polar sky depth (strongest at night, gentle during day)
  const geoWeight = clamp(geomagneticIntensity * (isDay ? 0.28 : 0.92), 0, 0.92) * (1 - thunderIntensity * 0.45);
  if (geoWeight > 0.001) {
    rgb = blendRgbPalettes(rgb, RGB_ARCHETYPES.geomagneticNight, geoWeight);
  }

  // Clone before seasonal atmospheric harmony & temperature micro-nudging
  const finalRgb = cloneRgbPalette(rgb);

  // Seasonal atmospheric light tinting (attenuated gently during severe thunderstorms)
  const seasonCalmMask = clamp(1 - thunderIntensity * 0.72 - hailIntensity * 0.45, 0.18, 1);

  // Winter: crisp silver-indigo twilight & frosted clarity
  if (seasonWeights.winter > 0.01) {
    const wAmt = seasonWeights.winter * seasonCalmMask * 0.28;
    finalRgb.skyTop = lerpRgb(finalRgb.skyTop, isDay ? [30, 56, 84] : [6, 14, 28], wAmt);
    finalRgb.horizon = lerpRgb(finalRgb.horizon, isDay ? [196, 218, 234] : [36, 66, 94], wAmt);
    finalRgb.horizonGlow = lerpRgb(finalRgb.horizonGlow, isDay ? [220, 234, 246] : [66, 114, 152], wAmt);
  }

  // Spring: fresh airy pale-azure / celadon morning luminosity
  if (seasonWeights.spring > 0.01) {
    const spAmt = seasonWeights.spring * seasonCalmMask * 0.34;
    finalRgb.skyUpper = lerpRgb(finalRgb.skyUpper, isDay ? [64, 112, 146] : [13, 28, 46], spAmt);
    finalRgb.skyMid = lerpRgb(finalRgb.skyMid, isDay ? [126, 170, 188] : [24, 48, 68], spAmt);
    finalRgb.horizon = lerpRgb(finalRgb.horizon, isDay ? [208, 224, 214] : [42, 74, 86], spAmt);
    finalRgb.horizonGlow = lerpRgb(finalRgb.horizonGlow, isDay ? [232, 236, 214] : [76, 128, 134], spAmt);
  }

  // Summer: warm sunlit golden-blue depth & glowing horizon
  if (seasonWeights.summer > 0.01) {
    const suAmt = seasonWeights.summer * seasonCalmMask * 0.32;
    finalRgb.skyTop = lerpRgb(finalRgb.skyTop, isDay ? [34, 72, 112] : [12, 18, 36], suAmt);
    finalRgb.horizon = lerpRgb(finalRgb.horizon, isDay ? [228, 202, 160] : [54, 52, 72], suAmt);
    finalRgb.horizonGlow = lerpRgb(finalRgb.horizonGlow, isDay ? [246, 206, 138] : [102, 82, 78], suAmt);
    finalRgb.waveAccent = lerpRgb(finalRgb.waveAccent, [242, 198, 122], suAmt * 0.65);
  }

  // Autumn: oblique low golden-amber sun, rich copper-honey horizon glow & poetic Nordic mist
  if (seasonWeights.autumn > 0.01) {
    const auAmt = seasonWeights.autumn * seasonCalmMask * 0.42;
    finalRgb.skyMid = lerpRgb(finalRgb.skyMid, isDay ? [136, 126, 120] : [36, 36, 52], auAmt * 0.85);
    finalRgb.horizon = lerpRgb(finalRgb.horizon, isDay ? [222, 178, 132] : [68, 54, 52], auAmt);
    finalRgb.horizonGlow = lerpRgb(finalRgb.horizonGlow, isDay ? [242, 176, 104] : [124, 84, 58], auAmt);
    finalRgb.mist = lerpRgb(finalRgb.mist, isDay ? [234, 210, 182] : [144, 126, 116], auAmt * 0.72);
    finalRgb.waveAccent = lerpRgb(finalRgb.waveAccent, [236, 178, 112], auAmt * 0.6);
  }

  // Snowpack ground albedo bounce gently brightens winter horizon mist
  if (snowCoverIntensity > 0.15 && thunderIntensity < 0.45) {
    const albedo = smoothstep(0.15, 0.9, snowCoverIntensity) * 0.24;
    finalRgb.horizon = lerpRgb(finalRgb.horizon, isDay ? [212, 230, 244] : [54, 88, 118], albedo);
    finalRgb.mist = lerpRgb(finalRgb.mist, isDay ? [232, 244, 252] : [136, 176, 204], albedo);
  }

  // Subtle warm Nordic summer amber lift on warm clear days
  if (isDay && temperature > 18 && cloudFactor < 0.65 && thunderIntensity < 0.2) {
    const warmth = smoothstep(18, 32, temperature) * (1 - cloudFactor * 0.75) * 0.24;
    finalRgb.horizon = lerpRgb(finalRgb.horizon, [232, 198, 150], warmth);
    finalRgb.horizonGlow = lerpRgb(finalRgb.horizonGlow, [246, 200, 130], warmth * 1.25);
    finalRgb.waveAccent = lerpRgb(finalRgb.waveAccent, [245, 194, 118], warmth);
  }

  // Subtle crystalline Nordic chill below freezing even when dry
  if (temperature < 1 && thunderIntensity < 0.35) {
    const chill = smoothstep(1, -18, temperature) * 0.28;
    finalRgb.horizon = lerpRgb(finalRgb.horizon, isDay ? [184, 218, 238] : [48, 92, 130], chill);
    finalRgb.wavePrimary = lerpRgb(finalRgb.wavePrimary, [230, 246, 255], chill);
  }

  // Soundwave ribbon subtle harmonic accent tinting for aurora & summer heat
  if (geomagneticIntensity > 0.3) {
    const auraTint = smoothstep(0.3, 0.95, geomagneticIntensity) * (isDay ? 0.35 : 0.72);
    finalRgb.waveAccent = lerpRgb(finalRgb.waveAccent, [45, 245, 190], auraTint);
    finalRgb.wavePrimary = lerpRgb(finalRgb.wavePrimary, [168, 244, 228], auraTint * 0.55);
    finalRgb.auroraA = lerpRgb(finalRgb.auroraA, [45, 245, 190], clamp(auraTint * 1.2, 0, 1));
    finalRgb.auroraB = lerpRgb(finalRgb.auroraB, [132, 98, 255], clamp(auraTint * 1.2, 0, 1));
  } else if (heatIntensity > 0.35) {
    const goldTint = smoothstep(0.35, 0.95, heatIntensity) * 0.68;
    finalRgb.waveAccent = lerpRgb(finalRgb.waveAccent, [242, 196, 114], goldTint);
    finalRgb.wavePrimary = lerpRgb(finalRgb.wavePrimary, [252, 235, 202], goldTint * 0.5);
  }

  // Build public hex palette object alongside fast `.rgb` access
  const result = {
    isDay,
    rgb: finalRgb,
  };
  for (let i = 0; i < PALETTE_KEYS.length; i++) {
    const key = PALETTE_KEYS[i];
    result[key] = rgbToHex(finalRgb[key]);
  }
  return result;
}

export { PALETTE_KEYS, ARCHETYPES };
