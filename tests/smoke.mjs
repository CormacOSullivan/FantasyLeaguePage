// Site tests that run on GitHub before anything goes live (and locally: node tests/smoke.mjs).
// The page is served from this folder at http://lab.test/ like GitHub Pages would; Sleeper's API
// answers from tests/fixtures.json, a made-up 12-team league; everything else is blocked.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const F0 = JSON.parse(fs.readFileSync('tests/fixtures.json', 'utf8'));
const LID = '1180000000000002026', L = `/v1/league/${LID}`;
const TABS = ['week', 'next', 'standings', 'season', 'playoffs', 'teams', 'whatif', 'moves', 'players', 'draft', 'history'];
const TYPES = { '.html': 'text/html', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const clone = o => JSON.parse(JSON.stringify(o));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

function slim(raw) { // same shape scripts/fetch-players.mjs writes
  const p = {};
  for (const [id, x] of Object.entries(raw)) { if (!x) continue; const pos = x.position || (x.fantasy_positions || [])[0]; if (!pos) continue;
    p[id] = [x.full_name || [x.first_name, x.last_name].filter(Boolean).join(' ') || id, pos, x.team || '', x.injury_status || '', (x.fantasy_positions || [pos]).join('/'), x.age || '', x.years_exp ?? '', x.injury_body_part || ''] }
  return p;
}
async function open(browser, F, url, { width = 411 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const hits = [];
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.host === 'api.sleeper.app') { hits.push(u.pathname); if (F[u.pathname] !== undefined) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(F[u.pathname]) }); return route.fulfill({ status: 404, body: 'null' }); }
    if (u.host === 'lab.test') {
      const f = decodeURIComponent(u.pathname.replace(/^\//, '')) || 'index.html';
      if (f === 'players.json') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ t: Date.now(), p: slim(F['/v1/players/nfl']) }) });
      const fp = path.join(ROOT, f);
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(fp) });
      return route.fulfill({ status: 404, body: '' });
    }
    return route.abort();
  });
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', e => errs.push(String(e)));
  await pg.goto(url); await pg.waitForSelector('#tabs a', { timeout: 30000 }); await wait(1500);
  return { ctx, pg, errs, hits };
}
async function everyTab(pg, label, extra) {
  for (const t of TABS) {
    await pg.evaluate(t => { location.hash = t }, t); await wait(700);
    const txt = await pg.innerText('#view');
    check(!/hit an error|clouded over/.test(txt) && txt.length > 200, `${label}: ${t} renders`);
    if (extra) await extra(t);
  }
}

const browser = await chromium.launch();
try {
  // 1. a shared link, first visit: ask which team is theirs, every page renders, long sections start folded
  { const { ctx, pg, errs, hits } = await open(browser, F0, `http://lab.test/?league=${LID}#week`);
    check(await pg.locator('.myask').count() === 1, 'first visit asks which team is yours');
    check(!hits.includes('/v1/players/nfl'), 'player list comes from players.json, not Sleeper');
    check(await pg.evaluate(() => !localStorage.getItem('sll_players2')), 'no player list kept in phone storage');
    check(await pg.locator('.sec.fold details:not([open])').count() === 2, 'The wire and What the bench cost start folded');
    check(!(await pg.innerText('#view')).includes('Also this week') && await pg.locator('#s-the-medical-bay').count() === 0, 'This week: no Also this week, no medical bay');
    await everyTab(pg, 'shared link');
    await pg.evaluate(() => { location.hash = 'week' }); await wait(700);
    await pg.locator('.myask [data-myset]').first().click(); await wait(500);
    check(await pg.locator('.myask').count() === 0, 'picking a team hides the question');
    await pg.reload(); await pg.waitForSelector('#tabs a'); await wait(1200);
    check(await pg.locator('.myask').count() === 0, 'the choice is remembered');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 2. a Weasels league: every page has its header weasel, the Crystal ball has the head in the ball
  { const F = clone(F0); F[L].name = 'Weasels';
    const { ctx, pg, errs } = await open(browser, F, `http://lab.test/?league=${LID}#week`);
    await everyTab(pg, 'weasels', async t => check(await pg.locator('#heroBody .hero-mascot').count() === 1, `weasels: ${t} has a header weasel`));
    await pg.evaluate(() => { location.hash = 'whatif' }); await wait(700);
    check(await pg.locator('.cb-orb img').count() === 1, 'weasels: head in the crystal ball');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 3. live games: the current score is shown with the projection underneath
  { const F = clone(F0);
    for (const m of F[`${L}/matchups/13`]) { m.starters_points = m.starters.map((_, i) => i % 2 ? 0 : 10.5); m.points = m.starters_points.reduce((a, b) => a + b, 0) }
    const { ctx, pg, errs } = await open(browser, F, `http://lab.test/?league=${LID}#next`);
    const txt = await pg.innerText('#s-the-games');
    check(/Projected \d/.test(txt) && await pg.locator('details.mu-box').count() > 0, 'live week: score, projection and box scores');
    check(await pg.locator('#s-the-medical-bay .mb').count() === 1, 'live week: the medical bay is here');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 4. the bare link: opens the Weasels league out of several, and doesn't make the visitor Doncitrique
  { const F = clone(F0); F[L].name = 'Weasels';
    const key = Object.keys(F).find(k => /^\/v1\/user\/[^/]+\/leagues\/nfl\/\d+$/.test(k));
    if (key) { F[key] = [{ ...clone(F[L]), league_id: '999', name: 'Some Other League' }, ...F[key].map(l => l.league_id === LID ? { ...l, name: 'Weasels' } : l)];
      F['/v1/league/999'] = { ...clone(F[L]), league_id: '999', name: 'Some Other League' } }
    const { ctx, pg, errs } = await open(browser, F, 'http://lab.test/#week');
    check((await pg.innerText('#heroBody')).includes('Weasels'), 'bare link opens the Weasels league');
    check(await pg.locator('.myask').count() === 1 && await pg.evaluate(() => !localStorage.getItem('sll_user')), 'bare link does not treat the visitor as Doncitrique');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
} finally { await browser.close(); }
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
