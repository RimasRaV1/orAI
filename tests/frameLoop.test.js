import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameLoop } from '../src/visuals/frameLoop.js';

function setup() {
  let index = 0;
  const requests = new Map(), frames = [];
  const display = {
    requestAnimationFrame(fn) {
      requests.set(index, fn);
      return index++;
    },
    cancelAnimationFrame(id) { requests.delete(id); },
  };
  const loop = createFrameLoop((t, dt) => frames.push({ t, dt }), display);
  function tick(t) {
    const queue = [...requests.values()];
    requests.clear();
    for (const fn of queue) fn(t);
  }
  return { loop, tick, requests, frames };
}

test('Matomas fonas išlaiko 30 kadrų/s skirtingo dažnio ekranuose', () => {
  for (const hz of [30, 59.94, 60, 75, 90, 100, 120, 144, 165]) {
    const { loop, tick, frames } = setup();
    loop.start(30);
    for (let i = 0; i < 10 * hz; i++) tick(1000 * i / hz);
    assert.ok(Math.abs(frames.length - 300) <= 1, hz + ' Hz, ' + frames.length);
  }
});

test('Po pauzės lieka vienas ciklas, nematomas laikas praleidžiamas', () => {
  const { loop, tick, requests, frames } = setup();
  loop.start(30);
  loop.stop();
  assert.equal(requests.size, 0);
  loop.start(30);
  loop.start(30);
  tick(0);
  tick(33.3);
  assert.equal(frames.length, 2);
  assert.equal(requests.size, 1);
  loop.stop();
  loop.stop();
  assert.equal(requests.size, 0);
  tick(2000);
  assert.equal(frames.length, 2);
  loop.start(30);
  tick(90000);
  tick(90008);
  assert.deepEqual(frames[2], { t: 90000, dt: 0 });
  assert.equal(frames.length, 3);
  assert.equal(requests.size, 1);
});

test('Po strigties papildomi kadrai nepiešiami', () => {
  const { loop, tick, frames } = setup();
  loop.start(30);
  for (const t of [0, 500, 508, 516, 525, 533.3]) tick(t);
  assert.deepEqual(frames.map(f => f.t), [0, 500, 533.3]);
  assert.equal(frames[1].dt, 0.06);
});
