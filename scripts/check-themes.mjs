// Checks week-themes.json before it goes live. Run by the publish job before the site tests, and by
// the nightly theme task before it commits. Exits 1 with a list of problems if anything is off.
//
// week-themes.json = { leagueId: { week: theme }, regions: { season: { region: { week: theme } } } }
// A league's own themes (the Weasels) may name its teams once a week is final. Region themes are worn by every
// other league, by whose news they pick (world, ie, uk, us, ca), so they stay general: tokens, never team names,
// and no weasels. theme = {
//   name, made, title?, palette: {a, b, accent}, motifs: [1-3 pictures], bg?: [weather...], jersey?: {N,n,d,O,o: colour}, prop?,
//   news: [{kind: 'general'|'nfl', line, url?}] (at most one of each),
//   lines: { prize: {id: [..]}, story: {id: [..]}, live: {id: [..]} }, final?: true }
import fs from 'node:fs';

const FILE = process.argv[2] || 'week-themes.json';
if (!fs.existsSync(FILE)) { console.log(`No ${FILE}; nothing to check.`); process.exit(0); }
const KINDS = { prize: ['top', 'low', 'nap', 'ghost', 'close', 'heart', 'blow', 'robbed', 'thief', 'carried', 'brain', 'wire'],
  story: ['top', 'low', 'close', 'self', 'bench'], live: ['lead', 'close', 'blow', 'boom', 'bust'] };
const BG = ['snow', 'bolts', 'confetti', 'stars', 'rain', 'hearts'], JERSEY = ['N', 'n', 'd', 'O', 'o'];
// the site's motif library (PX_MOTIF in index.html): small pictures a theme scatters, lines up and gives the weasel
const MOTIFS = ['ballot', 'bat', 'bauble', 'bell', 'bolt', 'clipboard', 'clock', 'coin', 'firework', 'football', 'ghost', 'glove', 'golfball', 'golfflag', 'heart', 'megaphone',
  'mic', 'moon', 'note', 'pill', 'pint', 'present', 'pumpkin', 'shamrock', 'sign', 'snowflake', 'soccer', 'star', 'tick', 'tree', 'trophy', 'umbrella'], PROPS = MOTIFS;
const TOKENS = ['top', 'low', 'topScore', 'lowScore', 'lowBest', 'bench', 'benchPts', 'closeW', 'closeL', 'margin'];
// the roast rules: no slurs, nothing gendered, none of the very British words, no telling anyone to hurt themselves
const BANNED = /\b(cunts?|twats?|fag+(ot)?s?|retard(ed|s)?|nigg\w*|spastic|tranny|kys|feck(in|ing)?|eejits?|pillocks?|plonkers?|tossers?|knob(head)?s?|jammy|gits?|he|she|him|his|her|hers|himself|herself|lads?)\b|kill (yo)?urself/i;
const hex = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
// WCAG contrast between two #rrggbb colours (4.5 is the usual bar for text)
const lum = h => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const n = parseInt(h.slice(1), 16); return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
const contrast = (a, b) => { const A = lum(a), B = lum(b); return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05); };
const errs = [];
const bad = (where, msg) => errs.push(`${where}: ${msg}`);
const REGIONS = ['world', 'ie', 'uk', 'us', 'ca'];
const text = (where, v, max, live, general) => {
  if (typeof v !== 'string' || !v.trim()) return bad(where, 'should be some text');
  if (v.length > max) bad(where, `is ${v.length} characters (most ${max})`);
  const m = v.match(BANNED); if (m) bad(where, `uses "${m[0]}"`);
  if (general && /weasel/i.test(v)) bad(where, 'region themes go to every league, so no weasels');
  for (const t of v.match(/\{(\w+)\}/g) || []) {
    if (live) bad(where, `live lines can't use ${t}: there are no final scores yet`);
    else if (!TOKENS.includes(t.slice(1, -1))) bad(where, `unknown ${t}`);
  }
};
let data;
try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { console.error(`${FILE} isn't valid JSON: ${e.message}`); process.exit(1); }
if (!data || typeof data !== 'object' || Array.isArray(data)) bad(FILE, 'should be an object of leagues');
let n = 0;
const sets = [];
for (const [lid, weeks] of Object.entries(data || {})) {
  if (lid === 'regions') {
    for (const [season, regs] of Object.entries(weeks || {})) {
      if (!/^\d{4}$/.test(season)) bad(`regions ${season}`, 'season should be a year like 2026');
      for (const [reg, wks] of Object.entries(regs || {})) {
        if (!REGIONS.includes(reg)) bad(`regions ${season} ${reg}`, `regions are ${REGIONS.join(', ')}`);
        sets.push([`${reg} ${season}`, wks, true]);
      }
    }
    continue;
  }
  if (!/^\d+$/.test(lid)) bad(lid, 'league id should be digits');
  sets.push([`league ${lid}`, weeks, false]);
}
for (const [who, weeks, general] of sets) {
  for (const [w, T] of Object.entries(weeks || {})) {
    const at = `${who} week ${w}`; n++;
    if (!/^\d{1,2}$/.test(w) || +w < 1 || +w > 18) bad(at, 'week should be 1 to 18');
    if (!T || typeof T !== 'object') { bad(at, 'should be an object'); continue; }
    text(`${at} name`, T.name, 40, false, general);
    if (T.title != null) text(`${at} title`, T.title, 90, false, general);
    if (general && T.final) bad(`${at} final`, 'region themes are never closed out');
    const P = T.palette || {};
    for (const k of ['a', 'b', 'accent']) if (!hex(P[k])) bad(`${at} palette.${k}`, 'should be a colour like #0d1b33');
    // readable: white header text on both stripes, dark text on the accent (tag, highlights)
    if (hex(P.a) && contrast('#ffffff', P.a) < 7) bad(`${at} palette.a`, `too light for white text (${contrast('#ffffff', P.a).toFixed(1)}:1, needs 7)`);
    if (hex(P.b) && contrast('#ffffff', P.b) < 5) bad(`${at} palette.b`, `too light for white text (${contrast('#ffffff', P.b).toFixed(1)}:1, needs 5)`);
    if (hex(P.accent) && contrast('#141012', P.accent) < 6) bad(`${at} palette.accent`, `too dark for dark text (${contrast('#141012', P.accent).toFixed(1)}:1, needs 6)`);
    if (!Array.isArray(T.motifs) || !T.motifs.length || T.motifs.length > 3 || T.motifs.some(x => !MOTIFS.includes(x))) bad(`${at} motifs`, `should be one to three of ${MOTIFS.join(', ')}`);
    if (T.bg != null && (!Array.isArray(T.bg) || T.bg.some(x => !BG.includes(x)) || T.bg.length > 2)) bad(`${at} bg`, `should be up to two of ${BG.join(', ')}`);
    if (T.prop != null && !PROPS.includes(T.prop)) bad(`${at} prop`, `should be one of ${PROPS.join(', ')}`);
    for (const [k, v] of Object.entries(T.jersey || {})) if (!JERSEY.includes(k) || !hex(v)) bad(`${at} jersey.${k}`, `keys ${JERSEY.join(', ')}, colours like #b3262e`);
    const news = T.news || [];
    if (!Array.isArray(news) || news.length > 2) bad(`${at} news`, 'at most two items');
    else {
      const kinds = news.map(x => x && x.kind);
      if (kinds.some(k => k !== 'general' && k !== 'nfl') || new Set(kinds).size !== kinds.length) bad(`${at} news`, 'one general and one nfl at most');
      news.forEach((x, i) => { text(`${at} news[${i}].line`, x && x.line, 170, true, general); if (x && x.url != null && !/^https:\/\//.test(x.url)) bad(`${at} news[${i}].url`, 'should start with https://'); });
    }
    for (const [kind, ids] of Object.entries(T.lines || {})) {
      if (!KINDS[kind]) { bad(`${at} lines.${kind}`, `kinds are ${Object.keys(KINDS).join(', ')}`); continue; }
      for (const [id, arr] of Object.entries(ids || {})) {
        if (!KINDS[kind].includes(id)) { bad(`${at} lines.${kind}.${id}`, `ids are ${KINDS[kind].join(', ')}`); continue; }
        if (!Array.isArray(arr) || !arr.length || arr.length > 8) { bad(`${at} lines.${kind}.${id}`, 'should be 1 to 8 lines'); continue; }
        arr.forEach((v, i) => text(`${at} lines.${kind}.${id}[${i}]`, v, 90, kind === 'live', general));
        // a prize card already shows the team and its number (score, margin, points), so its lines never repeat them
        if (kind === 'prize') arr.forEach((v, i) => { if (typeof v === 'string' && /\{\w+\}|\d+\.\d+/.test(v)) bad(`${at} lines.prize.${id}[${i}]`, 'no tokens or scores in prize lines: the card already shows the team and its number'); });
      }
    }
  }
}
if (errs.length) { console.error(`${FILE} has ${errs.length} problem${errs.length > 1 ? 's' : ''}:\n- ${errs.join('\n- ')}`); process.exit(1); }
console.log(`${FILE} is fine: ${n} week theme${n === 1 ? '' : 's'}.`);
