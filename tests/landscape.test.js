import test from 'node:test';
import assert from 'node:assert/strict';
import { initialLandscape, advanceLandscape, simulateLandscape } from '../src/services/landscape.js';
import { buildDemo } from '../src/services/landscapeDemos.js';
import { weatherHistory } from '../src/services/weatherHistory.js';
import { lighting, observationTime } from '../src/visuals/lighting.js';
import { mapWeatherToMusic } from '../src/audio/weatherToMusic.js';

function run(hours, temperature, inputs = {}, state = initialLandscape()) {
  for (let h = 0; h < hours; h++) state = advanceLandscape(state, {temperature, ...inputs});
  return state;
}

test('Pirmos šalnos apšerkšnija krantą, vanduo dar atviras', () => {
  const frost = run(10, -2, {humidity: 94});
  assert.ok(frost.frost > .5);
  assert.equal(frost.lakeIce, 0);
  assert.equal(run(1, -26).lakeIce, 0);
  assert.ok(run(96, -9).lakeIce > run(96, -3).lakeIce);
});

test('Dvi savaitės speigo, para +3 °C, vėliau 8 paros +14 °C', () => {
  const s = run(14*24, -12, {snowfall: .06});
  const warm = run(24, 3, {}, s);
  assert.equal(warm.lakeIce, 1);
  assert.ok(warm.thaw > 0 && warm.snowCm < s.snowCm && warm.snowOnIce < s.snowOnIce);
  const pool = run(4*24, 14, {}, warm);
  assert.ok(pool.lakeIce > 0 && pool.lakeIce < 1);
  const open = run(4*24, 14, {}, pool);
  assert.equal(open.lakeIce, 0);
  assert.equal(open.snowOnIce, 0);
  assert.equal(open.snowCm, 0);
});

test('Senas pakrantės sniegas nepersikelia ant naujo ledo, nulinis gylis turi pirmenybę', () => {
  const s = run(10*24, -10, {snowDepthCm: 15});
  assert.equal(s.lakeIce, 1);
  assert.equal(s.snowOnIce, 0);
  assert.equal(run(1, -4, {snowDepthCm: 0}, s).snowCm, 0);
  assert.deepEqual(run(1, null, {}, s), s);
});

test('Po mėnesio sausros lietus greitai sudrėkina dirvą, žaluma grįžta lėčiau', () => {
  const dry = run(30*24, 32, {humidity: 32});
  const wet = run(2, 19, {rain: 13}, dry);
  const green = run(15*24, 18, {rain: .21}, wet);
  assert.ok(dry.dryness > .85 && wet.dryness > .85 && wet.moisture > .5);
  assert.ok(green.dryness < .2 && green.growth > .65);
  assert.ok(run(30*24, 32, {rain: .35}).dryness < .1);
  assert.ok(run(30*24, 29, {soilMoisture: .38}).dryness < .1);
});

test('Du 30 dienų pavyzdžiai, atskiri rankiniai nustatymai', () => {
  const summer = buildDemo('summer'), winter = buildDemo('winter');
  assert.equal(summer.length, 30);
  assert.equal(winter.length, 30);
  assert.ok(summer[15].landscape.dryness > .85 && summer[29].landscape.growth > .4);
  assert.ok(winter[9].landscape.lakeIce > .5 && winter[20].landscape.lakeIce === 1);
  assert.equal(winter[29].landscape.lakeIce, 0);
  assert.equal(simulateLandscape(winter[13], 0).lakeIce, 0);
  assert.equal(simulateLandscape(winter[13], 10).lakeIce, 1);
});

function bundle(utc, tz = 'Europe/Vilnius', hours = 720) {
  const now = Date.parse(utc) / 1000;
  const time = Array.from({length: hours+24}, (_, i) => now + (i-hours)*3600);
  return {timezone: tz, current: {time: now}, hourly: {time,
    temperature_2m: time.map(t => t <= now ? -3 : 17), snow_depth: time.map(() => .04)}};
}

test('Istorija baigiasi iki dabar, prognozė ledą tirpdo tik ateityje', () => {
  const data = bundle('2026-12-15T09:00Z');
  const a = weatherHistory(data);
  assert.equal(a.history.length, 30);
  assert.equal(a.pastHours, 720);
  assert.equal(a.past.time.at(-1), data.current.time);
  assert.equal(a.clocks[a.history.at(-1)].timestamp, '2026-12-14T12:00');
  assert.ok(a.states.at(-1).cold < a.states[a.start].cold);
  data.hourly.temperature_2m.fill(-40, a.start+1);
  assert.deepEqual(weatherHistory(data).states[a.start], a.states[a.start]);
  assert.equal(a.states[a.start].snowCm, 4);
  assert.equal(a.states.length - a.start, 24);
});

test('Perskaičiavimas iš trumpesnės užklausos atitinka 720 valandų eigą', () => {
  const a = weatherHistory(bundle('2026-12-15T09:00Z'));
  for (const hour of ['09', '10', '12']) {
    const utc = '2026-12-15T'+hour+':00Z';
    const b = weatherHistory(bundle(utc, 'Europe/Vilnius', 5), a.past);
    const full = weatherHistory(bundle(utc));
    assert.equal(b.pastHours, 720);
    assert.deepEqual(b.past, full.past);
    assert.deepEqual(b.states[b.start], full.states[full.start]);
  }
});

test('Vasaros laiko riba, kita laiko juosta ir ankstesnės datos saulė', () => {
  const s = weatherHistory(bundle('2026-11-12T12:00Z'));
  assert.equal(s.clocks[s.history[0]].utcOffsetSeconds, 10800);
  assert.equal(s.clocks[s.history.at(-1)].utcOffsetSeconds, 7200);
  for (const i of s.history) {
    const w = {source: 'history', ...s.clocks[i], lat: 55.93, lon: 23.31};
    assert.equal(observationTime(w, 0), s.h.time[i] * 1000);
    assert.ok(lighting(w, 0).dayFactor > .99);
  }
  const tokyo = weatherHistory(bundle('2026-12-15T20:00Z','Asia/Tokyo'));
  assert.equal(tokyo.currentTime.timestamp, '2026-12-16T05:00');
  assert.equal(tokyo.clocks[tokyo.history.at(-1)].timestamp, '2026-12-15T12:00');
});

test('Kai duomenų trūksta, neimituojamas tikras mėnuo', () => {
  const short = weatherHistory(bundle('2026-12-15T09:00Z', 'UTC', 5));
  assert.equal(short.history.length, 0);
  assert.equal(short.past, null);
  const data = bundle('2026-12-15T09:00Z');
  data.hourly.temperature_2m[150] = null;
  assert.equal(weatherHistory(data).history.length, 0);
});

test('Garsui perduodama ta pati ledo ir sausros būsena, perjungus režimą ji išvaloma', () => {
  const icy = buildDemo('winter')[19], arid = buildDemo('summer')[15];
  assert.equal(mapWeatherToMusic(icy).lakeIce, 1);
  assert.equal(mapWeatherToMusic(icy).lakeThaw, icy.landscape.thaw);
  assert.equal(mapWeatherToMusic(arid).leafDryness, arid.landscape.dryness);
  assert.equal(mapWeatherToMusic(arid).lakeIce, 0);
  assert.equal(mapWeatherToMusic({}).lakeIce, 0);
});

test('Po rudens laiko keitimo visos trys valandos išsaugo 30 vidurdienių', () => {
  let cache;
  for (const hour of ['08','09','10']) {
    const utc = '2026-11-12T'+hour+':00Z';
    const full = weatherHistory(bundle(utc));
    const fast = weatherHistory(bundle(utc,'Europe/Vilnius',cache ? 5 : 720), cache);
    assert.equal(full.history.length, 30);
    assert.equal(fast.history.length, 30);
    assert.equal(fast.pastHours, 720);
    assert.equal(new Set(fast.history.map(i=>fast.clocks[i].timestamp)).size, 30);
    assert.deepEqual(fast.history.map(i=>fast.clocks[i]), full.history.map(i=>full.clocks[i]));
    cache = fast.past;
  }
});

test('Trūkstami WMO ir slėgio duomenys nesukuria giedros ar slėgio šuolio', async t => {
  const { fetchWeatherForLocation } = await import('../src/services/weatherApi.js');
  const data = bundle('2026-12-15T09:00Z');
  const h = data.hourly;
  data.current.temperature_2m = 6;
  data.current.weather_code = 3;
  h.temperature_2m.fill(6);
  h.rain = h.time.map(() => 3);
  h.weather_code = h.time.map(() => null);
  h.cloud_cover = h.time.map(() => 95);
  h.surface_pressure = h.time.map(() => 1013);
  h.surface_pressure[698] = null;
  t.mock.method(globalThis, 'fetch', async url =>
    new Response(JSON.stringify(url.includes('open-meteo') ? data : [{Kp: 1}]))
  );
  const r = await fetchWeatherForLocation({lat:55.92,lon:23.31});
  const last = r.history.at(-1);
  assert.equal(last.timestamp, '2026-12-14T12:00');
  assert.equal(last.pressureDelta3h, 0);
  assert.match(last.conditionLabel, /lietus/);
  assert.equal(last.rain, 3);
});
