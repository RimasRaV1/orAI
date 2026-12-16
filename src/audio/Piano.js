// Viename įraše septynios tyliai užgautos VSCO pianino natos kas 6 s.
// Kiekvieną frazę sudaro atskiri natūraliai užgęstantys garsai ir pauzės.
const major = [[41, 48, 57, 60], [48, 55, 64], [43, 50, 57, 59], [45, 52, 60], [41, 53, 57], [48, 55, 62, 64]];
const minor = [[45, 52, 60], [41, 48, 55, 57], [43, 50, 59], [40, 52, 55, 62], [41, 48, 57], [45, 52, 59, 60]];

export class Piano {
  constructor(ctx, output, recordings) {
    this.ctx = ctx;
    this.output = output;
    this.recordings = recordings;
    this.index = 0;
    this.voices = new Set();
  }

  async update(settings, enabled) {
    this.settings = settings;
    if (!enabled || !settings?.gain) {
      if (this.active) this.stop();
      return;
    }
    if (this.active) return;
    const ticket = this.active = {};
    const sample = await this.recordings.get('piano');
    if (this.active !== ticket) return;
    if (!sample) { this.active = null; return; }
    this.play(sample.buffer);
  }

  play(buffer) {
    const { space, gain, minor: dark } = this.settings;
    const notes = (dark ? minor : major)[this.index++ % major.length];
    const start = this.ctx.currentTime + .09;
    const times = [0, .48, 1.91, 3.13];
    for (const [i, note] of notes.entries()) {
      const sample = Math.max(0, Math.min(6, Math.round((note - 41) / 4)));
      const source = this.ctx.createBufferSource();
      const level = this.ctx.createGain();
      level.gain.value = 0;
      source.buffer = buffer;
      source.playbackRate.value = 2 ** ((note - (41 + 4 * sample)) / 12);
      const t = start + space * (times[i] + Math.random() * .09);
      const end = t + 5.90 / source.playbackRate.value;
      level.gain.setValueAtTime(gain * [.73, .47, .61, .39][i] * (.89 + .11 * Math.random()), t);
      level.gain.setTargetAtTime(0, end - 1.24, .17);
      source.connect(level).connect(this.output);
      const voice = { source, level };
      this.voices.add(voice);
      source.onended = () => {
        this.voices.delete(voice);
        source.disconnect();
        level.disconnect();
      };
      source.start(t, 6 * sample, 5.95);
    }
    this.timer = setTimeout(() => this.play(buffer), (7200 + Math.random() * 3400) * space);
  }

  stop(immediate = false) {
    this.active = null;
    clearTimeout(this.timer);
    const now = this.ctx.currentTime;
    for (const { source, level } of this.voices) {
      if (immediate) { source.stop(); continue; }
      level.gain.cancelScheduledValues(now);
      level.gain.setTargetAtTime(0, now, .04);
      source.stop(now + .26);
    }
  }
}
