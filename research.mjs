import {normalize, initials} from './search.mjs';

export function groupForTeam(groups,team){
  return groups.find(g=>[g.name,...g.aliases].some(name=>normalize(name)===normalize(team)));
}
export function songEvidence(song){return [...song.coverEvidence,...(song.stageEvidence||[])];}
export function repertoireTeams(song){return [...new Set(songEvidence(song).map(e=>e.team))];}
export function isOfficialSong(song){return songEvidence(song).some(e=>e.official);}
export function songsForGroup(group,songs){
  return songs.filter(s=>songEvidence(s).some(e=>groupForTeam([group],e.team)));
}
const groupText=g=>[g.name,...g.aliases,g.agency||'',...g.members,...g.memberAliases].join(' ');
const songText=(song,groups=[])=>[song.title,song.titleJa,song.artist,...song.aliases,...songEvidence(song).map(e=>{
  const group=groupForTeam(groups,e.team);return group?groupText(group):e.team;
})].join(' ');
function textMatches(body,query){
  const initial=/^[ㄱ-ㅎ\s]+$/.test(query.trim());
  const tokens=query.trim().split(/\s+/).map(normalize).filter(Boolean);
  const index=normalize(initial?initials(body):body);
  return tokens.every(token=>index.includes(token));
}
export function searchGroups(groups,songs,query='',scope='all',agency='all'){
  return groups.filter(g=>{
    const linked=songsForGroup(g,songs);
    if(scope==='covers'&&!linked.length)return false;
    if(agency!=='all'&&(g.agency||'none')!==agency)return false;
    // Only this group's names enter the index, not other teams' members.
    return textMatches([groupText(g),...linked.map(s=>[s.title,s.titleJa,s.artist,...s.aliases].join(' '))].join(' '),query);
  }).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
}
// External evidence is an overlay; the supplied sheet remains unchanged.
export function prepareCatalog(original, research) {
  const records=[...original.records,...research.mixes].map(r=>({...r,resources:[...r.resources],aliases:[...(r.aliases||[])]}));
  for(const annotation of research.annotations){
    const record=records.find(r=>r.id===annotation.mixId);
    if(record){record.aliases.push(...annotation.aliases);record.annotation=annotation;}
  }
  for(const record of records){
    const songs=research.songs.filter(s=>s.placements.some(p=>p.mixIds.includes(record.id)));
    const groups=(research.groups||[]).filter(g=>g.mixIds.includes(record.id));
    record.linkedSearch=[...songs.map(s=>songText(s,research.groups||[])),...groups.map(groupText)].join(' ');
  }
  return {...original,records,categories:[...original.categories,{id:'supplement',name:'일본 자료 보강',sections:['한글 독음과 출처를 추가한 별형 · 국내 곡별 채택 여부는 곡 카드에서 확인'],count:research.mixes.filter(m=>m.category==='supplement').length},{id:'domestic-guides',name:'국내 곡별 가이드',sections:['곡별 공개 가이드의 콜 표기 · 원문 출처와 구간 확인'],count:research.mixes.filter(m=>m.category==='domestic-guides').length}]};
}
export function coverTeams(song){return [...new Set(song.coverEvidence.map(e=>e.team))];}
export function searchSongs(songs,query='',scope='covers',groups=[]){
  return songs.filter(s=>{
    const count=coverTeams(s).length;
    const domestic=repertoireTeams(s).length+(s.eventSourceIds?.length||0);
    if(scope==='covers'&&!count||scope==='repertoire'&&!domestic||scope==='credited'&&!s.stageEvidence?.length||scope==='official'&&!isOfficialSong(s)||scope==='multi'&&count<2||scope==='japan'&&domestic||scope==='guide'&&!s.guideSourceIds.length)return false;
    return textMatches(songText(s,groups),query);
  }).sort((a,b)=>repertoireTeams(b).length-repertoireTeams(a).length||songs.indexOf(a)-songs.indexOf(b));
}
export function validateResearch(research,original){
  const sources=new Set(research.sources.map(s=>s.id)),mixes=new Set([...original.records,...research.mixes].map(r=>r.id)),errors=[];
  function refs(ids,where){for(const id of ids)if(!sources.has(id))errors.push(`${where}: unknown source ${id}`);}
  for(const key of ['sources','songs','mixes','groups','setlists'])if(new Set((research[key]||[]).map(r=>r.id)).size!==(research[key]||[]).length)errors.push(`${key}: duplicate IDs`);
  for(const r of research.mixes){if(!r.text.trim()||!r.transcription)errors.push(`${r.id}: missing transcription`);refs([r.sourceRef],r.id);}
  for(const a of research.annotations){if(!mixes.has(a.mixId))errors.push(`Unknown annotation ${a.mixId}`);refs(a.sourceIds,a.mixId);}
  for(const s of research.songs){
    refs(s.guideSourceIds,s.id);refs(s.eventSourceIds||[],s.id);
    refs(s.referenceSourceIds||[],s.id);
    for(const e of songEvidence(s)){
      if(!e.sourceIds.length)errors.push(`${s.id}: unsourced performance`);refs(e.sourceIds,s.id);
      if(e.official&&!e.sourceIds.some(id=>research.sources.find(src=>src.id===id)?.kind==='국내 공식 세트리스트'))errors.push(`${s.id}: official claim without official source`);
    }
    for(const p of s.placements){
      for(const id of p.mixIds)if(!mixes.has(id))errors.push(`${s.id}: unknown mix ${id}`);
      refs(p.sourceIds,s.id);
      if(!p.sourceIds.length&&!p.section.includes('구간 미표기'))errors.push(`${s.id}: unsourced timing`);
    }
  }
  for(const g of research.groups||[]){
    refs(g.sourceIds,g.id);
    if(!g.sourceIds.length||!g.members.length||!['provided-screen','public-directory'].includes(g.memberBasis))errors.push(`${g.id}: missing group provenance`);
    for(const id of g.mixIds)if(!mixes.has(id))errors.push(`${g.id}: unknown group mix ${id}`);
    for(const handle of g.accountHandles)if(!research.accounts.some(a=>a.handle.toLowerCase()===handle.toLowerCase()))errors.push(`${g.id}: unknown account ${handle}`);
  }
  for(const sl of research.setlists||[]){
    refs([sl.sourceId],sl.id);
    const group=(research.groups||[]).find(g=>g.id===sl.groupId);
    if(!group)errors.push(`${sl.id}: unknown setlist group`);
    if(!sl.entries.length||typeof sl.complete!=='boolean')errors.push(`${sl.id}: missing setlist coverage`);
    for(const entry of sl.entries){
      const song=research.songs.find(s=>s.id===entry.songId);
      if(!song)errors.push(`${sl.id}: unknown setlist song ${entry.songId}`);
      else if(group&&!songEvidence(song).some(e=>groupForTeam([group],e.team)&&e.sourceIds.includes(sl.sourceId)&&e.official))errors.push(`${sl.id}: missing song evidence ${entry.songId}`);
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
  groupButton(team){const g=groupForTeam(this.research.groups||[],team);return g?`<button class="team-link" data-group="${escape(g.id)}">${escape(team)} ↗</button>`:`<b>${escape(team)}</b>`;}
  renderSetlists(group){
    const lists=(this.research.setlists||[]).filter(s=>s.groupId===group.id);
    if(!lists.length)return '';
    return `<details class="setlist-collection"><summary>공식 세트리스트 ${lists.length}건</summary><p class="small-note">공연일과 게시일, 전체 확인과 일부 발췌를 구분했습니다.</p>${lists.map(sl=>`<article class="setlist-item"><span class="tag ${sl.complete?'accent':''}">${sl.complete?'본문 전체 확인':'검색 발췌 · 일부'}</span><h4>${escape(sl.eventDate||sl.publishedAt)} ${sl.eventDate?'공연':'게시'}</h4><p class="small-note">${escape(sl.eventLabel)}${sl.venue?' · '+escape(sl.venue):''}</p><ol>${sl.entries.map(entry=>{const song=this.research.songs.find(s=>s.id===entry.songId);return `<li><button data-song="${escape(song.id)}"><span>${escape(song.title)}</span><small>${escape(entry.listedArtist)}</small></button></li>`;}).join('')}</ol><p class="small-note">${escape(sl.note)}</p><p class="evidence-links">${this.sourceLink(sl.sourceId)}</p></article>`).join('')}</details>`;
  }
  renderSongs(query,scope){
    const songs=searchSongs(this.research.songs,query,scope,this.research.groups||[]);
    const openIds=[...document.querySelectorAll('#song-results details[open]')].map(el=>el.dataset.songId);
    document.querySelector('#song-count').textContent=`${songs.length}곡 · 수집 자료의 국내 팀 수 순`;
    const empty=document.querySelector('#song-empty');
    empty.hidden=!!songs.length;
    if(!songs.length){
      const label=document.querySelector('.kind-filters [data-song-scope="'+scope+'"]').textContent;
      const total=scope==='all'?0:searchSongs(this.research.songs,query,'all',this.research.groups||[]).length;
      empty.querySelector('h3').textContent='‘'+label+'’에서 찾은 곡이 없습니다.';
      empty.querySelector('p').textContent=total?'다른 범위에 일치하는 곡이 있습니다.':'전체 곡에도 일치하는 결과가 없습니다. 검색어를 줄여 보세요.';
      const button=empty.querySelector('button');
      button.hidden=!total;
      button.textContent='전체 곡에서 '+total+'건 보기';
    }
    document.querySelector('#song-results').innerHTML=songs.map(s=>{
      const teams=repertoireTeams(s),evidence=songEvidence(s);
      const placements=s.placements.map(p=>`<li><h3>${escape(p.section)}</h3><div class="related-list">${p.mixIds.map(id=>this.mixButton(id)).join('<span class="chain-arrow" aria-hidden="true">→</span>')}</div>${p.note?`<p class="small-note">${escape(p.note)}</p>`:''}<p class="evidence-links">${p.sourceIds.length?p.sourceIds.map(id=>this.sourceLink(id)).join(' · '):p.mixIds.map(id=>`<a href="${safe(this.record(id).sourceUrl)}" target="_blank" rel="noopener noreferrer">시트의 곡 전용·콤보 원문 ↗</a>`).join(' · ')}</p></li>`).join('');
      return `<details class="song-card" id="song-${escape(s.id)}" data-song-id="${escape(s.id)}" ${openIds.includes(s.id)?'open':''}>
        <summary><span class="song-card-heading"><span class="tags"><span class="tag ${teams.length?'accent':''}">${escape(s.creditLabel||(teams.length?`국내 ${teams.length}팀 자료`:s.eventSourceIds?.length?'국내 공연 UNIT 자료':'일본 사용 예시'))}</span>${isOfficialSong(s)?'<span class="tag official-tag">공식 선곡</span>':''}<span class="tag">${s.placements.some(p=>p.mixIds.length)?'연습 연결':s.guideSourceIds.length?'원문 가이드 링크':'선곡 자료 연결'}</span></span><strong>${escape(s.title)}</strong><span class="song-subtitle">${escape(s.artist)}${s.titleJa!==s.title?' · '+escape(s.titleJa):''}</span><span class="song-teams">${escape(teams.join(' · ')||(s.eventSourceIds?.length?'공연 UNIT · 출연팀 미상':'국내 선곡 근거 미확보'))}</span></span><span class="song-expand" aria-hidden="true">＋</span></summary>
        <div class="song-body">${s.note?`<p class="small-note">${escape(s.note)}</p>`:''}
        ${placements?`<ol class="song-timeline">${placements}</ol>`:`<p class="guide-note">${s.guideSourceIds.length?'믹스와 구간은 아래 원문 가이드에서 확인하세요.':'선곡 자료를 먼저 연결했습니다. 믹스 구간은 확인되는 대로 보강합니다.'}</p>`}
        ${s.guideSourceIds.length?`<div class="song-guides"><h3>곡별 가이드 열기</h3>${s.guideSourceIds.map(id=>{const src=this.research.sources.find(x=>x.id===id);return `<p>${this.sourceLink(id)}</p><p class="small-note">${escape(src.note||'공개 검색에서 가이드 안내를 확인한 링크입니다.')} · 확인 ${escape(src.checkedAt)}</p>`;}).join('')}</div>`:''}
        <details class="song-evidence" ${!placements&&!s.guideSourceIds.length?'open':''}><summary>선곡 근거 ${teams.length?`· ${teams.length}팀`:''} 확인</summary>${evidence.length?evidence.map(e=>`<p>${this.groupButton(e.team)} · ${escape(e.kind)}<br>${e.sourceIds.map(id=>this.sourceLink(id)).join(' · ')}</p>`).join(''):'<p>개별 국내 팀의 선곡 근거는 확보하지 못했습니다.</p>'}</details>
        ${(s.eventSourceIds||[]).length?`<p class="small-note">공연 UNIT 기재 · 출연팀 미상</p><p class="evidence-links">${s.eventSourceIds.map(id=>this.sourceLink(id)).join(' · ')}</p>`:''}
        ${(s.referenceSourceIds||[]).length?`<p class="evidence-links">${s.referenceSourceIds.map(id=>this.sourceLink(id)).join(' · ')}</p>`:''}
        <button class="quiet song-share" data-song-share="${escape(s.id)}">이 곡 링크 복사</button></div></details>`;
    }).join('');
    const archives=(this.research.eventArchives||[]).filter(a=>a.entries.some(e=>songs.some(s=>s.id===e.songId)));
    document.querySelector('#song-results').innerHTML+=archives.map(a=>`<details class="setlist-collection"><summary>${escape(a.eventDate||"")} ${escape(a.title)} · ${a.entries.length}곡 목록 순서</summary><p class="small-note">${escape(a.note)}</p><ol>${a.entries.map(e=>`<li value="${e.number}"><span class="tag">${escape(e.section==='ZZZ'?'절대전력Z':e.section==='UNIT'?'UNIT · 팀 미상':e.section)}</span> <button data-song="${escape(e.songId)}">${escape(e.listedTitle)}</button> <small>${escape(e.listedArtist)}</small></li>`).join('')}</ol><p>${this.sourceLink(a.sourceId)}</p></details>`).join('');
  }
  renderGroups(query,scope='all',agency='all'){
    const groups=searchGroups(this.research.groups||[],this.research.songs,query,scope,agency);
    const openIds=[...document.querySelectorAll('#group-results details[open]')].map(el=>el.dataset.groupId);
    document.querySelector('#group-count').textContent=`${groups.length}팀 · 가나다 순`;
    document.querySelector('#group-empty').hidden=!!groups.length;
    document.querySelector('#group-results').innerHTML=groups.map(g=>{
      const songs=songsForGroup(g,this.research.songs);
      const accounts=this.research.accounts.filter(a=>g.accountHandles.some(h=>h.toLowerCase()===a.handle.toLowerCase())||[g.name,...g.aliases].some(n=>normalize(n).length>=3&&normalize(a.name).includes(normalize(n))));
      const basis=g.memberBasis==='provided-screen'?'제공된 화면의 멤버':'아지토 등록 멤버';
      return `<details class="song-card group-card" id="group-${escape(g.id)}" data-group-id="${escape(g.id)}" ${openIds.includes(g.id)?'open':''}>
        <summary><span class="song-card-heading"><span class="tags">${g.agency?`<span class="tag">${escape(g.agency)}</span>`:''}<span class="tag ${songs.length?'accent':''}">${songs.length?`선곡 ${songs.length}곡 연결`:'그룹 정보'}</span></span><strong>${escape(g.name)}</strong><span class="group-members">${escape(g.members.join(' · '))}</span><span class="song-subtitle">${basis}${g.profileMembers?' · 출처별 표기 차이 있음':''}</span></span><span class="song-expand" aria-hidden="true">＋</span></summary>
        <div class="song-body">${g.officialUrl?`<div class="official-links"><a href="${safe(g.officialUrl)}" target="_blank" rel="noopener noreferrer">공식 계정 ↗</a>${g.setlistSearchUrl?`<a href="${safe(g.setlistSearchUrl)}" target="_blank" rel="noopener noreferrer">X에서 세트리스트 검색 ↗</a>`:''}</div>`:''}<h3>확인된 선곡</h3>${songs.length?`<div class="group-song-list">${songs.map(s=>`<button data-song="${escape(s.id)}"><span>${escape(s.title)}${s.creditLabel?`<em>${escape(s.creditLabel)}</em>`:''}</span><small>${s.placements.length?'믹스 연습 연결':s.guideSourceIds.length?'원문 가이드':isOfficialSong(s)?'공식 세트리스트':'커버 영상·자료'} ↗</small></button>`).join('')}</div>`:'<p class="small-note">아직 이 팀의 선곡 근거를 연결하지 못했습니다.</p>'}
        ${this.renderSetlists(g)}
        ${g.mixIds.length?`<h3 class="group-subheading">시트에 있는 팀 관련 믹스</h3><div class="related-list">${g.mixIds.map(id=>this.mixButton(id)).join('')}</div>`:''}
        ${accounts.length?`<h3 class="group-subheading">믹스 정리계</h3>${accounts.map(a=>`<p class="group-account"><a href="${safe(a.url)}" target="_blank" rel="noopener noreferrer">@${escape(a.handle)} ↗</a><span class="small-note">${escape(a.status)}</span></p>`).join('')}`:''}
        <details class="group-provenance"><summary>멤버·소속 출처와 표기</summary><p><b>${basis}</b><br>${escape(g.members.join(' · '))}</p>${g.profileMembers?`<p><b>아지토 조회본</b><br>${escape(g.profileMembers.join(' · '))}</p>`:''}<p>소속 표기: ${escape(g.agency||'제공 자료에 표기 없음')}${g.debut?`<br>등록된 데뷔일: ${escape(g.debut)}`:''}</p>${g.note?`<p>${escape(g.note)}</p>`:''}<p class="evidence-links">${g.sourceIds.map(id=>this.sourceLink(id)).join(' · ')}</p><p>자료 확인 ${escape(g.checkedAt)} · 자료의 표기 시점과 현재 활동 인원은 다를 수 있습니다.</p></details>
        <div class="group-actions"><button class="quiet" data-group-share="${escape(g.id)}">팀 링크 복사</button><a href="https://github.com/superantichrist/mixcall_livekr/issues/new?title=${encodeURIComponent(g.name+' 자료 보강')}" target="_blank" rel="noopener noreferrer">커버곡·수정 제보 ↗</a></div></div></details>`;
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
