import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { initialLanguage, translate } from '../src/lang/translate.js';
import { SIMULATION_PRESETS, getWmoLabelLt, searchLocations } from '../src/services/weatherApi.js';
import { mapWeatherToMusic } from '../src/audio/weatherToMusic.js';

test('English by default, with native preference before browser storage', () => {
  assert.equal(initialLanguage(), 'en');
  assert.equal(initialLanguage(null, 'lt'), 'lt');
  assert.equal(initialLanguage('lt', 'en'), 'lt');
  assert.equal(initialLanguage('en', 'lt'), 'en');
  assert.equal(initialLanguage('invalid', 'invalid'), 'en');
});

test('All preset titles, descriptions, sound labels and WMO weather labels have translations', () => {
  for (const { label, description, weather } of SIMULATION_PRESETS) {
    const profile = mapWeatherToMusic(weather);
    for (const text of [label, description, weather.conditionLabel, profile.soundLabelLt,
      profile.periodLabelLt, profile.surfaceCoverLabelLt, profile.seasonLabelLt]) {
      assert.ok(text);
      assert.notEqual(translate(text, 'en'), text, text);
      assert.equal(translate(text, 'lt'), text);
    }
  }
  for (let code = 0; code <= 99; code++) {
    const text = getWmoLabelLt(code);
    assert.notEqual(translate(text, 'en'), text, text);
  }
  assert.equal(translate('Sniegas 14 cm', 'en'), 'Snow 14 cm');
  assert.equal(translate('Plonas sniegas 0,7 cm', 'en'), 'Light snow cover 0.7 cm');
  assert.equal(translate('Vietovių paieška nepavyko (HTTP 502)', 'en'), 'Location search failed (HTTP 502)');
  assert.equal(translate('Šiauliai', 'en'), 'Šiauliai');
});

test('Native menu labels use the shared English catalog', () => {
  const tauriState = readFileSync(new URL('../src-tauri/src/state.rs', import.meta.url), 'utf8');
  const presetMatches = [...tauriState.matchAll(/\("[a-z-]+",\s*"([^"]+)"\)/g)];
  assert.ok(presetMatches.length >= 10, 'Expected Tauri preset labels');
  for (const [, label] of presetMatches) {
    assert.notEqual(translate(label, 'en'), label, label);
  }

  for (const file of ['macos/Sources/Updates.swift', 'macos/Sources/MenuBarController.swift', 'macos/Sources/AppDelegate.swift']) {
    const url = new URL('../' + file, import.meta.url);
    if (!existsSync(url)) continue;
    const code = readFileSync(url, 'utf8');
    const labels = [...code.matchAll(/\btr\("([^"]+)"\)/gi)];
    for (const [, label] of labels) assert.notEqual(translate(label, 'en'), label, label);
  }
});

test('Geocoding uses the current language and keeps the query intact', async t => {
  const languages = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const params = new URL(url).searchParams;
    assert.equal(params.get('name'), 'Köln');
    languages.push(params.get('language'));
    return Response.json({});
  });
  await searchLocations('Köln');
  await searchLocations('Köln', 'lt');
  assert.deepEqual(languages, ['en', 'lt']);
});
