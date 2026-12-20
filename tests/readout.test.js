import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { luminance, readoutInk } from '../src/visuals/readoutContrast.js';

test('bright fog, night and mixed skies use the local background', () => {
  const fog = luminance(184,198,207), night = luminance(20,32,55);
  assert.equal(readoutInk([fog]), 'navy');
  assert.equal(readoutInk([night]), 'light');
  assert.equal(readoutInk([.192]), 'black');
  assert.equal(readoutInk([.03, .12, .46, .5]), 'outlined');
  assert.equal(readoutInk([.14, .22, .42], 'outlined'), 'outlined');
  assert.equal(readoutInk([fog], 'outlined'), 'navy');
  assert.equal(readoutInk([...Array(30).fill(night), 1]), 'light');
  assert.equal(readoutInk([...Array(30).fill(fog), 0]), 'navy');
});

test('each uniform background maintains at least 4.5:1 across the full luminance range', () => {
  const ink = { black: 0, navy: luminance(12,31,47), light: 1 };
  for (const previous of [undefined, ...Object.keys(ink)]) {
    for(let i=0;i<=1000;i++) {
      const bg = i / 1000;
      const fg = ink[readoutInk([bg], previous)];
      const ratio = (Math.max(fg,bg)+.05) / (Math.min(fg,bg)+.05);
      assert.ok(ratio >= 4.5, 'Contrast ' + ratio + ' on ' + bg);
    }
  }
});

test('the weather readout does not darken the landscape', () => {
  const css = readFileSync(new URL('../src/styles/app.css', import.meta.url),'utf8');
  assert.doesNotMatch(css, /\.desktop-center-overlay::(before|after)/);
  assert.doesNotMatch(css, /\.desktop-center-overlay\s*\{[^}]*background/);
});
