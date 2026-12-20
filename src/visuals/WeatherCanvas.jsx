import { createReadoutSampler } from './readoutContrast';
import { lighting } from './lighting';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createFrameLoop } from './frameLoop';
import { AtmosphereRenderer } from './atmosphereShader';
import {
  cloneRgbPalette,
  getAtmosphericPalette,
  lerpRgb,
  resolveSeasonWeights,
  rgbaString,
  stepRgbPalette,
} from './palettes';

function clamp(val, min = 0, max = 1) {
  return val < min ? min : val > max ? max : val;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Extract safe normalized meteorological & geophysical targets from weather + profile
function extractTargetParams(weather, profile) {
  const cloudFactor = clamp(
    profile?.cloudFactor ?? (typeof weather?.cloudCover === 'number' ? weather.cloudCover / 100 : 0.28),
    0,
    1
  );
  const windIntensity = clamp(
    profile?.windIntensity ?? (typeof weather?.windSpeed === 'number' ? weather.windSpeed / 65 : 0.16),
    0,
    1
  );
  const gustiness = clamp(profile?.gustiness ?? 0.12, 0, 1);
  const drizzleIntensity = clamp(profile?.drizzleIntensity ?? 0, 0, 1);
  const rainIntensity = clamp(profile?.rainIntensity ?? 0, 0, 1);
  const downpourIntensity = clamp(profile?.downpourIntensity ?? 0, 0, 1);
  const freezingRainIntensity = clamp(profile?.freezingRainIntensity ?? 0, 0, 1);
  const hailIntensity = clamp(profile?.hailIntensity ?? weather?.hail ?? 0, 0, 1);
  const snowFrostIntensity = clamp(profile?.snowFrostIntensity ?? 0, 0, 1);
  const hoarfrostIntensity = clamp(profile?.hoarfrostIntensity ?? 0, 0, 1);
  const severeFreezeIntensity = clamp(profile?.severeFreezeIntensity ?? 0, 0, 1);
  const frostFactor = clamp(profile?.frostFactor ?? 0, 0, 1);
  const heatIntensity = clamp(profile?.heatIntensity ?? 0, 0, 1);
  const fogIntensity = clamp(profile?.fogIntensity ?? 0, 0, 1);
  const thunderIntensity = clamp(profile?.thunderIntensity ?? 0, 0, 1);
  const geomagneticIntensity = clamp(profile?.geomagneticIntensity ?? 0, 0, 1);
  const stormEnergy = clamp(
    profile?.stormEnergy ??
      Math.max(
        windIntensity * 0.45,
        rainIntensity * 0.7,
        downpourIntensity * 0.85,
        hailIntensity * 0.9,
        thunderIntensity
      ),
    0,
    1
  );

  // Phase 5: 4-season weights & real ground precipitation cover
  const seasonWeights = resolveSeasonWeights(weather, profile);
  const snowDepthCm = Math.max(0, Number(profile?.snowDepthCm ?? weather?.snowDepthCm ?? 0) || 0);
  const snowCoverIntensity = clamp(
    profile?.snowCoverIntensity ?? (snowDepthCm <= 0 ? 0 : Math.pow(snowDepthCm / 50, 0.72)),
    0,
    1
  );
  const groundWetness = clamp(
    profile?.groundWetness ?? weather?.groundWetness ?? Math.max(rainIntensity * 0.85, drizzleIntensity * 0.45),
    0,
    1
  );
  const iceGlazeIntensity = clamp(
    profile?.iceGlazeIntensity ?? weather?.iceGlaze ?? freezingRainIntensity * 0.85,
    0,
    1
  );
  const hailCoverIntensity = clamp(
    profile?.hailCoverIntensity ?? weather?.hailCover ?? hailIntensity * 0.85,
    0,
    1
  );
  const temperature =
    typeof profile?.temperature === 'number'
      ? profile.temperature
      : typeof weather?.temperature === 'number'
        ? weather.temperature
        : 12;

  const windDeg =
    typeof profile?.windDirection === 'number'
      ? profile.windDirection
      : typeof weather?.windDirection === 'number'
        ? weather.windDirection
        : 255;

  // Meteorological wind direction: degrees wind blows FROM.
  // 270 (West) blows left-to-right (+1); 90 (East) blows right-to-left (-1).
  const rawDirX = -Math.sin((windDeg * Math.PI) / 180);
  const windDirX = Math.abs(rawDirX) < 0.22 ? (rawDirX >= 0 ? 0.35 : -0.35) : rawDirX;

  return {
    ...lighting(weather),
    moisture: weather?.landscape?.moisture ?? .58,
    dryness: weather?.landscape?.dryness ?? 0,
    growth: weather?.landscape?.growth ?? .38,
    rime: weather?.landscape?.frost ?? 0,
    lakeIce: weather?.landscape?.lakeIce ?? 0,
    lakeSnow: clamp((weather?.landscape?.snowOnIce ?? 0) / 13, 0, 1),
    thaw: weather?.landscape?.thaw ?? 0,
    cloudFactor,
    windIntensity,
    gustiness,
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
    stormEnergy,
    seasonWinter: seasonWeights.winter,
    seasonSpring: seasonWeights.spring,
    seasonSummer: seasonWeights.summer,
    seasonAutumn: seasonWeights.autumn,
    snowCoverIntensity,
    groundWetness,
    iceGlazeIntensity,
    hailCoverIntensity,
    temperature,
    windDirX,
  };
}

// Pre-allocated 3-plane depth-of-field FX particle pools (zero per-frame GC)
function createFxPools() {
  // 2. Far-plane feathery drizzle mist threads
  const drizzleThreads = [];
  for (let i = 0; i < 110; i++) {
    const depth = 0.25 + Math.random() * 0.75;
    drizzleThreads.push({
      x: Math.random() * 1.25 - 0.12,
      y: Math.random() * 0.96,
      depth,
      speed: 0.28 + depth * 0.34,
      length: 7 + depth * 11,
      alpha: 0.09 + depth * 0.18,
      phase: Math.random() * Math.PI * 2,
    });
  }

  // 3. Far & Mid-plane crisp wind-sheared rain curtains
  const rainDrops = [];
  for (let i = 0; i < 850; i++) {
    const depth = 0.28 + Math.random() * 0.72;
    rainDrops.push({
      x: Math.random() * 1.3 - 0.15,
      y: Math.random() * 0.98,
      depth,
      speed: 0.78 + depth * 0.92,
      length: (5 + depth * 14) * (0.62 + Math.random() * 0.65),
      alpha: 0.13 + depth * 0.36,
      icy: i % 3 === 0,
    });
  }

  // 4. Foreground soft-focus lens bokeh raindrops (cinema depth-of-field)
  const bokehRain = [];
  for (let i = 0; i < 18; i++) {
    bokehRain.push({
      x: Math.random() * 1.2 - 0.1,
      y: Math.random(),
      radius: 4.5 + Math.random() * 8.5,
      speed: 1.35 + Math.random() * 0.85,
      alpha: 0.06 + Math.random() * 0.09,
    });
  }

  // 5. High-velocity spinning faceted white-ice hailstones
  const hailStones = [];
  for (let i = 0; i < 95; i++) {
    const depth = 0.4 + Math.random() * 0.6;
    hailStones.push({
      x: Math.random() * 1.3 - 0.15,
      y: Math.random() * 0.96,
      depth,
      speed: 1.4 + depth * 0.98,
      length: 4 + depth * 10,
      size: 0.78 + depth * 1.16,
      alpha: 0.29 + depth * 0.4,
      spin: Math.random() * Math.PI * 2,
      spinSpeed: (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 10),
    });
  }

  // 6. Hail upward specular micro-bounce spark arcs & freezing rain icy glints
  const impactSparks = [];
  for (let i = 0; i < 44; i++) {
    impactSparks.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      duration: 0.35,
      size: 1.5,
      isIcyGlint: false,
    });
  }

  // 7. Real-time synchronized water impact ripples (12 active slots fed into WebGL2 uRipples)
  const shaderRipples = [];
  for (let i = 0; i < 12; i++) {
    shaderRipples.push({
      active: false,
      normX: 0.5,
      normWaterY: 0.14,
      age: 0,
      duration: 1.1,
      strength: 0,
    });
  }

  // 8. 3-plane Depth-of-Field Snowflakes (far tiny, mid crisp crystalline, foreground soft lens bokeh)
  const snowFlakes = [];
  for (let i = 0; i < 600; i++) {
    // Interleave all focal distances so light snowfall also has depth.
    const plane = i % 24 === 0 ? 2 : i % 3 === 1 ? 1 : 0;
    const depth = plane === 0 ? 0.32 : plane === 1 ? 0.72 : 1.15;
    snowFlakes.push({
      plane,
      x: Math.random() * 1.24 - 0.12,
      y: Math.random(),
      depth,
      radius:
        plane === 0
          ? 0.42 + Math.random() * 0.72
          : plane === 1
            ? 1.02 + Math.random() * 1.55
            : 2.9 + Math.random() * 4.9,
      fallSpeed:
        plane === 0
          ? 0.042 + Math.random() * 0.048
          : plane === 1
            ? 0.085 + Math.random() * 0.11
            : 0.16 + Math.random() * 0.14,
      swayAmp: plane === 2 ? 0.024 + Math.random() * 0.028 : 0.008 + Math.random() * 0.018,
      swayFreq: 0.48 + Math.random() * 1.1,
      phase: Math.random() * Math.PI * 2,
      alpha: plane === 2 ? 0.11 + Math.random() * 0.16 : 0.28 + depth * 0.56,
    });
  }

  // 9. Suspended shimmering diamond-dust ice glints (severeFreeze & hoarfrost)
  const diamondDust = [];
  for (let i = 0; i < 80; i++) {
    diamondDust.push({
      x: Math.random(),
      y: 0.04 + Math.random() * 0.88,
      speedX: (Math.random() - 0.5) * 0.008,
      speedY: 0.004 + Math.random() * 0.014,
      sparkleFreq: 1.7 + Math.random() * 3.4,
      phase: Math.random() * Math.PI * 2,
      size: 0.9 + Math.random() * 1.7,
    });
  }

  // 11. Warm golden sunlit bokeh motes (summer heat)
  const heatMotes = [];
  for (let i = 0; i < 48; i++) {
    const isBokeh = i >= 36;
    heatMotes.push({
      isBokeh,
      x: Math.random(),
      y: 0.12 + Math.random() * 0.68,
      radius: isBokeh ? 5.0 + Math.random() * 8.5 : 1.0 + Math.random() * 1.9,
      riseSpeed: isBokeh ? 0.012 + Math.random() * 0.02 : 0.006 + Math.random() * 0.015,
      driftPhase: Math.random() * Math.PI * 2,
      driftFreq: 0.35 + Math.random() * 0.85,
      pulseSpeed: 0.65 + Math.random() * 1.4,
      pulsePhase: Math.random() * Math.PI * 2,
    });
  }

  // 12. Autumn wind-swept minimalist leaf silhouettes (max 18, refined & subtle)
  const autumnPalette = [
    [214, 132, 58], // warm amber
    [186, 86, 44],  // burnt copper
    [224, 168, 76], // russet gold
    [156, 62, 48],  // muted crimson
  ];
  const autumnLeaves = [];
  for (let i = 0; i < 18; i++) {
    const depth = 0.45 + Math.random() * 0.75;
    autumnLeaves.push({
      x: Math.random() * 1.24 - 0.12,
      y: 0.14 + Math.random() * 0.72,
      depth,
      size: 4.5 + depth * 5.2,
      speedX: 0.055 + depth * 0.095,
      fallSpeed: 0.02 + Math.random() * 0.032,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 2.2),
      tumblePhase: Math.random() * Math.PI * 2,
      tumbleSpeed: 1.6 + Math.random() * 2.4,
      swayPhase: Math.random() * Math.PI * 2,
      swayFreq: 0.9 + Math.random() * 1.3,
      color: autumnPalette[i % autumnPalette.length],
      alpha: 0.36 + depth * 0.36,
    });
  }

  // 13. Spring delicate drifting blossom petals & sunlit pollen motes
  const springPetals = [];
  for (let i = 0; i < 26; i++) {
    const isPetal = i < 14;
    const depth = 0.4 + Math.random() * 0.75;
    springPetals.push({
      isPetal,
      x: Math.random() * 1.2 - 0.1,
      y: 0.1 + Math.random() * 0.76,
      depth,
      size: isPetal ? 2.6 + depth * 3.0 : 1.1 + Math.random() * 1.8,
      fallSpeed: isPetal ? 0.012 + Math.random() * 0.02 : -0.004 - Math.random() * 0.01,
      swayPhase: Math.random() * Math.PI * 2,
      swayFreq: 0.5 + Math.random() * 1.1,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 1.4),
      pulsePhase: Math.random() * Math.PI * 2,
      alpha: isPetal ? 0.24 + depth * 0.34 : 0.22 + Math.random() * 0.34,
    });
  }

  // 14. Summer twilight / night golden firefly bokeh glints near horizon hills
  const summerFireflies = [];
  for (let i = 0; i < 24; i++) {
    summerFireflies.push({
      x: 0.06 + Math.random() * 0.88,
      y: 0.54 + Math.random() * 0.26,
      radius: 1.6 + Math.random() * 2.4,
      driftX: (Math.random() - 0.5) * 0.016,
      driftY: (Math.random() - 0.5) * 0.012,
      phase: Math.random() * Math.PI * 2,
      pulseSpeed: 0.55 + Math.random() * 1.15,
      wanderFreq: 0.35 + Math.random() * 0.75,
    });
  }

  // 15. Winter low-altitude blowing spindrift snow mist ribbons skimming snowdrifts
  const spindrift = [];
  for (let i = 0; i < 14; i++) {
    spindrift.push({
      x: Math.random() * 1.4 - 0.2,
      y: 0.73 + Math.random() * 0.25,
      widthNorm: 0.16 + Math.random() * 0.24,
      heightPx: 14 + Math.random() * 26,
      speedMul: 0.75 + Math.random() * 0.85,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.08 + Math.random() * 0.12,
    });
  }

  return {
    drizzleThreads,
    rainDrops,
    bokehRain,
    hailStones,
    impactSparks,
    shaderRipples,
    snowFlakes,
    diamondDust,
    heatMotes,
    autumnLeaves,
    springPetals,
    summerFireflies,
    spindrift,
  };
}

// Subdivide at several scales. The leader gets a few large deviations,
// then short angular steps. Forks start at existing points of the channel.
function createLightningBolt(xNorm, intensity = .88) {
  const clampedX = clamp(Number.isFinite(xNorm) ? xNorm : .24 + Math.random()*.52, .08, .92);
  function channel(a, b, order) {
    const points = [a];
    function subdivide(start, end, level) {
      if (!level) return points.push(end);
      const dx = end.x - start.x, dy = end.y - start.y;
      const amount = (.34 + Math.random()*.32);
      const offset = (Math.random() + Math.random() - 1) * (level > 6 ? .22 : .36);
      const mid = {
        x: start.x + dx*amount + dy*offset*.66,
        y: start.y + dy*amount - dx*offset*1.33,
      };
      subdivide(start, mid, level - 1);
      subdivide(mid, end, level - 1);
    }
    subdivide(a, b, order);
    return points;
  }
  const startY = .026 + Math.random()*.067;
  const trunk = channel({x:clampedX,y:startY},
    {x:clamp(clampedX+(Math.random()-.5)*.156,.04,.96),y:.635}, 9);
  const branches = [];
  for (let b=0; b<13; b++) {
    const origin = trunk[Math.floor(25+Math.random()*344)];
    const dx = (Math.random()<.5 ? -1 : 1)*(.029+Math.random()*.097);
    const dy = .026+Math.random()*.161;
    const points = channel(origin, {x:origin.x+dx, y:origin.y+dy}, 7);
    const widthMul = .38+Math.random()*.32;
    branches.push({points,widthMul,alphaMul:.38+Math.random()*.48});
    for(let k=0; k<2; k++) {
      const twig = points[26+Math.floor(Math.random()*69)];
      const end = {x:twig.x+dx*(Math.random()-.32), y:twig.y+(.2+Math.random()*.57)*dy};
      branches.push({points:channel(twig,end,5),widthMul:widthMul*.64,alphaMul:.24+Math.random()*.34});
    }
  }
  return {
    xNorm: clampedX,
    intensity: clamp(intensity, 0.45, 1),
    age: 0,
    duration: 0.6,
    waveAge: 0,
    waveDuration: 0.9,
    trunk,
    branches,
  };
}

// One mask per discharge. Draw the branches into sky space so the mountains
// occlude them and the lake reflects the visible part through its wave normals.
function boltMask(bolt, aspect) {
  if (bolt.mask) return bolt.mask;
  const mask = document.createElement('canvas');
  const w = mask.width = Math.min(2048, Math.round(1400 * aspect));
  const h = mask.height = Math.min(2048, Math.ceil(w / aspect));
  const ctx = mask.getContext('2d', { alpha: false });
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighter';
  const branch = (points, width, opacity) => {
    const path = new Path2D();
    for (let i = 0; i < points.length; i++) {
      const {x, y} = points[i];
      if (!i) path.moveTo(x*w, y*h);
      else path.lineTo(x*w, y*h);
    }
    const a = points[0], b = points[points.length-1];
    const ink = ctx.createLinearGradient(a.x*w,a.y*h,b.x*w,b.y*h);
    ink.addColorStop(0, '#fff');
    ink.addColorStop(.6, opacity===1 ? '#fff' : '#a8a8a8');
    ink.addColorStop(1, opacity===1 ? '#fff' : '#000');
    ctx.strokeStyle = ink;
    ctx.lineWidth = width;
    ctx.globalAlpha = opacity;
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = opacity===1 ? 7 : 1;
    ctx.stroke(path);
    if(opacity < 1) return;
    ctx.shadowBlur = 24;
    ctx.lineWidth = 4*width;
    ctx.globalAlpha = opacity*.14;
    ctx.stroke(path);
  };
  const head=bolt.trunk[0];
  const x=head.x*w, y=head.y*h;
  const glow=ctx.createRadialGradient(x,y,0,x,y,h*.218);
  glow.addColorStop(0,'#8c8c8c');
  glow.addColorStop(.45,'#343434');
  glow.addColorStop(1,'#000');
  ctx.fillStyle=glow;
  ctx.fillRect(0,0,w,h);
  const line = h / 965;
  branch(bolt.trunk, line, 1);
  for (const {points,widthMul,alphaMul} of bolt.branches) {
    branch(points, line*widthMul, alphaMul*.86);
  }
  // Diffuse the top of the stroke inside the cloud.
  ctx.globalCompositeOperation='source-over';
  ctx.globalAlpha=1;
  ctx.shadowBlur=0;
  const fade=ctx.createLinearGradient(0,y-h*.062,0,y+h*.135);
  fade.addColorStop(0,'#000');
  fade.addColorStop(.34,'#000d');
  fade.addColorStop(1,'#0000');
  ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);
  bolt.mask = mask;
  return mask;
}

// Realistic double-restrike atmospheric lightning decay envelope (~0.6s)
function getLightningEnvelope(age, duration) {
  if (age < 0 || age >= duration) return 0;
  const t = age / duration;
  if (t < 0.055) return smoothstep(0, 0.055, t);
  if (t < 0.15) return lerp(1.0, 0.32, (t - 0.055) / 0.095);
  if (t < 0.23) return lerp(0.32, 0.88, (t - 0.15) / 0.08);
  const decay = (t - 0.23) / 0.77;
  return 0.88 * Math.pow(1 - decay, 2.25);
}

// Clean 2D fallback sky & harmonic ribbons (ONLY used if WebGL2 fails or loses context)
function render2DSkyFallback(ctx, width, height, horizonY, pal, time, stormBoost, audioSmooth, totalFlash) {
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0.0, rgbaString(pal.skyTop, 1));
  skyGrad.addColorStop(0.3, rgbaString(pal.skyUpper, 1));
  skyGrad.addColorStop(0.56, rgbaString(pal.skyMid, 1));
  skyGrad.addColorStop(0.715, rgbaString(pal.horizon, 1));
  skyGrad.addColorStop(0.73, rgbaString(pal.groundTop, 1));
  skyGrad.addColorStop(1.0, rgbaString(pal.groundBottom, 1));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  const glowR = Math.max(width * 0.55, height * 0.42);
  const horGlow = ctx.createRadialGradient(width * 0.5, horizonY, 0, width * 0.5, horizonY, glowR);
  horGlow.addColorStop(0, rgbaString(pal.horizonGlow, 0.28 + totalFlash * 0.2));
  horGlow.addColorStop(1, rgbaString(pal.horizonGlow, 0));
  ctx.fillStyle = horGlow;
  ctx.fillRect(0, horizonY - glowR, width, glowR * 1.4);

  const segments = 36;
  const amp = height * (0.016 + stormBoost * 0.025) * (0.8 + audioSmooth.rms * 0.9 * audioSmooth.playingMix);
  for (let l = 0; l < 3; l++) {
    ctx.beginPath();
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const x = u * width;
      const env = Math.sin(u * Math.PI);
      const y =
        horizonY +
        (l - 1) * 14 +
        Math.sin(u * Math.PI * (3 + l * 1.5) + time * (0.4 + l * 0.15) * (l === 1 ? -1 : 1)) * amp * env;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgbaString(l === 1 ? pal.wavePrimary : pal.waveAccent, 0.42 - l * 0.08);
    ctx.lineWidth = l === 1 ? 1.5 : 1.0;
    ctx.stroke();
  }
}

export default function WeatherCanvas({
  readoutRef,
  weather,
  profile,
  audioEngine,
  isPlaying,
  lightningEvent,
  fpsLimit = 60,
  renderPaused = false,
}) {
  const glCanvasRef = useRef(null);
  const fxCanvasRef = useRef(null);
  const propsRef = useRef({ weather, profile, audioEngine, isPlaying });
  const fpsLimitRef = useRef(typeof fpsLimit === 'number' && fpsLimit > 0 ? fpsLimit : 60);
  const renderPausedRef = useRef(Boolean(renderPaused));
  const loopControlRef = useRef(null);
  const pendingLightningRef = useRef(null);
  const lastLightningIdRef = useRef(null);

  // Keep latest props available to the synchronized rAF loop without restarting it
  propsRef.current = { weather, profile, audioEngine, isPlaying };

  // Sync fpsLimit ref & adjust DPR cap dynamically without resetting particles or WebGL state
  useEffect(() => {
    const normalized = typeof fpsLimit === 'number' && Number.isFinite(fpsLimit) && fpsLimit > 0 ? fpsLimit : 60;
    fpsLimitRef.current = normalized;
    loopControlRef.current?.updateResolution();
  }, [fpsLimit]);

  // Cancel the next draw before paint, independently of audio playback.
  useLayoutEffect(() => {
    const paused = Boolean(renderPaused);
    renderPausedRef.current = paused;
    if (paused) {
      loopControlRef.current?.stopLoop();
    } else {
      loopControlRef.current?.startLoop();
    }
  }, [renderPaused]);

  // Detect new lightning events without causing extra rAF restarts
  useEffect(() => {
    if (renderPausedRef.current || !lightningEvent || Date.now() - lightningEvent.timestamp > 1000) return;
    const id = lightningEvent.id;
    if (id !== undefined && id !== null && id !== lastLightningIdRef.current) {
      lastLightningIdRef.current = id;
      pendingLightningRef.current = {
        timestamp: lightningEvent.timestamp,
        xNorm: lightningEvent.xNorm,
        intensity: lightningEvent.intensity ?? 0.88,
      };
    }
  }, [lightningEvent]);

  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const fxCanvas = fxCanvasRef.current;
    if (!glCanvas || !fxCanvas) return undefined;

    const fxCtx = fxCanvas.getContext('2d', { alpha: true });
    if (!fxCtx) return undefined;

    // A covered screen at launch never needs textures or shaders.
    let atmosphere = null;
    let webglActive = false;
    let needsInit = true;
    const initRenderer = () => {
      needsInit = false;
      try {
        atmosphere = new AtmosphereRenderer(glCanvas);
        webglActive = true;
      } catch (error) {
        console.warn('Nepavyko įjungti WebGL2', error);
      }
    };
    const handleContextLost = e => {
      e.preventDefault();
      webglActive = false;
      if (atmosphere) atmosphere.contextLost = true;
    };
    const handleContextRestored = () => {
      atmosphere?.dispose();
      atmosphere = null;
      needsInit = true;
      if (!renderPausedRef.current) {
        initRenderer();
        resize();
      }
    };

    glCanvas.addEventListener('webglcontextlost', handleContextLost);
    glCanvas.addEventListener('webglcontextrestored', handleContextRestored);

    const getMaxDpr = () => Math.min(2, Math.sqrt(14800000 / (width * height)));

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let dpr = Math.min(window.devicePixelRatio || 1, getMaxDpr());

    const resize = () => {
      if (renderPausedRef.current) return;
      const rect = fxCanvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width || window.innerWidth || 1280));
      height = Math.max(1, Math.round(rect.height || window.innerHeight || 720));
      dpr = Math.min(window.devicePixelRatio || 1, getMaxDpr());

      const particleDpr = fpsLimitRef.current <= 35 ? Math.min(1.5, dpr) : dpr;
      const w = Math.round(width * particleDpr);
      const h = Math.round(height * particleDpr);
      if (fxCanvas.width !== w) fxCanvas.width = w;
      if (fxCanvas.height !== h) fxCanvas.height = h;
      fxCtx.setTransform(particleDpr, 0, 0, particleDpr, 0, 0);

      if (atmosphere && webglActive) {
        atmosphere.resize(width, height, dpr);
      }
    };

    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(fxCanvas);
    }
    window.addEventListener('resize', resize);

    // Initialize continuous smoothed animation state
    const initialPalette = getAtmosphericPalette(
      propsRef.current.weather,
      propsRef.current.profile
    );
    const currentRgb = cloneRgbPalette(initialPalette.rgb);
    const currentParams = extractTargetParams(
      propsRef.current.weather,
      propsRef.current.profile
    );

    const paramKeys = Object.keys(currentParams);
    let previousWeather, previousProfile, nextLighting = 0, targetParams, targetPalette;
    let pools;
    const activeBolts = [];
    let rippleCursor = 0;
    let rippleSpawnAccum = 0;
    let sparkCursor = 0;
    let hailSparkAccum = 0;
    let freezeSparkAccum = 0;

    // Pre-allocated uniform upload buffers for WebGL2
    const spectrum32 = new Float32Array(32);
    const ripples48 = new Float32Array(12 * 4);

    // Smoothed audio metrics
    const audioSmooth = {
      rms: 0,
      bass: 0,
      mid: 0,
      treble: 0,
      playingMix: 0,
    };

    let time = 0;
    let windScroll = 0;
    let releaseTimer;

    // Push a water surface impact ripple directly into the WebGL2 shader ripple pool
    const spawnShaderRipple = (normX, normWaterY, duration, strength) => {
      const r = pools.shaderRipples[rippleCursor];
      rippleCursor = (rippleCursor + 1) % pools.shaderRipples.length;
      r.active = true;
      r.normX = clamp(normX, 0.02, 0.98);
      r.normWaterY = clamp(normWaterY, 0.015, 0.265);
      r.age = 0;
      r.duration = duration;
      r.strength = clamp(strength, 0.1, 1.0);
    };

    const spawnImpactSpark = (x, y, vx, vy, duration, size, isIcyGlint = false) => {
      const sp = pools.impactSparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % pools.impactSparks.length;
      sp.active = true;
      sp.x = x;
      sp.y = y;
      sp.vx = vx;
      sp.vy = vy;
      sp.age = 0;
      sp.duration = duration;
      sp.size = size;
      sp.isIcyGlint = isIcyGlint;
    };

    const shaderState = {
      time: 0,
      windScroll: 0,
      params: currentParams,
      paletteRgb: currentRgb,
      combinedRain: 0,
      lightningFlash: 0,
      lightningX: 0.5,
      lightningWave: 0,
      lightningIntensity: 0,
      audio: audioSmooth,
      spectrum32,
      ripples48,
    };

    const sampleReadout = createReadoutSampler();
    const renderFrame = (now, dt) => {
      time += dt;

      const {
        weather: curWeather,
        profile: curProfile,
        audioEngine: curAudio,
        isPlaying: curIsPlaying,
      } = propsRef.current;

      // Consume pending lightning event if triggered
      if (pendingLightningRef.current) {
        const req = pendingLightningRef.current;
        pendingLightningRef.current = null;
        if (!req.timestamp || Date.now() - req.timestamp < 1000) activeBolts.push(createLightningBolt(req.xNorm, req.intensity));
        if (activeBolts.length > 4) {
          activeBolts.shift();
        }
      }

      // Smoothly interpolate target palette & all 13 weather parameters
      if (curWeather !== previousWeather || curProfile !== previousProfile || now >= nextLighting) {
        previousWeather = curWeather;
        previousProfile = curProfile;
        targetPalette = getAtmosphericPalette(curWeather, curProfile);
        targetParams = extractTargetParams(curWeather, curProfile);
        nextLighting = now + 15000;
      }
      const envEase = 1 - Math.exp(-dt * (curWeather?.replay ? 4.3 : 2.1));

      stepRgbPalette(currentRgb, targetPalette.rgb, envEase);
      for (const key of paramKeys) {
        currentParams[key] = lerp(currentParams[key], targetParams[key], envEase);
      }

      // Integrate continuous wind advection so wind-speed changes never jump cloud positions
      windScroll += (0.045 + currentParams.windIntensity * 0.34) * currentParams.windDirX * dt;

      // Read live Web Audio analyser telemetry defensively
      let analyser = null;
      if (curIsPlaying && curAudio && typeof curAudio.getAnalyserData === 'function') {
        try {
          analyser = curAudio.getAnalyserData(false);
        } catch {
          analyser = null;
        }
      }

      const targetPlayingMix = curIsPlaying ? 1 : 0;
      audioSmooth.playingMix = lerp(audioSmooth.playingMix, targetPlayingMix, 1 - Math.exp(-dt * 3.5));

      const rawBass = analyser && typeof analyser.bass === 'number' ? clamp(analyser.bass, 0, 1) : 0;
      const rawMid = analyser && typeof analyser.mid === 'number' ? clamp(analyser.mid, 0, 1) : 0;
      const rawTreble = analyser && typeof analyser.treble === 'number' ? clamp(analyser.treble, 0, 1) : 0;
      const rawRms = analyser && typeof analyser.rms === 'number' ? clamp(analyser.rms, 0, 1) : 0;

      const attackEase = 1 - Math.exp(-dt * 12);
      const releaseEase = 1 - Math.exp(-dt * 4.2);
      audioSmooth.bass = lerp(audioSmooth.bass, rawBass, rawBass > audioSmooth.bass ? attackEase : releaseEase);
      audioSmooth.mid = lerp(audioSmooth.mid, rawMid, rawMid > audioSmooth.mid ? attackEase : releaseEase);
      audioSmooth.treble = lerp(audioSmooth.treble, rawTreble, rawTreble > audioSmooth.treble ? attackEase : releaseEase);
      audioSmooth.rms = lerp(audioSmooth.rms, rawRms, rawRms > audioSmooth.rms ? attackEase : releaseEase);

      // Smoothly downsample live frequencyData into 32 shader spectrum bins
      const freqData = analyser?.frequencyData || null;
      if (curIsPlaying && freqData && freqData.length >= 32) {
        const usableBins = Math.min(freqData.length, 96);
        for (let i = 0; i < 32; i++) {
          const binIdx = Math.min(usableBins - 1, Math.floor((i / 31) * (usableBins - 1)));
          const val = freqData[binIdx] / 255;
          spectrum32[i] = lerp(spectrum32[i], val, val > spectrum32[i] ? attackEase : releaseEase);
        }
      } else {
        for (let i = 0; i < 32; i++) {
          spectrum32[i] *= 1 - releaseEase;
        }
      }

      // Update active lightning bolts & compute aggregate flash + shockwave for GPU shader
      let totalFlash = 0;
      let brightestBolt;
      let dominantBoltX = 0.5;
      let maxFlashContribution = 0;
      let dominantWaveProgress = 0;
      let dominantWaveIntensity = 0;

      for (let i = activeBolts.length - 1; i >= 0; i--) {
        const bolt = activeBolts[i];
        bolt.age += dt;
        bolt.waveAge += dt;
        const env = getLightningEnvelope(bolt.age, bolt.duration) * bolt.intensity;
        if (env > maxFlashContribution) {
          brightestBolt = bolt;
          maxFlashContribution = env;
          dominantBoltX = bolt.xNorm;
        }
        if (bolt.waveAge < bolt.waveDuration && bolt.intensity >= dominantWaveIntensity) {
          dominantWaveProgress = clamp(bolt.waveAge / bolt.waveDuration, 0, 1);
          dominantWaveIntensity = bolt.intensity;
          if (maxFlashContribution <= 0.001) {
            dominantBoltX = bolt.xNorm;
          }
        }
        totalFlash += env;
        if (bolt.waveAge >= bolt.waveDuration && bolt.age >= bolt.duration) {
          activeBolts.splice(i, 1);
        }
      }
      totalFlash = clamp(totalFlash, 0, 1.15);

      const combinedRain = clamp(
        Math.max(
          currentParams.rainIntensity,
          currentParams.downpourIntensity,
          currentParams.freezingRainIntensity * 0.92
        ),
        0,
        1
      );

      // Spawn real water impact ripples into WebGL2 shader buffer for drizzle / rain / downpour / freezing rain
      const rippleDriver = clamp(
        Math.max(
          currentParams.drizzleIntensity * 0.45,
          currentParams.rainIntensity,
          currentParams.downpourIntensity * 1.25,
          currentParams.freezingRainIntensity * 0.85
        ),
        0,
        1.25
      );
      if (rippleDriver > 0.02) {
        const spawnRate = lerp(3.5, 16, clamp(rippleDriver, 0, 1));
        rippleSpawnAccum += spawnRate * dt;
        while (rippleSpawnAccum >= 1) {
          rippleSpawnAccum -= 1;
          const depthT = Math.random();
          const isOnlyDrizzle =
            currentParams.drizzleIntensity > 0.1 &&
            currentParams.rainIntensity < 0.2 &&
            currentParams.downpourIntensity < 0.1;
          spawnShaderRipple(
            0.05 + Math.random() * 0.9,
            0.02 + depthT * 0.24,
            isOnlyDrizzle ? 0.65 + Math.random() * 0.35 : 0.85 + Math.random() * 0.6,
            isOnlyDrizzle ? 0.32 + depthT * 0.2 : 0.48 + depthT * 0.42 + currentParams.downpourIntensity * 0.12
          );
        }
      }

      // Advance active water ripples & pack into Float32Array(48) for GPU uniform uRipples[12]
      for (let i = 0; i < 12; i++) {
        const r = pools.shaderRipples[i];
        const base = i * 4;
        if (r.active) {
          r.age += dt;
          if (r.age >= r.duration) {
            r.active = false;
            ripples48[base] = 0;
            ripples48[base + 1] = 0;
            ripples48[base + 2] = 1;
            ripples48[base + 3] = 0;
          } else {
            ripples48[base] = r.normX;
            ripples48[base + 1] = r.normWaterY;
            ripples48[base + 2] = r.age / r.duration;
            ripples48[base + 3] = r.strength;
          }
        } else {
          ripples48[base] = 0;
          ripples48[base + 1] = 0;
          ripples48[base + 2] = 1;
          ripples48[base + 3] = 0;
        }
      }

      // =====================================================================
      // PASS 1: REAL-TIME WEBGL2 VOLUMETRIC ATMOSPHERE & LIQUID-GLASS HORIZON
      // =====================================================================
      const horizonY = height * 0.68;
      const pal = currentRgb;

      if (atmosphere && webglActive) {
        shaderState.time = time;
        shaderState.windScroll = windScroll;
        shaderState.combinedRain = combinedRain;
        shaderState.bolt = brightestBolt ? boltMask(brightestBolt, width / height) : null;
        shaderState.lightningFlash = totalFlash;
        shaderState.lightningX = dominantBoltX;
        shaderState.lightningWave = dominantWaveProgress;
        shaderState.lightningIntensity = dominantWaveIntensity;
        atmosphere.render(shaderState);
        fxCtx.clearRect(0, 0, width, height);
      } else {
        // Automatic 2D fallback if WebGL2 is unavailable
        render2DSkyFallback(fxCtx, width, height, horizonY, pal, time, currentParams.stormEnergy, audioSmooth, totalFlash);
      }

      // =====================================================================
      // PASS 2: SYNCHRONIZED 3-PLANE DEPTH-OF-FIELD FX OVERLAY
      // =====================================================================

      // 2.2 Multi-Pass Luminous Forked Plasma Lightning + Mirrored Water Reflection Streak
      if (!webglActive && activeBolts.length > 0) {
        fxCtx.save();
        fxCtx.lineCap = 'round';
        fxCtx.lineJoin = 'round';

        for (let b = 0; b < activeBolts.length; b++) {
          const bolt = activeBolts[b];
          const env = getLightningEnvelope(bolt.age, bolt.duration) * bolt.intensity;
          if (env <= 0.01) continue;

          const drawPath = (pts, mirror = false) => {
            fxCtx.beginPath();
            for (let p = 0; p < pts.length; p++) {
              const px = pts[p].x * width + (mirror ? Math.sin(time * 24 + p * 1.9) * 3.5 : 0);
              const rawY = pts[p].y * height;
              const py = mirror ? horizonY + (horizonY - rawY) * 0.42 : rawY;
              if (p === 0) fxCtx.moveTo(px, py);
              else fxCtx.lineTo(px, py);
            }
            fxCtx.stroke();
          };

          // Wide atmospheric violet-blue plasma glow
          fxCtx.globalCompositeOperation = 'screen';
          fxCtx.strokeStyle = rgbaString([142, 168, 255], clamp(env * 0.34, 0, 0.48));
          fxCtx.lineWidth = 22;
          drawPath(bolt.trunk);

          // Medium cyan-lavender electric halo
          fxCtx.strokeStyle = rgbaString(pal.flash, clamp(env * 0.65, 0, 0.8));
          fxCtx.lineWidth = 6.0;
          drawPath(bolt.trunk);

          // Blazing crisp plasma core
          fxCtx.globalCompositeOperation = 'source-over';
          fxCtx.strokeStyle = rgbaString([255, 255, 255], clamp(env * 0.98, 0, 1));
          fxCtx.lineWidth = 1.85;
          drawPath(bolt.trunk);

          // Intricate fractal secondary & tertiary branches
          for (let f = 0; f < bolt.branches.length; f++) {
            const br = bolt.branches[f];
            fxCtx.globalCompositeOperation = 'screen';
            fxCtx.strokeStyle = rgbaString([150, 178, 255], clamp(env * br.alphaMul * 0.32, 0, 0.42));
            fxCtx.lineWidth = 8 * br.widthMul;
            drawPath(br.points);

            fxCtx.globalCompositeOperation = 'source-over';
            fxCtx.strokeStyle = rgbaString(pal.flash, clamp(env * br.alphaMul * 0.92, 0, 0.96));
            fxCtx.lineWidth = Math.max(0.75, 1.9 * br.widthMul);
            drawPath(br.points);
          }

          // Mirrored plasma reflection streak across the lower liquid-glass water plane
          fxCtx.save();
          fxCtx.beginPath();
          fxCtx.rect(0, horizonY, width, height - horizonY);
          fxCtx.clip();
          fxCtx.globalCompositeOperation = 'screen';
          fxCtx.strokeStyle = rgbaString(pal.flash, clamp(env * 0.24, 0, 0.32));
          fxCtx.lineWidth = 10;
          drawPath(bolt.trunk, true);
          fxCtx.strokeStyle = rgbaString([235, 245, 255], clamp(env * 0.32, 0, 0.4));
          fxCtx.lineWidth = 2.6;
          drawPath(bolt.trunk, true);
          fxCtx.restore();
        }

        fxCtx.restore();
      }

      // 2.3 Drifting Warm Golden Sunlit Dust & Lens-Bokeh Motes (heatIntensity > 0.12)
      const heatPresence = smoothstep(0.12, 0.85, currentParams.heatIntensity);
      if (heatPresence > 0.01) {
        const activeMotes = Math.floor(lerp(2, pools.heatMotes.length * .45, heatPresence));
        fxCtx.save();
        fxCtx.globalCompositeOperation = 'screen';
        for (let i = 0; i < activeMotes; i++) {
          const m = pools.heatMotes[i];
          m.y -= m.riseSpeed * (0.7 + heatPresence * 0.5) * dt;
          m.x +=
            (currentParams.windDirX * (0.004 + currentParams.windIntensity * 0.025) +
              Math.sin(time * m.driftFreq + m.driftPhase) * 0.006) *
            dt;

          if (m.y < 0.06) {
            m.y = 0.76 + Math.random() * 0.12;
            m.x = Math.random();
          }
          if (m.x > 1.06) m.x = -0.06;
          if (m.x < -0.06) m.x = 1.06;

          const pulse = 0.35 + 0.65 * Math.sin(time * m.pulseSpeed + m.pulsePhase);
          const baseAlpha = m.isBokeh ? 0.14 : 0.34;
          const alpha = .23 * pulse * heatPresence * (baseAlpha + currentParams.dayFactor * (m.isBokeh ? 0.1 : 0.24));
          if (alpha < 0.012) continue;

          const mx = m.x * width;
          const my = m.y * height;
          const r = m.radius * (m.isBokeh ? 1.8 : 2.1);
          const mg = fxCtx.createRadialGradient(mx, my, 0, mx, my, r);
          mg.addColorStop(0, rgbaString([255, 244, 214], clamp(alpha, 0, 0.72)));
          mg.addColorStop(0.55, rgbaString(pal.horizonGlow, clamp(alpha * 0.42, 0, 0.34)));
          mg.addColorStop(1, rgbaString(pal.horizonGlow, 0));
          fxCtx.fillStyle = mg;
          fxCtx.beginPath();
          fxCtx.arc(mx, my, r, 0, Math.PI * 2);
          fxCtx.fill();
        }
        fxCtx.restore();
      }

      // 2.4 Precipitation Spectrum: Far Drizzle, Mid Rain/Downpour/Freezing Rain, Foreground Lens Bokeh
      if (currentParams.drizzleIntensity > 0.02) {
        const dz = currentParams.drizzleIntensity;
        const activeThreads = Math.floor(lerp(18, pools.drizzleThreads.length, Math.pow(dz, 0.85)));
        const slant = currentParams.windDirX * (0.08 + currentParams.windIntensity * 0.32);

        fxCtx.save();
        fxCtx.lineCap = 'round';
        for (let i = 0; i < activeThreads; i++) {
          const dr = pools.drizzleThreads[i];
          const vy = dr.speed * (0.75 + dz * 0.45);
          const vx = vy * slant + Math.sin(time * 0.9 + dr.phase) * 0.012;
          dr.y += vy * dt;
          dr.x += vx * dt;

          if (dr.y > 1.04) {
            dr.y = -0.04 - Math.random() * 0.08;
            dr.x = Math.random() * 1.24 - 0.12;
          }
          if (dr.x > 1.15) dr.x -= 1.28;
          if (dr.x < -0.15) dr.x += 1.28;

          const px = dr.x * width;
          const py = dr.y * height;
          const len = dr.length * (0.8 + dz * 0.4);
          const alpha = dr.alpha * (0.4 + dz * 0.6);

          fxCtx.strokeStyle = rgbaString(pal.particle, clamp(alpha, 0, 0.32));
          fxCtx.lineWidth = 0.55;
          fxCtx.beginPath();
          fxCtx.moveTo(px - vx / vy * len * width / height, py - len);
          fxCtx.lineTo(px, py);
          fxCtx.stroke();
        }
        fxCtx.restore();
      }

      const isFreezingRain = currentParams.freezingRainIntensity > 0.08;
      if (combinedRain > 0.015) {
        const heavyBoost = currentParams.downpourIntensity;
        const activeDrops = Math.floor(
          lerp(26, pools.rainDrops.length, Math.pow(clamp(combinedRain * 0.8 + heavyBoost * 0.35, 0, 1), 0.78))
        );
        const slantRatio = currentParams.windDirX * (0.04 + currentParams.windIntensity * 0.38);

        fxCtx.save();
        fxCtx.lineCap = 'round';
        for (let i = 0; i < activeDrops; i++) {
          const d = pools.rainDrops[i];
          const vy = d.speed * (0.74 + combinedRain * 0.45 + heavyBoost * 0.38);
          const vx = vy * slantRatio * (.93 + .07 * d.depth) + .032 * Math.sin(time * 2.41 + d.depth * 22);
          d.y += vy * dt;
          d.x += vx * dt;

          if (d.y > 1.06) {
            d.y = -0.06 - Math.random() * 0.1;
            d.x = Math.random() * 1.3 - 0.15;
          }
          if (d.x > 1.2) d.x -= 1.35;
          if (d.x < -0.2) d.x += 1.35;

          const px = d.x * width;
          const py = d.y * height;
          const len = d.length * (0.76 + combinedRain * 0.4 + heavyBoost * 0.36);
          const dx = vx / vy * len * width / height;
          const dy = len;

          const dropCol = isFreezingRain && d.icy ? pal.frostTint : pal.particle;
          const dropAlpha = d.alpha * .429 * (0.45 + combinedRain * 0.55) * (1 + totalFlash * 0.38);
          const streakGrad = fxCtx.createLinearGradient(px - dx, py - dy, px, py);
          streakGrad.addColorStop(0, rgbaString(dropCol, 0));
          streakGrad.addColorStop(1, rgbaString(dropCol, clamp(dropAlpha, 0, 0.72)));

          fxCtx.strokeStyle = streakGrad;
          fxCtx.lineWidth = d.depth > 0.72 ? 1.2 + heavyBoost * 0.32 : 0.78;
          fxCtx.beginPath();
          fxCtx.moveTo(px - dx, py - dy);
          fxCtx.lineTo(px, py);
          fxCtx.stroke();

          // Crisp silver-blue specular glint at freezing rain or bright near raindrop tip
          if (isFreezingRain && d.icy && d.depth > 0.72) {
            fxCtx.fillStyle = rgbaString([242, 251, 255], clamp(dropAlpha * 1.12, 0, 0.82));
            fxCtx.beginPath();
            fxCtx.arc(px, py, isFreezingRain ? 1.2 : 0.95, 0, Math.PI * 2);
            fxCtx.fill();
          }
        }

        // Foreground out-of-focus bokeh raindrops close to camera lens
        if (combinedRain > 0.25) {
          const activeBokeh = Math.floor(lerp(4, pools.bokehRain.length, smoothstep(0.25, 0.95, combinedRain)));
          for (let i = 0; i < activeBokeh; i++) {
            const br = pools.bokehRain[i];
            br.y += br.speed * (0.8 + heavyBoost * 0.35) * dt;
            br.x += br.speed * slantRatio * 0.9 * dt;
            if (br.y > 1.08) {
              br.y = -0.08 - Math.random() * 0.15;
              br.x = Math.random() * 1.15 - 0.08;
            }
            const bx = br.x * width;
            const by = br.y * height;
            const bAlpha = br.alpha * smoothstep(0.25, 0.8, combinedRain) * (1 + totalFlash * 0.5);
            const bg = fxCtx.createRadialGradient(bx, by, 0, bx, by, br.radius);
            bg.addColorStop(0, rgbaString(pal.particle, clamp(bAlpha, 0, 0.22)));
            bg.addColorStop(0.7, rgbaString(pal.particle, clamp(bAlpha * 0.45, 0, 0.12)));
            bg.addColorStop(1, rgbaString(pal.particle, 0));
            fxCtx.fillStyle = bg;
            fxCtx.beginPath();
            fxCtx.arc(bx, by, br.radius, 0, Math.PI * 2);
            fxCtx.fill();
          }
        }
        fxCtx.restore();
      }

      // Subtle icy impact glints for freezing rain
      if (currentParams.freezingRainIntensity > 0.1) {
        freezeSparkAccum += lerp(3, 15, currentParams.freezingRainIntensity) * dt;
        while (freezeSparkAccum >= 1) {
          freezeSparkAccum -= 1;
          const depthT = Math.random();
          spawnImpactSpark(
            (0.06 + Math.random() * 0.88) * width,
            horizonY + (0.04 + depthT * 0.88) * (height - horizonY),
            (Math.random() - 0.5) * 14,
            -16 - Math.random() * 20,
            0.24 + Math.random() * 0.16,
            2.4 + depthT * 2.2,
            true
          );
        }
      }

      // 2.5 Kruša (Hail): Spinning Faceted White-Ice Pellets + Specular Micro-Bounce Spark Arcs
      if (currentParams.hailIntensity > 0.05) {
        const hail = currentParams.hailIntensity;
        const activeHail = Math.floor(lerp(14, pools.hailStones.length, Math.pow(hail, 0.75)));
        const hailSlant = currentParams.windDirX * (0.18 + currentParams.windIntensity * 0.52);

        fxCtx.save();
        fxCtx.lineCap = 'round';
        for (let i = 0; i < activeHail; i++) {
          const h = pools.hailStones[i];
          const vy = h.speed * (0.85 + hail * 0.45);
          const vx = vy * hailSlant;
          h.y += vy * dt;
          h.x += vx * dt;
          h.spin += h.spinSpeed * dt;

          if (h.y > 1.05) {
            h.y = -0.05 - Math.random() * 0.1;
            h.x = Math.random() * 1.3 - 0.15;
          }
          if (h.x > 1.2) h.x -= 1.35;
          if (h.x < -0.2) h.x += 1.35;

          const px = h.x * width;
          const py = h.y * height;
          const len = h.length * (0.8 + hail * 0.45);
          const dx = hailSlant * len * width / height;
          const dy = len;
          const alpha = clamp(h.alpha * smoothstep(0.05, 0.22, hail) * (0.72 + hail * 0.35), 0, 0.95);

          // High-velocity ice-white slanted trail
          const tailGrad = fxCtx.createLinearGradient(px - dx, py - dy, px, py);
          tailGrad.addColorStop(0, rgbaString(pal.frostTint, 0));
          tailGrad.addColorStop(0.65, rgbaString(pal.frostTint, alpha * 0.54));
          tailGrad.addColorStop(1, rgbaString([248, 253, 255], alpha));

          fxCtx.strokeStyle = tailGrad;
          fxCtx.lineWidth = h.size * 0.85;
          fxCtx.beginPath();
          fxCtx.moveTo(px - dx, py - dy);
          fxCtx.lineTo(px, py);
          fxCtx.stroke();

          // Spinning faceted diamond ice pellet
          const s = h.size;
          const cosS = Math.cos(h.spin);
          const sinS = Math.sin(h.spin);
          fxCtx.fillStyle = rgbaString([255, 255, 255], alpha);
          fxCtx.beginPath();
          fxCtx.moveTo(px + cosS * s, py + sinS * s);
          fxCtx.lineTo(px - sinS * s * 0.72, py + cosS * s * 0.72);
          fxCtx.lineTo(px - cosS * s, py - sinS * s);
          fxCtx.lineTo(px + sinS * s * 0.72, py - cosS * s * 0.72);
          fxCtx.closePath();
          fxCtx.fill();
        }
        fxCtx.restore();

        // Spawn crisp parabolic upward bounce spark arcs + WebGL2 water impact ripples
        hailSparkAccum += lerp(5, 28, hail) * dt;
        while (hailSparkAccum >= 1) {
          hailSparkAccum -= 1;
          const depthT = Math.random();
          const normX = 0.05 + Math.random() * 0.9;
          const ix = normX * width;
          const iy = horizonY + (0.03 + depthT * 0.9) * (height - horizonY);

          for (let k = 0; k < 2; k++) {
            const dir = (k === 0 ? -1 : 1) * (0.55 + Math.random() * 0.72) + currentParams.windDirX * 0.35;
            spawnImpactSpark(
              ix,
              iy,
              dir * (45 + depthT * 55),
              -(68 + depthT * 78 + Math.random() * 36),
              0.24 + Math.random() * 0.16,
              1.2 + depthT * 1.2,
              false
            );
          }

          spawnShaderRipple(
            normX,
            1 - iy / height,
            0.55 + Math.random() * 0.35,
            0.65 + depthT * 0.32
          );
        }
      }

      // Render active hail bounce spark arcs & freezing rain icy glints
      fxCtx.save();
      fxCtx.lineCap = 'round';
      for (let i = 0; i < pools.impactSparks.length; i++) {
        const sp = pools.impactSparks[i];
        if (!sp.active) continue;
        sp.age += dt;
        if (sp.age >= sp.duration) {
          sp.active = false;
          continue;
        }

        const prevX = sp.x;
        const prevY = sp.y;
        sp.vy += (sp.isIcyGlint ? 90 : 410) * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;

        const progress = sp.age / sp.duration;
        const alpha = Math.pow(1 - progress, 1.4) * (sp.isIcyGlint ? 0.75 : 0.92);
        if (alpha < 0.02) continue;

        if (sp.isIcyGlint) {
          const sz = sp.size * Math.sin(progress * Math.PI);
          fxCtx.strokeStyle = rgbaString(pal.frostTint, alpha);
          fxCtx.lineWidth = 0.9;
          fxCtx.beginPath();
          fxCtx.moveTo(sp.x - sz, sp.y);
          fxCtx.lineTo(sp.x + sz, sp.y);
          fxCtx.moveTo(sp.x, sp.y - sz);
          fxCtx.lineTo(sp.x, sp.y + sz);
          fxCtx.stroke();
        } else {
          fxCtx.strokeStyle = rgbaString([250, 254, 255], alpha);
          fxCtx.lineWidth = sp.size;
          fxCtx.beginPath();
          fxCtx.moveTo(prevX, prevY);
          fxCtx.lineTo(sp.x, sp.y);
          fxCtx.stroke();
        }
      }
      fxCtx.restore();

      // 2.6 3-Plane Depth-of-Field Snowflakes (far tiny, mid sharp, foreground lens-bokeh snowballs)
      if (currentParams.snowFrostIntensity > 0.02) {
        const snowStrength = currentParams.snowFrostIntensity;
        const activeFlakes = Math.floor(lerp(20, pools.snowFlakes.length, Math.pow(snowStrength, 0.8)));
        const windDrift = currentParams.windDirX * (0.008 + currentParams.windIntensity * 0.248) *
          (1 + currentParams.gustiness * .6 * Math.sin(time * .97));
        const snowVis = smoothstep(0.02, 0.22, snowStrength) * (0.55 + snowStrength * 0.45);

        for (let i = 0; i < activeFlakes; i++) {
          const sf = pools.snowFlakes[i];
          const eddy = Math.sin(time * 1.15 + sf.x * 9 + sf.y * 6);
          sf.y += sf.fallSpeed * (0.78 + snowStrength * 0.46 + eddy * .16) * dt;
          sf.x += (windDrift * sf.depth * (1 + eddy * .21) + Math.cos(time * sf.swayFreq + sf.phase) * sf.swayAmp) * dt;

          if (sf.y > 1.06) {
            sf.y = -0.06;
            sf.x = Math.random() * 1.18 - 0.09;
          }
          if (sf.x > 1.12) sf.x = -0.12;
          if (sf.x < -0.12) sf.x = 1.12;

          const fx = sf.x * width;
          const fy = sf.y * height;
          const alpha = sf.alpha * snowVis * (0.78 + 0.22 * Math.cos(time * sf.swayFreq * 4 + sf.phase));
          if (alpha < 0.012) continue;

          if (sf.plane === 2) {
            // Soft circular out-of-focus foreground bokeh snowball passing close to camera
            const rad = sf.radius * 1.7;
            const fg = fxCtx.createRadialGradient(fx, fy, 0, fx, fy, rad);
            fg.addColorStop(0, rgbaString(pal.particle, clamp(alpha, 0, 0.28)));
            fg.addColorStop(0.58, rgbaString(pal.frostTint, clamp(alpha * 0.52, 0, 0.16)));
            fg.addColorStop(1, rgbaString(pal.frostTint, 0));
            fxCtx.fillStyle = fg;
            fxCtx.beginPath();
            fxCtx.arc(fx, fy, rad, 0, Math.PI * 2);
            fxCtx.fill();
          } else if (sf.plane === 1) {
            // Sharp crystalline mid-ground snowflake with soft halo
            const rad = sf.radius * 1.35;
            const fg = fxCtx.createRadialGradient(fx, fy, 0, fx, fy, rad);
            fg.addColorStop(0, rgbaString([255, 255, 255], clamp(alpha, 0, 0.88)));
            fg.addColorStop(0.55, rgbaString(pal.frostTint, clamp(alpha * 0.45, 0, 0.4)));
            fg.addColorStop(1, rgbaString(pal.frostTint, 0));
            fxCtx.fillStyle = fg;
            fxCtx.beginPath();
            fxCtx.arc(fx, fy, rad, 0, Math.PI * 2);
            fxCtx.fill();
          } else {
            // Crisp distant atmospheric snowflake
            fxCtx.fillStyle = rgbaString(pal.particle, clamp(alpha, 0, 0.72));
            fxCtx.beginPath();
            fxCtx.arc(fx, fy, sf.radius, 0, Math.PI * 2);
            fxCtx.fill();
          }
        }
      }

      // 2.7 Suspended Shimmering Diamond-Dust Ice Glints & Crystalline Frost Needles
      const diamondPresence = Math.max(
        smoothstep(0.15, 0.85, currentParams.severeFreezeIntensity),
        smoothstep(0.28, 0.9, currentParams.hoarfrostIntensity) * 0.78
      );
      if (diamondPresence > 0.01) {
        const activeDust = Math.floor(lerp(18, pools.diamondDust.length, diamondPresence));
        for (let i = 0; i < activeDust; i++) {
          const dd = pools.diamondDust[i];
          dd.x += (dd.speedX + currentParams.windDirX * (0.004 + currentParams.windIntensity * 0.03)) * dt;
          dd.y += dd.speedY * dt;
          if (dd.y > 0.96) {
            dd.y = 0.03;
            dd.x = Math.random();
          }
          if (dd.x > 1.03) dd.x = -0.03;
          if (dd.x < -0.03) dd.x = 1.03;

          const glint = Math.pow(Math.max(0, Math.sin(time * dd.sparkleFreq + dd.phase)), 7);
          const alpha = (0.06 + glint * 0.42) * diamondPresence;
          if (alpha < 0.03) continue;

          const dx = dd.x * width;
          const dy = dd.y * height;
          fxCtx.fillStyle = rgbaString([242, 252, 255], clamp(alpha, 0, 0.94));
          fxCtx.beginPath();
          fxCtx.arc(dx, dy, dd.size * (0.38 + glint * 0.33), 0, Math.PI * 2);
          fxCtx.fill();

        }
      }

      // =====================================================================
      // 2.8 SEASONAL FLOATING ATMOSPHERE PARTICLES (4 SEASONS)
      // =====================================================================

      // A) Autumn wind-swept minimalist leaf silhouettes (autumn + wind > 0.12)
      const autumnLeafVis =
        smoothstep(0.25, 0.85, currentParams.seasonAutumn) *
        smoothstep(0.08, 0.34, currentParams.windIntensity) *
        (1 - currentParams.snowFrostIntensity * 0.85) * (1 - smoothstep(0, .12, currentParams.snowCoverIntensity)) * (1 - combinedRain);
      if (autumnLeafVis > 0.015) {
        const activeLeaves = Math.floor(lerp(0, pools.autumnLeaves.length * 0.25, clamp(autumnLeafVis * (0.55 + currentParams.windIntensity * 0.55), 0, 1)));
        const gustBoost = 1 + Math.sin(time * 1.35) * 0.32 * currentParams.gustiness;

        fxCtx.save();
        for (let i = 0; i < activeLeaves; i++) {
          const lf = pools.autumnLeaves[i];
          const vx = lf.speedX * (0.65 + currentParams.windIntensity * 1.45) * gustBoost * currentParams.windDirX;
          const vy = lf.fallSpeed + Math.sin(time * lf.swayFreq + lf.swayPhase) * 0.018;
          lf.x += vx * dt;
          lf.y += vy * dt;
          lf.rot += lf.rotSpeed * (0.7 + currentParams.windIntensity * 0.8) * dt;

          if (lf.y > 1.04) {
            lf.y = 0.08 + Math.random() * 0.28;
            lf.x = currentParams.windDirX >= 0 ? -0.06 : 1.06;
          }
          if (lf.x > 1.12) {
            lf.x = -0.1;
            lf.y = 0.12 + Math.random() * 0.65;
          } else if (lf.x < -0.12) {
            lf.x = 1.1;
            lf.y = 0.12 + Math.random() * 0.65;
          }

          const lx = lf.x * width;
          const ly = lf.y * height;
          const tumble = Math.cos(time * lf.tumbleSpeed + lf.tumblePhase);
          const scaleY = 0.25 + 0.75 * Math.abs(tumble);
          const dayDim = lerp(0.45, 1.0, currentParams.dayFactor);
          const col = [lf.color[0] * dayDim, lf.color[1] * dayDim, lf.color[2] * dayDim];
          const alpha = clamp(lf.alpha * autumnLeafVis * (0.72 + 0.28 * currentParams.dayFactor), 0, 0.76);
          if (alpha < 0.02) continue;

          fxCtx.save();
          fxCtx.translate(lx, ly);
          fxCtx.rotate(lf.rot);
          fxCtx.scale(1, scaleY);
          fxCtx.fillStyle = rgbaString(col, alpha);
          fxCtx.beginPath();
          const s = lf.size;
          fxCtx.moveTo(-s, 0);
          fxCtx.quadraticCurveTo(0, -s * 0.65, s, 0);
          fxCtx.quadraticCurveTo(0, s * 0.65, -s, 0);
          fxCtx.closePath();
          fxCtx.fill();
          fxCtx.restore();
        }
        fxCtx.restore();
      }

      // B) Spring delicate drifting blossom petals & sunlit pollen motes
      const springVis =
        smoothstep(0.25, 0.85, currentParams.seasonSpring) *
        smoothstep(0.35, 0.75, currentParams.dayFactor) *
        smoothstep(5, 14, currentParams.temperature) * (1 - currentParams.dryness) *
        (1 - smoothstep(0, .1, currentParams.snowCoverIntensity)) *
        smoothstep(0.18, 0.02, combinedRain) *
        smoothstep(0.12, 0.01, currentParams.snowFrostIntensity);
      if (springVis > 0.015) {
        const activeSpring = Math.floor(lerp(8, pools.springPetals.length, springVis));
        const breezeX = currentParams.windDirX * (0.014 + currentParams.windIntensity * 0.07);

        fxCtx.save();
        for (let i = 0; i < activeSpring; i++) {
          const sp = pools.springPetals[i];
          sp.x += (breezeX * sp.depth + Math.sin(time * sp.swayFreq + sp.swayPhase) * 0.012) * dt;
          sp.y += (sp.fallSpeed + Math.cos(time * sp.swayFreq * 0.8 + sp.swayPhase) * 0.005) * dt;
          sp.rot += sp.rotSpeed * dt;

          if (sp.y > 0.96) {
            sp.y = 0.06 + Math.random() * 0.14;
            sp.x = Math.random();
          } else if (sp.y < 0.06) {
            sp.y = 0.76 + Math.random() * 0.12;
            sp.x = Math.random();
          }
          if (sp.x > 1.08) sp.x = -0.08;
          if (sp.x < -0.08) sp.x = 1.08;

          const px = sp.x * width;
          const py = sp.y * height;
          const shimmer = 0.55 + 0.45 * Math.sin(time * 0.9 + sp.pulsePhase);
          const alpha = clamp(sp.alpha * springVis * shimmer * .31, 0, 0.2);
          if (alpha < 0.015) continue;

          if (sp.isPetal) {
            fxCtx.save();
            fxCtx.translate(px, py);
            fxCtx.rotate(sp.rot);
            fxCtx.fillStyle = rgbaString([255, 241, 238], alpha);
            fxCtx.beginPath();
            fxCtx.ellipse(0, 0, sp.size, sp.size * 0.52, 0, 0, Math.PI * 2);
            fxCtx.fill();
            fxCtx.restore();
          } else {
            const rad = sp.size * 2.2;
            const pg = fxCtx.createRadialGradient(px, py, 0, px, py, rad);
            pg.addColorStop(0, rgbaString([252, 248, 224], alpha));
            pg.addColorStop(1, rgbaString([252, 248, 224], 0));
            fxCtx.fillStyle = pg;
            fxCtx.beginPath();
            fxCtx.arc(px, py, rad, 0, Math.PI * 2);
            fxCtx.fill();
          }
        }
        fxCtx.restore();
      }

      // C) Summer warm night / dusk golden firefly bokeh glints near horizon hills
      const fireflyVis =
        smoothstep(0.25, 0.85, currentParams.seasonSummer) *
        smoothstep(0.45, 0.08, currentParams.dayFactor) *
        smoothstep(0.22, 0.02, combinedRain) *
        smoothstep(13, 18, currentParams.temperature);
      if (fireflyVis > 0.015) {
        fxCtx.save();
        fxCtx.globalCompositeOperation = 'screen';
        for (let i = 0; i < pools.summerFireflies.length; i++) {
          const ff = pools.summerFireflies[i];
          ff.x += (ff.driftX + Math.sin(time * ff.wanderFreq + ff.phase) * 0.008) * dt;
          ff.y += (ff.driftY + Math.cos(time * ff.wanderFreq * 0.85 + ff.phase) * 0.006) * dt;

          if (ff.x > 0.96) ff.x = 0.04;
          if (ff.x < 0.04) ff.x = 0.96;
          if (ff.y > 0.84) ff.y = 0.56;
          if (ff.y < 0.52) ff.y = 0.78;

          const glow = Math.pow(Math.max(0, Math.sin(time * ff.pulseSpeed + ff.phase)), 3.2);
          const alpha = glow * fireflyVis * 0.72;
          if (alpha < 0.015) continue;

          const fx = ff.x * width;
          const fy = ff.y * height;
          const r = ff.radius * (2.6 + glow * 2.2);
          const fg = fxCtx.createRadialGradient(fx, fy, 0, fx, fy, r);
          fg.addColorStop(0, rgbaString([255, 244, 184], clamp(alpha, 0, 0.85)));
          fg.addColorStop(0.45, rgbaString([248, 206, 108], clamp(alpha * 0.42, 0, 0.42)));
          fg.addColorStop(1, rgbaString([248, 206, 108], 0));
          fxCtx.fillStyle = fg;
          fxCtx.beginPath();
          fxCtx.arc(fx, fy, r, 0, Math.PI * 2);
          fxCtx.fill();
        }
        fxCtx.restore();
      }

      // D) Winter low-altitude blowing spindrift snow mist skimming across snowdrifts
      const spindriftVis =
        smoothstep(0.15, 0.7, currentParams.lakeSnow) *
        smoothstep(0.6, 1, currentParams.lakeIce) * (1 - currentParams.thaw) *
        smoothstep(0.22, 0.65, currentParams.windIntensity);
      if (spindriftVis > 0.015) {
        const driftSpeed = (0.14 + currentParams.windIntensity * 0.44) * currentParams.windDirX;
        fxCtx.save();
        for (let i = 0; i < pools.spindrift.length; i++) {
          const sd = pools.spindrift[i];
          sd.x += driftSpeed * sd.speedMul * dt;
          if (sd.x > 1.3) sd.x = -0.3;
          if (sd.x < -0.3) sd.x = 1.3;

          const cx = sd.x * width;
          const cy = sd.y * height + Math.sin(time * 1.4 + sd.phase) * 5;
          const rx = sd.widthNorm * width;
          const ry = sd.heightPx;
          const alpha = clamp(sd.alpha * spindriftVis * (0.75 + currentParams.snowCoverIntensity * 0.45), 0, 0.22);

          fxCtx.save();
          fxCtx.translate(cx, cy);
          fxCtx.scale(1, ry / rx);
          const sg = fxCtx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
          sg.addColorStop(0, rgbaString(pal.particle, alpha));
          sg.addColorStop(0.55, rgbaString(pal.frostTint, alpha * 0.4));
          sg.addColorStop(1, rgbaString(pal.frostTint, 0));
          fxCtx.fillStyle = sg;
          fxCtx.beginPath();
          fxCtx.arc(0, 0, rx, 0, Math.PI * 2);
          fxCtx.fill();
          fxCtx.restore();
        }
        fxCtx.restore();
      }
      // Ignore transient lightning, which would otherwise invert the text.
      if (readoutRef?.current && totalFlash < .02) {
        sampleReadout(now, readoutRef.current, webglActive ? glCanvas : null, fxCanvas);
      }
    };

    const loop = createFrameLoop(renderFrame);
    const startLoop = () => {
      window.clearTimeout(releaseTimer);
      if (needsInit) initRenderer();
      pools ??= createFxPools();
      nextLighting = 0;
      resize();
      loop.start(fpsLimitRef.current);
    };

    const stopLoop = () => {
      loop.stop();
      pendingLightningRef.current = null;
      activeBolts.length = 0;
      shaderState.bolt = null;
      // Keep the last landscape on screen. Drop large scratch buffers only
      // after a sustained pause to avoid reallocating during quick switches.
      window.clearTimeout(releaseTimer);
      releaseTimer = window.setTimeout(() => {
        atmosphere?.releaseTargets();
        fxCanvas.width = fxCanvas.height = 1;
      }, 4000);
    };

    const updateResolution = () => {
      if (renderPausedRef.current) return;
      resize();
      loop.start(fpsLimitRef.current);
    };

    loopControlRef.current = { startLoop, stopLoop, updateResolution };
    if (!renderPausedRef.current) startLoop();

    return () => {
      loopControlRef.current = null;
      loop.stop();
      window.clearTimeout(releaseTimer);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      window.removeEventListener('resize', resize);
      glCanvas.removeEventListener('webglcontextlost', handleContextLost);
      glCanvas.removeEventListener('webglcontextrestored', handleContextRestored);
      if (atmosphere) {
        atmosphere.dispose();
        atmosphere = null;
      }
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
        overflow: 'hidden',
      }}
    >
      <canvas
        ref={glCanvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none',
        }}
      />
      <canvas
        ref={fxCanvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}
