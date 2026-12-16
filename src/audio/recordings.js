import { CHANNELS } from './soundscape.js';

// Pabaigą suliejame su pradžia jau iškodavę MP3, todėl į ciklą
// nepatenka skirtingų grotuvų paliekami tylūs kadrai.
export function joinLoop(buffer) {
  const sr = buffer.sampleRate;
  const trim = Math.round(.14 * sr);
  const end = buffer.length - trim;
  const fade = Math.min(Math.round(2.8 * sr), Math.floor((end - trim) / 6));
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  for (let i = 0; i < fade; i++) {
    const phase = i / fade * Math.PI / 2;
    const a = Math.cos(phase), b = Math.sin(phase);
    const k = end - fade + i;
    left[k] = a * left[k] + b * left[trim + i];
    if (right) right[k] = a * right[k] + b * right[trim + i];
  }
  return { buffer, loopStart: (trim + fade) / sr, loopEnd: end / sr };
}

export class Recordings {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
    this.expiry = new Map();
    this.abort = new AbortController();
  }

  async load(id) {
    const url = new URL(`./recordings/${id}.mp3`, import.meta.url);
    const response = await fetch(url, { signal: this.abort.signal });
    if (!response.ok) throw new Error(`Nepavyko įkelti įrašo ${id} (${response.status})`);
    const data = await response.arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(data);
    return Object.hasOwn(CHANNELS, id) ? joinLoop(buffer) : { buffer };
  }

  get(id) {
    this.keep(id);
    if (!this.cache.has(id)) {
      const result = this.load(id).catch(error => {
        this.cache.delete(id);
        if (!this.abort.signal.aborted) console.warn('orAI', error);
        return null;
      });
      this.cache.set(id, result);
    }
    return this.cache.get(id);
  }

  keep(id) {
    clearTimeout(this.expiry.get(id));
    this.expiry.delete(id);
  }

  // Įrašus atleidžiame tik po perėjimo ir dekodavimo. Greitai judinant
  // slankiklį tą pačią užklausą gali pakartotinai panaudoti naujas sluoksnis.
  retain(levels, piano) {
    for (const [id, pending] of this.cache) {
      if (id === 'piano' ? piano : levels[id]) {
        this.keep(id);
      } else if (!this.expiry.has(id)) {
        const timer = setTimeout(async () => {
          await pending;
          if (this.expiry.get(id) !== timer) return;
          this.expiry.delete(id);
          this.cache.delete(id);
        }, 2600);
        this.expiry.set(id, timer);
      }
    }
  }

  dispose() {
    this.abort.abort();
    for (const timer of this.expiry.values()) clearTimeout(timer);
    this.expiry.clear();
    this.cache.clear();
  }
}
