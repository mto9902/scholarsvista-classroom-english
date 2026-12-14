// Node 20+, jsdom 25. Simulated player, stream and recorder. For real codecs see audio.html.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const base=path.join(__dirname,'../dist');
const read=file=>fs.readFileSync(path.join(base,file),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<6;i++) await tick();};
const key='scholarsvista.g6.dialogues.v3';

function setup(saved) {
  const dom=new JSDOM(read('index.html'),{url:'http://localhost:8000',runScripts:'outside-only'});
  const w=dom.window,d=w.document;
  const heard=[],revoked=[];
  let stopped=0, made=0, failNext=false;
  const stream={getTracks:()=>[{stop(){stopped++;}}]};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.URL.createObjectURL=()=> 'blob:test'+(++made);
  w.URL.revokeObjectURL=url=>revoked.push(url);
  w.Audio=class {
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
  return {d,w,heard,revoked,stream,button,el,text,route,click,nav,getSaved,
    fail(){failNext=true;},stopped:()=>stopped,close:()=>w.close()};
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
      assert.equal(text('.learner p'),own.ko);
      assert.equal(text('.turn:not(.learner) .english'),partner.en);
      assert(el('.learner .blank') && !button('next') && !button('record'));
      const choices=()=>Array.from(d.querySelectorAll('#actions button'),b=>b.textContent);
      const order=choices();
      assert.deepEqual(order.slice().sort(),Array.from(bank).sort());
      const level=route().level;
      click('answer1');
      assert(button('answer1').disabled && !button('next'));
      assert.equal(getSaved().solved[role].length,i);
      assert.match(text('h1'),/Try again/);
      click('model');await settle();
      assert.deepEqual(heard.slice(-2),files(i));
      assert(button('answer1').disabled);
      assert.deepEqual(choices(),order);
      click('answer0');
      assert.equal(route().mode,'correct');
      assert.equal(text('.highlight'),own.en);
      assert(button('record') && button('next'));
      assert.equal(getSaved().solved[role].length,i+1);
      click('model');await settle();
      assert.deepEqual(heard.slice(-2),files(i));
      assert.equal(route().level,level);
      assert.equal(button('next').textContent,i%5===4?'Finish day':'Next');
      click('next');await settle();
      if(i%5===4) {
        assert.equal(route().mode,'finish');
        assert.equal(text('.board'),'5 / 5');
        if(i<49){click('tomorrow');await settle();}
      }
    }
    if(role==='student')click('other');
  }
  assert.equal(getSaved().solved.teacher.length,50);
  assert.equal(getSaved().solved.student.length,50);
  a.close();
  console.log('PASS all 100 role questions, exact text and audio order, retries, replay, day endings, separate role progress');
}
async function navigation(){
  const a=setup();
  const {w,click,nav,route,el,button,text,getSaved}=a;
  click('model');click('pause');click('resume');await settle();
  click('answer2');
  let extra=setup(getSaved());
  assert(extra.button('answer2').disabled);extra.close();
  click('answer0');click('next');await settle();
  click('answer0');assert.equal(route().following,2);
  await nav('back');assert.equal(route().index,0);
  assert.equal(route().following,1);assert(el('.highlight'));
  await nav(()=>w.history.forward());assert.equal(route().index,1);
  assert.equal(getSaved().solved.student.length,2);
  click('menu');click('days');click('day8');
  await nav('back');assert.equal(route().sheet,'days');
  click('day8');await nav('topic44');
  assert.equal(route().index,44);assert.match(text('.learner .english'),/speak/);
  click('menu');await nav('swap');
  assert.equal(route().role,'teacher');assert.match(text('.learner .english'),/There are/);
  click('menu');click('days');await nav('close');assert(!w.document.querySelector('dialog[open]'));
  await nav(()=>w.history.back());assert.equal(route().role,'student');
  await nav('back');assert.equal(route().index,1);
  click('menu');await nav('retry');assert.equal(route().mode,'listen');
  a.fail();click('model');await settle();
  assert.equal(route().mode,'choose');assert.match(text('#notice'),/Korean/);
  click('answer0');click('record');await settle();
  assert(button('next'));assert.match(text('#notice'),/microphone/);
  extra=setup(getSaved());assert(extra.el('.highlight'));extra.close();
  a.close();
  console.log('PASS pause, resume, reload, Back, Forward, day picker, role change, retry, missing audio and no mic');
}
async function recordings(){
  const a=setup();
  const {w,click,button,nav,heard,revoked,stream,stopped,text}=a;
  let requests=0;
  w.navigator.mediaDevices={getUserMedia:async()=>{requests++;return stream;}};
  click('model');await settle();click('answer0');assert.equal(requests,0);
  click('record');await settle();click('stop');await settle();
  assert.deepEqual(heard.slice(-2),[files(0)[0],'blob:test1']);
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
  console.log('PASS consent timing, both voice positions, original mix, re-record, release, cancel, denied permission and navigation');
}
(async()=>{await navigation();await recordings();await allQuestions();})().catch(err=>{console.error(err);process.exit(1);});
