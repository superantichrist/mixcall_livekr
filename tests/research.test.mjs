import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareCatalog,searchSongs,coverTeams,validateResearch} from '../research.mjs';
import {groupRecords,searchRecords} from '../search.mjs';
const read=name=>JSON.parse(fs.readFileSync(new URL('../'+name,import.meta.url),'utf8'));
const original=read('data.json'),research=read('research.json');

test('external evidence links resolve and no original source text is changed',()=>{
  assert.deepEqual(validateResearch(research,original),[]);
  const before=JSON.stringify(original),catalog=prepareCatalog(original,research);
  assert.equal(JSON.stringify(original),before);
  for(const row of original.records)assert.equal(catalog.records.find(r=>r.id===row.id).text,row.text);
  assert.equal(groupRecords(catalog).length,groupRecords(original).length+research.mixes.length);
  assert(research.sources.every(s=>s.checkedAt==='2026-09-09'&&new URL(s.url).protocol==='https:'));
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
