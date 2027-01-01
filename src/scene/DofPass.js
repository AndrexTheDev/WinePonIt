import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { BokehShader } from 'three/examples/jsm/shaders/BokehShader.js';

// Depth-of-field pass (bokeh), modelled on three's BokehPass but with a
// depth pass that skips additive helper geometry (haze planes, ground fog,
// particles, light pools, beams ...) — otherwise those big transparent quads
// would write depth at their own z and blur everything behind them wrongly.

const _isHelper = (o) => {
  if (o.isPoints || o.isLine || o.isSprite) return true;
  const m = o.material;
  if (!m) return false;
  if (Array.isArray(m)) return m.some((mm) => mm && mm.depthWrite === false);
  return m.depthWrite === false;
};

export class DofPass extends Pass {
  constructor(scene, camera, params = {}) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = true;

    this.renderTargetDepth = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType,
    });

    this.materialDepth = new THREE.MeshDepthMaterial();
    this.materialDepth.depthPacking = THREE.RGBADepthPacking;
    this.materialDepth.blending = THREE.NoBlending;

    const uniforms = THREE.UniformsUtils.clone(BokehShader.uniforms);
    uniforms.tDepth.value = this.renderTargetDepth.texture;
    uniforms.focus.value = params.focus ?? 6.0;
    uniforms.aspect.value = camera.aspect;
    uniforms.aperture.value = params.aperture ?? 0.0002;
    uniforms.maxblur.value = params.maxblur ?? 0.008;
    uniforms.nearClip.value = camera.near;
    uniforms.farClip.value = camera.far;

    this.materialBokeh = new THREE.ShaderMaterial({
      defines: Object.assign({}, BokehShader.defines),
      uniforms,
      vertexShader: BokehShader.vertexShader,
      fragmentShader: BokehShader.fragmentShader,
    });
    this.uniforms = uniforms;
    this.fsQuad = new FullScreenQuad(this.materialBokeh);

    this._oldClearColor = new THREE.Color();
    this._hidden = [];
  }

  render(renderer, writeBuffer, readBuffer) {
    // --- 1) depth pass (helpers hidden so they don't pollute the depth) ---
    const hidden = [];
    this.scene.traverseVisible((o) => {
      if (_isHelper(o)) hidden.push(o);
    });
    hidden.forEach((o) => { o.visible = false; });

    const prevOverride = this.scene.overrideMaterial;
    this.scene.overrideMaterial = this.materialDepth;
    renderer.getClearColor(this._oldClearColor);
    const oldClearAlpha = renderer.getClearAlpha();
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(0xffffff, 1.0);
    renderer.setRenderTarget(this.renderTargetDepth);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.scene.overrideMaterial = prevOverride;
    hidden.forEach((o) => { o.visible = true; });

    // --- 2) bokeh composite ---
    this.uniforms.tColor.value = readBuffer.texture;
    this.uniforms.nearClip.value = this.camera.near;
    this.uniforms.farClip.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (!this.renderToScreen) renderer.clear();
    this.fsQuad.render(renderer);

    renderer.setClearColor(this._oldClearColor, oldClearAlpha);
    renderer.autoClear = oldAutoClear;
  }

  setSize(width, height) {
    this.materialBokeh.uniforms.aspect.value = width / height;
    this.renderTargetDepth.setSize(width, height);
  }

  dispose() {
    this.renderTargetDepth.dispose();
    this.materialDepth.dispose();
    this.materialBokeh.dispose();
    this.fsQuad.dispose();
  }
}
