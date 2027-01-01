// AudioEngine — owns the Web Audio graph and exposes real-time analysis.
//
// Inputs:
//   - File  : <audio> element + MediaElementSource  (perfect sync, we play it)
//   - Mic   : getUserMedia audio -> MediaStreamSource (no monitor, avoids feedback)
//
// Output (file mode): mediaSource -> masterGain -> destination, and also
// mediaSource -> analyser (analyser is a pass-through, never routed to output).
//
// Analysis: AnalyserNode (FFT 2048). Computes normalised frequency bands and
// feeds the BeatDetector each frame.
import { Bus } from '../core/bus.js';
import { BeatDetector } from './BeatDetector.js';

export class AudioEngine {
  constructor() {
    this.bus = new Bus();
    this.ctx = null;
    this.analyser = null;
    this.masterGain = null;
    this.mediaSource = null; // created once for the <audio> element
    this.micStream = null;
    this.micSource = null;
    this.activeSource = null; // node currently feeding the analyser
    this.freq = null;
    this.wave = null;

    this.mode = null; // 'file' | 'mic' | null
    this.audioEl = typeof Audio !== 'undefined' ? new Audio() : null;
    if (this.audioEl) {
      this.audioEl.crossOrigin = 'anonymous';
      this.audioEl.loop = true;
    }

    this.bands = { bass: 0, mid: 0, treble: 0, level: 0 };
    this.detector = new BeatDetector(this.bus);

    this.objectUrl = null;
    this.fileName = '';
    this.startTime = 0; // ctx time when playback started
    this.startOffset = 0;
    this._bassSmooth = 0;
    this._levelSmooth = 0;

    // AudioWorklet path (preferred) — falls back to AnalyserNode when unavailable
    this.workletReady = false;
    this.workletNode = null;
    this.workletBands = { bass: 0, mid: 0, treble: 0, level: 0 };
    this.workletFlux = 0;
    this.workletBpm = 0;
    this.workletBpmConfidence = 0;
    this.lastWorkletMsg = 0;
    this.energySmoothSlow = 0;
    this.useWorklet = true; // toggled off automatically if loading fails

    this.supported = typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
  }

  async ensureContext() {
    if (!this.supported) throw new Error('Web Audio API not supported in this browser.');
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.78;
      this.freq = new Uint8Array(this.analyser.frequencyBinCount);
      this.wave = new Uint8Array(this.analyser.fftSize);
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;
      this.masterGain.connect(this.ctx.destination);
      await this._setupWorklet();
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  async _setupWorklet() {
    if (this.workletReady || !this.ctx.audioWorklet) return;
    if (!this.useWorklet) return;
    if (this._workletLoading) return this._workletLoading;
    this._workletLoading = (async () => {
      try {
        await this.ctx.audioWorklet.addModule(new URL('./analysis-worklet.js', import.meta.url));
        this.workletNode = new AudioWorkletNode(this.ctx, 'wineponit-analysis', {
          numberOfInputs: 1,
          numberOfOutputs: 0,
          channelCount: 2,
          channelCountMode: 'max',
        });
        this.workletNode.port.onmessage = (e) => {
          const d = e.data;
          this.workletBands.bass = d.bass;
          this.workletBands.mid = d.mid;
          this.workletBands.treble = d.treble;
          this.workletBands.level = d.level;
          this.workletFlux = d.flux;
          if (d.bpm) {
            this.workletBpm = d.bpm;
            this.workletBpmConfidence = d.confidence;
          }
          this.lastWorkletMsg = performance.now();
          // frame-rate independent beat analysis: ~43 Hz onset stream
          if (this.mode) {
            this.detector.push({
              bass: d.bass,
              flux: d.flux,
              level: d.level,
              t: this.lastWorkletMsg / 1000,
            });
          }
        };
        // wire already-active source into the worklet too
        if (this.activeSource) {
          try { this.activeSource.connect(this.workletNode); } catch (_) {}
        }
        this.workletReady = true;
      } catch (err) {
        // worklet missing/blocked → keep AnalyserNode path
        this.useWorklet = false;
        this.workletReady = false;
        console.warn('[AudioEngine] AudioWorklet unavailable, using AnalyserNode:', err?.message || err);
      }
    })();
    return this._workletLoading;
  }

  _disconnectActive() {
    if (this.activeSource) {
      try { this.activeSource.disconnect(this.analyser); } catch (_) {}
      if (this.workletNode) { try { this.activeSource.disconnect(this.workletNode); } catch (_) {} }
      this.activeSource = null;
    }
  }

  _feedAnalyser(node) {
    this._disconnectActive();
    node.connect(this.analyser);
    if (this.workletNode) { try { node.connect(this.workletNode); } catch (_) {} }
    this.activeSource = node;
  }

  async loadFile(file) {
    await this.ensureContext();
    if (this.micStream) this._stopMic();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = URL.createObjectURL(file);
    this.fileName = file.name || 'track';
    this.audioEl.src = this.objectUrl;
    this.audioEl.load();

    if (!this.mediaSource) {
      this.mediaSource = this.ctx.createMediaElementSource(this.audioEl);
      this.mediaSource.connect(this.masterGain);
    }
    this._feedAnalyser(this.mediaSource);
    this.mode = 'file';
    this.audioEl.volume = 1;
    this.masterGain.gain.value = 0.9;
  }

  async useMic() {
    await this.ensureContext();
    // stop file playback if any
    if (!this.audioEl.paused) this.audioEl.pause();
    const constraints = {
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    };
    this.micStream = await navigator.mediaDevices.getUserMedia(constraints);
    this.micSource = this.ctx.createMediaStreamSource(this.micStream);
    this._feedAnalyser(this.micSource);
    this.mode = 'mic';
    this.fileName = 'microphone';
  }

  _stopMic() {
    if (this.micSource) {
      try { this.micSource.disconnect(); } catch (_) {}
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  async play() {
    if (!this.audioEl) return;
    await this.ensureContext();
    try {
      await this.audioEl.play();
    } catch (e) {
      // autoplay may require a gesture; ignore here, UI gates it
    }
  }

  pause() {
    if (this.audioEl) this.audioEl.pause();
  }

  togglePlay() {
    if (!this.audioEl) return false;
    if (this.audioEl.paused) {
      this.play();
      return true;
    }
    this.pause();
    return false;
  }

  seek(seconds) {
    if (this.audioEl && isFinite(seconds)) this.audioEl.currentTime = seconds;
  }

  // MediaStream carrying the master mix (for the clip recorder).  The context
  // is created lazily on the first capture attempt; null before that.
  getRecordStream() {
    if (!this.ctx) return null;
    if (!this.masterGain) return null;
    if (!this._recordDest) {
      try {
        this._recordDest = this.ctx.createMediaStreamDestination();
        this.masterGain.connect(this._recordDest);
      } catch (_) {
        this._recordDest = null;
        return null;
      }
    }
    return this._recordDest.stream;
  }

  setVolume(v) {
    if (this.masterGain) this.masterGain.gain.value = v;
    if (this.audioEl) this.audioEl.volume = v > 0 ? 1 : 0;
  }

  get isPlaying() {
    return this.audioEl ? !this.audioEl.paused : false;
  }

  get currentTime() {
    return this.audioEl ? this.audioEl.currentTime : 0;
  }

  get duration() {
    return this.audioEl && isFinite(this.audioEl.duration) ? this.audioEl.duration : 0;
  }

  // Called every frame from the render loop.
  update() {
    if (!this.analyser) return;
    this.analyser.getByteFrequencyData(this.freq);

    const nowMs = performance.now();
    const now = nowMs / 1000;
    const workletLive = this.workletReady && (nowMs - this.lastWorkletMsg < 500);

    let bass;
    let mid;
    let treble;
    let level;

    if (workletLive) {
      // AudioWorklet path: bands already RMS-normalised + smoothed off-thread
      bass = this.workletBands.bass;
      mid = this.workletBands.mid;
      treble = this.workletBands.treble;
      level = this.workletBands.level;
      this._bassSmooth = bass;
      this._levelSmooth = level;
    } else {
      // AnalyserNode fallback
      const binHz = this.ctx.sampleRate / this.analyser.fftSize;
      const range = (lo, hi) => {
        const a = Math.max(1, Math.floor(lo / binHz));
        const b = Math.min(this.freq.length - 1, Math.floor(hi / binHz));
        let s = 0;
        for (let i = a; i <= b; i++) s += this.freq[i];
        return (b - a + 1) ? s / (b - a + 1) / 255 : 0;
      };

      bass = range(20, 160);
      mid = range(160, 2000);
      treble = range(2000, 12000);
      level = range(30, 16000);

      this._bassSmooth += (bass - this._bassSmooth) * 0.5;
      this._levelSmooth += (level - this._levelSmooth) * 0.5;
      bass = this._bassSmooth;
      level = this._levelSmooth;
    }

    this.bands.bass = bass;
    this.bands.mid = mid;
    this.bands.treble = treble;
    this.bands.level = level;

    // When the worklet is live the detector is fed from its ~43 Hz message
    // stream (see port.onmessage); only fall back to per-frame FFT analysis
    // when the worklet is unavailable.
    if (!workletLive) {
      this.detector.update(this.freq, this.bands, now);
    }
  }

  // Best available BPM: beat-detector median interval, backed up by the worklet
  // autocorrelation estimate when the detector hasn't locked yet.
  get bpm() {
    if (this.detector.bpm > 0) return this.detector.bpm;
    if (this.workletReady && this.workletBpmConfidence > 0.25) return this.workletBpm;
    return 0;
  }
}
