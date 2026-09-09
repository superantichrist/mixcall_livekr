const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';

export function normalize(value = '') {
  return String(value).normalize('NFKC').toLocaleLowerCase('ko')
    .replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function initials(value = '') {
  return [...value].map(c => {
    const code = c.charCodeAt(0) - 0xac00;
    return code >= 0 && code <= 11171 ? INITIALS[Math.floor(code / 588)] : c;
  }).join('');
}

function aliases(value) {
  return normalize(value).replace(/스탠더드/g, '스탠다드')
    .replace(/가변(?:산렌|삼련|3연)/g, '가변삼연').replace(/코조/g, '코죠');
}

export function groupRecords(data) {
  const groups = new Map();
  for (const record of data.records) {
    // Only exact guide wording is merged. Different source spellings stay separate.
    const key = normalize(record.name) + '\n' + record.text.replace(/\s+/g, ' ').trim();
    if (!groups.has(key)) groups.set(key, {
      ...record, sourceIds: [], sources: [], categories: [], origins: [], resources: [],
    });
    const group = groups.get(key);
    group.sourceIds.push(record.id);
    group.sources.push(record);
    if (!group.categories.includes(record.category)) group.categories.push(record.category);
    if (record.origin && !group.origins.includes(record.origin)) group.origins.push(record.origin);
    for (const resource of record.resources) {
      if (!group.resources.some(r => r.url === resource.url)) group.resources.push(resource);
    }
  }
  const result = [...groups.values()];
  for (const record of result) {
    record.kinds = [];
    const section = record.sources.map(r => r.section).join(' ');
    if (record.ingredients.length) record.kinds.push('combo');
    if (/발동/.test(record.name)) record.kinds.push('intro');
    if (/코죠/.test(record.name)) record.kinds.push('kojo');
    if (/나마콜|추임새/.test(section) || /콜$|추임새/.test(record.name)) record.kinds.push('call');
    if (/언어/.test(section) || /일본어|아이누어|스탠다드|한국어|스페인어|도이치|이탈리아어|포르투갈어/.test(record.name)) record.kinds.push('language');
    record.searchTitle = aliases(record.name);
    record.searchBody = aliases([
      record.name, record.text, record.origins.join(' '), record.example,
      record.ingredients.join(' '), record.sources.map(r => r.note + ' ' + r.referenceLabel).join(' '),
      record.categories.map(id => data.categories.find(c => c.id === id)?.name || '').join(' '),
      section, (record.aliases || []).join(' '), record.linkedSearch || '',
    ].join(' '));
    record.searchInitials = normalize(initials(record.searchBody));
    record.titleInitials = normalize(initials(record.name));
  }
  return result;
}

export function searchRecords(records, {query = '', category = 'all', kind = 'all', savedOnly = false, saved = new Set(), sort = 'source'} = {}) {
  const tokens = query.trim().split(/\s+/).map(aliases).filter(Boolean);
  const compact = aliases(query);
  const initialQuery = /^[ㄱ-ㅎ\u1100-\u1112\s]+$/.test(query.trim());
  return records.map((record, order) => ({record, order, score: 0})).filter(item => {
    const r = item.record;
    if (category !== 'all' && !r.categories.includes(category)) return false;
    if (kind !== 'all' && !r.kinds.includes(kind)) return false;
    if (savedOnly && !r.sourceIds.some(id => saved.has(id))) return false;
    if (!tokens.length) return true;
    const title = initialQuery ? r.titleInitials : r.searchTitle;
    const body = initialQuery ? r.searchInitials : r.searchBody;
    if (!tokens.every(t => body.includes(t))) return false;
    item.score = title === compact ? 100 : title.startsWith(compact) ? 70 : title.includes(compact) ? 55 : tokens.every(t => title.includes(t)) ? 40 : 10;
    if (!r.ingredients.length) item.score += 1;
    return true;
  }).sort((a, b) => {
    if (tokens.length && a.score !== b.score) return b.score - a.score;
    if (sort === 'name') return a.record.name.localeCompare(b.record.name, 'ko');
    return a.order - b.order;
  }).map(item => item.record);
}

export function suggestions(records, query) {
  const q = aliases(query);
  if (q.length < 2) return [];
  const grams = s => new Set([...s].slice(0, -1).map((c, i) => c + [...s][i + 1]));
  const wanted = grams(q);
  return [...new Map(records.map(r => [r.name, r])).values()].map(r => {
    const actual = grams(r.searchTitle);
    const shared = [...wanted].filter(x => actual.has(x)).length;
    return {name: r.name, score: 2 * shared / (wanted.size + actual.size || 1)};
  }).filter(r => r.score >= .26).sort((a, b) => b.score - a.score).slice(0, 4).map(r => r.name);
}

export function readingLines(text) {
  // Layout breaks only: no invented timings, words, or changes to the source text.
  const lines = [];
  for (const paragraph of text.replace(/[ \t]{5,}/g, '\n').split(/\n/)) {
    if (!paragraph.trim()) { if (lines.length) lines.push(''); continue; }
    const words = paragraph.trim().split(/\s+/);
    let line = '';
    for (const word of words) {
      if (line && [...line + ' ' + word].length > 27) { lines.push(line); line = ''; }
      line += (line ? ' ' : '') + word;
      if (/[!?]$/.test(word) && [...line].length >= 17) { lines.push(line); line = ''; }
    }
    if (line) lines.push(line);
  }
  return lines;
}

export function relatedRecords(records, current) {
  const material = normalize(current.name).replace(/믹스|풀|단축|배속/g, '');
  return records.filter(r => r.id !== current.id).map(record => {
    let score = 0;
    if (normalize(record.name) === normalize(current.name)) score += 100;
    if (current.origins.some(o => normalize(o).includes(normalize(record.name)))) score += 80;
    if (record.origins.some(o => normalize(o).includes(normalize(current.name)))) score += 60;
    if (current.ingredients.some(o => normalize(o) === normalize(record.name))) score += 90;
    if (record.ingredients.some(o => normalize(o) === normalize(current.name))) score += 50;
    if (material.length > 2 && normalize(record.name).includes(material)) score += 20;
    return {record, score};
  }).filter(r => r.score > 0).sort((a,b) => b.score - a.score).slice(0, 8).map(r => r.record);
}
