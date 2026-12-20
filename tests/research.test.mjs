import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareCatalog,searchSongs,searchGroups,songsForGroup,groupForTeam,coverTeams,repertoireTeams,validateResearch} from '../research.mjs';
import {groupRecords,searchRecords} from '../search.mjs';
const read=name=>JSON.parse(fs.readFileSync(new URL('../'+name,import.meta.url),'utf8'));
const original=read('data.json'),research=read('research.json');

test('external evidence links resolve and no original source text is changed',()=>{
  assert.deepEqual(validateResearch(research,original),[]);
  const before=JSON.stringify(original),catalog=prepareCatalog(original,research);
  assert.equal(JSON.stringify(original),before);
  for(const row of original.records)assert.equal(catalog.records.find(r=>r.id===row.id).text,row.text);
  assert.equal(groupRecords(catalog).length,groupRecords(original).length+research.mixes.length);
  assert(research.sources.every(s=>/^\d{4}-\d{2}-\d{2}$/.test(s.checkedAt)&&new URL(s.url).protocol==='https:'));
  const invalid=structuredClone(research);
  invalid.songs[0].placements[0].mixIds=['missing-record'];
  assert(validateResearch(invalid,original).some(e=>e.includes('unknown mix')));
});
test('song filters distinguish Korean evidence from Japanese practice and guide-only material',()=>{
  assert.equal(searchSongs(research.songs,'엑스트라','covers')[0].id,'extra');
  assert.equal(coverTeams(searchSongs(research.songs,'엑스트라','covers')[0]).length,4);
  assert(searchSongs(research.songs,'파라노토').some(s=>s.id==='cyclone'));
  assert(searchSongs(research.songs,'ㅅㅇㅋㄹ').some(s=>s.id==='cyclone'));
  assert.equal(searchSongs(research.songs,'부스터','covers').length,0);
  assert.equal(searchSongs(research.songs,'부스터','japan')[0].id,'booster');
  assert.equal(searchSongs(research.songs,'메모리아','guide').length,4);
  assert(research.songs.filter(s=>s.id==='dally'||s.id==='jinsei').every(s=>s.placements.length===0));
});
test('song names and Japanese aliases lead to the original practice text',()=>{
  const records=groupRecords(prepareCatalog(original,research));
  for(const q of ['엑스트라','エクストラパック','가치코이 가변3연'])assert(searchRecords(records,{query:q}).some(r=>r.id==='advanced-9'));
  assert(searchRecords(records,{query:'사이클론'}).some(r=>r.id==='intermediate-13'));
  assert(searchRecords(records,{query:'日体大'}).some(r=>r.id==='variants2025-13'));
  assert(searchRecords(records,{query:'チスパ可変',category:'supplement'}).some(r=>r.id==='jp-chispa'));
  assert.equal(records.filter(r=>r.name.includes('치이카와')).length,2);
});

test('members and team aliases connect to evidence without borrowing another team roster',()=>{
  const groups=research.groups;
  assert.equal(groups.length,22);
  assert.deepEqual(searchGroups(groups,research.songs,'해온').map(g=>g.id),['miere']);
  assert(searchGroups(groups,research.songs,'ㅎㅇ').some(g=>g.id==='miere'));
  assert.equal(groupForTeam(groups,'우고프페').id,'ugopoupee');
  assert(songsForGroup(groupForTeam(groups,'우고프페'),research.songs).some(s=>s.id==='auto'));
  assert.deepEqual(searchGroups(groups,research.songs,'','all','여운기획').map(g=>g.id),['miere','torisetsu']);
  assert.equal(searchGroups(groups,research.songs,'라비아','covers').length,0);
  assert.equal(searchGroups(groups,research.songs,'샤나')[0].id,'amakize');
  // 오토필리아 also has other cover teams; their members must not become MURO's members.
  assert(!searchGroups(groups,research.songs,'마이나').some(g=>g.id==='muro'));
  const memberCovers=searchSongs(research.songs,'해온','covers',groups);
  assert(memberCovers.some(s=>s.id==='melon-soda'));
  assert(memberCovers.some(s=>s.id==='triangle-dreamer'));
  assert(!memberCovers.some(s=>s.id==='miere-ready-go'));
  const practice=groupRecords(prepareCatalog(original,research));
  assert(searchRecords(practice,{query:'히냐'}).some(r=>r.id==='intermediate-22'));
  assert(searchRecords(practice,{query:'해온'}).some(r=>r.id==='intermediate-22'));
});

test('group snapshots preserve conflicting source spellings and videos do not imply mix timing',()=>{
  const group=id=>research.groups.find(g=>g.id===id);
  assert.deepEqual(group('obsid').members,['비비','카렌']);
  assert(group('obsid').profileMembers.includes('묘'));
  assert(group('hanamatsu').members.includes('차오'));
  assert(!group('hanamatsu').profileMembers.includes('차오'));
  assert(group('amakize').members.includes('사나'));
  assert(group('amakize').profileMembers.includes('샤나'));
  assert.equal(group('mecchaparty').memberBasis,'public-directory');
  for(const id of ['melon-soda','saku-jump']){
    const song=research.songs.find(s=>s.id===id);
    assert.equal(song.placements.length,0);
    assert.equal(song.guideSourceIds.length,0);
    assert(song.coverEvidence.every(e=>e.sourceIds.length));
  }
  const invalid=structuredClone(research);
  invalid.groups[0].mixIds=['invented-mix'];
  assert(validateResearch(invalid,original).some(e=>e.includes('unknown group mix')));
});

test('official setlists preserve order and distinguish credited songs, covers and partial evidence',()=>{
  const miere=groupForTeam(research.groups,'미에르');
  assert.equal(songsForGroup(miere,research.songs).length,12);
  assert.equal(searchSongs(research.songs,'미에르','official',research.groups).length,8);
  assert.equal(searchSongs(research.songs,'해온','repertoire',research.groups).length,12);
  for(const id of ['miere-ready-go','miere-candy-pop']){
    const song=research.songs.find(s=>s.id===id);
    assert.deepEqual(coverTeams(song),[]);
    assert.deepEqual(repertoireTeams(song),['미에르']);
    assert.equal(searchSongs([song],'','covers').length,0);
    assert.equal(searchSongs([song],'','japan').length,0);
    assert.equal(searchSongs([song],'','credited').length,1);
    assert.equal(song.placements.length,0);
  }
  const july=research.setlists.find(s=>s.id==='miere-2026-0718');
  assert.deepEqual(july.entries.map(e=>e.songId),['melon-soda','triangle-dreamer','summer-cider','miere-ready-go']);
  assert.equal(july.eventDate,'2026-07-18');
  assert.notEqual(july.publishedAt,july.eventDate);
  const partial=research.setlists.filter(s=>!s.complete);
  assert.equal(partial.length,2);
  assert(partial.every(s=>s.eventDate===null));
  const invalid=structuredClone(research);
  invalid.setlists[0].entries.push({songId:'extra',listedTitle:'unrelated',listedArtist:'test'});
  assert(validateResearch(invalid,original).some(e=>e.includes('missing song evidence')));
});

 test('regular sheets retain provenance and song-specific endings for practice',()=>{
  for(const id of ['new-kawaii','oshi-no-mahou','nyandafull-life','churaran-racer']){
    const song=research.songs.find(s=>s.id===id);
    assert.deepEqual(coverTeams(song),['미에르']);
    assert(!song.coverEvidence.some(e=>e.official));
  }
  assert(research.songs.find(s=>s.id==='new-kawaii').placements.every(p=>p.sourceIds.includes('jp-call-new-kawaii')));
  const racer=research.songs.find(s=>s.id==='churaran-racer');
  assert.equal(racer.placements.filter(p=>p.section.includes('독일어 캔슬')).length,2);
  const records=groupRecords(prepareCatalog(original,research));
  assert(searchRecords(records,{query:'츄라란',category:'domestic-guides'}).length);
  assert(searchRecords(records,{query:'냥다풀'}).length);
  assert.equal(searchSongs(research.songs,'절대전력Z','repertoire').length,12);
  assert.equal(searchSongs(research.songs,'절대전력Z','covers').length,9);
  assert.equal(searchSongs(research.songs,'절대전력Z','official').length,0);
});

test('encore archive retains missing numbering and unknown UNIT identities',()=>{
  const a=research.eventArchives.find(a=>a.id==='encore-2025-1213');
  assert.equal(a.entries.length,17);
  assert(!a.entries.some(e=>e.number===5));
  assert.equal(a.entries.filter(e=>e.section==='UNIT').length,9);
  for(const e of a.entries){
    const song=research.songs.find(s=>s.id===e.songId);
    assert(song);
    if(e.section==='UNIT'){
      assert(song.eventSourceIds.includes(a.sourceId));
      assert(!song.coverEvidence.some(c=>c.team==='절대전력Z'&&c.sourceIds.includes(a.sourceId)));
      assert(!searchSongs([song],'','japan').length);
      assert.equal(searchSongs([song],'','repertoire').length,1);
    }
  }
});

test('Majikyun list reuses Japanese guides without claiming local calls',()=>{
  const archive=research.eventArchives.find(a=>a.id.startsWith('majikyun-'));
  const ids=archive.entries.map(e=>e.songId);
  assert.equal(new Set(ids).size,13);
  assert.equal(ids[1],'kimisen');
  assert.equal(ids[9],'cyclone');
  for(const name of ['마지콩','마지큥','MAJIKYUN']){
    assert.deepEqual(new Set(searchSongs(research.songs,name,'repertoire',research.groups).map(s=>s.id)),new Set([...ids,'snow-halation']));
  }
  const songs=research.songs.filter(s=>ids.includes(s.id));
  assert.equal(searchSongs(songs,'','credited').length,2);
  assert.equal(searchSongs(songs,'','covers').length,11);
  assert.deepEqual(songs.filter(s=>s.placements.length).map(s=>s.id).sort(),['aikatsu-idol','calendar-girl','cyclone','kahen-song','kimisen','magical-girl','mero-mero','oidemase','shijo-saikyo-weapon','tokimeki-cherry']);
  assert.equal(searchSongs(research.songs,'君セン','repertoire').length,1);
  assert.equal(searchSongs(research.songs,'부스터','repertoire').length,0);
  assert.equal(searchSongs(research.songs,'부스터','all').length,1);
  assert.equal(searchSongs(research.songs,'Snow halation','practice').length,1);
  assert.equal(searchSongs(research.songs,'메론소다','practice').length,0);
});
