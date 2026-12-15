// Node 20+, jsdom 25. Exercises 10-Day Stamp Board Home, all 100 role items, and pause/record/cancel edge cases.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const base = path.join(__dirname, '../dist');
const read = file => fs.readFileSync(path.join(base, file), 'utf8');
const tick = () => new Promise(r => setImmediate(r));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
const key = 'scholarsvista.g6.dialogues.v3';

function setup(saved, opts = {}) {
  const dom = new JSDOM(read('index.html'), { url: 'http://localhost:8000', runScripts: 'outside-only' });
  const w = dom.window, d = w.document;
  const heard = [], rates = [], revoked = [], copied = [];
  let stopped = 0, made = 0, failNext = false, holdAudio = false, pendingEnd = null;
  const stream = { getTracks: () => [{ stop() { stopped++; } }] };
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.URL.createObjectURL = () => 'blob:test' + (++made);
  w.URL.revokeObjectURL = url => revoked.push(url);
  Object.defineProperty(w.navigator, 'clipboard', {
    value: { writeText: async t => { copied.push(t); } }, configurable: true
  });

  w.Audio = class {
    constructor() { this._rate = 1; this.src = ''; }
    set playbackRate(v) { this._rate = v; }
    get playbackRate() { return this._rate; }
    load() {}
    pause() { pendingEnd = null; }
    removeAttribute() { this.src = ''; }
    play() {
      if (!this.src.startsWith('blob:')) assert(fs.statSync(path.join(base, this.src)).size > 1500, 'missing ' + this.src);
      heard.push(this.src);
      rates.push(this._rate);
      const end = failNext ? this.onerror : this.onended;
      failNext = false;
      if (holdAudio) {
        pendingEnd = () => { if (end === this.onended || end === this.onerror) end(); };
      } else {
        setImmediate(() => { if (end === this.onended || end === this.onerror) end(); });
      }
      return Promise.resolve();
    }
  };

  let time = 0;
  w.performance.now = () => time;
  w.MediaRecorder = class {
    constructor() { this.state = 'inactive'; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      if (opts.stallOnStop) return;
      time += opts.shortTake ? 120 : 2100;
      this.ondataavailable?.({ data: new w.Blob(['test data']) });
      setImmediate(() => this.onstop?.());
    }
  };

  if (saved) w.localStorage.setItem(key, JSON.stringify(saved));
  w.eval(['lessons', 'prompts', 'sound', 'classroom'].map(f => read('src/' + f + '.js')).join('\n'));
  const el = q => d.querySelector(q), text = q => el(q).textContent;
  const route = () => w.history.state;
  const button = act => (el('dialog[open]') || d).querySelector('[data-act="' + act + '"]');
  const click = (act, detail = 1) => {
    const b = button(act);
    assert(b && !b.disabled, act + ' missing or disabled in ' + text('body'));
    b.dispatchEvent(new w.MouseEvent('click', { bubbles: true, detail }));
    assert(d.querySelectorAll('#actions button').length <= 3);
    assert(!el('a'), 'should contain zero raw hyperlinks');
    assert(!el('.koPeek'), 'Korean must always be visible without show/hide link');
    assert(!el('.wordCue'), 'no hidden clickable underlines inside sentences');
  };
  const nav = async fn => {
    const event = new Promise((resolve, reject) => {
      const limit = setTimeout(() => reject(new Error('No popstate')), 1800);
      w.addEventListener('popstate', () => { clearTimeout(limit); resolve(); }, { once: true });
    });
    fn();
    await event;
    await settle();
  };
  const getSaved = () => JSON.parse(w.localStorage.getItem(key));
  return {
    d, w, heard, rates, revoked, copied, stream, button, el, text, route, click, nav, getSaved,
    fail() { failNext = true; },
    hold(v) { holdAudio = v; },
    finishClip() { const fn = pendingEnd; pendingEnd = null; fn?.(); },
    setShort(v) { opts.shortTake = v; },
    setStall(v) { opts.stallOnStop = v; },
    stopped: () => stopped,
    close: () => w.close()
  };
}

const files = i => [0, 1].map(n => './assets/audio/' + String(i + 1).padStart(2, '0') + '-' + n + '.mp3');

async function allQuestions() {
  const a = setup();
  const { w, d, heard, button, click, route, getSaved, el, text } = a;
  assert.equal(w.lessons.length, 50);
  assert.equal(w.prompts.length, 50);
  assert.equal(new Set(w.lessons.map(l => l.tile)).size, 50);

  // Opens on Home 10-Day Stamp Board
  assert.equal(route().mode, 'home');
  assert.equal(d.querySelectorAll('.stampCard').length, 10);
  assert.match(text('#homeTitle'), /0 of 50 done/);
  click('continueHome');

  for (const role of ['student', 'teacher']) {
    assert.equal(route().role, role);
    for (const [i, lesson] of w.lessons.entries()) {
      const n = lesson.lines.findIndex(line => line.role === role);
      const own = lesson.lines[n], partner = lesson.lines[1 - n];
      const bank = w.prompts[i][n];
      assert.equal(lesson.lines[0].role, i < 42 ? 'teacher' : 'student');
      assert.equal(own.en.split(bank[0]).length, 2, own.en);
      assert.equal(bank.length, 3);
      assert.equal(new Set(bank).size, 3);
      assert(!bank.slice(1).some(s => own.en.includes(s)), own.en);

      assert.equal(route().index, i);
      assert.equal(route().mode, 'choose');
      assert(button('home'), 'Home button visible on exercise bar');
      assert.equal(text('.learner .english'), own.en.replace(bank[0], ''));
      assert.equal(text('.learner p[lang="ko"]'), own.ko);
      assert.equal(text('.turn:not(.learner) .english'), partner.en);
      assert.equal(text('.turn:not(.learner) p[lang="ko"]'), partner.ko);
      assert(el('.learner .blank') && button('model') && !button('next') && !button('record'));

      click('model'); await settle();
      assert.deepEqual(heard.slice(-2), files(i));

      const choices = () => Array.from(d.querySelectorAll('#actions button'), b => b.textContent);
      const order = choices();
      assert.deepEqual(order.slice().sort(), Array.from(bank).sort());

      click('answer1');
      assert(button('answer1').disabled && !button('next'));
      assert.equal(getSaved().solved[role].length, i);
      assert.equal(text('.learner p[lang="ko"]'), own.ko);

      click('answer0');
      assert.equal(route().mode, 'correct');
      assert.equal(text('.highlight'), own.en);
      assert(button('record') && button('next') && button('model'));
      assert.equal(getSaved().solved[role].length, i + 1);
      assert(getSaved().tricky[role].includes(i), 'missed item flagged tricky');
      assert.equal(button('next').textContent, i % 5 === 4 ? 'Finish day' : 'Next');

      click('next'); await settle();
      if (i % 5 === 4) {
        assert.equal(route().mode, 'finish');
        assert.equal(text('#scene .board'), '5 / 5');
        assert(button('review'), 'Day complete offers Review tricky');
        if (i < 49) {
          assert(button('otherDay'), 'Day complete offers role swap');
          click('tomorrow'); await settle();
        }
      }
    }
    if (role === 'student') click('other');
  }
  assert.equal(getSaved().solved.teacher.length, 50);
  assert.equal(getSaved().solved.student.length, 50);
  click('home');
  assert.equal(route().mode, 'home');
  assert.equal(d.querySelectorAll('.stampCard.done').length, 10);
  assert.match(text('#homeTitle'), /All 50 done!/);
  a.close();
  console.log('PASS all 100 role questions, 10-Day Stamp Board completion, immediate choices, always-visible Korean');
}

async function homeAndMenu() {
  // Fresh start with pre-existing solved days shows yellow stamps & dots on Home
  const a = setup({
    index: 12, role: 'student', mode: 'choose', order: [0, 1, 2], tried: [], following: null,
    solved: { student: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], teacher: [0] },
    tricky: { student: [1], teacher: [] }
  });
  const { w, d, click, nav, route, el, button, text, getSaved, copied, rates } = a;

  // Verify Option C 10-Day Stamp Board Home rendering
  assert.equal(route().mode, 'home');
  assert.equal(text('.counter'), '12 / 50');
  assert.match(text('#homeTitle'), /12 of 50 done/);
  assert.match(button('continueHome').textContent, /Continue Day 3/);
  assert.equal(d.querySelectorAll('.stampCard.done').length, 2, 'Days 1 & 2 should be yellow done');
  assert.equal(d.querySelectorAll('[data-act="openDay2"] i.filled').length, 2, 'Day 3 should have 2 filled dots');
  assert(button('openDay2').classList.contains('current'), 'Day 3 should be highlighted current');

  // Role toggle on Home switches counts & stamp board immediately
  click('role_teacher');
  assert.equal(text('.counter'), '1 / 50');
  assert.match(button('continueHome').textContent, /Continue Day 1/);
  assert.equal(d.querySelectorAll('.stampCard.done').length, 0);
  click('role_student');
  assert.equal(text('.counter'), '12 / 50');

  // Clicking Day 9 card jumps directly to Day 9 first unfinished item (index 40)
  click('openDay8');
  assert.equal(route().mode, 'choose');
  assert.equal(route().index, 40);

  // Toggle Slow (0.8x) inside Menu, verify Listen label & 0.82x playback rate
  click('menu');
  click('slow');
  assert.match(button('slow').textContent, /On/);
  click('close');
  assert.match(button('model').textContent, /0\.8×/);
  click('model'); await settle();
  assert.equal(rates[rates.length - 1], 0.82);

  // Home button returns cleanly to Stamp Board; Browser Back/Forward work cleanly
  click('home');
  assert.equal(route().mode, 'home');
  await nav(() => w.history.back());
  assert.equal(route().mode, 'choose');
  assert.equal(route().index, 40);
  await nav(() => w.history.forward());
  assert.equal(route().mode, 'home');

  // Menu -> Parent / Teacher summary, Copy, rapid double-tap Reset -> returns to clean Home (0/50)
  click('menu');
  click('report');
  assert.match(text('dialog'), /Practice before Zoom class/);
  click('copyReport');
  assert.equal(copied.length, 1);
  assert.match(copied[0], /Ready to debate/);
  click('resetAll', 1);
  assert.match(button('resetAll').textContent, /Tap again/);
  click('resetAll', 2);
  assert.equal(getSaved().solved.student.length, 0);
  assert.equal(route().mode, 'home');
  assert.equal(text('.counter'), '0 / 50');

  // Jump via Menu -> Days -> Day 9 -> Slow down (Set 45, Student-led)
  click('menu'); click('days');
  click('day8'); click('topic44');
  assert.equal(route().index, 44);
  assert.match(text('.learner .english'), /speak/);
  click('menu'); click('swap');
  assert.equal(route().role, 'teacher');
  assert.match(text('.learner .english'), /There are/);
  a.fail();
  click('model'); await settle();
  assert.match(text('#notice'), /Couldn’t play/);
  a.close();
  console.log('PASS 10-Day Stamp Board Home, role toggle, day jump, Slow toggle, Parent/Teacher & rapid 2-tap reset');
}

async function recordingsAndEdgeCases() {
  const a = setup();
  const { w, click, button, heard, rates, revoked, stream, stopped, text, hold, finishClip, setShort, setStall } = a;
  let requests = 0;
  w.navigator.mediaDevices = { getUserMedia: async () => { requests++; return stream; } };

  // Enable Slow (0.8x) from Home Menu, then start Day 1
  click('menu'); click('slow'); click('close');
  click('continueHome');
  click('answer0');
  assert.equal(requests, 0);

  // Start Listen -> Pause -> rapid Resume (detail=2) -> Pause -> immediately click Record
  hold(true);
  click('model');
  await tick();
  assert.equal(button('model').textContent.trim(), 'Pause');
  click('model', 1);
  assert.equal(button('model').textContent.trim(), 'Resume');
  click('model', 2);
  assert.equal(button('model').textContent.trim(), 'Pause');
  click('model', 1);
  const heardCountBeforeRecord = heard.length;

  click('record');
  await settle();
  assert(button('stop') && button('cancel') && button('model').disabled && a.el('#meter'));
  assert.equal(heard.length, heardCountBeforeRecord, 'Teacher voice must NOT play when clicking Record');

  // Stop -> auto-plays ONLY learner voice (blob:test1) at 1.0x even when Slow mode is on
  hold(false);
  click('stop');
  await settle();
  assert.equal(heard.length, heardCountBeforeRecord + 1);
  assert.equal(heard[heard.length - 1], 'blob:test1');
  assert.equal(rates[rates.length - 1], 1);
  assert(stopped() > 0);

  // Play my voice -> switch directly to Listen -> never two Pause/Stop buttons at once
  hold(true);
  click('mine');
  await tick();
  assert.equal(button('mine').textContent.trim(), 'Stop');
  click('model');
  await tick();
  assert.equal(button('model').textContent.trim(), 'Pause');
  assert.equal(button('mine').textContent.trim(), 'Play my voice');
  finishClip();
  hold(false);
  await settle();

  // Cancel mid-re-record preserves prior take; short take preserves prior take
  click('record'); await settle(); click('cancel');
  assert(button('mine') && !revoked.includes('blob:test1'));
  setShort(true);
  click('record'); await settle(); click('stop'); await settle();
  assert.match(text('#notice'), /short/i);
  assert(button('mine'));
  setShort(false);

  // Clicking Home mid-recording releases mic stream and revokes previous take cleanly
  const stopsBeforeHome = stopped();
  click('record'); await settle();
  click('home');
  assert(stopped() > stopsBeforeHome, 'Home releases active mic tracks');
  assert(revoked.includes('blob:test1'), 'Home revokes take blob URL');

  // Return to Day 1 -> stalled MediaRecorder.onstop -> Cancel recovers cleanly
  click('openDay0');
  click('answer0');
  setStall(true);
  click('record'); await settle(); click('stop');
  assert(button('cancel'));
  click('cancel');
  assert(button('record') && button('next'));
  setStall(false);

  // Denied mic permission & late getUserMedia resolution after Cancel
  w.navigator.mediaDevices = { getUserMedia: async () => { throw new w.DOMException('off', 'NotAllowedError'); } };
  click('record'); await settle();
  assert.match(text('#notice'), /off/);

  let resolveLate;
  const beforeStops = stopped();
  w.navigator.mediaDevices = { getUserMedia: () => new Promise(r => { resolveLate = r; }) };
  click('record'); click('cancel'); resolveLate(stream); await settle();
  assert(stopped() > beforeStops);

  assert(!w.localStorage.getItem(key).includes('blob:'));
  a.close();
  console.log('PASS all pause/record/cancel/home-cleanup/rapid-tap/stall/rate/privacy edge cases');
}

(async () => {
  await homeAndMenu();
  await recordingsAndEdgeCases();
  await allQuestions();
})().catch(err => {
  console.error(err);
  process.exit(1);
});
