import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { approximateLocation, searchLocations, fetchWeatherForLocation } from '../src/services/weatherApi.js';

test('GPS duomenys suapvalinami įrenginyje, netapatinami su paskyra', () => {
  const place = approximateLocation(51.507351, -0.127758);
  assert.deepEqual(place, { id: 'gps', name: 'Mano vieta', country: '', region: '', lat: 51.51, lon: -0.13 });
  for (const pair of [[-93, 10], [50, 180.1], [undefined, 0], [1, NaN]]) {
    assert.throws(() => approximateLocation(...pair), RangeError);
  }
});

test('Paieška ir orai nenaudoja prisijungimo duomenų. NOAA negauna vietos', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (raw, options) => {
    calls.push({url: new URL(raw), options});
    return new Response('{}', {status: 403});
  });
  assert.deepEqual(await searchLocations('a'), []);
  assert.equal(calls.length, 0);
  await assert.rejects(searchLocations('Zürich'), /403/);
  await assert.rejects(fetchWeatherForLocation(approximateLocation(51.507351, -0.127758)), /403/);
  assert.deepEqual(calls.map(c => c.url.origin).sort(), [
    'https://api.open-meteo.com', 'https://geocoding-api.open-meteo.com', 'https://services.swpc.noaa.gov',
  ]);
  for (const {url, options} of calls) {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.doesNotMatch(url.href, /apikey|token|51\.507351|0\.127758|password/i);
    assert.deepEqual(Object.keys(options.headers || {}).filter(k => k !== 'Accept'), []);
    if (url.hostname === 'services.swpc.noaa.gov') assert.equal(url.search, '');
    if (url.hostname === 'api.open-meteo.com') {
      assert.equal(url.searchParams.get('latitude'), '51.51');
      assert.equal(url.searchParams.get('longitude'), '-0.13');
    }
    if (url.hostname.startsWith('geocoding-')) assert.equal(url.searchParams.get('name'), 'Zürich');
  }
});

test('Programos langas leidžia duomenis gauti tik iš vietinio serverio ir trijų viešų adresų', () => {
  const expectedConnectSrc = "'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com https://services.swpc.noaa.gov";
  const swift = readFileSync(new URL('../macos/Sources/LocalWebServer.swift', import.meta.url), 'utf8');
  assert.match(swift,/host: \.ipv4\(\.loopback\)/);
  assert.equal(swift.match(/connect-src ([^;]+)/)[1], expectedConnectSrc);
  const tauriConf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  assert.equal(tauriConf.app.security.csp.match(/connect-src ([^;]+)/)[1], expectedConnectSrc);
  assert.doesNotMatch(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /(?:src|href)="https?:/);
});
