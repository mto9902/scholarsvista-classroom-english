'use strict';

const $ = id => document.getElementById(id);
const sound = new Sound();
const mic = new Microphone();
const storageKey = 'scholarsvista.g6.dialogues.v3';
const roles = { student: 'Student', teacher: 'Teacher' };
const korean = { student: '학생', teacher: '선생님' };
const daySize = 5;
const days = lessons.length / daySize;
const units = window.dayUnits || Array.from({ length: days }, (_, i) => 'Day ' + (i + 1));
const stampUnits = [
  'Warm-up', 'Input', 'Practice', 'Practice', 'Output',
  'Output', 'Closure', 'Zoom', 'Student-led', 'Student-led'
];
const validIndex = n => Number.isInteger(n) && n >= 0 && n < lessons.length;

let saved = {};
try { saved = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch {}
const solved = {};
const tricky = {};
for (const role of Object.keys(roles)) {
  const sItems = saved.solved?.[role];
  const tItems = saved.tricky?.[role];
  solved[role] = new Set(Array.isArray(sItems) ? sItems.filter(validIndex) : []);
  tricky[role] = new Set(Array.isArray(tItems) ? tItems.filter(validIndex) : []);
}

let state;
let playback = null;   // null | { kind: 'model' | 'mine', n, role, paused }
let recording = '';    // '' | 'request' | 'live' | 'saving'
let take = '';         // blob: URL of learner's current recording for this exercise
let error = '';
let stored = true;
let keyboard = false;
let seconds = 0;
let silentWarn = false;
let slow = Boolean(saved.slow);
let sheet = '';        // '' | 'menu' | 'days' | 'topics' | 'report'
let dayView = 0;
let confirmReset = false;
let copiedNote = false;
sound.setRate(slow ? 0.82 : 1);

const lesson = () => lessons[state.index];
const part = () => lesson().lines.findIndex(line => line.role === state.role);
const words = () => prompts[state.index][part()];
const day = () => Math.floor(state.index / daySize);
const passed = () => solved[state.role];
const flagged = () => tricky[state.role];
const dayItems = d => Array.from({ length: daySize }, (_, i) => daySize * d + i);
const total = (d, r = state.role) => dayItems(d).filter(i => solved[r].has(i)).length;
const dayTricky = (d, r = state.role) => dayItems(d).filter(i => tricky[r].has(i));
const other = () => (state.role === 'student' ? 'teacher' : 'student');
const clipUrl = (index, n) => './assets/audio/' + String(index + 1).padStart(2, '0') + '-' + n + '.mp3';
const icon = name => '<img alt="" src="./assets/icons/' + name + '.svg">';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const button = (act, text, cls = '', glyph = '', more = '') =>
  '<button type="button" class="' + cls + '" data-act="' + act + '" ' + more + '>' +
  (glyph ? icon(glyph) : '') + text + '</button>';

function nextUnfinished(r = state.role) {
  for (let i = 0; i < lessons.length; i++) {
    if (!solved[r].has(i)) return i;
  }
  return 0;
}

function dayFirstTarget(d, r = state.role) {
  const first = dayItems(d).find(i => !solved[r].has(i));
  return first !== undefined ? first : d * daySize;
}

function prefetchAround(index) {
  const next = (index + 1) % lessons.length;
  sound.preload([
    clipUrl(index, 0), clipUrl(index, 1),
    clipUrl(next, 0), clipUrl(next, 1)
  ]);
}

function homeState(role = 'student') {
  return { index: nextUnfinished(role), role, order: [0, 1, 2], mode: 'home', tried: [], following: null };
}

function question(index, role) {
  const order = [0, 1, 2];
  for (let j = order.length - 1; j > 0; j--) {
    const k = Math.floor(Math.random() * (j + 1));
    [order[j], order[k]] = [order[k], order[j]];
  }
  return { index, role, order, mode: 'choose', tried: [], following: null };
}

function normalizePage(page) {
  if (!page) return null;
  const mode = page.mode === 'listen' ? 'choose' : page.mode;
  return { ...page, mode };
}

function valid(page) {
  return page && validIndex(page.index) && ['teacher', 'student'].includes(page.role)
    && ['home', 'choose', 'correct', 'finish'].includes(page.mode)
    && Array.isArray(page.order) && page.order.slice().sort().join('') === '012'
    && Array.isArray(page.tried)
    && (page.mode !== 'correct' || page.following === null || validIndex(page.following));
}

function save() {
  const { index, role, mode, order, tried, following } = state;
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      index, role, mode, order, tried, following, slow,
      solved: { teacher: [...solved.teacher], student: [...solved.student] },
      tricky: { teacher: [...tricky.teacher], student: [...tricky.student] }
    }));
    stored = true;
  } catch {
    stored = false;
  }
}

function write(page, push = false) {
  state = { ...page, app: storageKey };
  try { history[push ? 'pushState' : 'replaceState'](state, ''); } catch {}
  save();
  prefetchAround(state.mode === 'home' ? nextUnfinished(state.role) : state.index);
}

function update(patch) {
  write({ ...state, ...patch });
  render();
}

function clearTake() {
  if (take) {
    try { URL.revokeObjectURL(take); } catch {}
  }
  take = '';
}

function stopMedia() {
  sound.stop();
  mic.discard();
  playback = null;
  recording = '';
  seconds = 0;
  silentWarn = false;
}

function closeMenu() {
  sheet = '';
  confirmReset = false;
  copiedNote = false;
  const dialog = $('picker');
  if (dialog?.open) dialog.close();
}

function openHome(role = state.role, push = true) {
  closeMenu();
  stopMedia();
  clearTake();
  error = '';
  write(homeState(role), push);
  render();
}

function openExercise(index, role) {
  closeMenu();
  stopMedia();
  clearTake();
  error = '';
  write(question(index, role), true);
  render();
}

window.addEventListener('popstate', e => {
  const next = normalizePage(e.state);
  if (next?.app !== storageKey || !valid(next)) return;
  closeMenu();
  stopMedia();
  error = '';
  if (state.index !== next.index || state.role !== next.role || next.mode !== 'correct') clearTake();
  state = next;
  save();
  prefetchAround(state.mode === 'home' ? nextUnfinished(state.role) : state.index);
  render();
});

function nextIndex(revisit) {
  const items = dayItems(day());
  const current = state.index % daySize;
  const remaining = items.slice(current + 1).concat(items.slice(0, current)).find(i => !passed().has(i));
  if (remaining !== undefined) return remaining;
  if (revisit && current < daySize - 1) return state.index + 1;
  return null;
}

function advance() {
  if (state.mode !== 'correct') return;
  const next = state.following;
  if (next !== null) return openExercise(next, state.role);
  stopMedia();
  clearTake();
  error = '';
  write({ ...state, mode: 'finish' }, true);
  render();
}

function nextDay() {
  for (let j = 1; j <= days; j++) {
    const d = (day() + j) % days;
    const first = dayItems(d).find(i => !passed().has(i));
    if (first !== undefined) return first;
  }
  return 0;
}

// Exclusive playback: model conversation (both lines) OR learner's own voice (never both).
function playModel() {
  if (recording || state.mode === 'finish' || state.mode === 'home') return;
  if (playback?.kind === 'model') {
    if (playback.paused) {
      sound.resume();
      playback = { ...playback, paused: false };
    } else {
      sound.pause();
      playback = { ...playback, paused: true };
    }
    render();
    return;
  }
  stopMedia();
  error = '';
  const clips = lesson().lines.map((line, n) => ({
    n, role: line.role, url: clipUrl(state.index, n)
  }));
  sound.sequence(
    clips,
    item => {
      playback = { kind: 'model', n: item.n, role: item.role, paused: false };
      render();
    },
    () => {
      playback = null;
      render();
    },
    () => {
      playback = null;
      error = 'Couldn’t play the sound. Please try again. · 소리가 나지 않았어요. 다시 눌러 보세요.';
      render();
    },
    slow ? 0.82 : 1
  );
}

function playMine() {
  if (recording || !take || state.mode !== 'correct') return;
  if (playback?.kind === 'mine') {
    sound.stop();
    playback = null;
    render();
    return;
  }
  stopMedia();
  error = '';
  const mineClip = [{ n: part(), role: state.role, url: take }];
  sound.sequence(
    mineClip,
    item => {
      playback = { kind: 'mine', n: item.n, role: item.role, paused: false };
      render();
    },
    () => {
      playback = null;
      render();
    },
    () => {
      playback = null;
      error = 'Couldn’t play your recording. Try recording again. · 녹음을 재생하지 못했어요. 다시 녹음해 보세요.';
      render();
    },
    1 // Learner's own voice always plays at natural 1.0x speed.
  );
}

function choose(code) {
  if (state.mode !== 'choose' || state.tried.includes(code)) return;
  error = '';
  if (code !== 0) {
    update({ tried: [...state.tried, code] });
    return;
  }
  stopMedia();
  const revisit = total(day()) === daySize;
  const struggled = state.tried.length > 0;
  passed().add(state.index);
  if (struggled) flagged().add(state.index);
  else flagged().delete(state.index);
  update({ mode: 'correct', following: nextIndex(revisit) });
}

function updateMeter(norm, silentMs) {
  const meter = $('meter');
  if (meter) {
    const bars = meter.children;
    const heights = [
      Math.max(22, Math.min(100, Math.round(norm * 85 + 15))),
      Math.max(28, Math.min(100, Math.round(norm * 100 + 20))),
      Math.max(20, Math.min(100, Math.round(norm * 75 + 14)))
    ];
    for (let i = 0; i < bars.length; i++) bars[i].style.height = heights[i] + '%';
  }
  const shouldWarn = silentMs >= 3000;
  if (shouldWarn !== silentWarn) {
    silentWarn = shouldWarn;
    $('notice').textContent = silentWarn
      ? 'Can’t hear your mic yet — speak a bit louder or check your microphone. · 마이크 소리가 들리지 않아요.'
      : '';
  }
}

const timer = () => '0:' + String(seconds).padStart(2, '0');

function recordLine() {
  if (recording || state.mode !== 'correct') return;
  stopMedia();
  error = '';
  recording = 'request';
  seconds = 0;
  silentWarn = false;
  render();
  mic.request({
    start() {
      recording = 'live';
      render();
    },
    tick(t) {
      seconds = t;
      if ($('timer')) $('timer').textContent = timer();
    },
    level(norm, silentMs) {
      updateMeter(norm, silentMs);
    },
    ready() {
      clearTake();
      take = mic.url;
      mic.url = '';
      recording = '';
      silentWarn = false;
      // Auto-play ONLY the learner's recorded voice — never ambush with the teacher's voice.
      playMine();
    },
    failed(message) {
      recording = '';
      silentWarn = false;
      error = message + ' ' + (message.includes('short')
        ? '조금 더 길게 말해 보세요.'
        : '녹음 없이도 다음 대화로 갈 수 있어요.');
      render();
    }
  });
}

function stopTake() {
  if (recording !== 'live') return;
  recording = 'saving';
  silentWarn = false;
  render();
  mic.stop();
}

function cancelTake() {
  if (!recording) return;
  stopMedia();
  error = '';
  render();
}

window.addEventListener('pagehide', () => { stopMedia(); clearTake(); });
window.addEventListener('pageshow', e => { if (e.persisted) render(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (recording || playback?.kind === 'mine') {
    stopMedia();
    render();
  } else if (playback && !playback.paused) {
    sound.pause();
    playback = { ...playback, paused: true };
    render();
  }
});

function tileBg(tile) {
  const id = tile - 1;
  const b = id >= 25;
  const x = (b ? [151, 390, 627, 862, 1106] : [162, 397, 621, 862, 1095])[id % 5];
  const y = (b ? [152, 394, 627, 864, 1098] : [146, 387, 625, 854, 1092])[Math.floor((id % 25) / 5)];
  const offset = coord => ((coord - 110) / (1254 - 220) * 100).toFixed(4) + '%';
  return {
    image: "url('./assets/cues-" + (b ? 'b' : 'a') + ".png')",
    position: offset(x) + ' ' + offset(y)
  };
}

function drawScene(pose, score) {
  const scene = $('scene');
  scene.className = 'scene ' + pose;
  const board = scene.firstElementChild;
  if (score) {
    board.className = 'board score';
    board.removeAttribute('style');
    board.textContent = score;
    scene.setAttribute('aria-label', pose === 'done' ? 'Teacher and student celebrating' : 'Teacher and student at the blackboard');
    return;
  }
  const bg = tileBg(lesson().tile);
  board.className = 'board';
  board.textContent = '';
  board.style.backgroundImage = bg.image;
  board.style.backgroundPosition = bg.position;
  scene.setAttribute('aria-label', (pose === 'teacher' ? 'Teacher' : 'Student') + ' speaking. ' + lesson().topic + '.');
}

function renderHome() {
  const doneCount = passed().size;
  const targetIdx = nextUnfinished(state.role);
  const activeDay = Math.floor(targetIdx / daySize);
  const bg = tileBg(lessons[targetIdx].tile);
  const headline = doneCount === lessons.length
    ? 'All 50 done!'
    : doneCount + ' of 50 done';
  const ctaLabel = doneCount === 0
    ? 'Start Day 1'
    : doneCount === lessons.length
      ? 'Practice Day 1'
      : 'Continue Day ' + (activeDay + 1);

  const cards = [];
  for (let d = 0; d < days; d++) {
    const cnt = total(d);
    const isDone = cnt === daySize;
    const isCurrent = !isDone && d === activeDay && doneCount < lessons.length;
    let dots = '';
    for (let k = 0; k < daySize; k++) {
      dots += '<i' + (k < cnt ? ' class="filled"' : '') + '></i>';
    }
    const label = stampUnits[d] || units[d];
    const aria = 'Day ' + (d + 1) + ', ' + label + ', ' + cnt + ' of ' + daySize + ' done';
    cards.push(
      '<button type="button" class="stampCard' + (isDone ? ' done' : '') + (isCurrent ? ' current' : '') + '"' +
        ' data-act="openDay' + d + '" aria-label="' + esc(aria) + '">' +
        '<span class="stampDay">Day ' + (d + 1) + '</span>' +
        '<span class="dots" aria-hidden="true">' + dots + '</span>' +
        '<span class="stampUnit">' + esc(label) + '</span>' +
      '</button>'
    );
  }

  return '<div class="homeHead">' +
      '<div class="homeLead">' +
        '<div class="scene compact' + (doneCount === lessons.length ? ' done' : '') + '" aria-hidden="true">' +
          '<div class="board" style="background-image:' + bg.image + ';background-position:' + bg.position + '"></div>' +
        '</div>' +
        '<div class="homeCopy">' +
          '<h1 id="homeTitle">' + headline + '</h1>' +
          '<p lang="ko">하루 5세트 · 10일 학습표</p>' +
        '</div>' +
      '</div>' +
      '<div class="homeControls">' +
        '<div class="roleToggle" role="group" aria-label="Practice role">' +
          button('role_student', 'Student', 'roleBtn' + (state.role === 'student' ? ' on' : ''), '', 'aria-pressed="' + (state.role === 'student') + '"') +
          button('role_teacher', 'Teacher', 'roleBtn' + (state.role === 'teacher' ? ' on' : ''), '', 'aria-pressed="' + (state.role === 'teacher') + '"') +
        '</div>' +
        button('continueHome', ctaLabel, 'homeCta', 'play') +
      '</div>' +
    '</div>' +
    '<div class="stampGrid">' + cards.join('') + '</div>';
}

// Both roles always show English and Korean cleanly — zero hidden links or layout jumps.
function dialogue() {
  const complete = state.mode === 'correct';
  return lesson().lines.map((line, n) => {
    const mine = n === part();
    const speaking = playback?.n === n && !playback.paused;
    let englishHtml;
    if (mine && !complete) {
      const gap = '<span class="blank" role="img" aria-label="missing words"></span>';
      englishHtml = esc(line.en).replace(esc(words()[0]), gap);
    } else {
      englishHtml = esc(line.en);
    }
    const label = roles[line.role] + (mine ? ' (you)' : '');
    return '<div class="turn' + (mine ? ' learner' : '') + (speaking ? ' active' : '') + '">' +
      '<span class="who">' + (speaking ? icon('volume-2') : '') + '<span>' + label + '</span></span>' +
      '<div class="speech"><div class="english"><span' + (mine && complete ? ' class="highlight"' : '') + '>' + englishHtml + '</span></div>' +
      '<p lang="ko">' + esc(line.ko) + '</p></div></div>';
  }).join('');
}

function instruction(en, ko, correct = false) {
  return '<h1 id="prompt">' + (correct ? icon('check') : '') + en + '</h1><p lang="ko">' + ko + '</p>';
}

// Single fixed Listen button attached directly to the dialogue — never teleports or duplicates.
function listenBar() {
  if (state.mode === 'finish' || state.mode === 'home') return '';
  if (playback?.kind === 'model') {
    return playback.paused
      ? button('model', 'Resume', 'listenBtn dark', 'play')
      : button('model', 'Pause', 'listenBtn dark', 'pause');
  }
  const label = slow ? 'Listen (0.8×)' : 'Listen';
  return button('model', label, 'listenBtn', 'volume-2', recording ? 'disabled' : '');
}

function exerciseView() {
  const who = state.role;
  const name = korean[who];
  const view = { prompt: '', buttons: '' };

  if (state.mode === 'finish') {
    const all = passed().size === lessons.length;
    const tomorrow = Math.floor(nextDay() / daySize) + 1;
    const reviewList = dayTricky(day());
    const hasReview = reviewList.length > 0;
    const koLine = all
      ? name + ' 역할로 대화 50개를 모두 완성했어요!'
      : hasReview
        ? name + ' 역할로 오늘의 대화 5개를 마쳤어요. 헷갈린 ' + reviewList.length + '개를 다시 연습해 볼까요?'
        : name + ' 역할로 오늘의 대화 5개를 모두 완성했어요! 반대 역할도 해 보세요.';
    view.prompt = instruction(all ? 'You finished all 50 conversations!' : 'Day ' + (day() + 1) + ' complete!', koLine);
    const swapBtn = button(all ? 'other' : 'otherDay', 'Be the ' + other(), 'choice' + (all && !hasReview ? ' dark' : ''), 'switch');
    const nextDayBtn = all
      ? button('home', '10-day board', 'choice', 'calendar')
      : button('tomorrow', 'Start day ' + tomorrow, 'choice' + (hasReview ? '' : ' dark'), 'play');
    const reviewBtn = hasReview ? button('review', 'Review tricky (' + reviewList.length + ')', 'choice dark', 'reload') : '';
    view.buttons = hasReview ? (reviewBtn + swapBtn + nextDayBtn) : (swapBtn + nextDayBtn);
    return view;
  }

  if (state.mode === 'choose') {
    const retry = state.tried.length > 0;
    view.prompt = instruction(
      retry ? 'Try another phrase.' : 'Listen and fill in the blank.',
      retry ? '다른 표현을 골라 보세요.' : '대화를 듣고 빈칸에 알맞은 말을 골라 보세요.'
    );
    view.buttons = state.order.map(id => {
      const miss = state.tried.includes(id);
      return button('answer' + id, esc(words()[id]), 'choice' + (miss ? ' miss' : ''), '', miss ? 'disabled' : '');
    }).join('');
    return view;
  }

  // Phase 2: Answered — record your line & continue.
  if (recording === 'request') {
    view.prompt = instruction('Allow the microphone.', '마이크 사용을 허용해 주세요.');
    view.buttons = button('cancel', 'Cancel', 'choice', 'close');
    return view;
  }
  if (recording === 'live') {
    view.prompt = instruction('Say the yellow line now.', '노란색 문장을 다 말하면 정지를 누르세요.');
    view.buttons =
      button('stop', 'Stop <span id="timer">' + timer() + '</span><span class="meter" id="meter" aria-hidden="true"><i></i><i></i><i></i></span>', 'choice dark', 'stop-solid') +
      button('cancel', 'Cancel', 'choice', 'close');
    return view;
  }
  if (recording === 'saving') {
    view.prompt = instruction('Saving your voice…', '목소리를 다듬고 있어요.');
    view.buttons =
      button('saving', 'Saving…', 'choice', '', 'disabled') +
      button('cancel', 'Cancel', 'choice', 'close');
    return view;
  }

  const nextLabel = state.following === null
    ? 'Finish day'
    : state.following === state.index + 1 ? 'Next' : 'Go to ' + (state.following % daySize + 1) + ' / 5';
  const nextBtn = button('next', nextLabel + icon('chevron-right'), 'choice' + (take || error ? ' dark' : ''));

  if (take) {
    const playingMine = playback?.kind === 'mine';
    view.prompt = playingMine
      ? instruction('Hear your voice.', '녹음한 내 목소리를 들어 보세요.')
      : instruction('Hear your voice, or go next.', '내 목소리를 다시 듣거나 다음으로 넘어가세요.', true);
    const mineBtn = playingMine
      ? button('mine', 'Stop', 'choice dark', 'stop-solid')
      : button('mine', 'Play my voice', 'choice', 'play');
    view.buttons = mineBtn + button('record', 'Record again', 'choice', 'mic') + nextBtn;
  } else {
    view.prompt = error
      ? instruction('Read the yellow line aloud.', '노란색 문장을 소리 내어 읽어 보세요.')
      : instruction('Correct! Record your line.', '정답이에요! 노란색 문장을 녹음해 보세요.', true);
    view.buttons = button('record', error ? 'Try recording' : 'Record', 'choice' + (error ? '' : ' dark'), 'mic') + nextBtn;
  }
  return view;
}

function setMarkup(id, html) {
  const el = $(id);
  if (el._html !== html) {
    el.innerHTML = html;
    el._html = html;
  }
}

function render() {
  const active = document.activeElement?.dataset?.act;
  const dialog = $('picker');
  const isHome = state.mode === 'home';
  const done = state.mode === 'finish';

  const leftBar = isHome
    ? '<span class="brand">Classroom English</span>'
    : button('home', 'Home', 'key homeKey', 'chevron-left');
  const centerBar = isHome
    ? passed().size + ' / ' + lessons.length
    : 'Day ' + (day() + 1) + (done ? '' : ' · ' + (state.index % daySize + 1) + ' / 5');
  setMarkup('bar',
    leftBar +
    '<div class="counter">' + centerBar + '</div>' +
    '<div class="tools">' + button('menu', 'Menu', 'key', 'menu') + '</div>'
  );

  $('home').hidden = !isHome;
  $('scene').hidden = isHome;
  $('script').hidden = isHome;
  $('listen').hidden = isHome;
  $('task').hidden = isHome;
  $('notice').hidden = isHome;

  if (isHome) {
    setMarkup('home', renderHome());
  } else {
    const pose = done
      ? 'done'
      : playback?.role || (recording ? state.role : (state.mode === 'correct' ? state.role : lesson().lines[0].role));
    drawScene(pose, done ? '5 / 5' : '');
    if (!playback && !done) $('scene').setAttribute('aria-label', lesson().topic + '. Teacher and student in class.');

    setMarkup('script', done ? '' : dialogue());
    setMarkup('listen', listenBar());
    const view = exerciseView();
    setMarkup('instruction', view.prompt);
    setMarkup('actions', view.buttons);
    $('notice').textContent = error || (silentWarn
      ? 'Can’t hear your mic yet — speak a bit louder or check your microphone. · 마이크 소리가 들리지 않아요.'
      : (stored ? '' : 'Progress stays in this tab only.'));
  }

  if (sheet) {
    showMenu();
    return;
  }
  if (dialog.open) dialog.close();
  if (keyboard && (!document.activeElement || document.activeElement === document.body || document.activeElement.disabled)) {
    const same = active && document.querySelector('button[data-act="' + active + '"]:enabled');
    const target = same || (isHome ? $('home').querySelector('.homeCta') : ($('actions').querySelector('button:enabled') || $('listen').querySelector('button:enabled')));
    target?.focus({ preventScroll: true });
  }
}

function buildSummaryText() {
  const lines = [
    'ScholarsVista G6 Classroom English — Practice Summary',
    'Student role: ' + solved.student.size + ' / 50  |  Teacher role: ' + solved.teacher.size + ' / 50'
  ];
  const items = [];
  for (const r of ['student', 'teacher']) {
    for (const idx of tricky[r]) {
      const l = lessons[idx];
      const line = l.lines.find(x => x.role === r);
      items.push('- Day ' + (Math.floor(idx / daySize) + 1) + ' (' + roles[r] + ') ' + l.topic + ': "' + line.en + '"');
    }
  }
  if (items.length) {
    lines.push('', 'Expressions to reinforce before Zoom class:');
    lines.push(...items.slice(0, 8));
  } else {
    lines.push('', 'No tricky lines flagged.');
  }
  return lines.join('\n');
}

function openSheet(nextSheet, nextDayView = day()) {
  stopMedia();
  confirmReset = false;
  copiedNote = false;
  sheet = nextSheet;
  dayView = nextDayView;
  render();
}

function row(id, label, value = '', glyph = 'chevron-right', selected = false) {
  return button(id, '<span>' + label + '</span><span>' + value + (glyph ? icon(glyph) : '') + '</span>', 'row' + (selected ? ' current' : ''));
}

function renderReport() {
  const sCount = solved.student.size;
  const tCount = solved.teacher.size;
  let cells = '';
  for (let d = 0; d < days; d++) {
    const s = total(d, 'student');
    const t = total(d, 'teacher');
    cells += '<div class="dayCell' + (s === 5 && t === 5 ? ' done' : '') + '"><b>D' + (d + 1) + '</b><span>S ' + s + ' · T ' + t + '</span></div>';
  }
  const flagItems = [];
  for (const r of ['student', 'teacher']) {
    for (const idx of tricky[r]) flagItems.push({ idx, role: r });
  }
  let trickyHtml = '<p class="reportEmpty">No tricky lines flagged yet. · 아직 헷갈린 문장이 없어요.</p>';
  if (flagItems.length) {
    trickyHtml = flagItems.slice(0, 5).map(({ idx, role }) => {
      const l = lessons[idx];
      return row('jump_' + role + '_' + idx, esc(l.topic), 'D' + (Math.floor(idx / daySize) + 1) + ' · ' + roles[role], 'chevron-right');
    }).join('');
  }
  return '<div class="reportTotals"><div><b>Student</b><span>' + sCount + ' / 50</span></div><div><b>Teacher</b><span>' + tCount + ' / 50</span></div></div>' +
    '<div class="dayGrid">' + cells + '</div>' +
    '<div class="reportLabel">Practice before Zoom class</div>' +
    '<div class="reportList">' + trickyHtml + '</div>' +
    '<div class="reportActions">' +
      row('copyReport', copiedNote ? 'Copied summary!' : 'Copy note for parent / teacher', '', copiedNote ? 'check' : 'book-open') +
      row('resetAll', confirmReset ? 'Tap again to clear all progress' : 'Reset progress', '', 'reload', confirmReset) +
    '</div>';
}

function showMenu() {
  const dialog = $('picker');
  const isHome = state.mode === 'home';
  let title = 'Menu';
  let body = '';
  let backTarget = '';

  if (sheet === 'menu') {
    body = isHome
      ? (
          row('days', 'Browse all topics', roles[state.role]) +
          row('slow', 'Slow audio (0.8×)', slow ? 'On' : 'Off', slow ? 'check' : '', slow) +
          row('report', 'Parent / Teacher', (solved.student.size + solved.teacher.size) + ' / 100', 'book-open')
        )
      : (
          row('days', 'Choose a day', 'Day ' + (day() + 1) + ' · ' + units[day()]) +
          row('swap', 'Be the ' + other(), 'Now: ' + roles[state.role], 'switch') +
          row('slow', 'Slow audio (0.8×)', slow ? 'On' : 'Off', slow ? 'check' : '', slow) +
          row('retry', state.mode === 'finish' ? 'Repeat day' : 'Try this one again', '', 'reload') +
          row('report', 'Parent / Teacher', (solved.student.size + solved.teacher.size) + ' / 100', 'book-open')
        );
  } else if (sheet === 'days') {
    title = 'Days · ' + roles[state.role];
    backTarget = 'menu';
    for (let i = 0; i < days; i++) {
      const cnt = total(i);
      const hasFlag = dayTricky(i).length > 0;
      const glyph = cnt === daySize ? (hasFlag ? 'reload' : 'check') : 'chevron-right';
      body += row('day' + i, 'Day ' + (i + 1) + ' · ' + units[i], cnt + ' / 5', glyph, day() === i);
    }
  } else if (sheet === 'report') {
    title = 'Parent / Teacher';
    backTarget = 'menu';
    body = renderReport();
  } else {
    title = 'Day ' + (dayView + 1) + ' · ' + units[dayView];
    backTarget = 'days';
    for (const i of dayItems(dayView)) {
      const isTricky = flagged().has(i);
      const isDone = passed().has(i);
      body += row('topic' + i, esc(lessons[i].topic), isTricky ? 'Review' : '',
        isDone ? (isTricky ? 'reload' : 'check') : 'chevron-right', !isHome && i === state.index);
    }
  }

  const backBtn = backTarget ? button('menuBack_' + backTarget, 'Back', 'menuBack', 'chevron-left') : '<span></span>';
  dialog.innerHTML =
    '<div class="dialogHead">' + backBtn + '<h2 id="menuTitle">' + title + '</h2>' +
    button('close', '', '', 'close', 'aria-label="Close"') + '</div>' + body;

  if (!dialog.open) dialog.showModal();
  const selected = dialog.querySelector('.current') || dialog.querySelector('.row');
  selected?.focus({ preventScroll: true });
  selected?.scrollIntoView?.({ block: 'nearest' });
}

const actions = {
  home: () => openHome(state.role, true),
  continueHome: () => openExercise(nextUnfinished(state.role), state.role),
  role_student: () => { if (state.role !== 'student') openHome('student', false); },
  role_teacher: () => { if (state.role !== 'teacher') openHome('teacher', false); },
  menu: () => openSheet('menu'),
  days: () => openSheet('days'),
  report: () => openSheet('report'),
  close: () => { closeMenu(); render(); },
  swap: () => {
    const i = state.mode === 'finish' ? day() * daySize : state.index;
    openExercise(i, other());
  },
  slow: () => {
    slow = !slow;
    sound.setRate(slow ? 0.82 : 1);
    save();
    render();
  },
  retry: () => {
    const i = state.mode === 'finish' ? day() * daySize : state.index;
    openExercise(i, state.role);
  },
  review: () => {
    const list = dayTricky(day());
    if (list.length) openExercise(list[0], state.role);
  },
  otherDay: () => openExercise(day() * daySize, other()),
  copyReport: () => {
    const text = buildSummaryText();
    try { navigator.clipboard?.writeText?.(text); } catch {}
    copiedNote = true;
    render();
  },
  resetAll: () => {
    if (!confirmReset) {
      confirmReset = true;
      render();
      return;
    }
    solved.student.clear();
    solved.teacher.clear();
    tricky.student.clear();
    tricky.teacher.clear();
    slow = false;
    sound.setRate(1);
    openHome('student', true);
  },
  model: playModel,
  mine: playMine,
  record: recordLine,
  stop: stopTake,
  cancel: cancelTake,
  next: advance,
  tomorrow: () => openExercise(nextDay(), state.role),
  other: () => openExercise(0, other())
};

document.addEventListener('pointerdown', () => { keyboard = false; });
document.addEventListener('keydown', e => {
  keyboard = true;
  if (e.key === 'Escape' && !e.repeat) {
    if (sheet) {
      closeMenu();
      render();
    } else if (recording || playback) {
      stopMedia();
      render();
    }
  }
});

// Never drop rapid taps with e.detail > 1 — Pause -> Resume and 2-tap Reset must feel instant.
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b || b.disabled) return;
  const act = b.dataset.act;
  if (/^answer[0-2]$/.test(act)) choose(Number(act.slice(-1)));
  else if (/^openDay\d+$/.test(act)) openExercise(dayFirstTarget(Number(act.slice(7))), state.role);
  else if (/^day\d+$/.test(act)) openSheet('topics', Number(act.slice(3)));
  else if (/^topic\d+$/.test(act)) openExercise(Number(act.slice(5)), state.role);
  else if (/^menuBack_(menu|days)$/.test(act)) openSheet(act.slice(9), dayView);
  else if (/^jump_(student|teacher)_(\d+)$/.test(act)) {
    const [, r, idx] = act.match(/^jump_(student|teacher)_(\d+)$/);
    openExercise(Number(idx), r);
  } else {
    actions[act]?.();
  }
});

$('picker').addEventListener('cancel', e => {
  e.preventDefault();
  closeMenu();
  render();
});

$('picker').addEventListener('click', e => {
  if (e.target !== $('picker')) return;
  const r = e.target.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
    closeMenu();
    render();
  }
});

function start() {
  const fromHistory = normalizePage(history.state);
  if (fromHistory?.app === storageKey && valid(fromHistory)) {
    state = fromHistory;
    prefetchAround(state.mode === 'home' ? nextUnfinished(state.role) : state.index);
  } else {
    const initialRole = ['student', 'teacher'].includes(saved.role) ? saved.role : 'student';
    write(homeState(initialRole));
  }
  render();
}
start();
