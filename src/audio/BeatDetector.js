// Beat / downbeat / drop detection.
// Hybrid approach:
//   - bass-energy detector  : kick / sub hits (compares instant energy to a
//                             rolling local average, adaptive threshold)
//   - spectral-flux onsets  : general transient detection
//   - autocorrelation-ish  : BPM from median inter-beat interval
// Emits discrete events on the bus: 'beat', 'downbeat', 'drop'.
import { store } from '../state.js';

const HISTORY = 48; // ~1s of frames at 60fps
const MIN_GAP = 0.16; // seconds between accepted beats
const DROP_GAP = 1.1; // seconds between accepted drops

export class BeatDetector {
  constructor(bus) {
    this.bus = bus;
    this.prevFreq = null;
    this.bassHist = [];
    this.fluxHist = [];
    this.energyHist = [];
    this.energySlow = [];
    this.intervals = [];
    this.lastBeatTime = -10;
    this.lastDropTime = -10;
    this.lastEnergy = 0;
    this.bpm = 0;
    this.beatPhase = 0;
    this.index = 0;
    this.strength = 0;
  }

  _ring(arr, v, max = HISTORY) {
    arr.push(v);
    if (arr.length > max) arr.shift();
  }

  _mean(arr) {
    if (!arr.length) return 0;
    let s = 0;
    for (const v of arr) s += v;
    return s / arr.length;
  }

  _std(arr, mean) {
    if (arr.length < 2) return 0;
    let s = 0;
    for (const v of arr) s += (v - mean) * (v - mean);
    return Math.sqrt(s / arr.length);
  }

  // Worklet-driven path: called once per analysis message (~43 Hz), so beat
  // timing does not depend on the render frame rate.
  push(sample) {
    const bass = sample.bass;
    const flux = sample.flux;
    const level = sample.level;
    this._ring(this.bassHist, bass);
    this._ring(this.fluxHist, flux);
    this._ring(this.energyHist, level);
    this._ring(this.energySlow, level, 90);
    this._core(bass, flux, level, sample.t);
  }

  update(freq, bands, now) {
    const energy = bands.level;

    // spectral flux (positive differences of FFT bins)
    let flux = 0;
    if (this.prevFreq) {
      const n = Math.min(freq.length, this.prevFreq.length);
      for (let i = 0; i < n; i++) {
        const d = freq[i] - this.prevFreq[i];
        if (d > 0) flux += d;
      }
      flux /= n * 255;
    }
    this.prevFreq = freq.slice();

    this._ring(this.bassHist, bands.bass);
    this._ring(this.fluxHist, flux);
    this._ring(this.energyHist, energy);
    this._ring(this.energySlow, energy, 90);
    this._core(bands.bass, flux, energy, now);
  }

  // Shared gate: adaptive thresholds on bass energy + flux, plus BPM + drops.
  _core(bass, flux, level, now) {
    const sensitivity = store.get('sensitivity') ?? 1.0;
    const cutEvery = Math.max(2, Math.round(store.get('cutEvery') ?? 4));

    const avgBass = this._mean(this.bassHist);
    const avgFlux = this._mean(this.fluxHist);
    const avgEnergy = this._mean(this.energySlow);

    // adaptive threshold scaled by sensitivity
    const cBass = 1.45 / sensitivity;
    const cFlux = 1.25 / sensitivity;

    let isBeat = false;
    if (
      now - this.lastBeatTime > MIN_GAP &&
      bass > avgBass * cBass &&
      bass > 0.12 &&
      flux > avgFlux * cFlux &&
      flux > 0.0004
    ) {
      // predicted-beat fallback: if a beat is overdue, loosen the gate
      const interval = this.bpm > 0 ? 60 / this.bpm : 0.5;
      const overdue = this.bpm > 0 && now - this.lastBeatTime > interval * 1.6;
      if (!overdue || bass > avgBass * (cBass - 0.25)) {
        isBeat = true;
      }
    }

    if (isBeat) {
      const dtb = now - this.lastBeatTime;
      if (dtb > 0.1 && dtb < 2.0) {
        this.intervals.push(dtb);
        if (this.intervals.length > 12) this.intervals.shift();
      }
      this.lastBeatTime = now;
      this.index++;
      this.strength = Math.min(1, bass);

      // BPM from median interval
      if (this.intervals.length >= 4) {
        const sorted = [...this.intervals].sort((a, b) => a - b);
        const med = sorted[Math.floor(sorted.length / 2)];
        if (med > 0) {
          let bpm = 60 / med;
          while (bpm < 80) bpm *= 2;
          while (bpm > 180) bpm /= 2;
          this.bpm = bpm;
        }
      }

      this.bus.emit('beat', {
        time: now,
        strength: this.strength,
        bpm: this.bpm,
        index: this.index,
        phase: 0,
      });

      if (this.index % cutEvery === 0) {
        this.bus.emit('downbeat', { index: this.index, bpm: this.bpm });
      }
    }

    // beat phase (0..1 within the current beat)
    if (this.bpm > 0) {
      const interval = 60 / this.bpm;
      this.beatPhase = (now - this.lastBeatTime) / interval;
      if (this.beatPhase > 1) this.beatPhase = 1;
      if (this.beatPhase < 0) this.beatPhase = 0;
    }

    // drop detection: sudden overall energy lift after a calmer stretch
    if (
      now - this.lastDropTime > DROP_GAP &&
      level > 0.32 &&
      level > avgEnergy * 1.55 &&
      level > this.lastEnergy * 1.04
    ) {
      this.lastDropTime = now;
      this.bus.emit('drop', { energy: level, bpm: this.bpm });
    }
    this.lastEnergy = level;
  }
}
