// Relative luminance in linear sRGB, evaluated on the rendered sky.
const linear = Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
});

export function luminance(r, g, b) {
  return .2126 * linear[r] + .7152 * linear[g] + .0722 * linear[b];
}

export function readoutInk(samples, previous) {
  const sorted = [...samples].sort((a, b) => a - b);
  // Compare contrast near the extremes, ignoring isolated rays or flakes.
  const lo = sorted[Math.floor(sorted.length * .15)];
  const hi = sorted[Math.floor(sorted.length * .85)];
  // A bright aurora across dark sky needs a fine edge on the glyphs.
  const outlined = previous === 'outlined';
  if (lo < (outlined ? .16 : .13) && hi > (outlined ? .21 : .24)) return 'outlined';
  const white = 1.05 / (hi + .05);
  const black = (lo + .05) / .05;
  // Keep the current polarity across small changes in cloud cover.
  const wasDark = previous === 'black' || previous === 'navy';
  if (previous === 'light' && white >= 4.5 && white >= .88 * black) return 'light';
  if (white >= black && !(wasDark && black >= 4.5 && black >= .88 * white)) return 'light';
  // Deep blue on bright skies, pure black near the contrast crossover.
  const navy = (lo + .05) / (luminance(12, 31, 47) + .05);
  return navy >= (previous === 'navy' ? 4.5 : 5) ? 'navy' : 'black';
}

// Sample the scene before WebGL discards its drawing buffer. No additional
// animation loop, full-screen pixel copy or React state updates.
export function createReadoutSampler() {
  const cols = 23, rows = 5;
  let context, lastOverlay, lastTime = -Infinity;
  return (now, overlay, scene, effects) => {
    if (!overlay || (overlay === lastOverlay && now - lastTime < 1000)) return;
    lastTime = now;
    lastOverlay = overlay;
    const elements = Array.from(overlay.children);
    const rects = elements.map(el => el.getBoundingClientRect());
    if (!context) {
      const canvas = document.createElement('canvas');
      canvas.width = cols;
      canvas.height = rows * elements.length;
      context = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!context) return;
    if (context.canvas.height !== rows * elements.length) context.canvas.height = rows * elements.length;
    const draw = (source, rect, index) => {
      const x = source.width / window.innerWidth;
      const y = source.height / window.innerHeight;
      context.drawImage(source, rect.left * x, rect.top * y, rect.width * x, rect.height * y,
        0, index * rows, cols, rows);
    };
    context.clearRect(0, 0, cols, context.canvas.height);
    rects.forEach((rect, i) => {
      if (scene) draw(scene, rect, i);
      draw(effects, rect, i);
    });
    let pixels;
    try {
      pixels = context.getImageData(0, 0, cols, context.canvas.height).data;
    } catch {
      // A restricted canvas must never interrupt animation.
      context = null;
      elements.forEach(el => delete el.dataset.ink);
      return;
    }
    elements.forEach((el, i) => {
      const values = [];
      const stride = cols * rows * 4;
      for (let p = i * stride; p < (i + 1) * stride; p += 4) {
        if (pixels[p + 3] > 240) values.push(luminance(pixels[p], pixels[p+1], pixels[p+2]));
      }
      if (!values.length) return;
      const ink = readoutInk(values, el.dataset.ink);
      if (ink !== el.dataset.ink) el.dataset.ink = ink;
    });
  };
}
