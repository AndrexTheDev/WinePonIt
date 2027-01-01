// Exporter — PNG frame snapshots + WebM clip recording of the WebGL canvas.
//
// Snapshot: flag set from the UI, fulfilled right after the next render() in
// the frame loop (the drawing buffer is only valid in that tick because the
// renderer runs with preserveDrawingBuffer: false).
//
// Clip: canvas.captureStream(30) fed into MediaRecorder (vp9/vp8 + opus).
// When the AudioEngine has a context, its master-mix MediaStream (from
// createMediaStreamDestination) is merged in as the audio track so the .webm
// contains sound; without a context the clip is video-only.

function pickMime(withAudio = false) {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = withAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ]
    : [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
  for (const m of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch (_) {}
  }
  return '';
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function download(blob, filename) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export class Exporter {
  constructor(renderer, audio = null) {
    this.renderer = renderer;
    this.canvas = renderer.domElement;
    this.audio = audio;
    this._snapPending = false;
    this.recording = false;
    this._recorder = null;
    this._stream = null;
    this._chunks = [];
    this._mime = '';
    this.hasAudio = false;
    this.lastExport = null; // { type, name, size, audio } — also used by tests
    this._onStateChange = null;
  }

  canRecord() {
    return typeof MediaRecorder !== 'undefined' && typeof this.canvas.captureStream === 'function' && !!pickMime(false);
  }

  onStateChange(fn) {
    this._onStateChange = fn;
  }

  requestSnapshot() {
    this._snapPending = true;
  }

  // Called by the frame loop right after the scene has been rendered.
  afterRender() {
    // push the fresh frame into the capture stream (works even when the
    // browser doesn't auto-push, e.g. headless or throttled tabs)
    if (this.recording && this._track?.requestFrame) {
      try { this._track.requestFrame(); } catch (_) {}
    }
    if (!this._snapPending) return;
    this._snapPending = false;
    try {
      this.canvas.toBlob((blob) => {
        if (!blob) return;
        const name = `wineponit-${stamp()}.png`;
        download(blob, name);
        this.lastExport = { type: 'image/png', name, size: blob.size };
      }, 'image/png');
    } catch (_) {}
  }

  start() {
    if (this.recording) return false;
    if (typeof this.canvas.captureStream !== 'function') return false;
    let audioStream = null;
    try {
      audioStream = this.audio?.getRecordStream?.() || null;
    } catch (_) {
      audioStream = null;
    }
    const audioTracks = audioStream ? audioStream.getAudioTracks() : [];
    const withAudio = audioTracks.length > 0;
    const mime = pickMime(withAudio) || pickMime(false);
    if (!mime) return false;
    try {
      const stream = this.canvas.captureStream(30);
      for (const t of audioTracks) stream.addTrack(t);
      this._recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
      this._stream = stream;
    } catch (_) {
      this._stream = null;
      this._recorder = null;
      return false;
    }
    this._mime = mime;
    this.hasAudio = withAudio;
    this._chunks = [];
    // explicitly-pushed frames (headless / throttled tabs don't auto-push)
    this._track = this._stream.getVideoTracks ? this._stream.getVideoTracks()[0] : null;
    this._recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) this._chunks.push(e.data);
    };
    this._recorder.onstop = () => {
      const blob = new Blob(this._chunks, { type: mime.split(';')[0] });
      this._chunks = [];
      if (blob.size) {
        const name = `wineponit-${stamp()}.webm`;
        download(blob, name);
        this.lastExport = { type: blob.type, name, size: blob.size, audio: this.hasAudio };
      }
      this._stream?.getTracks().forEach((t) => t.stop());
      this._stream = null;
      this._track = null;
      this._recorder = null;
      this.recording = false;
      this._onStateChange?.(false);
    };
    this._recorder.start(250);
    this.recording = true;
    this._onStateChange?.(true);
    return true;
  }

  stop() {
    if (!this.recording || !this._recorder) return;
    if (this._recorder.state !== 'inactive') this._recorder.stop();
  }
}
