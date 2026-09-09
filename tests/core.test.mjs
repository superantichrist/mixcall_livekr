import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {groupRecords, searchRecords, readingLines, normalize} from '../search.mjs';
import {speechTarget, compareSpeech, VoicePractice} from '../voice.mjs';

const data=JSON.parse(fs.readFileSync(new URL('../data.json',import.meta.url),'utf8'));
const records=groupRecords(data);

test('every source row remains reachable and reading layout keeps every word',()=>{
  assert.equal(records.reduce((sum,r)=>sum+r.sources.length,0),data.records.length);
  assert.equal(new Set(records.flatMap(r=>r.sourceIds)).size,data.records.length);
  for(const record of records)assert.equal(normalize(readingLines(record.text).join(' ')),normalize(record.text));
});

test('real Korean initials, merged categories, spacing, aliases and favorite filters',()=>{
  assert.equal(searchRecords(records,{query:'ㅎㄷ'})[0].name,'혼돈 믹스');
  assert(searchRecords(records,{query:'기묘루 칼날',category:'korean'}).some(r=>r.name==='하츠칸덴 전용 발동'));
  assert(searchRecords(records,{query:'가변삼연'}).some(r=>r.name==='가변산렌 믹스'));
  const merged=records.find(r=>r.name==='묘혼투스케 발동');
  assert(merged.categories.includes('beginner')&&merged.categories.includes('intro'));
  assert.equal(searchRecords(records,{savedOnly:true,saved:new Set([merged.sourceIds[1]])}).length,1);
  assert.equal(records.filter(r=>r.name==='동구리타케시 발동').length,2);
  assert(searchRecords(records,{query:'히아신스',kind:'combo'}).some(r=>r.ingredients.length===4));
});

test('spoken targets expand vocal repetitions and remove clapping and stage directions',()=>{
  assert.equal(speechTarget('우랴오이! X4 👏 👏👏 👏👏 쟈-(/샤-)이쿠죠!'),'우랴오이 우랴오이 우랴오이 우랴오이 쟈 이쿠죠');
  assert.equal(speechTarget('묘혼투스케! 👏 X9 와이파!'),'묘혼투스케 와이파');
  assert.equal(speechTarget('(기본 믹스 발동 후)\n타이가 화이야!(X2)'),'타이가 화이야 타이가 화이야');
  assert.equal(speechTarget('(우랴오이 + 박수 침묵) 타이가 화이야! (이후 이어서 스탠다드 풀)'),'타이가 화이야');
  assert.equal(speechTarget('이이타이 코토가 아룬다요 ###와 카와이이요'),'이이타이 코토가 아룬다요 와 카와이이요');
});

test('comparison accepts documented spelling variants but penalizes missing and extra speech',()=>{
  assert.equal(compareSpeech('타이가! 화이야!','타이거 파이어').score,100);
  const missing=compareSpeech('타이가 화이야 사이바','타이가 화이야');
  assert(missing.score>0&&missing.score<100);
  assert.equal(missing.tokens.at(-1).matched,false);
  const extra=compareSpeech('타이가 화이야','타이가 화이야 안녕하세요');
  assert(extra.score<100&&extra.extra.length>0);
  assert.equal(compareSpeech('와이파','').score,0);
  assert.equal(compareSpeech('👏👏','').score,null);
});

test('voice sessions stop on close and ignore late recognition results',()=>{
  class Element {
    constructor(){this.value='';this.textContent='';this.hidden=false;this.checked=false;this.events={};}
    addEventListener(name,fn){this.events[name]=fn;}
    setAttribute(){}
  }
  const elements=new Map();
  const root={hidden:true,querySelector(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id);}};
  let engine;
  class FakeRecognition {
    constructor(){engine=this;}
    start(){this.onstart?.();}
    stop(){this.stopped=true;this.onend?.();}
    abort(){this.aborted=true;}
  }
  global.window={SpeechRecognition:FakeRecognition};
  const practice=new VoicePractice(root);practice.setText('타이가 화이야 사이바');practice.activate();practice.start();
  assert.equal(engine.lang,'ko-KR');
  const eventResult=[{transcript:'타이가 화이야 사이바'}];eventResult.isFinal=true;
  engine.onresult({results:[eventResult]});
  assert.equal(elements.get('#voice-score').textContent,'100%');
  const lateResult=engine.onresult;
  practice.deactivate();assert.equal(engine.aborted,true);assert.equal(practice.recognition,null);
  elements.get('#voice-transcript').value='';
  lateResult({results:[eventResult]});
  assert.equal(elements.get('#voice-transcript').value,'');
  delete global.window;
});
