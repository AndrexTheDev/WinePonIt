import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { DofPass } from './DofPass.js';
import { store } from '../state.js';

// Combined "film" pass: chromatic aberration, grain, vignette, scanline/CRT, letterbox, beat flash.
const FilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uChroma: { value: 0.22 },
    uGrain: { value: 0.05 },
    uVignette: { value: 0.55 },
    uScan: { value: 0.0 },
    uLetterbox: { value: 0.0 },
    uFlash: { value: 0.0 },
    uBeat: { value: 0.0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uTime, uChroma, uGrain, uVignette, uScan, uLetterbox, uFlash, uBeat;
    uniform vec2 uRes;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);

      // ---- chromatic aberration (radial, stronger toward the edges) ----
      float amt = uChroma * (0.2 + r2 * 2.6) * 0.008;
      vec2 dir = c * amt;
      float cr = texture2D(tDiffuse, uv + dir).r;
      float cg = texture2D(tDiffuse, uv).g;
      float cb = texture2D(tDiffuse, uv - dir).b;
      vec3 col = vec3(cr, cg, cb);

      // ---- scanlines (optional CRT vibe) ----
      if (uScan > 0.001) {
        float line = sin((uv.y + uTime * 0.03) * uRes.y * 1.4);
        col *= 1.0 - uScan * 0.22 * (0.5 + 0.5 * line);
      }

      // ---- film grain ----
      float n = hash(uv * uRes + fract(uTime) * 137.0);
      col += (n - 0.5) * uGrain * (0.55 + r2 * 1.6);

      // ---- vignette ----
      float vig = smoothstep(0.85, 0.18, r2 * (0.9 + uVignette));
      col *= mix(1.0, vig, uVignette * 0.85);

      // ---- letterbox bars (cinema feel, animated in) ----
      if (uLetterbox > 0.001) {
        float bar = uLetterbox * 0.115;
        float m = step(bar, uv.y) * step(uv.y, 1.0 - bar);
        col *= m;
      }

      // ---- beat flash ----
      col += vec3(0.9, 0.55, 0.75) * uFlash * 0.06 * (0.4 + r2);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class PostFX {
  constructor(renderer, scene, camera, cameraDirector = null) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.cameraDirector = cameraDirector;
    this.enabled = true;
    this._focusDist = 6.0;

    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio();

    const target = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, {
      type: THREE.HalfFloatType,
      samples: 0,
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(size.x, size.y);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.68, 0.58, 0.8);
    this.composer.addPass(this.bloom);

    // Tone mapping + sRGB encode happen here; the film pass then works in
    // display space so grain/vignette/aberration behave predictably.
    this.output = new OutputPass();
    this.composer.addPass(this.output);

    // depth of field (bokeh) — between display-space passes, off by default
    this.dof = new DofPass(scene, camera, { focus: 6.0, aperture: 0.0012, maxblur: 0.01 });
    this.dof.enabled = false;
    this.composer.addPass(this.dof);

    this.film = new ShaderPass(FilmShader);
    this.composer.addPass(this.film);

    this._flash = 0;
    this._t = 0;
    this._beatPulse = 0;
  }

  setSize(w, h) {
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloom.setSize(w * pr, h * pr);
    this.dof.setSize(w * pr, h * pr);
    this.film.uniforms.uRes.value.set(w * pr, h * pr);
  }

  onBeat(e) {
    this._beatPulse = Math.max(this._beatPulse, e.strength || 0.5);
  }
  onDrop() {
    this._flash = 1;
  }
  onStrobe(e) {
    this._flash = Math.max(this._flash, (e?.strength ?? 0.6) * 0.45);
  }

  update(dt) {
    this._t += dt;
    this._flash *= Math.pow(0.05, dt);
    this._beatPulse *= Math.pow(0.02, dt);

    const bloom = store.get('bloom') ?? 0.68;
    const chroma = store.get('chroma') ?? 0.28;
    const grain = store.get('grain') ?? 0.12;
    const vignette = store.get('vignette') ?? 0.55;

    this.bloom.strength = bloom * (1 + this._beatPulse * 0.35);
    this.bloom.enabled = bloom > 0.005;

    const u = this.film.uniforms;
    u.uTime.value = this._t;
    u.uChroma.value = chroma + this._beatPulse * chroma * 0.8;
    u.uGrain.value = grain;
    u.uVignette.value = vignette;
    u.uFlash.value = this._flash;

    // vibe-specific tweaks
    const vibe = store.get('vibe');
    const lowEnd = store.get('lowEnd');
    u.uScan.value = vibe === 'mono' ? 0.35 : 0.0;
    u.uLetterbox.value = vibe === 'sunset' ? 1.0 : 0.0;
    this.film.enabled = !lowEnd && (chroma > 0.005 || grain > 0.005 || vignette > 0.005 || u.uScan.value > 0 || u.uLetterbox.value > 0 || this._flash > 0.01);

    // ---- depth of field (v19): focus follows the camera's look-at target ----
    const dof = Math.max(0, Math.min(1, store.get('dof') ?? 0));
    this.dof.enabled = !lowEnd && dof > 0.01;
    if (this.dof.enabled) {
      const target = this.cameraDirector?._currentTarget;
      if (target) {
        this._focusDist = this.camera.position.distanceTo(target);
      }
      const du = this.dof.uniforms;
      du.focus.value = this._focusDist;
      du.aperture.value = 0.0012 * dof;
      du.maxblur.value = 0.012 * dof;
    }
  }

  render() {
    this.composer.render();
  }
}
