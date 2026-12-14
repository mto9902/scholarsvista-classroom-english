'use strict';

const $ = id => document.getElementById(id);
const sound = new Sound();
const mic = new Microphone();
const storageKey = 'scholarsvista.g6.dialogues.v3';
const roles = {student:'Student', teacher:'Teacher'};
const korean = {student:'학생', teacher:'선생님'};
const daySize = 5;
const days = lessons.length / daySize;
const validIndex = n => Number.isInteger(n) && n >= 0 && n < lessons.length;
let saved = {};
try { saved = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch {}
const solved = {};
for (const role of Object.keys(roles)) {
  const items = saved.solved?.[role];
  solved[role] = new Set(Array.isArray(items) ? items.filter(validIndex) : []);
}

let state, audio = null, recording = '', take = '', error = '', stored = true;
let afterClose = null, moving = false, keyboard = false, seconds = 0;
const lesson = () => lessons[state.index];
const part = () => lesson().lines.findIndex(line => line.role === state.role);
const words = () => prompts[state.index][part()];
const day = () => Math.floor(state.index / daySize);
const passed = () => solved[state.role];
const dayItems = d => Array.from({length:daySize}, (_,i) => daySize*d+i);
const total = d => dayItems(d).filter(i => passed().has(i)).length;
const other = () => state.role === 'student' ? 'teacher' : 'student';
const icon = name => '<img alt="" src="./assets/icons/'+name+'.svg">';
const button = (act,text,cls='',glyph='',more='') =>
  '<button type="button" class="'+cls+'" data-act="'+act+'" '+more+'>'+
  (glyph ? icon(glyph) : '')+text+'</button>';

// Visiting a conversation starts a fresh question. History stores the exact options
// and tries for Back and Forward. Never put a take or a live permission in history.
function question(index,role) {
  const order = [0,1,2];
  for (let j=order.length-1;j>0;j--) {
    const k = Math.floor(Math.random()*(j+1));
    [order[j],order[k]]=[order[k],order[j]];
  }
  return {index,role,order,mode:'listen',tried:[],depth:0,sheet:'',dayView:0};
}
function valid(page) {
  return page && validIndex(page.index) && ['teacher','student'].includes(page.role)
    && ['listen','choose','correct','finish'].includes(page.mode)
    && Array.isArray(page.order) && page.order.slice().sort().join('')==='012'
    && Array.isArray(page.tried)
    && (page.mode!=='correct' || page.following===null || validIndex(page.following));
}
function save() {
  const {index,role,mode,order,tried,following} = state;
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      index,role,mode,order,tried,following,
      solved:{teacher:[...solved.teacher],student:[...solved.student]}
    }));
    stored = true;
  } catch {stored=false;}
}
function write(page,push=false) {
  state={...page,app:storageKey,level:push ? state.level+1 : page.level || 0};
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
}
function interrupt() {
  sound.stop();
  mic.discard();
  audio=null;
  recording=error='';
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
  if(state.index!==e.state.index || state.role!==e.state.role || e.state.mode!=='correct') release();
  state=e.state;
  moving=false;
  const callback=afterClose;
  afterClose=null;
  save();
  render();
  if (callback && !state.sheet) callback();
});
function nextIndex(revisit) {
  const items=dayItems(day()), current=state.index % daySize;
  // A day started halfway through wraps to any missed questions.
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
    if(state.mode==='listen') update({mode:'choose'});
    else render();
  });
}
function choose(code) {
  if (state.mode!=='choose' || state.tried.includes(code)) return;
  interrupt();
  if(code!==0) {
    update({tried:[...state.tried,code]});
    return;
  }
  const revisit=total(day())===daySize;
  passed().add(state.index);
  // Keep the same Next destination when returning to a solved question.
  update({mode:'correct',following:nextIndex(revisit)});
}
function recordLine() {
  if(recording || state.mode!=='correct') return;
  interrupt();
  recording='request';
  seconds=0;
  render();
  mic.request({
    start(){recording='live';render();},
    tick(t){seconds=t;if($('timer')) $('timer').textContent=timer();},
    ready(){
      release();
      take=mic.url;
      mic.url='';
      recording='';
      playConversation(true);
    },
    failed(message){
      recording='';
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
  // White space differs slightly between the hand-drawn tiles. Center a 220px window on each.
  const offset = coord => ((coord-110)/(1254-220)*100).toFixed(4)+'%';
  board.className = 'board';
  board.textContent = '';
  board.style.backgroundImage = 'url("./assets/cues-'+(b?'b':'a')+'.png")';
  board.style.backgroundPosition = offset(x)+' '+offset(y);
  scene.setAttribute('aria-label', (pose==='teacher'?'Teacher':'Student')+' speaking. '+lesson().topic+'.');
}

// Both roles always stay on the same page, including when the student speaks first.
function dialogue() {
  const complete=state.mode==='correct';
  return lesson().lines.map((line,n)=>{
    const mine=n===part(), speaking=audio?.n===n;
    let english=line.en;
    if(mine && !complete) {
      const gap='<span class="blank" role="img" aria-label="missing words"></span>';
      english=english.replace(words()[0],gap);
    }
    const label=roles[line.role]+(mine?' (you)':'');
    return '<div class="turn'+(mine?' learner':'')+(speaking?' active':'')+'">'+
      '<span class="who">'+(speaking?icon('volume-2'):'')+'<span>'+label+'</span></span>'+
      '<div class="speech"><div class="english"><span'+(mine&&complete?' class="highlight"':'')+'>'+english+'</span></div>'+
      '<p lang="ko">'+line.ko+'</p></div></div>';
  }).join('');
}
function instruction(en,ko,correct=false) {
  return '<h1 id="prompt">'+(correct?icon('check'):'')+en+'</h1><p lang="ko">'+ko+'</p>';
}
function modelButton() {
  if (audio && !audio.mine) return sound.paused ? button('resume','Resume','replay','play')
    : button('pause','Pause','replay','pause');
  return button('model',take?'Play original conversation':'Replay conversation','replay','volume-2');
}
function exerciseView() {
  const who=state.role, name=korean[who];
  const view={prompt:'',buttons:'',play:''};
  if (state.mode==='finish') {
    const all=passed().size===lessons.length;
    const tomorrow=Math.floor(nextDay()/daySize)+1;
    view.prompt=instruction(all?'You finished all 50 conversations!':'Day '+(day()+1)+' complete!',
      name+' 역할로 '+(all?'대화 50개를 모두 완성했어요!':'오늘의 대화 5개를 모두 완성했어요!'));
    view.buttons=all ? button('other','Be the '+other(),'choice dark','switch') :
      button('tomorrow','Start day '+tomorrow,'choice dark','play');
  } else if (state.mode==='listen') {
    view.prompt=instruction('Listen for the missing words.',name+'의 말을 듣고 빈칸을 채워 보세요.');
    view.buttons=audio ? (sound.paused?button('resume','Resume','choice dark','play'):
      button('pause','Pause','choice dark','pause')) :
      button('model','Play conversation','choice dark','play');
  } else if (state.mode==='choose') {
    const retry=state.tried.length>0;
    view.prompt=instruction(retry?'Try again. What did the '+who+' say?':'What did the '+who+' say?',
      retry?'다시 골라 보세요. 대화를 다시 들어도 돼요.':name+'이 한 말을 골라 보세요.');
    view.buttons=state.order.map(id=>{
      const miss=state.tried.includes(id);
      return button('answer'+id,words()[id],'choice'+(miss?' miss':''),'',miss?'disabled':'');
    }).join('');
    view.play=modelButton();
  } else if (recording==='request') {
    view.prompt=instruction('Allow the microphone to record.', '마이크 사용을 허용해 주세요.');
    view.buttons=button('cancel','Cancel','choice','close');
  } else if (recording==='saving') {
    view.prompt=instruction('Getting your recording…','녹음을 준비하고 있어요.');
  } else if (recording==='live') {
    view.prompt=instruction('Say the yellow line now.', '노란색 문장을 다 말하면 정지 버튼을 누르세요.');
    view.buttons=button('stop','Stop <span id="timer">'+timer()+'</span>','choice dark','stop-solid');
  } else {
    const label=state.following===null ? 'Finish day' :
      state.following===state.index+1 ? 'Next' : 'Go to '+(state.following%daySize+1)+' / 5';
    const next=button('next',label+icon('chevron-right'),'choice'+(take||error?' dark':''));
    if(take) {
      view.prompt=audio?.mine ? instruction('Listen for your voice.', '대화 속 내 목소리를 들어 보세요.') :
        audio ? instruction('Listen to the original conversation.', '원래 대화를 들어 보세요.') :
        instruction('Hear your voice in the conversation.', '내 목소리로 다시 듣거나 다음으로 넘어가세요.');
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
  $('notice').textContent=error || (stored?'':'Progress stays in this tab only.');
  if(state.sheet) return showMenu();
  if(dialog.open) dialog.close();
  if(keyboard && (!document.activeElement || document.activeElement===document.body || document.activeElement.disabled)) {
    const same=active && document.querySelector('button[data-act="'+active+'"]:enabled');
    const target=same || $('actions').querySelector('button:enabled');
    target?.focus({preventScroll:true});
  }
}


// Each exchange has one history entry. A menu is temporary. After choosing,
// remove its entire trail so Back never reopens the day picker.
function menu(sheet,dayView=day()) {
  interrupt();
  write({...state,sheet,dayView,depth:state.depth+1},true);
  render();
}
function closeMenu(callback) {
  afterClose=callback;
  back(state.depth);
}
function row(id,label,value='',glyph='chevron-right',selected=false) {
  return button(id,'<span>'+label+'</span><span>'+value+(glyph?icon(glyph):'')+'</span>','row'+(selected?' current':''));
}
function showMenu() {
  const dialog=$('picker'), d=state.dayView;
  let title='Menu', rows='';
  if(state.sheet==='menu') {
    rows=row('days','Choose a day','Day '+(day()+1))+
      row('swap','Be the '+other(),'','switch')+
      row('retry',state.mode==='finish'?'Repeat day':'Try this one again','','reload');
  } else if(state.sheet==='days') {
    title='Choose a day';
    for(let i=0;i<days;i++) rows+=row('day'+i,'Day '+(i+1),total(i)+' / 5',
      total(i)===daySize?'check':'chevron-right',day()===i);
  } else {
    title='Day '+(d+1);
    for(const i of dayItems(d)) rows+=row('topic'+i,lessons[i].topic,'',
      passed().has(i)?'check':'chevron-right',i===state.index);
  }
  const parent=state.depth>1?button('back','Back','menuBack','chevron-left'):'<span></span>';
  dialog.innerHTML='<div class="dialogHead">'+parent+'<h2 id="menuTitle">'+title+'</h2>'+
    button('close','','','close','aria-label="Close"')+'</div>'+rows;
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
  back:()=>back(), menu:()=>menu('menu'), days:()=>menu('days'), close:()=>closeMenu(),
  swap:()=>closeMenu(swap),
  retry:()=>closeMenu(()=>{
    const i=state.mode==='finish'?day()*daySize:state.index;
    if(state.mode==='finish') return openExercise(i,state.role);
    release();
    update(question(i,state.role));
  }),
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
  // A second click on a disappearing answer must not start the mic or skip ahead.
  if (!b || moving || b.disabled || e.detail>1) return;
  const act=b.dataset.act;
  if(/^answer[0-2]$/.test(act)) choose(Number(act.slice(-1)));
  else if(/^day\d+$/.test(act)) menu('topics',Number(act.slice(3)));
  else if(/^topic\d+$/.test(act)) closeMenu(()=>openExercise(Number(act.slice(5)),state.role));
  else actions[act]?.();
});
$('picker').addEventListener('cancel',e=>{e.preventDefault();back();});
$('picker').addEventListener('click',e=>{
  if(e.target!==$('picker')||moving)return;
  const r=e.target.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) closeMenu();
});
function start() {
  if(history.state?.app===storageKey && valid(history.state)) state=history.state;
  else {
    const initial=question(0,'student');
    if(valid(saved)) {
      const {index,role,mode,order,tried,following}=saved;
      Object.assign(initial,{index,role,mode,order,tried,following});
    }
    write(initial);
  }
  render();
}
start();
