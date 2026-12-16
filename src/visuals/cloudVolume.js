// Periodic density and erosion fields. Store the octaves in one texture,
// leaving the GPU to do hardware trilinear filtering along each view ray.
export const size = 96;
let data;
export function cloudVolume() {
  if (data) return data;
  let seed = 77431;
  const field = new Float32Array(size ** 3);
  const erosion = new Float32Array(field.length);
  for (let n = 6; n <= 48; n *= 2) {
    const cells = Float32Array.from({ length: n ** 3 }, () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296 - 0.5;
    });
    const lo = [], hi = [], f = [];
    for (let i = 0; i < size; i++) {
      const p = i * n / size;
      lo[i] = Math.floor(p);
      hi[i] = (lo[i] + 1) % n;
      const t = p - lo[i];
      f[i] = t * t * (3 - 2 * t);
    }
    for (let z = 0, k = 0; z < size; z++) {
      for (let y = 0; y < size; y++) {
        const a = (lo[z] * n + lo[y]) * n, b = (lo[z] * n + hi[y]) * n;
        const c = (hi[z] * n + lo[y]) * n, d = (hi[z] * n + hi[y]) * n;
        const w = f[y], v = f[z];
        const row = (x) => (cells[a+x]*(1-w)+cells[b+x]*w)*(1-v) +
          (cells[c+x]*(1-w)+cells[d+x]*w)*v;
        for (let x = 0; x < size; x++, k++) {
          const r = row(lo[x]) * (1-f[x]) + row(hi[x]) * f[x];
          field[k] += r * (5 / n);
          if (n >= 24) erosion[k] += (0.235 - Math.abs(r)) * (40 / n);
        }
      }
    }
  }
  data = new Uint8Array(field.length * 2);
  const quantize = (v) => Math.max(0, Math.min(255, 128 + 255 * v));
  for (let i = 0; i < field.length; i++) {
    data[2*i] = quantize(field[i]);
    data[2*i+1] = quantize(erosion[i]);
  }
  return data;
}
