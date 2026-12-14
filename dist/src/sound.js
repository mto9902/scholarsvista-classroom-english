/* One playback channel. A new action cancels every remaining clip in a sequence. */
class Sound {
  constructor() {
    this.player = new Audio();
    this.player.preload = 'auto';
    this.version = 0;
    this.finish = null;
    this.muted = false;
    this.paused = false;
  }

  pause() {
    this.paused = true;
    clearTimeout(this.timer);
    this.player.pause();
  }

  resume() {
    this.paused = false;
    const finish = this.finish;
    this.timer = setTimeout(() => { this.player.pause(); finish?.(false); }, 45000);
    this.player.play().catch(() => { if (finish === this.finish && !this.paused) finish?.(false); });
  }

  stop() {
    this.version++;
    this.paused = false;
    this.player.pause();
    this.finish?.(false);
    this.player.removeAttribute('src');
    this.player.load();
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

/* No upload, persistent storage, or background capture. A recording belongs to one turn. */
class Microphone {
  constructor() {
    this.take = null;
    this.pending = 0;
    this.url = '';
  }

  discard() {
    this.pending++;
    const take = this.take;
    this.take = null;
    if (take) {
      clearInterval(take.timer);
      take.recorder.onstop = take.recorder.onerror = take.recorder.ondataavailable = null;
      if (take.recorder.state !== 'inactive') take.recorder.stop();
      take.stream.getTracks().forEach(track => track.stop());
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = '';
  }

  async request({start, tick, ready, failed}) {
    this.discard();
    const id = this.pending;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      failed('Recording needs a browser with microphone access. You can still practise aloud.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true}});
      if (id !== this.pending) { stream.getTracks().forEach(t => t.stop()); return; }
      const mimeType = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus']
        .find(t => MediaRecorder.isTypeSupported?.(t));
      const recorder = new MediaRecorder(stream, mimeType ? {mimeType} : undefined);
      const chunks = [];
      const take = this.take = {stream, recorder, timer:null};
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => {
        if (id !== this.pending) return;
        this.discard();
        failed('The microphone stopped. Please try again.');
      };
      recorder.onstop = () => {
        clearInterval(take.timer);
        stream.getTracks().forEach(t => t.stop());
        if (id !== this.pending) return;
        this.take = null;
        if (!chunks.length || performance.now() - take.since < 450) {
          failed('That was very short. Please try again.');
          return;
        }
        const blob = new Blob(chunks, {type:recorder.mimeType || chunks[0].type});
        this.url = URL.createObjectURL(blob);
        ready();
      };
      recorder.start();
      take.since = performance.now();
      start();
      take.timer = setInterval(() => {
        const elapsed = Math.floor((performance.now() - take.since) / 1000);
        if (elapsed >= 30) this.stop();
        else tick(elapsed);
      }, 250);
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
    take.recorder.stop();
    take.stream.getTracks().forEach(track => track.stop());
  }
}
