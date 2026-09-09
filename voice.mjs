import {normalize, readingLines} from './search.mjs';

export function speechTarget(raw) {
  // Remove non-spoken instructions; explicitly repeat only small, written counts.
  return raw
    .replace(/(?:👏[\uFE0F\u{1F3FB}-\u{1F3FF}]*\s*)+(?:[xX×]\s*\d+)?/gu, ' ')
    .replace(/\((?:발동부\s*[:：]?\s*)([^)]+)\)/g, ' $1 ')
    .replace(/([^\n]+?)\(\s*[xX×]\s*(\d{1,2})\s*\)/g, (_,phrase,n) => Array(Math.min(Number(n),12)).fill(phrase.trim()).join(' '))
    .replace(/\([^)]*\)/g, ' ')
    .replace(/([\p{L}\p{N}!~\-]+)\s*[xX×]\s*(\d{1,2})/gu, (_,phrase,n) => Array(Math.min(Number(n),12)).fill(phrase).join(' '))
    .replace(/(?:발동|발동부)\s*[:：]/g, ' ')
    .replace(/\b[xX×]\s*(?:N|\d+)\s*회?/g, ' ')
    .replace(/#{2,}/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function normalizeSpeech(text) {
  return normalize(text).replace(/타이거/g,'타이가').replace(/파이어|화이어|파이야/g,'화이야')
    .replace(/사이버/g,'사이바').replace(/파이버/g,'파이바').replace(/다이버/g,'다이바')
    .replace(/바이버/g,'바이바').replace(/차페/g,'챠페');
}

export function compareSpeech(target, heard) {
  const targetText=speechTarget(target);
  const expected=[...normalizeSpeech(targetText)].slice(0,1200);
  const actual=[...normalizeSpeech(heard)].slice(0,1600);
  if(!expected.length) return {score:null,tokens:[],extra:'',expected:'',heard:actual.join('')};
  const matrix=Array.from({length:expected.length+1},()=>new Uint16Array(actual.length+1));
  for(let i=0;i<=expected.length;i++)matrix[i][0]=i;
  for(let j=0;j<=actual.length;j++)matrix[0][j]=j;
  for(let i=1;i<=expected.length;i++)for(let j=1;j<=actual.length;j++)matrix[i][j]=Math.min(matrix[i-1][j]+1,matrix[i][j-1]+1,matrix[i-1][j-1]+(expected[i-1]===actual[j-1]?0:1));
  const marks=Array(expected.length).fill(false),extra=[];
  let i=expected.length,j=actual.length;
  while(i||j){
    if(i&&j&&matrix[i][j]===matrix[i-1][j-1]+(expected[i-1]===actual[j-1]?0:1)){marks[i-1]=expected[i-1]===actual[j-1];i--;j--;}
    else if(i&&matrix[i][j]===matrix[i-1][j]+1)i--;
    else{extra.push(actual[j-1]);j--;}
  }
  let offset=0;
  const tokens=targetText.split(/\s+/).map(text=>{const length=[...normalizeSpeech(text)].length;const matched=marks.slice(offset,offset+length).every(Boolean);offset+=length;return{text,matched};});
  const score=Math.max(0,Math.round((1-matrix[expected.length][actual.length]/Math.max(expected.length,actual.length))*100));
  return {score,tokens,extra:extra.reverse().join(''),expected:expected.join(''),heard:actual.join('')};
}

const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export class VoicePractice {
  constructor(root) {
    this.root=root;this.lines=[];this.index=0;this.recognition=null;this.generation=0;this.timer=null;this.active=false;this.fullText='';
    this.find=id=>root.querySelector('#'+id);
    this.Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
    this.find('voice-start').addEventListener('click',()=>this.recognition?this.finish():this.start());
    this.find('voice-compare').addEventListener('click',()=>{this.cancel();this.compare();});
    this.find('voice-prev').addEventListener('click',()=>this.move(-1));
    this.find('voice-next').addEventListener('click',()=>this.move(1));
    this.find('voice-scope').addEventListener('change',()=>{this.cancel();this.renderTarget();});
    this.find('voice-hide').addEventListener('change',()=>{this.find('voice-target').hidden=this.find('voice-hide').checked;});
    if(!this.Recognition){this.find('voice-start').disabled=true;this.find('voice-help').textContent='이 브라우저는 직접 음성 인식을 지원하지 않습니다. 아래 입력칸에서 키보드의 마이크로 받아쓴 뒤 비교할 수 있습니다.';}
  }
  setText(text) {
    this.cancel();this.hasNamePlaceholder=/#{2,}/.test(text);this.fullText=speechTarget(text);this.index=0;
    this.lines=readingLines(this.fullText).filter(line=>line.trim());
    this.renderTarget();
  }
  get full(){return this.find('voice-scope').value==='full';}
  get target(){return this.full?this.fullText:(this.lines[this.index]||'');}
  activate(){this.active=true;this.root.hidden=false;this.renderTarget();}
  deactivate(){this.active=false;this.cancel();this.root.hidden=true;}
  cancel(){
    this.generation++;clearTimeout(this.timer);
    const recognition=this.recognition;this.recognition=null;
    if(recognition){recognition.onresult=recognition.onerror=recognition.onend=null;try{recognition.abort();}catch{}}
    this.setListening(false);
  }
  finish(){try{this.recognition?.stop();this.find('voice-state').textContent='인식 결과를 기다리고 있습니다…';}catch{this.cancel();}}
  move(delta){this.cancel();this.index=Math.max(0,Math.min(this.lines.length-1,this.index+delta));this.renderTarget();}
  renderTarget(){
    this.find('voice-position').textContent=!this.lines.length?'연습할 이름을 먼저 넣어주세요':this.full?'전체 콜 연습':`${this.index+1} / ${this.lines.length}구절`;
    this.find('voice-target').textContent=this.target;
    this.find('voice-target').hidden=this.find('voice-hide').checked;
    this.find('voice-transcript').value='';this.find('voice-result').hidden=true;
    this.find('voice-prev').disabled=this.full||this.index===0;
    this.find('voice-next').disabled=this.full||this.index>=this.lines.length-1;
    this.find('voice-start').disabled=!this.Recognition||!speechTarget(this.target);
    this.find('voice-state').textContent=!this.lines.length?'Aa 설정에서 콜에 넣을 이름을 입력하면 연습할 수 있습니다.':this.Recognition?'시작을 누른 뒤 마이크가 켜지면 말하세요.':'키보드의 받아쓰기로 연습할 수 있습니다.';
  }
  setListening(on){
    this.find('voice-start').textContent=on?'■ 인식 마치기':'🎙 말하기 시작';
    this.find('voice-start').setAttribute('aria-pressed',on);
    this.find('voice-transcript').readOnly=on;
  }
  start(){
    if(!this.Recognition||!this.active)return;
    this.cancel();const generation=this.generation;
    let recognition;
    try{recognition=new this.Recognition();}catch{this.find('voice-state').textContent='음성 인식을 시작할 수 없습니다. 키보드 마이크를 이용해 주세요.';return;}
    this.recognition=recognition;
    recognition.lang='ko-KR';recognition.interimResults=true;recognition.maxAlternatives=1;recognition.continuous=this.full;
    this.find('voice-transcript').value='';this.find('voice-result').hidden=true;
    this.setListening(true);this.find('voice-state').textContent='마이크를 연결하고 있습니다…';
    let failed=false;
    recognition.onstart=()=>{if(generation===this.generation)this.find('voice-state').textContent='듣고 있습니다. 위의 콜을 말하세요.';};
    recognition.onresult=event=>{
      if(generation!==this.generation||!this.active)return;
      let transcript='';let final=false;
      for(let n=0;n<event.results.length;n++){transcript+=event.results[n][0].transcript+' ';final=final||event.results[n].isFinal;}
      this.find('voice-transcript').value=transcript.trim();
      this.find('voice-state').textContent=final?'문장을 인식했습니다.': '듣고 있습니다…';
      if(final)this.compare(false);
    };
    recognition.onerror=event=>{
      if(generation!==this.generation)return;
      failed=true;
      const messages={
        'not-allowed':'마이크 사용이 허용되지 않았습니다. Safari의 사이트 설정에서 마이크를 허용하거나 키보드 마이크를 이용해 주세요.',
        'service-not-allowed':'이 환경에서는 음성 인식 서비스를 사용할 수 없습니다. Safari에서 직접 열거나 키보드 마이크로 입력해 주세요.',
        'audio-capture':'마이크를 사용할 수 없습니다. 다른 녹음·통화 앱을 닫고 다시 시도해 주세요.',
        'no-speech':'목소리가 인식되지 않았습니다. 다시 누르고 말해 주세요.',
        'network':'음성 인식 서비스에 연결하지 못했습니다. 인터넷 연결을 확인하거나 키보드 마이크로 입력해 주세요.',
        'language-not-supported':'한국어 음성 인식을 사용할 수 없습니다. 키보드 받아쓰기로 입력해 주세요.',
        'aborted':'음성 인식을 마쳤습니다.',
      };
      this.find('voice-state').textContent=messages[event.error]||'음성 인식이 끝났습니다. 다시 시도하거나 키보드 마이크로 입력해 주세요.';
      this.recognition=null;clearTimeout(this.timer);this.setListening(false);
    };
    recognition.onend=()=>{
      if(generation!==this.generation)return;
      this.recognition=null;clearTimeout(this.timer);this.setListening(false);
      if(this.find('voice-transcript').value.trim()){this.compare(false);if(!failed)this.find('voice-state').textContent='인식이 끝났습니다. 문장을 수정하고 다시 비교할 수 있습니다.';}
      else if(!failed)this.find('voice-state').textContent='인식된 문장이 없습니다. 다시 말하거나 키보드 마이크로 입력해 주세요.';
    };
    try{recognition.start();this.timer=setTimeout(()=>this.finish(),90000);}
    catch{this.cancel();this.find('voice-state').textContent='음성 인식을 시작할 수 없습니다. Safari에서 직접 열거나 키보드 마이크를 이용해 주세요.';}
  }
  compare(manual=true){
    const heard=this.find('voice-transcript').value.trim();
    if(!heard){this.find('voice-state').textContent='먼저 말하거나 인식된 문장을 입력해 주세요.';return;}
    const result=compareSpeech(this.target,heard);
    this.find('voice-result').hidden=false;
    this.find('voice-score').textContent=result.score===null?'비교할 콜이 없습니다':`${result.score}%`;
    this.find('voice-diff').innerHTML=result.tokens.map(t=>`<span class="${t.matched?'matched':'needs-work'}">${escapeHTML(t.text)}</span>`).join(' ');
    this.find('voice-extra').hidden=!result.extra;
    this.find('voice-extra').textContent='추가로 인식된 글자: '+result.extra;
    this.find('voice-score-label').textContent=manual?'수정한 인식문과의 글자 일치율':'인식문과의 글자 일치율';
  }
}
