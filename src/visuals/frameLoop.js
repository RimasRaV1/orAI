// Use the display clock but keep a fixed drawing cadence. Advancing a
// deadline avoids losing frames to 59.94 Hz, 75 Hz and variable refresh.
export function createFrameLoop(draw, display = window) {
  let request = null;
  let interval;
  let next;
  let previous;

  function tick(now) {
    request = display.requestAnimationFrame(tick);
    if (now + 1 < next) return;
    const dt = previous == null ? 0 : Math.min((now - previous) / 1000, 0.06);
    previous = now;
    // Do not catch up missed frames after a long stall.
    next = (now - next >= interval ? now : next) + interval;
    draw(now, dt);
  }

  return {
    start(fps) {
      interval = 1000 / fps;
      if (request !== null) return;
      previous = null;
      next = -Infinity;
      request = display.requestAnimationFrame(tick);
    },
    stop() {
      if (request !== null) display.cancelAnimationFrame(request);
      request = null;
    },
  };
}
