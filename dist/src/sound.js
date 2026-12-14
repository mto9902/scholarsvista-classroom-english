/* Single-channel audio player with in-memory MP3 preloading and safe cancellation. */
class Sound {
  constructor() {
    this.player = new Audio();
    this.player.preload = 'auto';
    this.version = 0;
    this.finish = null;
    this.paused = false;
    this.rate = 1;
    this.activeRate = 1;
    this.cache = new Map();
    this.inflight = new Map();
  }

  setRate(rate) {
    this.rate = rate;
    if (this.finish && this.activeRate !== 1) {
      this.activeRate = rate;
      this.applyRate(rate);
    }
  }

  applyRate(rate = this.activeRate) {
    try {
      this.player.playbackRate = rate;
      if ('preservesPitch' in this.player) this.player.preservesPitch = true;
      if ('webkitPreservesPitch' in this.player) this.player.webkitPreservesPitch = true;
    } catch {}
  }

  preload(urls) {
    if (typeof fetch !== 'function' || typeof URL?.createObjectURL !== 'function') return;
    for (const url of urls) {
      if (!url || url.startsWith('blob:') || this.cache.has(url) || this.inflight.has(url)) continue;
      const job = fetch(url)
        .then(res => (res.ok ? res.blob() : null))
        .then(blob => {
          if (!blob) return null;
          const objectUrl = URL.createObjectURL(blob);
          this.cache.set(url, objectUrl);
          if (this.cache.size > 16) {
            const oldestKey = this.cache.keys().next().value;
            const oldestUrl = this.cache.get(oldestKey);
            this.cache.delete(oldestKey);
            try { URL.revokeObjectURL(oldestUrl); } catch {}
          }
          return objectUrl;
        })
        .catch(() => null)
        .finally(() => { this.inflight.delete(url); });
      this.inflight.set(url, job);
    }
  }

  async resolveUrl(url) {
    if (!url || url.startsWith('blob:')) return url;
    if (this.cache.has(url)) return this.cache.get(url);
    if (this.inflight.has(url)) {
      const ready = await this.inflight.get(url);
      if (ready) return ready;
    }
    return url;
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    clearTimeout(this.timer);
    try { this.player.pause(); } catch {}
  }

  resume() {
    this.paused = false;
    if (!this.finish) return;
    this.applyRate(this.activeRate);
    const finish = this.finish;
    const version = this.version;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (version === this.version && finish === this.finish && !this.paused) {
        try { this.player.pause(); } catch {}
        finish(false);
      }
    }, 30000);
    const p = this.player.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (version === this.version && finish === this.finish && !this.paused) finish(false);
      });
    }
  }

  stop() {
    this.version++;
    this.paused = false;
    clearTimeout(this.timer);
    const finish = this.finish;
    this.finish = null;
    this.player.onended = null;
    this.player.onerror = null;
    try { this.player.pause(); } catch {}
    if (finish) finish(false);
    try {
      this.player.removeAttribute('src');
      this.player.load();
    } catch {}
  }

  async sequence(items, onClip, onEnd, onError, rate) {
    this.stop();
    const version = this.version;
    this.activeRate = typeof rate === 'number' ? rate : this.rate;
    // Start preloading all clips in this sequence immediately so clip 2 never stalls.
    this.preload(items.map(item => item.url));

    for (const item of items) {
      if (version !== this.version) return;
      onClip(item);
      const src = await this.resolveUrl(item.url);
      if (version !== this.version) return;

      const ok = await new Promise(resolve => {
        const player = this.player;
        const finish = result => {
          clearTimeout(this.timer);
          player.onended = null;
          player.onerror = null;
          if (this.finish === finish) this.finish = null;
          resolve(result);
        };
        this.finish = finish;
        player.onended = () => finish(true);
        player.onerror = () => finish(false);
        player.src = src;
        if (!this.paused) this.resume();
      });
      if (version !== this.version) return;
      if (!ok) {
        onError?.();
        return;
      }
    }
    if (version === this.version) onEnd?.();
  }
}

/* Pure-JS mono 16-bit WAV encoder for locally trimmed browser recordings. */
function encodeWav(samples, sampleRate) {
  const bytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + bytes);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, bytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/* Trim leading/trailing dead air and gently level quiet laptop mics strictly on-device. */
async function processTakeBlob(blob) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx || typeof blob?.arrayBuffer !== 'function') return { blob, trimmed: false };

  const work = (async () => {
    let ctx = null;
    try {
      const raw = await blob.arrayBuffer();
      if (!raw || raw.byteLength < 64) return { blob, trimmed: false };
      ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      const sr = decoded.sampleRate;
      const ch = decoded.getChannelData(0);
      if (!ch || ch.length < sr * 0.45) return { blob, trimmed: false };

      let peak = 0;
      for (let i = 0; i < ch.length; i++) {
        const a = Math.abs(ch[i]);
        if (a > peak) peak = a;
      }
      if (peak < 0.008) return { blob, trimmed: false };

      const win = Math.max(1, Math.floor(sr * 0.02));
      const threshold = Math.max(0.012, peak * 0.06);
      let first = 0, last = ch.length - 1;
      for (let i = 0; i < ch.length; i += win) {
        let sum = 0, end = Math.min(ch.length, i + win);
        for (let j = i; j < end; j++) sum += ch[j] * ch[j];
        if (Math.sqrt(sum / (end - i)) >= threshold) { first = i; break; }
      }
      for (let i = ch.length; i > 0; i -= win) {
        let sum = 0, start = Math.max(0, i - win);
        for (let j = start; j < i; j++) sum += ch[j] * ch[j];
        if (Math.sqrt(sum / (i - start)) >= threshold) { last = i; break; }
      }

      const padLead = Math.floor(sr * 0.08);
      const padTail = Math.floor(sr * 0.14);
      let startIdx = Math.max(0, first - padLead);
      let endIdx = Math.min(ch.length, last + padTail);
      if (endIdx - startIdx < sr * 0.45) {
        startIdx = 0;
        endIdx = ch.length;
      }

      const gain = Math.min(2.8, Math.max(0.85, 0.78 / peak));
      const out = new Float32Array(endIdx - startIdx);
      const fade = Math.min(Math.floor(sr * 0.012), Math.floor(out.length / 4));
      for (let i = 0; i < out.length; i++) {
        let sample = ch[startIdx + i] * gain;
        if (i < fade) sample *= i / fade;
        else if (i > out.length - fade) sample *= (out.length - i) / fade;
        out[i] = Math.max(-0.98, Math.min(0.98, sample));
      }
      const trimmed = startIdx > Math.floor(sr * 0.05) || (ch.length - endIdx) > Math.floor(sr * 0.05);
      return { blob: encodeWav(out, sr), trimmed };
    } catch {
      return { blob, trimmed: false };
    } finally {
      try { await ctx?.close?.(); } catch {}
    }
  })();

  // Never let a slow decoder hang the UI: fall back cleanly to the raw recording after 900ms.
  let guard;
  const timeout = new Promise(resolve => {
    guard = setTimeout(() => resolve({ blob, trimmed: false }), 900);
  });
  const result = await Promise.race([work, timeout]);
  clearTimeout(guard);
  return result;
}

/* 100% local voice recorder. Zero network uploads, zero SpeechRecognition mic contention. */
class Microphone {
  constructor() {
    this.take = null;
    this.pending = 0;
    this.url = '';
  }

  cleanupAudio(take) {
    if (!take) return;
    clearInterval(take.timer);
    clearTimeout(take.stopGuard);
    take.timer = null;
    take.stopGuard = null;
    if (take.meterCtx) {
      try { take.meterCtx.close(); } catch {}
      take.meterCtx = null;
    }
  }

  discard() {
    this.pending++;
    const take = this.take;
    this.take = null;
    if (take) {
      this.cleanupAudio(take);
      take.recorder.onstop = null;
      take.recorder.onerror = null;
      take.recorder.ondataavailable = null;
      if (take.recorder.state !== 'inactive') {
        try { take.recorder.stop(); } catch {}
      }
      take.stream.getTracks().forEach(track => track.stop());
    }
    if (this.url) {
      try { URL.revokeObjectURL(this.url); } catch {}
    }
    this.url = '';
  }

  async request({start, tick, level, ready, failed}) {
    this.discard();
    const id = this.pending;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      failed('Recording needs a browser with microphone access. You can still practise aloud.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      if (id !== this.pending) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']
        .find(t => MediaRecorder.isTypeSupported?.(t));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks = [];
      const take = this.take = {
        id, stream, recorder, failed,
        timer: null, stopGuard: null,
        meterCtx: null, analyser: null, meterData: null,
        since: 0, lastSound: 0, stopping: false
      };

      // Lightweight local RMS meter via AnalyserNode so young learners see instant voice confirmation.
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx && typeof stream.getAudioTracks === 'function') {
        try {
          const meterCtx = new AudioCtx();
          if (meterCtx.state === 'suspended') meterCtx.resume().catch(() => {});
          const src = meterCtx.createMediaStreamSource(stream);
          const analyser = meterCtx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          take.meterCtx = meterCtx;
          take.analyser = analyser;
          take.meterData = new Uint8Array(analyser.fftSize);
        } catch {}
      }

      recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
      recorder.onerror = () => {
        if (id !== this.pending) return;
        this.discard();
        failed('The microphone stopped. Please try again.');
      };
      recorder.onstop = async () => {
        this.cleanupAudio(take);
        stream.getTracks().forEach(t => t.stop());
        if (id !== this.pending) return;
        this.take = null;
        if (!chunks.length || performance.now() - take.since < 450) {
          failed('That was very short. Speak your line, then press Stop.');
          return;
        }
        const rawBlob = new Blob(chunks, { type: recorder.mimeType || chunks[0].type || 'audio/webm' });
        const processed = await processTakeBlob(rawBlob);
        if (id !== this.pending) return;
        this.url = URL.createObjectURL(processed.blob);
        ready({ trimmed: processed.trimmed });
      };

      recorder.start();
      take.since = performance.now();
      take.lastSound = take.since;
      start?.();
      take.timer = setInterval(() => {
        if (id !== this.pending || take.stopping) return;
        const now = performance.now();
        const elapsed = Math.floor((now - take.since) / 1000);
        if (elapsed >= 25) { this.stop(); return; }
        tick?.(elapsed);
        if (take.analyser && take.meterData && level) {
          take.analyser.getByteTimeDomainData(take.meterData);
          let sum = 0;
          for (let i = 0; i < take.meterData.length; i++) {
            const v = (take.meterData[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / take.meterData.length);
          const norm = Math.min(1, rms * 6.5);
          if (rms > 0.015) take.lastSound = now;
          level(norm, now - take.lastSound);
        }
      }, 150);
    } catch (err) {
      stream?.getTracks().forEach(t => t.stop());
      if (id !== this.pending) return;
      this.discard();
      failed(err?.name === 'NotAllowedError'
        ? 'Microphone access is off. Allow it in your browser, or practise aloud.'
        : 'No microphone available. Connect one, or practise aloud.');
    }
  }

  stop() {
    const take = this.take;
    if (!take || take.stopping) return;
    take.stopping = true;
    clearInterval(take.timer);
    take.timer = null;
    // Release media tracks inside onstop (prevents Safari tail clipping), with hard recovery guard.
    if (take.recorder.state !== 'inactive') {
      try {
        take.recorder.stop();
      } catch {
        const cb = take.failed;
        this.discard();
        cb?.('Recording could not be saved. Please try again.');
        return;
      }
    }
    const id = take.id;
    take.stopGuard = setTimeout(() => {
      if (id !== this.pending || !this.take) return;
      const cb = take.failed;
      this.discard();
      cb?.('Recording timed out. Please try again.');
    }, 1500);
  }
}
