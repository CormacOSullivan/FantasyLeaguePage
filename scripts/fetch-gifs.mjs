// Builds gifs.json for the Prize review, so phones never search GIPHY themselves.
//
// gifs.json = {
//   terms: { prize: [search terms used to build its pool] },
//   pool:  { prize: { gifId: { mp4, img, w, h, url, t } } },
//   picks: { season: { week: { prize: [gifId, ...rerolls] } } }
// }
// A prize's pool is fetched once, and again only when its terms in gif-terms.json change
// (or on a manual run with "rebuild"). A week's picks are made once every NFL game that week
// is final on ESPN's scoreboard (all of last season at once), and never change afterwards.
//
// Needs GIPHY_KEY in the environment (a GitHub Actions secret). Node 20+.
import fs from 'node:fs';

const KEY = process.env.GIPHY_KEY;
const GIPHY = process.env.GIPHY_BASE || 'https://api.giphy.com';
const SLEEPER = process.env.SLEEPER_BASE || 'https://api.sleeper.app';
const ESPN = process.env.ESPN_BASE || 'https://site.api.espn.com';
const REBUILD = String(process.env.REBUILD || '').toLowerCase() === 'true';
const PER_PRIZE = 50, REROLLS = 4, WEEKS = 18;

if (!KEY) { console.error('GIPHY_KEY is not set. Add it under Settings > Secrets and variables > Actions.'); process.exit(1); }

const terms = JSON.parse(fs.readFileSync('gif-terms.json', 'utf8'));
const out = fs.existsSync('gifs.json') ? JSON.parse(fs.readFileSync('gifs.json', 'utf8')) : {};
out.terms ||= {}; out.pool ||= {}; out.picks ||= {};

let calls = 0;
async function search(q) {
  const u = `${GIPHY}/v1/gifs/search?api_key=${encodeURIComponent(KEY)}&q=${encodeURIComponent(q)}&limit=50&rating=r&lang=en`;
  const r = await fetch(u); calls++;
  if (!r.ok) throw new Error(`GIPHY answered ${r.status} for "${q}"`);
  return (await r.json()).data || [];
}
const slim = it => {
  const im = (it.images && (it.images.fixed_width || it.images.downsized)) || {};
  return { mp4: im.mp4 || '', img: im.webp || im.url || '', w: +im.width || 200, h: +im.height || 150, url: it.url || 'https://giphy.com', t: String(it.title || '').slice(0, 80) };
};
const same = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);

// 1. pools
for (const [id, qs] of Object.entries(terms)) {
  if (!REBUILD && same(out.terms[id], qs) && Object.keys(out.pool[id] || {}).length) continue;
  const lists = [];
  for (const q of qs) lists.push(await search(q));
  const pool = {};
  for (let i = 0; i < 50 && Object.keys(pool).length < PER_PRIZE; i++)          // take from each term in turn
    for (const L of lists) {
      const it = L[i];
      if (it && it.id && !pool[it.id] && Object.keys(pool).length < PER_PRIZE) pool[it.id] = slim(it);
    }
  if (!Object.keys(pool).length) { console.warn(`No GIFs found for ${id}; keeping the old pool`); continue; }
  out.pool[id] = pool; out.terms[id] = qs;
  console.log(`${id}: ${Object.keys(pool).length} GIFs from ${qs.length} searches`);
}
for (const id of Object.keys(out.pool)) if (!terms[id]) { delete out.pool[id]; delete out.terms[id]; }

// 2. picks: every week of last season, and each week of this season once its last game is final
let season = new Date().getUTCFullYear() - (new Date().getUTCMonth() < 7 ? 1 : 0);
try { const st = await (await fetch(`${SLEEPER}/v1/state/nfl`)).json(); season = +(st.league_season || st.season) || season; } catch { /* use the date */ }
async function weekOver(s, w) {
  try {
    const d = await (await fetch(`${ESPN}/apis/site/v2/sports/football/nfl/scoreboard?seasontype=2&week=${w}&dates=${s}`)).json();
    const ev = d.events || []; if (!ev.length) return false;
    return ev.every(e => {
      const t = (e.status && e.status.type) || {};
      return t.completed || /POSTPONED|CANCEL/i.test(t.name || '') || Date.parse(e.date) + 4 * 864e5 < Date.now();   // a game stuck for 4+ days doesn't hold the week up
    });
  } catch { return false; }
}
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const prizes = Object.keys(terms).filter(id => Object.keys(out.pool[id] || {}).length);
const hasAll = (s, w) => prizes.every(id => { const L = out.picks[s]?.[w]?.[id]; return L && L.length && L.every(x => out.pool[id][x]); });
let made = 0;
function pick(s, weeks) {
  const S = out.picks[s] ||= {};
  for (const id of prizes) {
    const ids = Object.keys(out.pool[id]);
    const todo = weeks.map(w => S[w] ||= {}).filter(W => !(W[id] && W[id].length && W[id].every(x => out.pool[id][x])));
    if (!todo.length) continue;
    const used = new Set(Object.values(S).flatMap(wk => wk[id] || []));
    // each week's main GIF first, all different where the pool allows, then the rerolls
    let bag = shuffle(ids.filter(x => !used.has(x))); if (bag.length < todo.length) bag = shuffle(ids.slice());
    todo.forEach((W, i) => { W[id] = [bag[i % bag.length]]; });
    let rest = shuffle(ids.slice()), k = 0;
    for (const W of todo) {
      while (W[id].length < REROLLS) { if (k >= rest.length) { rest = shuffle(ids.slice()); k = 0; } const x = rest[k++]; if (!W[id].includes(x) || ids.length <= W[id].length) W[id].push(x); }
      made++;
    }
  }
}
pick(season - 1, Array.from({ length: WEEKS }, (_, i) => i + 1));
const ready = [];
for (let w = 1; w <= WEEKS; w++) {
  if (hasAll(season, w)) continue;
  if (!(await weekOver(season, w))) break;        // stop at the first week still being played
  ready.push(w);
}
pick(season, ready);
console.log(ready.length ? `Season ${season}: week${ready.length > 1 ? 's' : ''} ${ready.join(', ')} ${ready.length > 1 ? 'are' : 'is'} over, GIFs picked` : `Season ${season}: no newly finished week`);
out.updated = new Date().toISOString();
fs.writeFileSync('gifs.json', JSON.stringify(out));
console.log(`${made} new picks, ${calls} GIPHY searches`);
