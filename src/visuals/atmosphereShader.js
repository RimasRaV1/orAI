import summerUrl from './terrain/alpine.png';
import winterUrl from './terrain/snowpack.png';
import depthUrl from './terrain/depth.png';
import coast from './coast.glsl?raw';
import optics from './optics.glsl?raw';
import { cloudVolume, size } from './cloudVolume';
import clouds from './clouds.glsl?raw';
import lake from './lake.glsl?raw';

const vertex = `#version 300 es
out vec2 vUv;
void main(){
  vUv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
  gl_Position=vec4(vUv*2.-1.,0.,1.);
}`;

const shared = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler3D uVolume;
uniform float uTime;
uniform float uWindScroll;
uniform float uCloud;
uniform float uRain;
uniform float uSnow;
uniform float uAspect;
uniform vec2 uSun;
`;

function program(gl, source) {
  const handle = gl.createProgram();
  try {
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, shared + source]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(handle, shader);
      gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(handle));
    const uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(handle, i).name.replace('[0]', '');
      uniforms[name] = gl.getUniformLocation(handle, name);
    }
    return { handle, uniforms };
  } catch (error) {
    gl.deleteProgram(handle);
    throw error;
  }
}

function loadMap(url) {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

// One light field above the water, sampled directly by the camera and by
// reflected rays. No second (differently lit) picture of the opposite bank.
const units = { uSummer: 1, uWinter: 2, uDepth: 3, uClouds: 4, uCoast: 5, uBolt: 6 };
export class AtmosphereRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.textures = [];
    this.targets = [];
    this.lastCloud = -1;
    this.available = {};
    try {
      this.clouds = program(gl, clouds);
      this.coast = program(gl, optics + coast);
      this.scene = program(gl, optics + lake);
      gl.activeTexture(gl.TEXTURE0);
      const noise = gl.createTexture();
      this.textures.push(noise);
      gl.bindTexture(gl.TEXTURE_3D, noise);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, size, size, size, 0, gl.RG, gl.UNSIGNED_BYTE, cloudVolume());
      for (const [name, slot] of Object.entries(units)) {
        for (const pass of [this.coast, this.scene]) {
          if (!pass.uniforms[name]) continue;
          gl.useProgram(pass.handle);
          gl.uniform1i(pass.uniforms[name], slot);
        }
        this.initTexture(slot);
      }
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      this.maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      for (const [name, url] of Object.entries({ uSummer: summerUrl, uWinter: winterUrl, uDepth: depthUrl })) {
        loadMap(url).then(image => {
          if (this.disposed || this.contextLost) return;
          let source = image;
          if (image.width > this.maxSize) {
            source = document.createElement('canvas');
            source.width = this.maxSize;
            source.height = Math.round(image.height * this.maxSize / image.width);
            source.getContext('2d').drawImage(image, 0, 0, source.width, source.height);
          }
          gl.activeTexture(gl.TEXTURE0 + units[name]);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          this.available[name] = true;
        }).catch(error => console.warn('Nepavyko įkelti reljefo', url, error));
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  initTexture(slot) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + slot);
    const texture = this.textures[slot] = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  target(slot, w, h) {
    const {gl} = this;
    const target = this.targets[slot] ??= gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.textures[slot], 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  releaseTargets() {
    if (this.disposed || this.contextLost || !this.cloudWidth) return;
    const { gl } = this;
    for (const slot of [units.uClouds, units.uCoast, units.uBolt]) {
      gl.deleteTexture(this.textures[slot]);
      this.initTexture(slot);
      if (this.targets[slot]) {
        gl.deleteFramebuffer(this.targets[slot]);
        this.targets[slot] = null;
      }
    }
    this.bolt = null;
    this.cloudWidth = 0;
  }

  resize(width, height, dpr) {
    const {gl, canvas} = this;
    const ratio = Math.min(dpr, this.maxSize / Math.max(width, height));
    const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
    if (canvas.width === w && canvas.height === h && this.cloudWidth) return;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    this.aspect = Math.min(2, w/h);
    this.cloudWidth = Math.min(1536, Math.ceil(w * .77));
    this.cloudHeight = Math.min(1024, Math.ceil(this.cloudWidth * .69 / this.aspect));
    this.coastHeight = Math.ceil(.70*h);
    this.target(units.uClouds, this.cloudWidth, this.cloudHeight);
    this.target(units.uCoast, w, this.coastHeight);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.lastCloud = -1;
  }

  use(pass, state) {
    const {gl, canvas} = this, { handle, uniforms: u } = pass;
    const p = state.params, audio = state.audio;
    gl.useProgram(handle);
    gl.uniform1f(u.uTime, state.time);
    gl.uniform1f(u.uWindScroll, state.windScroll);
    gl.uniform1f(u.uCloud, p.cloudFactor);
    gl.uniform1f(u.uRain, Math.max(state.combinedRain, p.drizzleIntensity * .4, p.hailIntensity * .7));
    gl.uniform1f(u.uSnow, p.snowFrostIntensity);
    gl.uniform1f(u.uAspect, this.aspect);
    gl.uniform2f(u.uSun, p.sunX, Math.min(.565, p.elevation * .0159));
    if (pass === this.clouds) return;
    gl.uniform2f(u.uResolution, canvas.width, canvas.height);
    gl.uniform1f(u.uFrame, this.coastHeight / canvas.height);
    gl.uniform1f(u.uWind, p.windIntensity);
    gl.uniform1f(u.uLight, p.dayFactor);
    gl.uniform1f(u.uKp, p.geomagneticIntensity * p.aurora);
    gl.uniform3f(u.uMoon, p.moonPhase, p.moonX, p.moonY);
    gl.uniform4f(u.uSeason, p.seasonWinter, p.seasonSpring, p.seasonSummer, p.seasonAutumn);
    gl.uniform4f(u.uWeather, p.fogIntensity, p.thunderIntensity, p.heatIntensity, p.snowCoverIntensity);
    gl.uniform4f(u.uSurface, p.groundWetness, p.iceGlazeIntensity, p.hailCoverIntensity, Math.max(p.hoarfrostIntensity, p.severeFreezeIntensity));
    gl.uniform4f(u.uLand, p.moisture, p.dryness, p.growth, p.rime);
    gl.uniform3f(u.uLake, p.lakeIce, p.thaw, p.lakeSnow);
    gl.uniform4f(u.uAudio, audio.bass, audio.mid, audio.treble, audio.playingMix);
    gl.uniform4f(u.uFlash, state.lightningFlash, state.lightningX, state.lightningWave, state.lightningIntensity);
    return u;
  }

  render(state) {
    if (this.disposed || this.contextLost) return;
    const {gl, canvas, available} = this;
    if (state.time - this.lastCloud >= .064) {
      this.lastCloud = state.time;
      this.use(this.clouds, state);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[units.uClouds]);
      gl.viewport(0, 0, this.cloudWidth, this.cloudHeight);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (available.uDepth && (available.uSummer || available.uWinter)) this.revealAt ??= state.time;
    const ready = this.revealAt == null ? 0 : Math.min(1, (state.time-this.revealAt)*2.6);
    const c = this.use(this.coast, state);
    gl.uniform3f(c.uReady, ready, available.uSummer ? 1 : 0, available.uWinter ? 1 : 0);
    if (state.bolt && state.bolt !== this.bolt) {
      this.bolt = state.bolt;
      gl.activeTexture(gl.TEXTURE0+units.uBolt);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, state.bolt);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[units.uCoast]);
    gl.viewport(0, 0, canvas.width, this.coastHeight);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0+units.uCoast);
    gl.generateMipmap(gl.TEXTURE_2D);
    const u = this.use(this.scene, state);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1fv(u.uSpectrum, state.spectrum32);
    gl.uniform4fv(u.uRipples, state.ripples48);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.contextLost) return;
    const {gl} = this;
    for (const texture of this.textures) gl.deleteTexture(texture);
    for (const target of this.targets) if (target) gl.deleteFramebuffer(target);
    for (const pass of [this.clouds, this.coast, this.scene]) if (pass) gl.deleteProgram(pass.handle);
  }
}
