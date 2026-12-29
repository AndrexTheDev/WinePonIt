// AnalysisWorklet — off-main-thread audio analysis.
// Runs inside the AudioWorkletGlobalScope (no window/DOM here, plain JS only).
//
// Per block it computes:
//   - three-band energy (bass/mid/treble) with cheap one-pole filters
//   - RMS level
//   - onset envelope (positive energy flux per ~23ms frame)
//   - tempo estimate via autocorrelation of the onset envelope (~6s window)
// Results are posted to the main thread ~40 times per second.

const ENV_FRAME = 1024; // samples per onset-envelope frame (~23ms @ 44.1k)
const ENV_LEN = 256; // envelope ring length (~5.9s window)
const MIN_LAG = 12; // ~180 BPM upper bound
const MAX_LAG = 48; // ~50 BPM lower bound
const TEMPO_INTERVAL = 8; // frames between tempo recomputations
const MIN_TEMPO_FRAMES = 96; // ~2.2s of audio before the first estimate

class AnalysisProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;
    // one-pole filter coefficients
    this.aLow = 1 - Math.exp(-2 * Math.PI * 150 / this.sr);
    this.aMid = 1 - Math.exp(-2 * Math.PI * 2000 / this.sr);
    this.lpLow = 0;
    this.lpMid = 0;
    // energy accumulators
    this.accBass = 0;
    this.accMid = 0;
    this.accTreble = 0;
    this.accLevel = 0;
    this.n = 0;
    // smoothing state
    this.sBass = 0;
    this.sMid = 0;
    this.sTreble = 0;
    this.sLevel = 0;
    // onset envelope ring
    this.env = new Float32Array(ENV_LEN);
    this.envPos = 0;
    this.envCount = 0;
    this.prevEnergy = 0;
    this.framesSinceTempo = 0;
    this.bpm = 0;
    this.bpmConfidence = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const ch0 = input[0];
    if (!ch0) return true;
    const ch1 = input.length > 1 ? input[1] : null;

    for (let i = 0; i < ch0.length; i++) {
      const x = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
      const ax = x < 0 ? -x : x;
      this.lpLow += this.aLow * (x - this.lpLow);
      this.lpMid += this.aMid * (x - this.lpMid);
      const bass = this.lpLow;
      const mid = this.lpMid - this.lpLow;
      const treble = x - this.lpMid;

      this.accBass += bass * bass;
      this.accMid += mid * mid;
      this.accTreble += treble * treble;
      this.accLevel += ax * ax;
      this.n++;

      if (this.n >= ENV_FRAME) {
        this._flushFrame();
        this.n = 0;
        this.accBass = this.accMid = this.accTreble = this.accLevel = 0;
      }
    }
    return true;
  }

  _flushFrame() {
    const inv = 1 / Math.max(1, this.n);
    const rms = (v) => Math.sqrt(v * inv);
    // map RMS to 0..1 with a gentle curve (RMS of music is typically 0.05-0.4)
    const curve = (v) => Math.min(1, Math.pow(v * 3.2, 0.6));
    const bass = curve(rms(this.accBass));
    const mid = curve(rms(this.accMid));
    const treble = curve(rms(this.accTreble));
    const level = curve(rms(this.accLevel));

    // smooth bands
    const k = 0.55;
    this.sBass += (bass - this.sBass) * k;
    this.sMid += (mid - this.sMid) * k;
    this.sTreble += (treble - this.sTreble) * k;
    this.sLevel += (level - this.sLevel) * k;

    // onset envelope: positive flux of bass-weighted energy
    const energy = bass * 0.7 + level * 0.3;
    let onset = energy - this.prevEnergy;
    if (onset < 0) onset = 0;
    this.prevEnergy = energy;

    this.env[this.envPos] = onset;
    this.envPos = (this.envPos + 1) % ENV_LEN;
    if (this.envCount < ENV_LEN) this.envCount++;
    this.framesSinceTempo++;

    if (this.envCount >= MIN_TEMPO_FRAMES && this.framesSinceTempo >= TEMPO_INTERVAL) {
      this.framesSinceTempo = 0;
      this._estimateTempo();
    }

    this.port.postMessage({
      bass: this.sBass,
      mid: this.sMid,
      treble: this.sTreble,
      level: this.sLevel,
      flux: onset,
      bpm: this.bpm,
      confidence: this.bpmConfidence,
    });
  }

  _estimateTempo() {
    const env = this.env;
    const n = this.envCount;
    // mean-centre the envelope (unroll ring into a linear buffer)
    const lin = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) {
      const v = env[(this.envPos + i) % ENV_LEN];
      lin[i] = v;
      mean += v;
    }
    mean /= n;
    for (let i = 0; i < n; i++) lin[i] -= mean;

    let bestLag = 0;
    let bestVal = 0;
    let totalVal = 0;
    let count = 0;
    const ac = new Float32Array(MAX_LAG + 1);
    for (let lag = MIN_LAG; lag <= MAX_LAG; lag++) {
      let s = 0;
      const limit = n - lag;
      for (let i = 0; i < limit; i++) s += lin[i] * lin[i + lag];
      s /= limit;
      ac[lag] = s;
      totalVal += s;
      count++;
      if (s > bestVal) {
        bestVal = s;
        bestLag = lag;
      }
    }
    if (bestLag === 0 || totalVal <= 0) return;

    // parabolic interpolation around the best lag for sub-frame precision
    let lag = bestLag;
    if (bestLag > MIN_LAG && bestLag < MAX_LAG) {
      const y0 = ac[bestLag - 1];
      const y1 = ac[bestLag];
      const y2 = ac[bestLag + 1];
      const denom = y0 - 2 * y1 + y2;
      if (Math.abs(denom) > 1e-9) {
        lag = bestLag + (0.5 * (y0 - y2)) / denom;
      }
    }

    const frameSec = ENV_FRAME / this.sr;
    let bpm = 60 / (lag * frameSec);
    while (bpm < 80) bpm *= 2;
    while (bpm > 180) bpm /= 2;

    const avg = totalVal / count;
    const confidence = avg > 0 ? Math.min(1, bestVal / (avg * 2.2)) : 0;

    if (confidence > 0.25) {
      this.bpm = this.bpm > 0 ? this.bpm * 0.7 + bpm * 0.3 : bpm;
      this.bpmConfidence = confidence;
    } else if (this.bpm === 0 && confidence > 0.1) {
      this.bpm = bpm;
      this.bpmConfidence = confidence;
    }
  }
}

registerProcessor('wineponit-analysis', AnalysisProcessor);
