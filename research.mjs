import {normalize, initials} from './search.mjs';

// External evidence is an overlay; the supplied sheet remains unchanged.
export function prepareCatalog(original, research) {
  const records=[...original.records,...research.mixes].map(r=>({...r,resources:[...r.resources],aliases:[...(r.aliases||[])]}));
  for(const annotation of research.annotations){
    const record=records.find(r=>r.id===annotation.mixId);
    if(record){record.aliases.push(...annotation.aliases);record.annotation=annotation;}
  }
  for(const record of records){
    const songs=research.songs.filter(s=>s.placements.some(p=>p.mixIds.includes(record.id)));
    record.linkedSearch=songs.map(s=>[s.title,s.titleJa,s.artist,...s.aliases,...s.coverEvidence.map(e=>e.team)].join(' ')).join(' ');
  }
  return {...original,records,categories:[...original.categories,{id:'supplement',name:'일본 자료 보강',sections:['한글 독음과 출처를 추가한 별형 · 국내 곡별 채택 여부는 곡 카드에서 확인'],count:research.mixes.length}]};
}
export function coverTeams(song){return [...new Set(song.coverEvidence.map(e=>e.team))];}
export function searchSongs(songs,query='',scope='covers'){
  const initial=/^[ㄱ-ㅎ\s]+$/.test(query.trim());
  const tokens=query.trim().split(/\s+/).map(normalize).filter(Boolean);
  return songs.filter(s=>{
    const count=coverTeams(s).length;
    if(scope==='covers'&&!count||scope==='multi'&&count<2||scope==='japan'&&count||scope==='guide'&&!s.guideSourceIds.length)return false;
    const body=[s.title,s.titleJa,s.artist,...s.aliases,...coverTeams(s)].join(' ');
    const index=normalize(initial?initials(body):body);
    return tokens.every(t=>index.includes(t));
  }).sort((a,b)=>coverTeams(b).length-coverTeams(a).length||songs.indexOf(a)-songs.indexOf(b));
}
export function validateResearch(research,original){
  const sources=new Set(research.sources.map(s=>s.id)),mixes=new Set([...original.records,...research.mixes].map(r=>r.id)),errors=[];
  function refs(ids,where){for(const id of ids)if(!sources.has(id))errors.push(`${where}: unknown source ${id}`);}
  for(const key of ['sources','songs','mixes'])if(new Set(research[key].map(r=>r.id)).size!==research[key].length)errors.push(`${key}: duplicate IDs`);
  for(const r of research.mixes){if(!r.text.trim()||!r.transcription)errors.push(`${r.id}: missing transcription`);refs([r.sourceRef],r.id);}
  for(const a of research.annotations){if(!mixes.has(a.mixId))errors.push(`Unknown annotation ${a.mixId}`);refs(a.sourceIds,a.mixId);}
  for(const s of research.songs){
    refs(s.guideSourceIds,s.id);
    for(const e of s.coverEvidence){if(!e.sourceIds.length)errors.push(`${s.id}: unsourced cover`);refs(e.sourceIds,s.id);}
    for(const p of s.placements){
      for(const id of p.mixIds)if(!mixes.has(id))errors.push(`${s.id}: unknown mix ${id}`);
      refs(p.sourceIds,s.id);
      if(!p.sourceIds.length&&!p.section.includes('구간 미표기'))errors.push(`${s.id}: unsourced timing`);
    }
  }
  return errors;
}
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safe=url=>{try{const u=new URL(url);return /^https?:$/.test(u.protocol)?escape(u.href):'#';}catch{return '#';}};
export class ResearchBrowser{
  constructor(research,records){this.research=research;this.records=records;}
  sourceLink(id){const s=this.research.sources.find(s=>s.id===id);return s?`<a href="${safe(s.url)}" target="_blank" rel="noopener noreferrer">${escape(s.label)} ↗</a>`:'';}
  record(id){return this.records.find(r=>r.sourceIds.includes(id));}
  mixButton(id){const r=this.record(id);return r?`<button data-open="${escape(r.id)}">${escape(r.name)} ↗</button>`:'';}
  renderSongs(query,scope){
    const songs=searchSongs(this.research.songs,query,scope);
    const openIds=[...document.querySelectorAll('#song-results details[open]')].map(el=>el.dataset.songId);
    document.querySelector('#song-count').textContent=`${songs.length}곡 · 수집 자료의 국내 팀 수 순`;
    document.querySelector('#song-empty').hidden=!!songs.length;
    document.querySelector('#song-results').innerHTML=songs.map(s=>{
      const teams=coverTeams(s);
      const placements=s.placements.map(p=>`<li><h3>${escape(p.section)}</h3><div class="related-list">${p.mixIds.map(id=>this.mixButton(id)).join('<span class="chain-arrow" aria-hidden="true">→</span>')}</div>${p.note?`<p class="small-note">${escape(p.note)}</p>`:''}<p class="evidence-links">${p.sourceIds.length?p.sourceIds.map(id=>this.sourceLink(id)).join(' · '):p.mixIds.map(id=>`<a href="${safe(this.record(id).sourceUrl)}" target="_blank" rel="noopener noreferrer">시트의 곡 전용·콤보 원문 ↗</a>`).join(' · ')}</p></li>`).join('');
      return `<details class="song-card" id="song-${escape(s.id)}" data-song-id="${escape(s.id)}" ${openIds.includes(s.id)?'open':''}>
        <summary><span class="song-card-heading"><span class="tags"><span class="tag ${teams.length?'accent':''}">${teams.length?`국내 ${teams.length}팀 자료`:'일본 사용 예시'}</span><span class="tag">${placements?'연습 연결':'원문 가이드 링크'}</span></span><strong>${escape(s.title)}</strong><span class="song-subtitle">${escape(s.artist)} · ${escape(s.titleJa)}</span><span class="song-teams">${escape(teams.join(' · ')||'국내 커버 근거 미확보')}</span></span><span class="song-expand" aria-hidden="true">＋</span></summary>
        <div class="song-body">${s.note?`<p class="small-note">${escape(s.note)}</p>`:''}
        ${placements?`<ol class="song-timeline">${placements}</ol>`:'<p class="guide-note">가이드에 실린 믹스와 구간은 아래 게시물에서 확인하세요.</p>'}
        ${s.guideSourceIds.length?`<div class="song-guides"><h3>국내 팀 가이드 열기</h3>${s.guideSourceIds.map(id=>this.sourceLink(id)).join('')}<p class="small-note">공개 검색에서 가이드 안내를 확인했습니다. 이미지 전체를 옮긴 자료는 아닙니다.</p></div>`:''}
        <details class="song-evidence"><summary>커버 근거 ${teams.length?`· ${teams.length}팀`:''} 확인</summary>${s.coverEvidence.length?s.coverEvidence.map(e=>`<p><b>${escape(e.team)}</b> · ${escape(e.kind)}<br>${e.sourceIds.map(id=>this.sourceLink(id)).join(' · ')}</p>`).join(''):'<p>이번 수집에서는 국내 팀의 커버 근거를 확보하지 못했습니다.</p>'}</details>
        <button class="quiet song-share" data-song-share="${escape(s.id)}">이 곡 링크 복사</button></div></details>`;
    }).join('');
  }
  renderSources(query=''){
    const tokens=query.trim().split(/\s+/).map(normalize).filter(Boolean);
    const matches=values=>tokens.every(t=>normalize(values.join(' ')).includes(t));
    const accounts=this.research.accounts.filter(a=>matches([a.name,a.handle,a.status]));
    document.querySelector('#account-results').innerHTML=accounts.map(a=>`<article class="source-card"><span class="tag">${escape(a.status)}</span><h3>${escape(a.name)}</h3><a href="${safe(a.url)}" target="_blank" rel="noopener noreferrer">@${escape(a.handle)} ↗</a><p>${escape(a.note)}</p>${a.sourceIds.length?`<p class="evidence-links">${a.sourceIds.map(id=>this.sourceLink(id)).join(' · ')}</p>`:''}</article>`).join('')||'<p class="small-note">일치하는 정리계가 없습니다.</p>';
    const sources=this.research.sources.filter(s=>s.kind.startsWith('일본')&&matches([s.label,s.kind,s.note]));
    document.querySelector('#japan-results').innerHTML=sources.map(s=>`<article class="source-card"><span class="tag">${escape(s.kind)}</span><h3>${this.sourceLink(s.id)}</h3><p>${escape(s.note)}</p><p class="source-date">${s.updatedAt?'자료 갱신 '+escape(s.updatedAt):s.publishedAt?'자료 게시 '+escape(s.publishedAt):'게시일 미확인'}<br>내용 확인 ${escape(s.checkedAt)}</p></article>`).join('')||'<p class="small-note">일치하는 자료가 없습니다.</p>';
  }
}
