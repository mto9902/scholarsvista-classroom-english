// Node 20+, jsdom 25. Simulated player, stream, recorder and optional SpeechRecognition. For real codecs see audio.html.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const base=path.join(__dirname,'../dist');
const read=file=>fs.readFileSync(path.join(base,file),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<10;i++) await tick();};
const key='scholarsvista.g6.dialogues.v3';

function setup(saved, opts={}) {
  const dom=new JSDOM(read('index.html'),{url:'http://localhost:8000',runScripts:'outside-only'});
  const w=dom.window,d=w.document;
  const heard=[],revoked=[],copied=[],spoken=[];
  let stopped=0, made=0, failNext=false, lastRate=1;
  const stream={getTracks:()=>[{stop(){stopped++;}}]};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.URL.createObjectURL=()=> 'blob:test'+(++made);
  w.URL.revokeObjectURL=url=>revoked.push(url);
  Object.defineProperty(w.navigator,'clipboard',{
    value:{writeText:async t=>{copied.push(t);}}, configurable:true
  });
  w.SpeechSynthesisUtterance=class { constructor(t){this.text=t;} };
  w.speechSynthesis={
    cancel(){}, getVoices:()=>[],
    speak(u){spoken.push(u.text);}
  };
  if (opts.speechTranscript !== undefined) {
    w.SpeechRecognition = class {
      start() {
        setImmediate(() => {
          this.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: opts.speechTranscript } }]
          });
        });
      }
      stop() {}
    };
  }
  w.Audio=class {
    constructor(){this._rate=1;}
    set playbackRate(v){this._rate=v;lastRate=v;}
    get playbackRate(){return this._rate;}
    load(){} pause(){} removeAttribute(){}
    play(){
      if(!this.src.startsWith('blob:')) assert(fs.statSync(path.join(base,this.src)).size>2000);
      heard.push(this.src);
      const end=failNext?this.onerror:this.onended;
      failNext=false;
      setImmediate(()=>{if(end===this.onended||end===this.onerror) end();});
      return Promise.resolve();
    }
  };
  let time=0;
  w.performance.now=()=>time;
  w.MediaRecorder=class {
    constructor(){this.state='inactive';}
    start(){this.state='recording';}
    stop(){
      this.state='inactive';
      time+=2100;
      this.ondataavailable?.({data:new w.Blob(['test data'])});
      setImmediate(()=>this.onstop?.());
    }
  };
  if(saved) w.localStorage.setItem(key,JSON.stringify(saved));
  w.eval(['lessons','prompts','sound','classroom'].map(f=>read('src/'+f+'.js')).join('\n'));
  const el=q=>d.querySelector(q), text=q=>el(q).textContent;
  const route=()=>w.history.state;
  const button=act=>(el('dialog[open]')||d).querySelector('[data-act="'+act+'"]');
  const click=act=>{
    const b=button(act);
    assert(b && !b.disabled,act+' missing or disabled in '+text('body'));
    b.click();
    assert(d.querySelectorAll('#actions button').length<=3);
    assert(!el('a'));
    assert(!/undefined|I said it|I.m ready|Hear it again/.test(text('main')));
  };
  const nav=async act=>{
    const event=new Promise((resolve,reject)=>{
      const limit=setTimeout(()=>reject(new Error('No navigation '+act)),1800);
      w.addEventListener('popstate',()=>{clearTimeout(limit);resolve();},{once:true});
    });
    if(typeof act==='function') act();else click(act);
    await event;
    await settle();
  };
  const getSaved=()=>JSON.parse(w.localStorage.getItem(key));
  return {d,w,heard,revoked,copied,spoken,stream,button,el,text,route,click,nav,getSaved,
    rate:()=>lastRate, fail(){failNext=true;},stopped:()=>stopped,close:()=>w.close()};
}
const files=i=>[0,1].map(n=>'./assets/audio/'+String(i+1).padStart(2,'0')+'-'+n+'.mp3');

async function allQuestions(){
  const a=setup();
  const {w,d,heard,button,click,route,getSaved,el,text}=a;
  assert.equal(w.lessons.length,50);assert.equal(w.prompts.length,50);
  assert.equal(new Set(w.lessons.map(l=>l.tile)).size,50);
  for(const role of ['student','teacher']) {
    assert.equal(route().role,role);
    click('model');await settle();
    for(const [i,lesson] of w.lessons.entries()) {
      const n=lesson.lines.findIndex(line=>line.role===role);
      const own=lesson.lines[n],partner=lesson.lines[1-n];
      const bank=w.prompts[i][n];
      assert.equal(lesson.lines[0].role,i<42?'teacher':'student');
      assert.equal(own.en.split(bank[0]).length,2,own.en);
      assert.equal(bank.length,3);assert.equal(new Set(bank).size,3);
      assert(!bank.slice(1).some(s=>own.en.includes(s)),own.en);
      assert.equal(route().index,i);
      assert.equal(route().mode,'choose');
      assert.deepEqual(heard.slice(-2),files(i));
      assert.equal(text('.learner .english'),own.en.replace(bank[0],''));
      // Adaptive Korean scaffold: hidden before wrong guess or explicit peek
      assert(el('.learner .koPeek'), 'learner Korean should start hidden');
      assert.equal(text('.turn:not(.learner) .english'),partner.en);
      assert.equal(text('.turn:not(.learner) p'),partner.ko);
      assert(el('.learner .blank') && !button('next') && !button('record'));
      const choices=()=>Array.from(d.querySelectorAll('#actions button'),b=>b.textContent);
      const order=choices();
      assert.deepEqual(order.slice().sort(),Array.from(bank).sort());
      const level=route().level;
      click('answer1');
      assert(button('answer1').disabled && !button('next'));
      assert.equal(getSaved().solved[role].length,i);
      assert.match(text('h1'),/Try again/);
      // Wrong choice automatically reveals Korean meaning
      assert.equal(text('.learner p[lang="ko"]'),own.ko);
      click('model');await settle();
      assert.deepEqual(heard.slice(-2),files(i));
      assert(button('answer1').disabled);
      assert.deepEqual(choices(),order);
      click('answer0');
      assert.equal(route().mode,'correct');
      assert.equal(text('.highlight'),own.en);
      assert.equal(text('.learner p[lang="ko"]'),own.ko);
      assert(button('record') && button('next'));
      assert.equal(getSaved().solved[role].length,i+1);
      assert(getSaved().tricky[role].includes(i), 'missed item should be flagged tricky');
      click('model');await settle();
      assert.deepEqual(heard.slice(-2),files(i));
      assert.equal(route().level,level);
      assert.equal(button('next').textContent,i%5===4?'Finish day':'Next');
      click('next');await settle();
      if(i%5===4) {
        assert.equal(route().mode,'finish');
        assert.equal(text('.board'),'5 / 5');
        assert(button('review'), 'Day complete should offer Review tricky when items were missed');
        if(i<49){
          assert(button('otherDay'), 'Day complete should offer role swap');
          click('tomorrow');await settle();
        }
      }
    }
    if(role==='student')click('other');
  }
  assert.equal(getSaved().solved.teacher.length,50);
  assert.equal(getSaved().solved.student.length,50);
  a.close();
  console.log('PASS all 100 role questions, adaptive Korean reveal, tricky tracking, day role-swap, exact audio order');
}

async function navigation(){
  const a=setup();
  const {w,click,nav,route,el,button,text,getSaved,rate,copied}=a;
  // Test slow mode toggle
  click('slow');assert.equal(rate(),0.82);
  click('model');click('pause');click('resume');await settle();
  // Manual peek reveals Korean and marks as struggled if solved
  assert(el('.learner .koPeek'));
  click('peek');assert(!el('.learner .koPeek'));
  click('answer2');
  let extra=setup(getSaved());
  assert(extra.button('answer2').disabled);extra.close();
  click('answer0');assert(getSaved().tricky.student.includes(0));
  click('next');await settle();
  // Solve #2 cleanly on first try without peek -> NOT tricky
  click('answer0');assert(!getSaved().tricky.student.includes(1));
  assert.equal(route().following,2);
  await nav('back');assert.equal(route().index,0);
  assert.equal(route().following,1);assert(el('.highlight'));
  await nav(()=>w.history.forward());assert.equal(route().index,1);
  assert.equal(getSaved().solved.student.length,2);
  // Test Menu -> Parent / Teacher summary, Copy, and 2-tap Reset
  click('menu');click('report');
  assert.match(text('dialog'),/Practice before Zoom class/);
  click('copyReport');assert.equal(copied.length,1);
  assert.match(copied[0],/Robots at work/);
  click('resetAll'); // 1st tap asks confirmation
  assert.match(button('resetAll').textContent,/Tap again/);
  await nav('resetAll'); // 2nd tap clears all progress & closes menu
  assert.equal(getSaved().solved.student.length,0);
  assert.equal(getSaved().tricky.student.length,0);
  assert.equal(route().index,0);

  // Test day picker, Day 9 Slow down student-led role switching, and audio failure auto-Korean reveal
  click('menu');click('days');
  assert.match(text('dialog'),/Warm-up/);
  click('day8');
  await nav('back');assert.equal(route().sheet,'days');
  click('day8');await nav('topic44');
  assert.equal(route().index,44);assert.match(text('.learner .english'),/speak/);
  click('menu');await nav('swap');
  assert.equal(route().role,'teacher');assert.match(text('.learner .english'),/There are/);
  click('menu');click('days');await nav('close');assert(!w.document.querySelector('dialog[open]'));
  await nav(()=>w.history.back());assert.equal(route().role,'student');
  await nav('back');assert.equal(route().index,0);
  click('menu');await nav('retry');assert.equal(route().mode,'listen');
  a.fail();click('model');await settle();
  assert.equal(route().mode,'choose');assert.match(text('#notice'),/Korean/);
  assert(!el('.learner .koPeek'), 'audio error should auto-reveal Korean clue');
  click('answer0');click('record');await settle();
  assert(button('next'));assert.match(text('#notice'),/microphone/);
  extra=setup(getSaved());assert(extra.el('.highlight'));extra.close();
  a.close();
  console.log('PASS slow mode, Korean peek, Parent/Teacher summary, copy, 2-tap reset, Back/Forward, Day 9, fallbacks');
}

async function recordings(){
  // 1. Speech recognition positive confirmation
  const a=setup(null, { speechTranscript: 'I have been wondering whether robots will replace some jobs' });
  const {w,click,button,nav,heard,revoked,stream,stopped,text}=a;
  let requests=0;
  w.navigator.mediaDevices={getUserMedia:async()=>{requests++;return stream;}};
  click('model');await settle();click('answer0');assert.equal(requests,0);
  click('record');await settle();
  assert(a.el('#meter'), 'live mic meter should render inside Stop button');
  click('stop');await settle();
  assert.deepEqual(heard.slice(-2),[files(0)[0],'blob:test1']);
  assert.match(text('h1'),/Clear! Heard/);
  assert(stopped()>0);
  click('model');await settle();assert.deepEqual(heard.slice(-2),files(0));
  click('mine');await settle();assert.deepEqual(heard.slice(-2),[files(0)[0],'blob:test1']);
  click('record');await settle();click('stop');await settle();
  assert(revoked.includes('blob:test1'));
  click('menu');await nav('swap');assert(revoked.includes('blob:test2'));
  click('model');await settle();click('answer0');
  click('record');await settle();click('stop');await settle();
  assert.deepEqual(heard.slice(-2),['blob:test3',files(0)[1]]);
  assert(!w.localStorage.getItem(key).includes('blob:'));
  assert(!JSON.stringify(w.history.state).includes('blob:'));
  click('next');await settle();assert(revoked.includes('blob:test3'));
  click('answer0');
  w.navigator.mediaDevices.getUserMedia=async()=>{throw new w.DOMException('off','NotAllowedError');};
  click('record');await settle();assert.match(text('#notice'),/off/);assert(button('next'));
  let resolve;
  const before=stopped();
  w.navigator.mediaDevices.getUserMedia=()=>new Promise(r=>{resolve=r;});
  click('record');click('cancel');resolve(stream);await settle();
  assert(stopped()>before);assert(!button('stop'));
  w.navigator.mediaDevices.getUserMedia=async()=>stream;
  click('record');await settle();const count=stopped();
  await nav('back');assert(stopped()>count);assert(!button('mine') && !button('stop'));
  a.close();

  // 2. Speech recognition gentle missed-word underline & tap-to-hear
  const b=setup(null, { speechTranscript: 'I have been thinking about whether machines will work' });
  b.w.navigator.mediaDevices={getUserMedia:async()=>b.stream};
  b.click('model');await settle();b.click('answer0');
  b.click('record');await settle();b.click('stop');await settle();
  assert.match(b.text('h1'),/Tap underlined words/);
  const cueBtn = b.el('.wordCue');
  assert(cueBtn, 'missed content word should be underlined and clickable');
  cueBtn.click();
  assert(b.spoken.length > 0, 'clicking underlined word should speak it slowly');
  b.close();
  console.log('PASS consent timing, mic meter, speech feedback, underlined word cue, both voice positions, re-record, release, cancel, denied permission');
}

(async()=>{await navigation();await recordings();await allQuestions();})().catch(err=>{console.error(err);process.exit(1);});
