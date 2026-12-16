import assert from 'node:assert/strict';
import test from 'node:test';
import { lighting, observationTime } from '../src/visuals/lighting.js';
import { SIMULATION_PRESETS } from '../src/services/weatherApi.js';

const siauliai = { lat: 55.9349, lon: 23.3137, source: 'live' };

test('Gyvas dangus keičiasi net to paties orų atsakymo metu', () => {
  const noon = lighting(siauliai, Date.parse('2026-12-15T10:00Z'));
  const midnight = lighting(siauliai, Date.parse('2026-12-15T22:00Z'));
  assert.equal(noon.dayFactor, 1);
  assert.equal(midnight.dayFactor, 0);
  assert.ok(noon.elevation > 0 && noon.elevation < 15);
});

test('Vietos prognozės laikas nepriklauso nuo darbalaukio laiko juostos', () => {
  const forecast = { source: 'forecast', lat: 35.67, lon: 139.65, utcOffsetSeconds: 32400 };
  const noon = { ...forecast, timestamp: '2026-12-15T12:00' };
  const utc = { ...forecast, timestamp: '2026-12-15T03:00Z' };
  assert.equal(observationTime(noon), Date.parse(utc.timestamp));
  assert.deepEqual(lighting(noon), lighting(utc));
  assert.equal(lighting(noon, 0).dayFactor, 1);
});

test('Laboratorijos scenarijai išlaiko nustatytą dieną ir naktį', () => {
  for (const {weather} of SIMULATION_PRESETS) {
    const state = lighting(weather);
    assert.equal(state.dayFactor, Number(weather.isDay));
    assert.ok(Object.values(state).every(Number.isFinite));
  }
});

test('Mažas Kp indeksas Šiauliuose neįjungia pašvaistės', () => {
  assert.equal(lighting({...siauliai, kpIndex: 2.3}).aurora, 0);
  assert.ok(lighting({...siauliai, kpIndex: 8}).aurora > .9);
});
