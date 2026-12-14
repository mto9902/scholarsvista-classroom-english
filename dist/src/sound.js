/* One playback channel. A new action cancels every remaining clip in a sequence. */
class Sound {
  constructor() {
    this.player = new Audio();
    this.player.preload = 'auto';
    this.version = 0;
    this.finish = null;
    this.muted = false;
    this.paused = false;
    this.rate = 1;
  }

  setRate(rate) {
    this.rate = rate;
    this.applyRate();
  }

  applyRate() {
    try {
      this.player.playbackRate = this.rate;
      if ('preservesPitch' in this.player) this.player.preservesPitch = true;
      if ('webkitPreservesPitch' in this.player) this.player.webkitPreservesPitch = true;
    } catch {}
  }

  pause() {
    this.paused = true;
    clearTimeout(this.timer);
    this.player.pause();
  }

  resume() {
    this.paused = false;
    this.applyRate();
    const finish = this.finish;
    this.timer = setTimeout(() => { this.player.pause(); finish?.(false); }, 45000);
    this.player.play().catch(() => { if (finish === this.finish && !this.paused) finish?.(false); });
  }

  stop() {
    this.version++;
    this.paused = false;
    clearTimeout(this.timer);
    try { window.speechSynthesis?.cancel?.(); } catch {}
    this.player.pause();
    this.finish?.(false);
    this.player.removeAttribute('src');
    this.player.load();
  }

  speakWord(word) {
    try {
      const synth = window.speechSynthesis;
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return false;
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(word);
      utter.lang = 'en-US';
      utter.rate = 0.78;
      const voices = synth.getVoices?.() || [];
      const en = voices.find(v => /^en[-_]US/i.test(v.lang)) || voices.find(v => /^en/i.test(v.lang));
      if (en) utter.voice = en;
      synth.speak(utter);
      return true;
    } catch {
      return false;
    }
  }

  async sequence(items, onClip, onEnd, onError) {
    this.stop();
    const version = this.version;
    for (const item of items) {
      if (version !== this.version) return;
      onClip(item);
      const ok = await new Promise(resolve => {
        const player = this.player;
        const finish = result => {
          clearTimeout(this.timer);
          player.onended = player.onerror = null;
          this.finish = null;
          resolve(result);
        };
        this.finish = finish;
        player.onended = () => finish(true);
        player.onerror = () => finish(false);
        player.src = item.url;
        this.resume();
      });
      if (version !== this.version) return;
      if (!ok) { onError(); return; }
    }
    onEnd();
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

/* Trim leading/trailing dead air and gently level quiet laptop mics on-device. */
async function processTakeBlob(blob) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx || typeof blob.arrayBuffer !== 'function') return { blob, trimmed: false };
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

    const padLead = Math.floor(sr * 0.09);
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
}

/* No upload, persistent storage, or background capture. A recording belongs to one turn. */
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
    if (take.sr) {
      try { take.sr.onresult = take.sr.onerror = take.sr.onend = null; take.sr.stop(); } catch {}
      take.sr = null;
    }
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
      take.recorder.onstop = take.recorder.onerror = take.recorder.ondataavailable = null;
      if (take.recorder.state !== 'inactive') {
        try { take.recorder.stop(); } catch {}
      }
      take.stream.getTracks().forEach(track => track.stop());
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = '';
  }

  async request({start, tick, level, ready, failed, recognize = true}) {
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
      if (id !== this.pending) { stream.getTracks().forEach(t => t.stop()); return; }
      const mimeType = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus']
        .find(t => MediaRecorder.isTypeSupported?.(t));
      const recorder = new MediaRecorder(stream, mimeType ? {mimeType} : undefined);
      const chunks = [];
      const take = this.take = {
        stream, recorder, timer: null, stopGuard: null,
        meterCtx: null, analyser: null, meterData: null,
        sr: null, heardParts: [], interim: '', lastSound: 0
      };

      // Lightweight local RMS meter via AnalyserNode so young learners see instant confirmation.
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx && typeof stream.getAudioTracks === 'function') {
        try {
          const meterCtx = new AudioCtx();
          const src = meterCtx.createMediaStreamSource(stream);
          const analyser = meterCtx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          take.meterCtx = meterCtx;
          take.analyser = analyser;
          take.meterData = new Uint8Array(analyser.fftSize);
        } catch {}
      }

      // Passive on-device speech recognition when supported; never blocks or fails recording.
      const SR = recognize ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
      if (SR) {
        try {
          const sr = new SR();
          sr.lang = 'en-US';
          sr.continuous = true;
          sr.interimResults = true;
          sr.onresult = ev => {
            let interim = '';
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
              const txt = ev.results[i]?.[0]?.transcript || '';
              if (ev.results[i].isFinal) take.heardParts.push(txt.trim());
              else interim += ' ' + txt;
            }
            take.interim = interim.trim();
          };
          sr.onerror = () => {};
          sr.start();
          take.sr = sr;
        } catch {}
      }

      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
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
          failed('That was very short. Please try again.');
          return;
        }
        const rawBlob = new Blob(chunks, {type: recorder.mimeType || chunks[0].type});
        const processed = await processTakeBlob(rawBlob);
        if (id !== this.pending) return;
        this.url = URL.createObjectURL(processed.blob);
        const heard = [...take.heardParts, take.interim].join(' ').trim();
        ready({ heard, trimmed: processed.trimmed });
      };

      recorder.start();
      take.since = performance.now();
      take.lastSound = take.since;
      start();
      take.timer = setInterval(() => {
        const now = performance.now();
        const elapsed = Math.floor((now - take.since) / 1000);
        if (elapsed >= 30) { this.stop(); return; }
        tick(elapsed);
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
      failed(err.name === 'NotAllowedError'
        ? 'Microphone access is off. Allow it in your browser, or practise without recording.'
        : 'No microphone available. Connect one, or practise without recording.');
    }
  }

  stop() {
    const take = this.take;
    if (!take || take.recorder.state === 'inactive') return;
    clearInterval(take.timer);
    if (take.sr) {
      try { take.sr.stop(); } catch {}
    }
    // Let recorder.onstop flush the final buffer before releasing media tracks (prevents Safari tail clipping).
    take.recorder.stop();
    take.stopGuard = setTimeout(() => {
      take.stream.getTracks().forEach(track => track.stop());
    }, 1500);
  }
}
