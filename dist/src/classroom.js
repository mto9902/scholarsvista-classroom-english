'use strict';

const $ = id => document.getElementById(id);
const sound = new Sound();
const mic = new Microphone();
const storageKey = 'scholarsvista.g6.dialogues.v3';
const roles = {student:'Student', teacher:'Teacher'};
const korean = {student:'학생', teacher:'선생님'};
const daySize = 5;
const days = lessons.length / daySize;
const units = window.dayUnits || Array.from({length:days}, (_,i)=>'Day '+(i+1));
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

let state, audio = null, recording = '', take = '', error = '', stored = true;
let afterClose = null, moving = false, keyboard = false, seconds = 0;
let slow = Boolean(saved.slow);
let speechCheck = null, silentWarn = false, confirmReset = false, copiedNote = false;
sound.setRate(slow ? 0.82 : 1);

const lesson = () => lessons[state.index];
const part = () => lesson().lines.findIndex(line => line.role === state.role);
const words = () => prompts[state.index][part()];
const day = () => Math.floor(state.index / daySize);
const passed = () => solved[state.role];
const flagged = () => tricky[state.role];
const dayItems = d => Array.from({length:daySize}, (_,i) => daySize*d+i);
const total = (d, r = state.role) => dayItems(d).filter(i => solved[r].has(i)).length;
const dayTricky = (d, r = state.role) => dayItems(d).filter(i => tricky[r].has(i));
const other = () => state.role === 'student' ? 'teacher' : 'student';
const icon = name => '<img alt="" src="./assets/icons/'+name+'.svg">';
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button = (act,text,cls='',glyph='',more='') =>
  '<button type="button" class="'+cls+'" data-act="'+act+'" '+more+'>'+
  (glyph ? icon(glyph) : '')+text+'</button>';

const CONTRACTIONS = {
  "i'm":"i am","i've":"i have","i'd":"i would","i'll":"i will",
  "it's":"it is","that's":"that is","what's":"what is","how's":"how is",
  "let's":"let us","we'll":"we will","here's":"here is","don't":"do not",
  "doesn't":"does not","can't":"cannot","won't":"will not","you've":"you have",
  "one":"1","two":"2","three":"3","four":"4","five":"5",
  "seventeen":"17","twenty-five":"25","sixty-eight":"68"
};
const STOP_WORDS = new Set([
  'a','an','the','to','of','in','on','at','for','and','or','but','is','am','are',
  'it','i','we','you','my','your','our','his','her','this','that','be','do','so',
  'as','by','if','yes','okay','sure','well','please','thank'
]);

function normalizeTokens(str) {
  const clean = String(str || '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”.,?!:;/()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];
  const raw = clean.split(' ');
  const out = [];
  for (const tok of raw) {
    const mapped = CONTRACTIONS[tok];
    if (mapped) out.push(...mapped.split(' '));
    else if (tok.includes('-')) out.push(...tok.split('-').filter(Boolean));
    else out.push(tok);
  }
  return out;
}

function evaluateSpeech(targetEn, keyPhrase, heardText) {
  const heardTokens = new Set(normalizeTokens(heardText));
  if (!heardTokens.size) return null;
  const keyTokens = normalizeTokens(keyPhrase).filter(w => !STOP_WORDS.has(w));
  const keyHits = keyTokens.filter(w => heardTokens.has(w)).length;
  const matchedKey = keyTokens.length > 0 && keyHits >= Math.ceil(keyTokens.length * 0.6);

  const rawWords = targetEn.match(/[A-Za-z’'-]+/g) || [];
  let contentTotal = 0, contentHits = 0;
  const missed = [];
  const seenMissed = new Set();
  for (const w of rawWords) {
    const norms = normalizeTokens(w);
    const meaningful = norms.filter(t => t.length >= 4 && !STOP_WORDS.has(t));
    if (!meaningful.length) continue;
    contentTotal++;
    const ok = meaningful.every(t => heardTokens.has(t));
    if (ok) contentHits++;
    else {
      const bare = w.replace(/^['’]+|['’]+$/g, '');
      const key = bare.toLowerCase();
      if (bare.length >= 4 && !seenMissed.has(key)) {
        seenMissed.add(key);
        missed.push(bare);
      }
    }
  }
  const ratio = contentTotal ? contentHits / contentTotal : 1;
  return { matchedKey, ratio, missed: missed.slice(0, 3) };
}

// Visiting a conversation starts a fresh question. History stores the exact options
// and tries for Back and Forward. Never put a take or a live permission in history.
function question(index,role) {
  const order = [0,1,2];
  for (let j=order.length-1;j>0;j--) {
    const k = Math.floor(Math.random()*(j+1));
    [order[j],order[k]]=[order[k],order[j]];
  }
  return {index,role,order,mode:'listen',tried:[],koHint:false,replays:0,depth:0,sheet:'',dayView:0};
}
function valid(page) {
  return page && validIndex(page.index) && ['teacher','student'].includes(page.role)
    && ['listen','choose','correct','finish'].includes(page.mode)
    && Array.isArray(page.order) && page.order.slice().sort().join('')==='012'
    && Array.isArray(page.tried)
    && (page.mode!=='correct' || page.following===null || validIndex(page.following));
}
function save() {
  const {index,role,mode,order,tried,following,koHint,replays} = state;
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      index,role,mode,order,tried,following,
      koHint:Boolean(koHint),replays:replays||0,slow,
      solved:{teacher:[...solved.teacher],student:[...solved.student]},
      tricky:{teacher:[...tricky.teacher],student:[...tricky.student]}
    }));
    stored = true;
  } catch {stored=false;}
}
function write(page,push=false) {
  state={koHint:false,replays:0,...page,app:storageKey,level:push ? state.level+1 : page.level || 0};
  history[push ? 'pushState' : 'replaceState'](state,'');
  save();
}
function update(patch) {
  write({...state,...patch});
  render();
}
function release() {
  if(take) URL.revokeObjectURL(take);
  take='';
  speechCheck=null;
}
function interrupt() {
  sound.stop();
  mic.discard();
  audio=null;
  recording=error='';
  silentWarn=false;
}
function openExercise(index,role,play=false) {
  interrupt();
  release();
  write(question(index,role),true);
  if (play) playConversation();
  else render();
}
function back(n=1) {
  if (moving || state.level<n) return;
  moving=true;
  history.go(-n);
}
window.addEventListener('popstate',e=>{
  if (e.state?.app!==storageKey || !valid(e.state)) return;
  interrupt();
  confirmReset=false;
  copiedNote=false;
  if(state.index!==e.state.index || state.role!==e.state.role || e.state.mode!=='correct') release();
  state={koHint:false,replays:0,...e.state};
  moving=false;
  const callback=afterClose;
  afterClose=null;
  save();
  render();
  if (callback && !state.sheet) callback();
});
function nextIndex(revisit) {
  const items=dayItems(day()), current=state.index % daySize;
  const remaining=items.slice(current+1).concat(items.slice(0,current)).find(i=>!passed().has(i));
  if(remaining!==undefined) return remaining;
  if(revisit && current<daySize-1) return state.index+1;
  return null;
}
function advance() {
  if (state.mode!=='correct') return;
  const next=state.following;
  if(next!==null) return openExercise(next,state.role,true);
  interrupt();
  release();
  write({...state,mode:'finish'},true);
  render();
}
function nextDay() {
  for(let j=1;j<=days;j++) {
    const d=(day()+j)%days;
    const first=dayItems(d).find(i=>!passed().has(i));
    if(first!==undefined) return first;
  }
  return 0;
}

// Every playback traverses the original two lines in their original order.
// The only substitution allowed is the learner's recorded part in their own mix.
function playConversation(mine=false) {
  if (recording || (mine && !take)) return;
  error='';
  if (!mine && state.mode==='choose') {
    write({...state,replays:(state.replays||0)+1});
  }
  const clips=lesson().lines.map((line,n)=>({
    n,mine,role:line.role,
    url:mine && n===part() ? take : './assets/audio/'+String(state.index+1).padStart(2,'0')+'-'+n+'.mp3'
  }));
  sound.sequence(clips,item=>{
    audio=item;
    render();
  },()=>{
    audio=null;
    if (state.mode==='listen') update({mode:'choose'});
    else render();
  },()=>{
    audio=null;
    error='Couldn’t play the sound. Try again or use the Korean clue. · 소리가 나지 않으면 우리말 뜻을 보고 풀어 보세요.';
    if(state.mode==='listen') update({mode:'choose',koHint:true});
    else update({koHint:true});
  });
}
function playWord(word) {
  if (recording) return;
  if (sound.speakWord(word)) return;
  const prevRate = sound.rate;
  sound.setRate(0.78);
  const clip = [{
    n: part(), mine: false, role: state.role,
    url: './assets/audio/' + String(state.index + 1).padStart(2, '0') + '-' + part() + '.mp3'
  }];
  sound.sequence(clip, item => { audio = item; render(); }, () => {
    sound.setRate(prevRate);
    audio = null;
    render();
  }, () => {
    sound.setRate(prevRate);
    audio = null;
    render();
  });
}
function choose(code) {
  if (state.mode!=='choose' || state.tried.includes(code)) return;
  interrupt();
  if(code!==0) {
    update({tried:[...state.tried,code],koHint:true});
    return;
  }
  const revisit=total(day())===daySize;
  const struggled=state.tried.length>0 || Boolean(state.koHint);
  passed().add(state.index);
  if (struggled) flagged().add(state.index);
  else flagged().delete(state.index);
  update({mode:'correct',following:nextIndex(revisit)});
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
function recordLine() {
  if(recording || state.mode!=='correct') return;
  interrupt();
  recording='request';
  seconds=0;
  silentWarn=false;
  render();
  mic.request({
    start(){recording='live';render();},
    tick(t){seconds=t;if($('timer')) $('timer').textContent=timer();},
    level(norm, silentMs){updateMeter(norm, silentMs);},
    ready(meta){
      release();
      take=mic.url;
      mic.url='';
      recording='';
      silentWarn=false;
      const lineEn = lesson().lines[part()].en;
      speechCheck = meta?.heard ? evaluateSpeech(lineEn, words()[0], meta.heard) : null;
      playConversation(true);
    },
    failed(message){
      recording='';
      silentWarn=false;
      error=message+' '+(message.includes('short') ?
        '조금 더 길게 말해 보세요.' : '녹음 없이도 다음 대화로 갈 수 있어요.');
      render();
    }
  });
}
const timer = () => '0:'+String(seconds).padStart(2,'0');
function stopTake() {
  if(recording!=='live') return;
  recording='saving';
  silentWarn=false;
  render();
  mic.stop();
}
window.addEventListener('pagehide',()=>{interrupt();release();});
window.addEventListener('pageshow',e=>{if(e.persisted)render();});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden) return;
  if(recording){interrupt();render();}
  else if(audio){sound.pause();render();}
});

function drawScene(pose, score) {
  const scene = $('scene');
  scene.className = 'scene '+pose;
  const board = scene.firstElementChild;
  if (score) {
    board.className = 'board score';
    board.removeAttribute('style');
    board.textContent = score;
    scene.setAttribute('aria-label',pose === 'done'?'Teacher and student celebrating':'Teacher and student at the blackboard');
    return;
  }
  const id = lesson().tile - 1;
  const b = id >= 25;
  const x = (b?[151,390,627,862,1106]:[162,397,621,862,1095])[id%5];
  const y = (b?[152,394,627,864,1098]:[146,387,625,854,1092])[Math.floor((id%25)/5)];
  const offset = coord => ((coord-110)/(1254-220)*100).toFixed(4)+'%';
  board.className = 'board';
  board.textContent = '';
  board.style.backgroundImage = 'url("./assets/cues-'+(b?'b':'a')+'.png")';
  board.style.backgroundPosition = offset(x)+' '+offset(y);
  scene.setAttribute('aria-label', (pose==='teacher'?'Teacher':'Student')+' speaking. '+lesson().topic+'.');
}

function highlightWithCues(englishText) {
  if (!speechCheck?.missed?.length) return esc(englishText);
  const missSet = new Set(speechCheck.missed.map(w => w.toLowerCase()));
  return englishText.replace(/[A-Za-z’'-]+/g, token => {
    const bare = token.replace(/^['’]+|['’]+$/g, '');
    if (missSet.has(bare.toLowerCase())) {
      missSet.delete(bare.toLowerCase());
      return '<button type="button" class="wordCue" data-act="word" data-word="'+esc(bare)+'">'+esc(token)+'</button>';
    }
    return esc(token);
  });
}

// Both roles always stay on the same page, including when the student speaks first.
function dialogue() {
  const complete=state.mode==='correct';
  const showLearnerKo = complete || state.koHint || state.tried.length>0 || (state.replays||0)>=2 || Boolean(error);
  return lesson().lines.map((line,n)=>{
    const mine=n===part(), speaking=audio?.n===n;
    let englishHtml;
    if(mine && !complete) {
      const gap='<span class="blank" role="img" aria-label="missing words"></span>';
      englishHtml=esc(line.en).replace(esc(words()[0]),gap);
    } else if (mine && complete) {
      englishHtml=highlightWithCues(line.en);
    } else {
      englishHtml=esc(line.en);
    }
    const koHtml = (!mine || showLearnerKo)
      ? '<p lang="ko">'+esc(line.ko)+'</p>'
      : '<p class="koHidden"><button type="button" class="koPeek" data-act="peek">우리말 보기 · Show Korean</button></p>';
    const label=roles[line.role]+(mine?' (you)':'');
    return '<div class="turn'+(mine?' learner':'')+(speaking?' active':'')+'">'+
      '<span class="who">'+(speaking?icon('volume-2'):'')+'<span>'+label+'</span></span>'+
      '<div class="speech"><div class="english"><span'+(mine&&complete?' class="highlight"':'')+'>'+englishHtml+'</span></div>'+
      koHtml+'</div></div>';
  }).join('');
}
function instruction(en,ko,correct=false) {
  return '<h1 id="prompt">'+(correct?icon('check'):'')+en+'</h1><p lang="ko">'+ko+'</p>';
}
function slowButton() {
  const suggest = !slow && (state.replays >= 2 || state.tried.length >= 2);
  return button('slow', slow ? '0.8× Slow' : 'Slow', 'replay slow'+(slow?' on':'')+(suggest?' suggest':''), '',
    'aria-pressed="'+(slow?'true':'false')+'"');
}
function modelButton() {
  if (audio && !audio.mine) {
    return (sound.paused ? button('resume','Resume','replay','play')
      : button('pause','Pause','replay','pause')) + slowButton();
  }
  return button('model',take?'Play original conversation':'Replay conversation','replay','volume-2') + slowButton();
}
function exerciseView() {
  const who=state.role, name=korean[who];
  const view={prompt:'',buttons:'',play:''};
  if (state.mode==='finish') {
    const all=passed().size===lessons.length;
    const tomorrow=Math.floor(nextDay()/daySize)+1;
    const reviewList=dayTricky(day());
    const hasReview=reviewList.length>0;
    const koLine = all
      ? name+' 역할로 대화 50개를 모두 완성했어요!'
      : hasReview
        ? name+' 역할로 오늘의 대화 5개를 마쳤어요. 헷갈린 '+reviewList.length+'개를 다시 연습해 볼까요?'
        : name+' 역할로 오늘의 대화 5개를 모두 완성했어요! 반대 역할도 해 보세요.';
    view.prompt=instruction(all?'You finished all 50 conversations!':'Day '+(day()+1)+' complete!', koLine);
    const swapBtn = button(all?'other':'otherDay','Be the '+other(),'choice'+(all&&!hasReview?' dark':''),'switch');
    const nextDayBtn = all ? '' : button('tomorrow','Start day '+tomorrow,'choice'+(hasReview?'':' dark'),'play');
    const reviewBtn = hasReview ? button('review','Review tricky ('+reviewList.length+')','choice dark','reload') : '';
    view.buttons = hasReview ? (reviewBtn + swapBtn + nextDayBtn) : (swapBtn + nextDayBtn);
  } else if (state.mode==='listen') {
    view.prompt=instruction('Listen for the missing words.',name+'의 말을 듣고 빈칸을 채워 보세요.');
    view.buttons=audio ? (sound.paused?button('resume','Resume','choice dark','play'):
      button('pause','Pause','choice dark','pause')) :
      button('model','Play conversation','choice dark','play');
    view.play = slowButton();
  } else if (state.mode==='choose') {
    const retry=state.tried.length>0;
    view.prompt=instruction(retry?'Try again. What did the '+who+' say?':'What did the '+who+' say?',
      retry?'다시 골라 보세요. 우리말 뜻을 참고하거나 다시 들어도 돼요.':name+'이 한 말을 골라 보세요.');
    view.buttons=state.order.map(id=>{
      const miss=state.tried.includes(id);
      return button('answer'+id,esc(words()[id]),'choice'+(miss?' miss':''),'',miss?'disabled':'');
    }).join('');
    view.play=modelButton();
  } else if (recording==='request') {
    view.prompt=instruction('Allow the microphone to record.', '마이크 사용을 허용해 주세요.');
    view.buttons=button('cancel','Cancel','choice','close');
  } else if (recording==='saving') {
    view.prompt=instruction('Getting your recording…','녹음을 다듬고 있어요.');
  } else if (recording==='live') {
    view.prompt=instruction('Say the yellow line now.', '노란색 문장을 다 말하면 정지 버튼을 누르세요.');
    view.buttons=button('stop','Stop <span id="timer">'+timer()+'</span><span class="meter" id="meter" aria-hidden="true"><i></i><i></i><i></i></span>','choice dark','stop-solid');
  } else {
    const label=state.following===null ? 'Finish day' :
      state.following===state.index+1 ? 'Next' : 'Go to '+(state.following%daySize+1)+' / 5';
    const next=button('next',label+icon('chevron-right'),'choice'+(take||error?' dark':''));
    if(take) {
      if (audio?.mine) {
        view.prompt=instruction('Listen for your voice.', '대화 속 내 목소리를 들어 보세요.');
      } else if (audio) {
        view.prompt=instruction('Listen to the original conversation.', '원래 대화를 들어 보세요.');
      } else if (speechCheck && (speechCheck.matchedKey || speechCheck.ratio >= 0.65)) {
        view.prompt=instruction('Clear! Heard “'+esc(words()[0])+'.”', '또렷하게 들렸어요! 내 목소리로 다시 듣거나 다음으로 넘어가세요.', true);
      } else if (speechCheck && speechCheck.missed.length) {
        view.prompt=instruction('Nice try! Tap underlined words to hear them slowly.', '좋아요! 밑줄 친 단어를 눌러 천천히 들어 보거나 다시 녹음해 보세요.');
      } else {
        view.prompt=instruction('Hear your voice in the conversation.', '내 목소리로 다시 듣거나 다음으로 넘어가세요.');
      }
      const listenMine = audio?.mine ?
        (sound.paused?button('resume','Resume','choice','play'):button('pause','Pause','choice','pause')) :
        button('mine','Play my version','choice','play');
      view.buttons=listenMine+
        button('record','Record again','choice','mic')+next;
    } else {
      view.prompt=instruction('Correct! Record your line.', '정답! 노란색 문장을 녹음해 대화 속 내 목소리를 들어 보세요.',true);
      if (error) view.prompt=instruction('Read the yellow line aloud.', '노란색 문장을 소리 내어 읽어 보세요.');
      view.buttons=button('record',error?'Try recording':'Record my line','choice'+(error?'':' dark'),'mic')+next;
    }
    view.play=modelButton();
  }
  return view;
}

function setMarkup(id,html) {
  const el=$(id);
  if(el._html!==html) {el.innerHTML=html;el._html=html;}
}
function render() {
  const active=document.activeElement?.dataset?.act;
  const dialog=$('picker');
  const done=state.mode==='finish';
  const prev=state.level>state.depth ? button('back','Back','key back','chevron-left') :
    '<span class="brand">Classroom English</span>';
  setMarkup('bar',prev+'<div class="counter">Day '+(day()+1)+(done?'':' · '+(state.index%daySize+1)+' / 5')+'</div>'+
    '<div class="tools">'+button('menu','Menu','key','menu')+'</div>');
  drawScene(done?'done':audio?.role || (state.mode==='listen'?lesson().lines[0].role:state.role),done?'5 / 5':'');
  if(!audio&&!done) $('scene').setAttribute('aria-label',lesson().topic+'. Teacher and student in class.');
  setMarkup('script',done?'':dialogue());
  const view=exerciseView();
  setMarkup('instruction',view.prompt);
  setMarkup('actions',view.buttons);
  setMarkup('listen',view.play);
  $('notice').textContent=error || (silentWarn
    ? 'Can’t hear your mic yet — speak a bit louder or check your microphone. · 마이크 소리가 들리지 않아요.'
    : (stored?'':'Progress stays in this tab only.'));
  if(state.sheet) return showMenu();
  if(dialog.open) dialog.close();
  if(keyboard && (!document.activeElement || document.activeElement===document.body || document.activeElement.disabled)) {
    const same=active && document.querySelector('button[data-act="'+active+'"]:enabled');
    const target=same || $('actions').querySelector('button:enabled');
    target?.focus({preventScroll:true});
  }
}

function buildSummaryText() {
  const lines = [
    'ScholarsVista G6 Classroom English — Practice Summary',
    'Student role: ' + solved.student.size + ' / 50  |  Teacher role: ' + solved.teacher.size + ' / 50'
  ];
  const items = [];
  for (const r of ['student','teacher']) {
    for (const idx of tricky[r]) {
      const l = lessons[idx];
      const line = l.lines.find(x => x.role === r);
      items.push('- Day ' + (Math.floor(idx/daySize)+1) + ' (' + roles[r] + ') ' + l.topic + ': "' + line.en + '"');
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

// Each exchange has one history entry. A menu is temporary. After choosing,
// remove its entire trail so Back never reopens the day picker.
function menu(sheet,dayView=day()) {
  interrupt();
  confirmReset=false;
  copiedNote=false;
  write({...state,sheet,dayView,depth:state.depth+1},true);
  render();
}
function closeMenu(callback) {
  confirmReset=false;
  copiedNote=false;
  afterClose=callback;
  back(state.depth);
}
function row(id,label,value='',glyph='chevron-right',selected=false) {
  return button(id,'<span>'+label+'</span><span>'+value+(glyph?icon(glyph):'')+'</span>','row'+(selected?' current':''));
}
function renderReport() {
  const sCount = solved.student.size, tCount = solved.teacher.size;
  let cells = '';
  for (let d = 0; d < days; d++) {
    const s = total(d, 'student'), t = total(d, 'teacher');
    cells += '<div class="dayCell'+(s===5&&t===5?' done':'')+'"><b>D'+(d+1)+'</b><span>S '+s+' · T '+t+'</span></div>';
  }
  const flagItems = [];
  for (const r of ['student','teacher']) {
    for (const idx of tricky[r]) flagItems.push({ idx, role: r });
  }
  let trickyHtml = '<p class="reportEmpty">No tricky lines flagged yet. · 아직 헷갈린 문장이 없어요.</p>';
  if (flagItems.length) {
    trickyHtml = flagItems.slice(0, 5).map(({idx, role}) => {
      const l = lessons[idx];
      return row('jump_'+role+'_'+idx, esc(l.topic), 'D'+(Math.floor(idx/daySize)+1)+' · '+roles[role], 'chevron-right');
    }).join('');
  }
  return '<div class="reportTotals"><div><b>Student</b><span>'+sCount+' / 50</span></div><div><b>Teacher</b><span>'+tCount+' / 50</span></div></div>'+
    '<div class="dayGrid">'+cells+'</div>'+
    '<div class="reportLabel">Practice before Zoom class</div>'+
    '<div class="reportList">'+trickyHtml+'</div>'+
    '<div class="reportActions">'+
      row('copyReport', copiedNote ? 'Copied summary!' : 'Copy note for parent / teacher', '', copiedNote ? 'check' : 'book-open')+
      row('resetAll', confirmReset ? 'Tap again to clear all progress' : 'Reset progress', '', 'reload', confirmReset)+
    '</div>';
}
function showMenu() {
  const dialog=$('picker'), d=state.dayView;
  let title='Menu', body='';
  if(state.sheet==='menu') {
    body=row('days','Choose a day','Day '+(day()+1)+' · '+units[day()])+
      row('swap','Be the '+other(),'Now: '+roles[state.role],'switch')+
      row('retry',state.mode==='finish'?'Repeat day':'Try this one again','','reload')+
      row('report','Parent / Teacher',(solved.student.size+solved.teacher.size)+' / 100','book-open');
  } else if(state.sheet==='days') {
    title='Days · '+roles[state.role];
    for(let i=0;i<days;i++) {
      const cnt = total(i);
      const hasFlag = dayTricky(i).length > 0;
      const glyph = cnt===daySize ? (hasFlag?'reload':'check') : 'chevron-right';
      body+=row('day'+i,'Day '+(i+1)+' · '+units[i],cnt+' / 5',glyph,day()===i);
    }
  } else if(state.sheet==='report') {
    title='Parent / Teacher';
    body=renderReport();
  } else {
    title='Day '+(d+1)+' · '+units[d];
    for(const i of dayItems(d)) {
      const isTricky = flagged().has(i);
      const isDone = passed().has(i);
      body+=row('topic'+i,esc(lessons[i].topic),isTricky?'Review':'',
        isDone?(isTricky?'reload':'check'):'chevron-right',i===state.index);
    }
  }
  const parent=state.depth>1?button('back','Back','menuBack','chevron-left'):'<span></span>';
  dialog.innerHTML='<div class="dialogHead">'+parent+'<h2 id="menuTitle">'+title+'</h2>'+
    button('close','','','close','aria-label="Close"')+'</div>'+body;
  if(!dialog.open) dialog.showModal();
  const selected=dialog.querySelector('.current')||dialog.querySelector('.row');
  selected?.focus({preventScroll:true});
  selected?.scrollIntoView?.({block:'nearest'});
}
function swap() {
  const i=state.mode==='finish' ? day()*daySize : state.index;
  openExercise(i,other());
}
const actions={
  back:()=>back(), menu:()=>menu('menu'), days:()=>menu('days'), report:()=>menu('report'), close:()=>closeMenu(),
  swap:()=>closeMenu(swap),
  peek:()=>{ if(state.mode==='listen'||state.mode==='choose') update({koHint:true}); },
  slow:()=>{ slow=!slow; sound.setRate(slow?0.82:1); save(); render(); },
  retry:()=>closeMenu(()=>{
    const i=state.mode==='finish'?day()*daySize:state.index;
    if(state.mode==='finish') return openExercise(i,state.role);
    release();
    update(question(i,state.role));
  }),
  review:()=>{
    const list = dayTricky(day());
    if (list.length) openExercise(list[0], state.role, true);
  },
  otherDay:()=>openExercise(day()*daySize, other(), false),
  copyReport:()=>{
    const text = buildSummaryText();
    try { navigator.clipboard?.writeText?.(text); } catch {}
    copiedNote = true;
    render();
  },
  resetAll:()=>{
    if (!confirmReset) { confirmReset = true; render(); return; }
    solved.student.clear(); solved.teacher.clear();
    tricky.student.clear(); tricky.teacher.clear();
    slow = false; sound.setRate(1);
    confirmReset = false; copiedNote = false;
    closeMenu(() => openExercise(0, 'student', false));
  },
  model:()=>playConversation(), mine:()=>playConversation(true),
  pause:()=>{sound.pause();render();},
  resume:()=>{sound.resume();render();},
  record:recordLine, stop:stopTake, cancel:()=>{interrupt();render();},
  next:advance, tomorrow:()=>openExercise(nextDay(),state.role,true),
  other:()=>openExercise(0,other())
};
document.addEventListener('pointerdown',()=>{keyboard=false;});
document.addEventListener('keydown',e=>{
  keyboard=true;
  if(e.key==='Escape'&&!state.sheet&&!e.repeat) {
    if(recording||audio){interrupt();render();}
    else if(state.level>0) back();
  }
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button[data-act]');
  if (!b || moving || b.disabled || e.detail>1) return;
  const act=b.dataset.act;
  if(/^answer[0-2]$/.test(act)) choose(Number(act.slice(-1)));
  else if(/^day\d+$/.test(act)) menu('topics',Number(act.slice(3)));
  else if(/^topic\d+$/.test(act)) closeMenu(()=>openExercise(Number(act.slice(5)),state.role));
  else if(/^jump_(student|teacher)_(\d+)$/.test(act)) {
    const [,r,idx] = act.match(/^jump_(student|teacher)_(\d+)$/);
    closeMenu(()=>openExercise(Number(idx),r));
  } else if (act==='word') playWord(b.dataset.word || '');
  else actions[act]?.();
});
$('picker').addEventListener('cancel',e=>{e.preventDefault();back();});
$('picker').addEventListener('click',e=>{
  if(e.target!==$('picker')||moving)return;
  const r=e.target.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) closeMenu();
});
function start() {
  if(history.state?.app===storageKey && valid(history.state)) state={koHint:false,replays:0,...history.state};
  else {
    const initial=question(0,'student');
    if(valid(saved)) {
      const {index,role,mode,order,tried,following,koHint,replays}=saved;
      Object.assign(initial,{index,role,mode,order,tried,following,koHint:Boolean(koHint),replays:replays||0});
    }
    write(initial);
  }
  render();
}
start();
