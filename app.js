import {normalize, groupRecords, searchRecords, suggestions, readingLines, relatedRecords} from './search.mjs';
import {VoicePractice} from './voice.mjs';
import {prepareCatalog, searchSongs, searchGroups, ResearchBrowser, validateResearch} from './research.mjs';

const $ = selector => document.querySelector(selector);
const voice = new VoicePractice($('#voice-panel'));
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const readLocal = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const loadedPrefs = readLocal('mixcall.preferences', {});
const prefs = loadedPrefs && typeof loadedPrefs === 'object' && !Array.isArray(loadedPrefs) ? loadedPrefs : {};
prefs.fontSize = Math.max(18, Math.min(34, Number(prefs.fontSize) || 22));
prefs.theme = ['auto','light','dark'].includes(prefs.theme) ? prefs.theme : 'auto';
prefs.name = typeof prefs.name === 'string' ? prefs.name.slice(0,24) : '';
const stored = readLocal('mixcall.saved', []);
const saved = new Set(Array.isArray(stored) ? stored : []);
let data, records = [], matches = [], current = null, pageSize = 30, practice = false, revealed = 0, original = false;
let voiceMode = false;
let research, researchBrowser, view='mixes', songScope='repertoire', groupScope='all', groupAgency='all';
let toastTimer, lastFocused;
const filters = {query:'', category:'all', kind:'all', savedOnly:false, sort:'source', saved};

function toast(message) {
  const box = $('#toast');
  box.textContent = message; box.hidden = false;
  // A toast must live in the top-layer dialog while a modal is open.
  (document.querySelector('dialog[open]') || document.body).append(box);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { box.hidden = true; }, 2600);
}
function persist(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { toast('이 브라우저에서는 설정을 저장할 수 없습니다.'); }
}
function personalized(text) { return prefs.name ? text.replace(/#{2,}/g, prefs.name) : text; }
function categoryName(id) { return data.categories.find(c => c.id === id)?.name || id; }
function isSaved(record) { return record.sourceIds.some(id => saved.has(id)); }
function highlight(text) {
  const words = filters.query.trim().split(/\s+/).filter(w => w.length > 0 && !/^[ㄱ-ㅎ]+$/.test(w));
  if (!words.length) return escapeHTML(text);
  const pattern = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return String(text).split(new RegExp('(' + pattern + ')', 'gi')).map(part => words.some(w => w.toLocaleLowerCase() === part.toLocaleLowerCase()) ? '<mark>' + escapeHTML(part) + '</mark>' : escapeHTML(part)).join('');
}
function setURL() {
  const url = new URL(location.href);
  for (const [key, value, empty] of [['q',filters.query,''],['c',filters.category,'all'],['k',filters.kind,'all'],['v',filters.savedOnly?'saved':'',''],['sort',filters.sort,'source'],['tab',view,'mixes'],['scope',songScope,'repertoire'],['groups',groupScope,'all'],['agency',groupAgency,'all']]) {
    if (value !== empty) url.searchParams.set(key,value); else url.searchParams.delete(key);
  }
  history.replaceState(history.state, '', url);
}
function readURL() {
  const params = new URLSearchParams(location.search);
  filters.query = (params.get('q') || '').slice(0,300);
  filters.category = data.categories.some(c => c.id === params.get('c')) ? params.get('c') : 'all';
  filters.kind = ['intro','kojo','call','language','combo'].includes(params.get('k')) ? params.get('k') : 'all';
  filters.savedOnly = params.get('v') === 'saved';
  filters.sort = params.get('sort') === 'name' ? 'name' : 'source';
  view=['songs','groups','sources'].includes(params.get('tab'))?params.get('tab'):'mixes';
  songScope=['practice','covers','credited','official','multi','guide','japan','all'].includes(params.get('scope'))?params.get('scope'):'repertoire';
  groupScope=params.get('groups')==='covers'?'covers':'all';
  groupAgency=['none',...(research.groups||[]).map(g=>g.agency)].includes(params.get('agency'))?params.get('agency'):'all';
  if(!groupAgency)groupAgency='all';
  $('#group-agency').value=groupAgency;
  $('#query').value = filters.query; $('#category').value = filters.category; $('#sort').value = filters.sort;
}
function render() {
  if (!data) return;
  $('#mix-view').hidden=view!=='mixes';$('#songs-view').hidden=view!=='songs';$('#groups-view').hidden=view!=='groups';$('#sources-view').hidden=view!=='sources';
  $('.skip').href=view==='groups'?'#group-results':view==='songs'?'#song-results':view==='sources'?'#account-results':'#results';
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===view));
  document.querySelectorAll('[data-song-scope]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.songScope===songScope));
  document.querySelectorAll('[data-group-scope]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.groupScope===groupScope));
  $('#clear-query').hidden=!filters.query;
  $('#search-heading').textContent=view==='groups'?'좋아하는 팀의 콜 찾아보기':view==='songs'?'좋아하는 곡부터 연습하기':view==='sources'?'믹스 자료와 정리계 찾기':'기억나는 한 구절로 찾기';
  if(view==='songs'){
    const id=new URLSearchParams(location.hash.slice(1)).get('song');
    const selected=research.songs.find(s=>s.id===id);
    $('#songs-view').classList.toggle('single-song',!!selected);
    $('#song-back').hidden=!selected;
    $('#song-back').textContent=history.state?.songPage?'← '+history.state.backLabel:'← 곡 목록';
    researchBrowser.renderSongs(filters.query,songScope,selected);
    return;
  }
  if(view==='groups'){researchBrowser.renderGroups(filters.query,groupScope,groupAgency);return;}
  if(view==='sources'){researchBrowser.renderSources(filters.query);return;}
  drawRecent();
  $('#course').hidden=!!filters.query||filters.savedOnly||filters.category!=='all'||filters.kind!=='all'||!courseItems.length;
  const suggestedGroups=filters.query?searchGroups(research.groups||[],research.songs,filters.query):[];
  $('#group-suggestions').hidden=!suggestedGroups.length;
  $('#group-suggestions').innerHTML='<span>관련 팀</span>'+suggestedGroups.slice(0,5).map(g=>`<button data-group="${escapeHTML(g.id)}">${escapeHTML(g.name)} ↗</button>`).join('');
  const suggestedSongs=filters.query?searchSongs(research.songs,filters.query,'all',research.groups||[]):[];
  $('#song-suggestions').hidden=!suggestedSongs.length;
  $('#song-suggestions').innerHTML='<span>관련 곡</span>'+suggestedSongs.slice(0,5).map(s=>`<button data-song="${escapeHTML(s.id)}">${escapeHTML(s.title)} ↗</button>`).join('');
  matches = searchRecords(records,filters);
  const totalSaved = records.filter(isSaved).length;
  $('#saved-count').textContent = totalSaved;
  $('#all-view').setAttribute('aria-pressed',!filters.savedOnly);
  $('#saved-view').setAttribute('aria-pressed',filters.savedOnly);
  $('#clear-query').hidden = !filters.query;
  for (const button of document.querySelectorAll('[data-kind]')) button.setAttribute('aria-pressed',button.dataset.kind === filters.kind);
  $('#result-count').textContent = filters.query ? `검색 결과 ${matches.length}개` : `${filters.savedOnly?'즐겨찾기':'전체'} ${matches.length}개`;
  const category = data.categories.find(c => c.id === filters.category);
  $('#active-category').hidden = !category;
  if (category) $('#active-category').textContent = category.id === 'combos' ? '원본에 수록된 연결 순서와 사용 곡 예시입니다. 구성 믹스를 누르면 해당 가이드를 찾습니다.' : category.sections.join(' · ');
  $('#results').innerHTML = matches.slice(0,pageSize).map(record => {
    const preview = personalized(record.text).replace(/[ \t]{3,}/g,' ');
    const title = record.name.replace(/\n/g,' ');
    return `<article class="mix-card"><button class="card-open" data-open="${record.id}" aria-label="${escapeHTML(title)} 전체 읽기"><div class="tags">${record.categories.map(id => `<span class="tag ${id==='korean'?'accent':''}">${escapeHTML(categoryName(id))}</span>`).join('')}</div><h2>${highlight(title)}</h2><p class="preview">${highlight(preview)}</p><span class="card-bottom">${record.resources.length?'<span>참고 자료 '+record.resources.length+'</span>':''}${record.sources.length>1?'<span>중복 통합 '+record.sources.length+'</span>':''}<span class="read-more">전체 읽기 ↗</span></span></button><button class="save-card" data-save="${record.id}" aria-label="${escapeHTML(title)} 즐겨찾기" aria-pressed="${isSaved(record)}">${isSaved(record)?'★':'☆'}</button></article>`;
  }).join('');
  $('#load-more').hidden = matches.length <= pageSize;
  $('#load-more').textContent = `더 보기 (${Math.min(pageSize,matches.length)} / ${matches.length})`;
  $('#empty').hidden = matches.length > 0;
  if (!matches.length) {
    $('#empty-title').textContent = filters.savedOnly && !totalSaved ? '아직 즐겨찾기가 없습니다.' : '검색 결과가 없습니다.';
    $('#empty-text').textContent = filters.savedOnly && !totalSaved ? '자주 쓰는 콜 옆의 ☆를 눌러 모아두세요.' : '짧은 구절이나 초성으로 다시 찾아보세요. 여러 단어를 입력하면 모두 포함된 항목을 찾습니다.';
    $('#suggestions').innerHTML = suggestions(records,filters.query).map(name=>`<button data-query="${escapeHTML(name)}">${escapeHTML(name)}</button>`).join('');
  }
}
function toggleSave(id) {
  const record = records.find(r => r.sourceIds.includes(id));
  if (!record) return;
  if (isSaved(record)) record.sourceIds.forEach(k => saved.delete(k)); else saved.add(record.id);
  persist('mixcall.saved',[...saved]); render();
  if (current) updateReaderSave();
}
function updateReaderSave() {
  $('#reader-save').textContent = isSaved(current)?'★ 저장됨':'☆ 즐겨찾기';
  $('#reader-save').setAttribute('aria-pressed',isSaved(current));
}
function safeURL(url) { try { const u = new URL(url); return /^https?:$/.test(u.protocol)?escapeHTML(u.href):'#'; } catch { return '#'; } }
const recentKey='mixcall.recent.v1';
const storedRecent=readLocal(recentKey,[]);
let recent=Array.isArray(storedRecent)?storedRecent.slice(0,20):[];
function drawRecent(){
  const rows=recent.map(id=>records.find(r=>r.id===id)).filter(Boolean);
  $('#recent').hidden=!rows.length||!!filters.query||filters.savedOnly||filters.category!=='all'||filters.kind!=='all';
  $('#recent-list').innerHTML=rows.map(r=>`<button data-open="${escapeHTML(r.id)}">${escapeHTML(r.name)}</button>`).join('');
  $('#recent-list').scrollLeft=0;
}
$('#recent-clear').onclick=()=>{recent=[];persist(recentKey,recent);drawRecent();};
const levels={beginner:['초심자',7,8,9,11,6,12,13],intermediate:['중급',9,10,11,12,13,14,15,16],advanced:['심화',5,6,7,8,9,11,12]};
const resume=readLocal('mixcall.course.v1',{});
const cursor={...resume?.cursor};
let level=Object.hasOwn(levels,resume?.level)?resume.level:'beginner';
let courseItems=[],inCourse=false;
function drawCourse(){
  const [label,...order]=levels[level];
  const pool=records.filter(r=>r.categories.includes(level));
  courseItems=[...new Set([...order.map(n=>pool.find(r=>r.sourceIds.includes(level+'-'+n))).filter(Boolean),...pool])];
  if(!courseItems.length)return;
  const lesson=$('#lesson');
  lesson.innerHTML=courseItems.map((r,i)=>`<option value="${r.id}">${i+1}. ${escapeHTML(r.name)}</option>`).join('');
  if(courseItems.some(r=>r.id===cursor[level]))lesson.value=cursor[level];
  document.querySelectorAll('[data-level]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.level===level));
  $('#course-step').textContent=(lesson.value===cursor[level]?'이어하기 · ':'')+(lesson.selectedIndex+1)+' / '+courseItems.length;
}
function rememberLesson(){
  cursor[level]=$('#lesson').value;
  persist('mixcall.course.v1',{level,cursor});
  drawCourse();
}
function startLesson(mode){
  rememberLesson();
  openReader(cursor[level],true,true);
  history.replaceState({...history.state,lessonMode:mode},'',location.href);
  $('#'+mode+'-mode').click();
  $('#reader-scroll').scrollTop=0;
}
$('#levels').onclick=e=>{
  if(!e.target.dataset.level)return;
  level=e.target.dataset.level;
  persist('mixcall.course.v1',{level,cursor});
  drawCourse();
};
$('#lesson').onchange=rememberLesson;
document.querySelectorAll('[data-start]').forEach(b=>b.onclick=()=>startLesson(b.dataset.start));
function stepMix(delta){
  const lesson=$('#lesson'),next=lesson.selectedIndex+delta;
  if(!inCourse||next<0||next>=courseItems.length)return;
  lesson.selectedIndex=next;
  startLesson(voiceMode?'voice':practice?'practice':'read');
}
$('#back-mix').onclick=()=>stepMix(-1);
$('#next-mix').onclick=()=>stepMix(1);
function openReader(id, changeURL=true,course=false) {
  const record = records.find(r => r.sourceIds.includes(id));
  if (!record) { if (location.hash) toast('해당 항목을 찾지 못했습니다.'); return; }
  recent=[record.id,...recent.filter(item=>item!==record.id)].slice(0,20);
  persist(recentKey,recent);
  inCourse=course;
  $('#course-nav').hidden=!course;
  if(course){
    const i=$('#lesson').selectedIndex;
    $('#position').textContent=levels[level][0]+' '+(i+1)+' / '+courseItems.length;
    $('#back-mix').disabled=i===0;
    $('#next-mix').disabled=i===courseItems.length-1;
  }
  const wasOpen = $('#reader').open;
  voice.deactivate();voiceMode=false;voice.setText(personalized(record.text));
  current=record; practice=false; revealed=0; original=false;
  if (!wasOpen) lastFocused=document.activeElement;
  const fromSong=wasOpen||!changeURL?history.state?.fromSong:new URLSearchParams(location.hash.slice(1)).get('song');
  $('#reader-songs').hidden=!!fromSong;
  $('#reader-close').setAttribute('aria-label',fromSong?'곡으로 돌아가기':'읽기 닫기');
  $('#reader-close').firstChild.textContent=fromSong?'← 곡으로 ':'닫기 ';
  if (changeURL) {
    if(!wasOpen)rememberPage();
    const url=new URL(location.href); url.hash='mix='+record.id;
    if(wasOpen) history.replaceState({...history.state,lessonMode:null},'',url); else history.pushState({mixReader:true,fromSong},'',url);
  }
  $('#reader-title').textContent=record.name;
  $('#reader-tags').innerHTML=record.categories.map(id=>`<span class="tag ${id==='korean'?'accent':''}">${escapeHTML(categoryName(id))}</span>`).join('');
  const origins=record.origins.filter(o=>o!=='바로가기' && o!==record.name);
  $('#reader-origin').textContent=origins.length?'원본 믹스·출처: '+origins.join(' / '):record.ingredients.length?record.example:'';
  updateReaderSave();
  $('#reader-components').hidden=!record.ingredients.length;
  $('#reader-components').innerHTML=record.ingredients.length?'<h3>연결 순서</h3><ol>'+record.ingredients.map(name=>`<li><button data-component="${escapeHTML(name)}">${escapeHTML(name)}</button></li>`).join('')+'</ol>':'';
  $('#reader-note').hidden=!record.note;
  $('#reader-note').textContent=record.note;
  $('#reader-resources').innerHTML=record.resources.length?'<h3>참고 영상·자료</h3><div class="resource-links">'+record.resources.map((r,i)=>`<a class="resource-link" href="${safeURL(r.url)}" target="_blank" rel="noopener noreferrer">▶ ${escapeHTML(r.label==='바로가기'?`참고 자료 ${i+1}`:r.label)} ↗</a>`).join('')+'</div>':'<h3>참고 자료</h3><p class="small-note">이 항목에는 원본에 직접 연결된 영상이 없습니다.</p>';
  const related=relatedRecords(records,record);
  $('#reader-related').innerHTML=related.length?'<h3>함께 볼 믹스</h3><div class="related-list">'+related.map(r=>`<button data-open="${r.id}">${escapeHTML(r.name)}</button>`).join('')+'</div>':'';
  $('#reader-sources').innerHTML=record.sources.map(r=>`<a href="${safeURL(r.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHTML(categoryName(r.category))} · ${r.sourceRow?`${r.sourceRow}행`:'일본어 출처 원문'} ↗</a>${r.origin?'<p>출처 표기: '+escapeHTML(r.origin)+'</p>':''}`).join('')+(records.some(r=>r.id!==record.id && normalize(r.name)===normalize(record.name))?'<p>같은 이름에 서로 다른 원문 표기가 있어 별도 항목으로 유지했습니다.</p>':'');
  const linkedSongs=research.songs.filter(s=>s.placements.some(p=>p.mixIds.some(id=>record.sourceIds.includes(id))));
  $('#reader-songs').innerHTML=linkedSongs.length?'<h3>이 믹스로 연습할 곡</h3><div class="related-list">'+linkedSongs.map(s=>`<button data-song="${escapeHTML(s.id)}">${escapeHTML(s.title)} ↗</button>`).join('')+'</div><p class="small-note">곡 카드에서 사용 구간과 국내 커버 근거를 확인하세요.</p>':'';
  const annotations=record.sources.map(r=>r.annotation).filter(Boolean);
  $('#reader-evidence').innerHTML=annotations.length?'<h3>외부 자료 보강</h3>'+annotations.map(a=>`<p class="small-note">${escapeHTML(a.note)}</p><p class="evidence-links">${a.sourceIds.map(id=>researchBrowser.sourceLink(id)).join(' · ')}</p>`).join(''):'';
  document.querySelector('.source-details').open=false;
  renderChant();
  if (!wasOpen) { $('#reader').showModal(); document.body.classList.add('modal-open'); }
  $('#reader-scroll').scrollTop=0;
  if (!wasOpen) $('#reader-close').focus({preventScroll:true});
}
function closeReaderFromURL() {
  voice.deactivate();voiceMode=false;
  $('#reader').close(); document.body.classList.remove('modal-open'); current=null;
  const focusId=lastFocused?.closest('#recent-list button')?.dataset.open;
  drawRecent();
  if(focusId)lastFocused=$('#recent-list button');
  if(lastFocused?.isConnected) lastFocused.focus({preventScroll:true});
}
function closeReader() {
  if(history.state?.mixReader) history.back();
  else { const url=new URL(location.href);url.hash='';history.replaceState(null,'',url);closeReaderFromURL(); }
}
function showFromHash() {
  let id='',song='',group=''; try{const p=new URLSearchParams(location.hash.slice(1));id=p.get('mix')||'';song=p.get('song')||'';group=p.get('group')||'';}catch{}
  if(song){openSong(song,false);return;}
  if(group){openGroup(group,false);return;}
  if(id){
    const mode=history.state?.lessonMode;
    if(cursor[level]===id&&['read','voice','practice'].includes(mode)){
      openReader(id,false,true);
      $('#'+mode+'-mode').click();
    }else openReader(id,false);
  } else if($('#reader').open) closeReaderFromURL();
}
function openGroup(id,changeURL=true){
  const group=(research.groups||[]).find(g=>g.id===id);if(!group)return;
  if($('#reader').open)closeReaderFromURL();
  view='groups';groupScope='all';groupAgency='all';filters.query='';$('#query').value='';$('#group-agency').value='all';render();
  if(changeURL){setURL();const u=new URL(location.href);u.hash='group='+id;history.replaceState(null,'',u);}
  const card=document.getElementById('group-'+id);if(card){card.open=true;card.scrollIntoView({block:'start'});card.querySelector('summary').focus({preventScroll:true});}
}
function rememberPage(){
  const expanded=[...document.querySelectorAll('#songs-view:not([hidden]) details,#groups-view:not([hidden]) details')].flatMap((el,i)=>el.open?[i]:[]);
  history.replaceState({...history.state,expanded,y:scrollY,limit:pageSize},'',location.href);
}
function openSong(id,changeURL=true){
  if(!research.songs.some(s=>s.id===id))return;
  clearTimeout(inputTimer);
  if(changeURL){
    rememberPage();
    const u=new URL(location.href);
    u.searchParams.set('tab','songs');u.hash='song='+id;
    const backLabel=$('#reader').open?'믹스로 돌아가기':view==='groups'?'그룹으로 돌아가기':view==='mixes'?'믹스 사전':filters.query?'검색 결과':'곡 목록';
    history.pushState({songPage:true,backLabel},'',u);
  }
  if($('#reader').open)closeReaderFromURL();
  view='songs';render();
  $('#song-back').focus({preventScroll:true});
  $('#song-back').scrollIntoView({block:'start'});
}
function backToSongs(){
  if(history.state?.songPage){history.back();return;}
  clearDetailHash();render();
  $('#songs-view').scrollIntoView({block:'start'});
}
$('#song-back').onclick=backToSongs;
function decorateLine(line) {
  const escaped=escapeHTML(line);
  return escaped.replace(/(👏[\u{1F3FB}-\u{1F3FF}\uFE0F]*|\b[Xx]\s*\d+|\([^)]*\))/gu,'<span class="cue">$1</span>');
}
function renderChant() {
  if (!current) return;
  $('#read-mode').setAttribute('aria-pressed',!practice&&!voiceMode);
  $('#practice-mode').setAttribute('aria-pressed',practice);
  $('#voice-mode').setAttribute('aria-pressed',voiceMode);
  $('#original-toggle').setAttribute('aria-pressed',original);
  $('#original-toggle').textContent=original?'편한 줄바꿈':current.transcription?'한글 표기 그대로':'원문 보기';
  $('#original-toggle').disabled=practice||voiceMode;
  $('#chant').hidden=voiceMode;
  const text=original?current.text:personalized(current.text);
  const lines=readingLines(text).filter(line=>!practice||line.trim());
  $('#chant').classList.toggle('original',original);
  if(original) $('#chant').textContent=text;
  else $('#chant').innerHTML=lines.slice(0,practice?revealed:undefined).map(line=>line?'<p>'+decorateLine(line)+'</p>':'<p class="stanza" aria-hidden="true"></p>').join('')+(practice&&revealed===0?'<p class="unrevealed">먼저 떠올려 보고, 한 구절씩 확인하세요.</p>':'');
  $('#practice-controls').hidden=!practice;
  $('#practice-progress').textContent=`${Math.min(revealed,lines.length)} / ${lines.length}구절`;
  $('#reveal-line').textContent=revealed===0?'첫 구절 보기':revealed>=lines.length?'모두 확인했습니다':'다음 구절 보기';
  $('#reveal-line').disabled=revealed>=lines.length;
  $('#reading-note').hidden=original||voiceMode;
  $('#name-applied').hidden=original||(!prefs.name&&!voiceMode)||!/#{2,}/.test(current.text);
  $('#name-applied').textContent=prefs.name?`이름 적용: ${prefs.name}`:'Aa 설정에서 이름을 넣으면 이름 부분도 연습할 수 있습니다.';
}
async function copyText(text,message='복사했습니다.') {
  try { await navigator.clipboard.writeText(text); toast(message); }
  catch {
    const input=document.createElement('textarea'); input.value=text;input.style.position='fixed';input.style.opacity='0';
    ($('#reader').open?$('#reader'):document.body).append(input);input.focus();input.select();
    let copied=false; try{copied=document.execCommand('copy');}catch{} input.remove();
    toast(copied?message:'복사하지 못했습니다. 텍스트를 길게 눌러 복사해 주세요.');
  }
}
function applyPreferences() {
  document.documentElement.dataset.theme=prefs.theme;
  document.documentElement.style.setProperty('--chant-size',prefs.fontSize/16+'rem');
  $('#font-label').textContent=prefs.fontSize+'px';
  $('#font-smaller').disabled=prefs.fontSize<=18;$('#font-larger').disabled=prefs.fontSize>=34;
  $('#oshi-name').value=prefs.name;
  for(const button of document.querySelectorAll('[data-theme]')) if(button.tagName==='BUTTON') button.setAttribute('aria-pressed',button.dataset.theme===prefs.theme);
  $('meta[name="theme-color"]').content=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}
function clearDetailHash(){if(/(?:^#|&)(?:song|group)=/.test(location.hash)){const u=new URL(location.href);u.hash='';history.replaceState(null,'',u);}}
function setQuery(query) { clearDetailHash();filters.query=query;$('#query').value=query;pageSize=30;setURL();render(); }
function resetFilters() {
  Object.assign(filters,{query:'',category:'all',kind:'all',savedOnly:false});
  $('#query').value='';$('#category').value='all';pageSize=30;setURL();render();
}
document.addEventListener('click',event=>{
  const tab=event.target.closest('[data-view]');if(tab){clearDetailHash();view=tab.dataset.view;setURL();render();return;}
  const scope=event.target.closest('[data-song-scope]');if(scope){clearDetailHash();songScope=scope.dataset.songScope;setURL();render();return;}
  const groupScopeButton=event.target.closest('[data-group-scope]');if(groupScopeButton){clearDetailHash();groupScope=groupScopeButton.dataset.groupScope;setURL();render();return;}
  const group=event.target.closest('[data-group]');if(group){openGroup(group.dataset.group);return;}
  const groupShare=event.target.closest('[data-group-share]');if(groupShare){const url=new URL(location.href);url.search='';url.searchParams.set('tab','groups');url.hash='group='+groupShare.dataset.groupShare;copyText(url.href,'팀 링크를 복사했습니다.');return;}
  const summary=event.target.closest('#song-results .song-card > summary');
  if(summary){
    event.preventDefault();
    if($('#songs-view').classList.contains('single-song'))backToSongs();
    else openSong(summary.parentElement.dataset.songId);
    return;
  }
  const song=event.target.closest('[data-song]');if(song){openSong(song.dataset.song);return;}
  const songShare=event.target.closest('[data-song-share]');if(songShare){const url=new URL(location.href);url.search='';url.searchParams.set('tab','songs');url.searchParams.set('scope','all');url.hash='song='+songShare.dataset.songShare;copyText(url.href,'곡 링크를 복사했습니다.');return;}
  const open=event.target.closest('[data-open]');if(open){openReader(open.dataset.open);return;}
  const save=event.target.closest('[data-save]');if(save){toggleSave(save.dataset.save);return;}
  const query=event.target.closest('[data-query]');if(query){setQuery(query.dataset.query);return;}
  const kind=event.target.closest('[data-kind]');if(kind){filters.kind=kind.dataset.kind;pageSize=30;setURL();render();return;}
  const theme=event.target.closest('button[data-theme]');if(theme){prefs.theme=theme.dataset.theme;persist('mixcall.preferences',prefs);applyPreferences();return;}
  const component=event.target.closest('[data-component]');if(component){
    const name=component.dataset.component;
    const found=records.find(r=>normalize(r.name)===normalize(name))||records.find(r=>normalize(r.name).replace(/믹스/g,'')===normalize(name).replace(/믹스/g,''));
    if(found)openReader(found.id);else{toast('이 이름으로 검색합니다.');const url=new URL(location.href);url.hash='';history.replaceState(null,'',url);closeReaderFromURL();resetFilters();setQuery(name);}
  }
});
let inputTimer;
$('#query').addEventListener('input',()=>{clearTimeout(inputTimer);inputTimer=setTimeout(()=>setQuery($('#query').value),90);});
$('#search-form').addEventListener('submit',e=>{e.preventDefault();clearTimeout(inputTimer);setQuery($('#query').value);$('#query').blur();});
$('#clear-query').addEventListener('click',()=>{clearTimeout(inputTimer);setQuery('');$('#query').focus();});
$('#category').addEventListener('change',e=>{filters.category=e.target.value;pageSize=30;setURL();render();});
$('#sort').addEventListener('change',e=>{filters.sort=e.target.value;setURL();render();});
$('#group-agency').addEventListener('change',e=>{clearDetailHash();groupAgency=e.target.value;setURL();render();});
$('#reset-groups').addEventListener('click',()=>{groupScope='all';groupAgency='all';$('#group-agency').value='all';setQuery('');});
$('#saved-view').addEventListener('click',()=>{filters.savedOnly=true;pageSize=30;setURL();render();});
$('#all-view').addEventListener('click',()=>{filters.savedOnly=false;pageSize=30;setURL();render();});
$('#reset-filters').addEventListener('click',resetFilters);
$('#load-more').addEventListener('click',()=>{pageSize+=30;render();});
$('#reader-close').addEventListener('click',closeReader);
$('#reader').addEventListener('cancel',event=>{event.preventDefault();closeReader();});
$('#reader').addEventListener('click',event=>{if(event.target===$('#reader'))closeReader();});
$('#reader-save').addEventListener('click',()=>{if(current)toggleSave(current.id);});
$('#reader-copy').addEventListener('click',()=>{if(current)copyText(current.name+'\n\n'+(original?current.text:personalized(current.text)));});
$('#reader-share').addEventListener('click',async()=>{
  if(!current)return;const url=new URL(location.href);url.search='';url.hash='mix='+current.id;
  if(navigator.share)try{await navigator.share({title:current.name,url:url.href});return;}catch(e){if(e.name==='AbortError')return;}
  await copyText(url.href,'항목 링크를 복사했습니다.');
});
$('#read-mode').addEventListener('click',()=>{voice.deactivate();voiceMode=false;practice=false;renderChant();});
$('#practice-mode').addEventListener('click',()=>{voice.deactivate();voiceMode=false;practice=true;original=false;revealed=0;renderChant();});
$('#voice-mode').addEventListener('click',()=>{if(!current)return;practice=false;original=false;voiceMode=true;voice.setText(personalized(current.text));voice.activate();renderChant();});
$('#reveal-line').addEventListener('click',()=>{revealed++;renderChant();});
$('#restart-practice').addEventListener('click',()=>{revealed=0;renderChant();});
$('#original-toggle').addEventListener('click',()=>{original=!original;renderChant();});
$('#settings-open').addEventListener('click',()=>{$('#settings').showModal();document.body.classList.add('modal-open');});
$('#reader-settings').addEventListener('click',()=>{voice.cancel();$('#settings').showModal();});
$('#settings-close').addEventListener('click',()=>$('#settings').close());
$('#settings').addEventListener('close',()=>{if(!$('#reader').open)document.body.classList.remove('modal-open');});
$('#settings').addEventListener('click',e=>{if(e.target===$('#settings'))$('#settings').close();});
$('#font-smaller').addEventListener('click',()=>{prefs.fontSize=Math.max(18,prefs.fontSize-2);applyPreferences();persist('mixcall.preferences',prefs);});
$('#font-larger').addEventListener('click',()=>{prefs.fontSize=Math.min(34,prefs.fontSize+2);applyPreferences();persist('mixcall.preferences',prefs);});
$('#oshi-name').addEventListener('input',e=>{prefs.name=e.target.value.trim().slice(0,24);persist('mixcall.preferences',prefs);if(current)voice.setText(personalized(current.text));render();renderChant();});
let handledURL='';
window.addEventListener('popstate',()=>{
  if(!data)return;
  clearTimeout(inputTimer);
  handledURL=location.href;
  const state=history.state;
  pageSize=state?.limit||30;
  readURL();render();showFromHash();
  if(state?.expanded){
    const details=document.querySelectorAll('#songs-view:not([hidden]) details,#groups-view:not([hidden]) details');
    for(const i of state.expanded)if(details[i])details[i].open=true;
    const address=location.href;
    requestAnimationFrame(()=>{if(location.href===address)window.scrollTo({top:state.y,behavior:'instant'});});
  }
});
window.addEventListener('hashchange',()=>{
  if(data&&handledURL!==location.href)showFromHash();
  handledURL='';
});
window.addEventListener('storage',event=>{if(event.key==='mixcall.saved'){const other=readLocal('mixcall.saved',[]);saved.clear();if(Array.isArray(other))other.forEach(id=>saved.add(id));render();if(current)updateReaderSave();}});
document.addEventListener('keydown',event=>{if(event.key==='/'&&!document.querySelector('dialog[open]')&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){event.preventDefault();$('#query').focus();}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)voice.cancel();});
window.addEventListener('pagehide',()=>voice.cancel());
function networkStatus() {$('#offline-status').hidden=navigator.onLine;}
window.addEventListener('online',networkStatus);window.addEventListener('offline',networkStatus);networkStatus();
async function load() {
  $('#load-error').hidden=true;
  try{
    const results=await Promise.allSettled(['./data.json','./research.json'].map(async url=>{const r=await fetch(url);if(!r.ok)throw new Error(r.status);return r.json();}));
    if(results[0].status!=='fulfilled')throw results[0].reason;
    const originalData=results[0].value;
    data=originalData;if(!data.records?.length||!data.categories?.length)throw new Error('Invalid dataset');
    research=results[1].status==='fulfilled'?results[1].value:null;
    if(!research||validateResearch(research,originalData).length){
      research={sources:[],songs:[],groups:[],accounts:[],mixes:[],annotations:[]};
      $('#research-status').hidden=false;$('#research-status').textContent='곡·외부 자료를 불러오지 못했습니다. 원본 사전은 이용할 수 있으며, 새로고침하면 다시 시도합니다.';
    }else{$('#research-status').hidden=false;$('#research-status').textContent=`추가 자료: ${(research.groups||[]).length}팀 · ${research.songs.length}곡 · 믹스 ${research.mixes.length}개 형태 · 정리계 ${research.accounts.length}곳`;}
    if(research.mixes.length)data=prepareCatalog(originalData,research);
    records=groupRecords(data);drawCourse();
    researchBrowser=new ResearchBrowser(research,records);
    $('#group-method-text').textContent=research.groupMethodology||'';
    const agencies=[...new Set((research.groups||[]).map(g=>g.agency).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
    $('#group-agency').innerHTML='<option value="all">전체 소속</option>'+agencies.map(a=>`<option value="${escapeHTML(a)}">${escapeHTML(a)}</option>`).join('')+'<option value="none">소속 표기 없음</option>';
    $('#research-checked').textContent=research.checkedAt?`자료 확인 ${research.checkedAt} · 각 카드에서 게시·수정일과 확인 범위를 볼 수 있습니다.`:'외부 자료를 불러오지 못했습니다.';
    $('#collection-method-text').textContent=[research.methodology,research.setlistMethodology].filter(Boolean).join(' ');
    $('#category').innerHTML='<option value="all">전체 분류</option>'+data.categories.map(c=>`<option value="${c.id}">${escapeHTML(c.name)} (${c.count})</option>`).join('');
    $('#data-summary').textContent=`${data.categories.length}개 분류 · ${records.length}개 검색 항목 · 같은 원문은 한곳에 모았습니다`;
    const date=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric'}).format(new Date(data.importedAt));
    $('#source-date').textContent=`${date}에 가져온 원본 ${originalData.records.length}개 항목 기준 · 외부 보강은 별도 출처를 표시합니다. 실시간 갱신 자료가 아닙니다.`;
    $('#source-link').href=data.sourceUrl;readURL();render();showFromHash();
  }catch(error){$('#load-error').hidden=false;$('#result-count').textContent='자료를 불러오지 못했습니다.';$('#data-summary').textContent='연결 상태를 확인해 주세요.';}
}
$('#retry-load').addEventListener('click',load);
applyPreferences();load();

if('serviceWorker' in navigator&&location.protocol==='https:'){
  navigator.serviceWorker.register('./sw.js',{scope:'./'}).then(registration=>{
    function showUpdate(){if(registration.waiting)$('#update-banner').hidden=false;}
    showUpdate();registration.addEventListener('updatefound',()=>{const installing=registration.installing;installing?.addEventListener('statechange',()=>{if(installing.state==='installed'&&navigator.serviceWorker.controller)showUpdate();});});
    $('#apply-update').addEventListener('click',()=>registration.waiting?.postMessage('SKIP_WAITING'));
    let refreshing=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!refreshing&&navigator.serviceWorker.controller){refreshing=true;location.reload();}});
  }).catch(()=>{});
}
