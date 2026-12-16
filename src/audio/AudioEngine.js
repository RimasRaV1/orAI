import { NatureFoley } from './natureFoley.js';
import { DEFAULT_MIXER } from './soundscape.js';

const layers = Object.keys(DEFAULT_MIXER).filter(id => id !== 'master');
const clamp = x => Math.max(0, Math.min(1, x));

function rms(analyser, samples) {
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

export class AudioEngine {
  constructor({ onLightning } = {}) {
    this._onLightning = onLightning;
    this._mixer = { ...DEFAULT_MIXER };
    this._playing = false;
    this._stateToken = 0;
    this._frequencyData = new Uint8Array(256);
    this._waveformData = new Uint8Array(256).fill(128);
    this._samples = new Float32Array(512);
    this._buses = {};
    this._layerAnalysers = {};
    this._levels = Object.fromEntries(layers.map(key => [key, 0]));
  }

  _initGraph() {
    if (this._ctx) return;
    const ctx = this._ctx = new (window.AudioContext || window.webkitAudioContext)();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 39;
    hp.Q.value = -.6;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -13;
    compressor.knee.value = 10;
    compressor.ratio.value = 5;
    compressor.attack.value = .004;
    compressor.release.value = .28;
    this._masterGain = ctx.createGain();
    this._masterGain.gain.value = 0;
    this._masterAnalyser = ctx.createAnalyser();
    this._masterAnalyser.fftSize = 512;
    hp.connect(compressor).connect(this._masterGain).connect(this._masterAnalyser).connect(ctx.destination);
    for (const key of layers) {
      const bus = this._buses[key] = ctx.createGain();
      bus.gain.value = this._mixer[key];
      const analyser = this._layerAnalysers[key] = ctx.createAnalyser();
      analyser.fftSize = 512;
      bus.connect(analyser).connect(hp);
    }
    this._natureFoley = new NatureFoley(ctx, this._buses, this._onLightning);
  }

  async start(profile) {
    if (this._disposed) return;
    const token = ++this._stateToken;
    clearTimeout(this._stopTimer);
    if (profile) this._profile = profile;
    this._initGraph();
    if (this._ctx.state !== 'running') await this._ctx.resume();
    if (token !== this._stateToken) return;
    this._playing = true;
    this._natureFoley.update(this._profile, this._mixer);
    this._masterGain.gain.setTargetAtTime(this._mixer.master, this._ctx.currentTime, .24);
  }

  stop() {
    const token = ++this._stateToken;
    this._playing = false;
    if (!this._ctx || this._disposed) return;
    clearTimeout(this._stopTimer);
    this._masterGain.gain.setTargetAtTime(0, this._ctx.currentTime, .058);
    this._stopTimer = setTimeout(() => {
      if (this._stateToken !== token) return;
      this._natureFoley.stop();
      this._ctx.suspend().catch(() => {});
    }, 490);
  }

  isPlaying() { return this._playing; }

  updateProfile(profile) {
    this._profile = profile;
    if (this._playing) this._natureFoley.update(profile, this._mixer);
  }

  setMixer(mixer) {
    const musicOn = this._mixer.music > 0;
    for (const id of Object.keys(DEFAULT_MIXER)) {
      if (!Number.isFinite(mixer[id])) continue;
      const gain = clamp(mixer[id]);
      if (this._mixer[id] === gain) continue;
      this._mixer[id] = gain;
      if (!this._ctx || (id === 'master' && !this._playing)) continue;
      const bus = id === 'master' ? this._masterGain : this._buses[id];
      bus.gain.setTargetAtTime(gain, this._ctx.currentTime, .034);
    }
    if (this._playing && musicOn !== (this._mixer.music > 0)) {
      this._natureFoley.update(this._profile, this._mixer);
    }
  }

  triggerThunder(strength = .85) {
    const intensity = clamp(strength);
    if (this._playing) return this._natureFoley.triggerThunder(intensity);
    const flash = { intensity, xNorm: .14 + Math.random() * .72 };
    this._onLightning?.(flash);
    return flash;
  }

  getAnalyserData(includeMeters = true) {
    const frequencyData = this._frequencyData;
    const waveformData = this._waveformData;
    const layerLevels = this._levels;
    if (!this._playing || this._ctx?.state !== 'running') {
      frequencyData.fill(0);
      waveformData.fill(128);
      for (const key of layers) layerLevels[key] = 0;
      return { frequencyData, waveformData, layerLevels, rms: 0, bass: 0, mid: 0, treble: 0 };
    }
    this._masterAnalyser.getByteFrequencyData(frequencyData);
    if (includeMeters) this._masterAnalyser.getByteTimeDomainData(waveformData);
    const binHz = this._ctx.sampleRate / 512;
    const band = (lo, hi) => {
      const first = Math.floor(lo / binHz);
      const end = Math.min(frequencyData.length, Math.ceil(hi / binHz));
      let sum = 0;
      for (let i = first; i < end; i++) sum += frequencyData[i];
      return sum / (255 * (end - first));
    };
    if (includeMeters) {
      for (const key of layers) {
        const value = rms(this._layerAnalysers[key], this._samples) * this._mixer.master;
        const target = clamp(Math.sqrt(value * 9));
        layerLevels[key] = target < .002 ? 0 : .73 * layerLevels[key] + .27 * target;
      }
    }
    return {
      frequencyData, waveformData, layerLevels,
      rms: clamp(rms(this._masterAnalyser, this._samples) * 3.1),
      bass: band(40, 250), mid: band(250, 2000), treble: band(2000, 12000),
    };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._playing = false;
    this._stateToken++;
    clearTimeout(this._stopTimer);
    this._natureFoley?.dispose();
    this._ctx?.close().catch(() => {});
    this._ctx = null;
  }
}

export default AudioEngine;
