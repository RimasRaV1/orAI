import { CHANNELS } from './soundscape.js';
import { Recordings } from './recordings.js';
import { Piano } from './Piano.js';

export class NatureFoley {
  constructor(ctx, outputs, onLightning) {
    this.ctx = ctx;
    this.outputs = outputs;
    this.onLightning = onLightning;
    this.bank = new Recordings(ctx);
    this.piano = new Piano(ctx, outputs.music, this.bank);
    this.layers = new Map();
    this.thunder = new Set();
    this.storm = 0;
    this.active = false;
  }

  async introduce(id, level) {
    const layer = { level };
    this.layers.set(id, layer);
    const sample = await this.bank.get(id);
    // Kol dekoduojama, galima spėti pakeisti orus arba sustabdyti garsą.
    if (this.layers.get(id) !== layer) return;
    if (!sample) { this.layers.delete(id); return; }
    const source = layer.source = this.ctx.createBufferSource();
    const volume = layer.volume = this.ctx.createGain();
    source.buffer = sample.buffer;
    source.loopStart = sample.loopStart;
    source.loopEnd = sample.loopEnd;
    source.loop = true;
    volume.gain.value = 0;
    volume.gain.setTargetAtTime(layer.level, this.ctx.currentTime, .44);
    source.connect(volume).connect(this.outputs[CHANNELS[id]]);
    source.onended = () => { source.disconnect(); volume.disconnect(); };
    const offset = sample.loopStart + Math.random() * (sample.loopEnd - sample.loopStart);
    source.start(0, offset);
  }

  update(profile, mixer) {
    this.active = true;
    const levels = profile.levels;
    const now = this.ctx.currentTime;
    for (const [id, layer] of this.layers) {
      const target = levels[id] || 0;
      if (target === layer.level) continue;
      layer.level = target;
      layer.volume?.gain.setTargetAtTime(target, now, target ? .36 : .26);
      if (!target) {
        this.layers.delete(id);
        layer.source?.stop(now + 1.88);
      }
    }
    for (const [id, level] of Object.entries(levels)) {
      if (!this.layers.has(id)) this.introduce(id, level);
    }
    const pianoOn = mixer.music > 0 && profile.piano?.gain > 0;
    this.piano.update(profile.piano, pianoOn);
    this.bank.retain(levels, pianoOn);
    const previousStorm = this.storm;
    this.storm = profile.thunderIntensity;
    if (this.storm && !previousStorm) this.scheduleStorm(true);
    else if (this.storm && previousStorm !== this.storm) {
      // Išlaikome likusią intervalo dalį, bet pritaikome naują dažnį.
      const remaining = Math.max(.25, this.due - now);
      this.scheduleStorm(false, remaining * Math.max(.18, previousStorm));
    }
    if (!this.storm && previousStorm) {
      clearTimeout(this.timer);
      this.quietThunder();
    }
  }

  scheduleStorm(first, timeLeft) {
    clearTimeout(this.timer);
    const seconds = timeLeft ?? (first ? 2.5 + Math.random() * 2.5 : 10 + Math.random() * 18);
    const delay = seconds / Math.max(.18, this.storm);
    this.due = this.ctx.currentTime + delay;
    this.timer = setTimeout(() => {
      if (!this.storm || !this.active) return;
      this.triggerThunder(this.storm * (.72 + Math.random() * .28));
      this.scheduleStorm(false);
    }, 1000 * delay);
  }

  triggerThunder(intensity) {
    const xNorm = .14 + Math.random() * .72;
    const flash = { intensity, xNorm };
    this.onLightning?.(flash);
    if (this.active && this.ctx.state === 'running' && this.thunder.size < 2) {
      this.playThunder(intensity, xNorm);
    }
    return flash;
  }

  async playThunder(strength, x) {
    // Tolimesnis, silpnesnis griaustinis atkeliauja vėliau.
    const when = this.ctx.currentTime + .48 + (1 - strength) * 3.1 + Math.random() * .46;
    const event = {};
    this.thunder.add(event);
    const id = strength < .52 ? 'roll' : this.previousStrike === 'strike' ? 'rumble' : 'strike';
    this.previousStrike = id;
    const sample = await this.bank.get(id);
    if (!this.thunder.has(event)) return;
    if (!sample) { this.thunder.delete(event); return; }
    const source = event.source = this.ctx.createBufferSource();
    const volume = event.volume = this.ctx.createGain();
    const pan = this.ctx.createStereoPanner();
    source.buffer = sample.buffer;
    volume.gain.value = .29 + strength * .76;
    pan.pan.value = (x - .5) * .85;
    source.connect(volume).connect(pan).connect(this.outputs.thunder);
    source.onended = () => {
      this.thunder.delete(event);
      source.disconnect(); volume.disconnect(); pan.disconnect();
    };
    source.start(Math.max(when, this.ctx.currentTime));
  }

  quietThunder(immediate = false) {
    const now = this.ctx.currentTime;
    for (const { source, volume } of this.thunder) {
      if (immediate) { source?.stop(); continue; }
      volume?.gain.setTargetAtTime(0, now, .11);
      source?.stop(now + .85);
    }
    for (const event of this.thunder) {
      if (!event.source || immediate) this.thunder.delete(event);
    }
  }

  stop() {
    this.active = false;
    this.storm = 0;
    clearTimeout(this.timer);
    this.quietThunder(true);
    this.piano.stop(true);
    for (const { source } of this.layers.values()) source?.stop();
    this.layers.clear();
    this.bank.retain({}, false);
  }

  dispose() {
    this.stop();
    this.bank.dispose();
  }
}
