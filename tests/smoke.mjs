// Site tests that run on GitHub before anything goes live (and locally: node tests/smoke.mjs).
// The page is served from this folder at http://lab.test/ like GitHub Pages would; Sleeper's API
// answers from tests/fixtures.json, a made-up 12-team league; everything else is blocked.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const F0 = JSON.parse(fs.readFileSync('tests/fixtures.json', 'utf8'));
const LID = '1180000000000002026', L = `/v1/league/${LID}`;
const TABS = ['home', 'vs', 'week', 'next', 'standings', 'playoffs', 'teams', 'whatif', 'moves', 'medbay', 'players', 'draft', 'history', 'awards'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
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
async function open(browser, F, url, { width = 411, height = 900, files = {}, mobile = false, init = '' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
  if (init) await ctx.addInitScript(init);
  const hits = [];
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.host === 'api.sleeper.app') { hits.push(u.pathname); if (F[u.pathname] !== undefined) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(F[u.pathname]) }); return route.fulfill({ status: 404, body: 'null' }); }
    if (u.host === 'lab.test') {
      const f = decodeURIComponent(u.pathname.replace(/^\//, '')) || 'index.html';
      if (files[f] !== undefined) return route.fulfill({ status: files[f] === null ? 404 : 200, contentType: 'application/json', body: files[f] === null ? '' : JSON.stringify(files[f]) });
      if (f === 'players.json') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ t: Date.now(), p: slim(F['/v1/players/nfl']) }) });
      const fp = path.join(ROOT, f);
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(fp) });
      return route.fulfill({ status: 404, body: '' });
    }
    return route.abort();
  });
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', e => errs.push(String(e)));
  await pg.goto(url); await pg.waitForSelector('#tabs a', { state: 'attached', timeout: 30000 }); await wait(1500);
  return { ctx, pg, errs, hits };
}
// every page, including each of the crystal ball's readings
async function everyTab(pg, label, extra) {
  for (const t of [...TABS, 'whatif-schedules', 'whatif-lineups', 'whatif-draft', 'whatif-trades']) {
    await pg.evaluate(t => { location.hash = t }, t); await wait(700);
    const txt = await pg.innerText('#view');
    check(!/hit an error|clouded over/.test(txt) && txt.length > 200, `${label}: ${t} renders`);
    if (extra) await extra(t);
  }
}

const browser = await chromium.launch();
try {
  // 1. a shared link, first visit: ask which team is theirs, every page renders, foldable sections start open
  { const { ctx, pg, errs, hits } = await open(browser, F0, `http://lab.test/?league=${LID}#week`);
    check(await pg.locator('.myask').count() === 1, 'first visit asks which team is yours');
    check(await pg.locator('.myask-list .chip').first().getAttribute('data-myset') === '0' && await pg.locator('.myask .chip.look').evaluate(e => +getComputedStyle(e).fontWeight >= 700), 'Just looking comes first, in bold');
    await pg.click('#setBtn'); check(await pg.isVisible('#settings'), 'Settings opens');
    await pg.evaluate(() => { location.hash = 'standings' }); await wait(700);
    check(!(await pg.isVisible('#settings')), 'Settings closes when another page is picked');
    // the side menu: groups of pages, and a search that jumps to a team
    await pg.click('#sideBtn'); await wait(300);
    check(await pg.isVisible('#drawer') && await pg.locator('#drawerList h3').count() >= 4, 'the side menu opens with its groups of pages');
    await pg.fill('#jump', 'ff'); await wait(300);
    const hit = pg.locator('#drawerList a[data-jteam]').first();
    check(await hit.count() === 1, 'searching the side menu finds teams');
    await hit.click(); await wait(900);
    check(await pg.evaluate(() => location.hash) === '#teams' && !(await pg.isVisible('#drawer')), 'picking a team in the search opens its page and closes the menu');
    await pg.evaluate(() => { location.hash = 'next' }); await wait(900);
    check(await pg.locator('#wkPill a').count() === 2 && await pg.locator('#tabs a[aria-current="page"]').innerText() === 'Home', 'week pages: the bottom Home tab is current, with the week switch up top');
    await pg.evaluate(() => { location.hash = 'week' }); await wait(700);
    check(await pg.locator('#foot a[href="https://github.com/JackCronin-JC/big-news-review"]').count() === 1, 'footer credits Jack’s Big News Review');
    check(!hits.includes('/v1/players/nfl'), 'player list comes from players.json, not Sleeper');
    check(await pg.evaluate(() => !localStorage.getItem('sll_players2')), 'no player list kept in phone storage');
    check(await pg.locator('.sec.fold details[open]').count() === 2, 'The wire and What the bench cost start open (and can be folded)');
    check(!(await pg.innerText('#view')).includes('Also this week') && await pg.locator('.mb').count() === 0, 'This week: no Also this week, no medical bay');
    await pg.evaluate(() => { location.hash = 'medbay' }); await wait(700);
    check(await pg.locator('.mb').count() === 1, 'the medical bay has its own tab');
    await pg.evaluate(() => { location.hash = 'week' }); await wait(700);
    await everyTab(pg, 'shared link');
    await pg.evaluate(() => { location.hash = 'week' }); await wait(700);
    await pg.locator('.myask [data-myset]').first().click(); await wait(500);
    check(await pg.locator('.myask').count() === 0, 'picking a team hides the question');
    await pg.reload(); await pg.waitForSelector('#tabs a'); await wait(1200);
    check(await pg.locator('.myask').count() === 0, 'the choice is remembered');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 2. a Weasels league: every page has its header weasel, the Crystal ball has the head in the ball
  // the last regular-season week: what each team in the race needs, in words
  { const F = clone(F0); F[L].name = 'Weasels'; F[L].settings.playoff_week_start = 14;
    const r = await open(browser, F, `http://lab.test/?league=${LID}#next`); await wait(1500);
    const g = await r.pg.locator('#s-road-to-glory').innerText();
    check(/Beat \S+ and/.test(g) && /Lose to \S+ and/.test(g) && !/<0\.1%|>99\.9%/.test(g), 'last week: the road to glory says what each team needs, win or lose');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close(); }
  { const F = clone(F0); F[L].name = 'Weasels';
    const { ctx, pg, errs } = await open(browser, F, `http://lab.test/?league=${LID}#week`);
    await everyTab(pg, 'weasels', async t => check(await pg.locator('#heroBody .hero-mascot').count() === 1, `weasels: ${t} has a header weasel`));
    await pg.evaluate(() => { location.hash = 'whatif' }); await wait(700);
    check(await pg.locator('.cb-orb img').count() === 1, 'weasels: head in the crystal ball');
    check(await pg.getAttribute('[data-roast="std"]', 'aria-pressed') === 'true', 'weasels: standard roasts by default');
    await pg.evaluate(() => { location.hash = 'playoffs' }); await wait(900);
    const po = await pg.textContent('#view');
    check(/Toilet Cup/.test(po) && /Championship/.test(po) && !/Eliminated/.test(po) && await pg.locator('.brk').count() === 2, 'weasels: the Championship and the Toilet Cup, with both brackets');
    if (await pg.locator('.lk').count()) { await pg.locator('.lk').first().click(); await wait(900);
      check(await pg.locator('table th', { hasText: 'With picks' }).count() === 1 && await pg.locator('b.pk-rec').count() === 2, 'playoff machine: a pick updates both teams’ records in the table');
      await pg.locator('.lk.on').first().click(); await wait(700) }
    { await pg.evaluate(() => { location.hash = 'next' }); await wait(900); const tags = await pg.locator('.story-tag').allTextContents();
      check(!tags.some(t => /bye battle/i.test(t)) || (await pg.locator('#s-road-to-glory').innerText()).match(/Bye \d/), 'next week: a bye battle only when a bye is still open'); }
    for (const t of ['playoffs', 'next', 'whatif']) { await pg.evaluate(h => { location.hash = h }, t); await wait(900);
      check(!/<0\.1%|>99\.9%/.test(await pg.innerText('#view')), `weasels: ${t} says Almost or the result, never <0.1% or >99.9%`) }
    await pg.evaluate(() => { location.hash = 'moves' }); await wait(900);
    check(await pg.locator('#tb_pk th', { hasText: 'Per start' }).count() === 1, 'best pickups are ranked by points per start');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 3. live games: the current score is shown with the projection underneath
  { const F = clone(F0);
    for (const m of F[`${L}/matchups/13`]) { m.starters_points = m.starters.map((_, i) => i % 2 ? 0 : 10.5); m.points = m.starters_points.reduce((a, b) => a + b, 0) }
    const { ctx, pg, errs } = await open(browser, F, `http://lab.test/?league=${LID}#next`);
    const txt = await pg.innerText('#s-the-games');
    check(/Projected \d/.test(txt) && await pg.locator('details.mu-box').count() > 0, 'live week: score, projection and box scores');
    check(await pg.locator('#s-live-summary figure.meme').count() >= 3, 'live week: live summary with its cards');
    check(await pg.locator('.mb').count() === 0, 'live week: medical bay is on its own tab now');
    check(!/Toilet Cup/.test(await pg.textContent('#view')), 'other leagues: no Toilet Cup');
    check(await pg.getAttribute('[data-roast="std"]', 'aria-pressed') === 'true', 'other leagues: standard roasts by default');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 3a. Season is part of Standings now: old links land there, everything starts open
  { const { ctx, pg, errs } = await open(browser, clone(F0), `http://lab.test/?league=${LID}#season`);
    check(await pg.locator('#s-every-score-every-week').count() === 1 && await pg.locator('#s-standings').count() === 1, 'old Season link opens Standings with every score');
    check(await pg.locator('#view section.fold details[open]').count() === 3 && await pg.locator('#view section.fold details:not([open])').count() === 0 && await pg.locator('#s-records-so-far').count() === 0 && await pg.locator('#s-prize-leaderboard').count() === 0 && await pg.locator('.bm-at').count() > 0, 'Season: everything open, no records, prizes on Awards only, labelled chart axes');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 3b. Weasels league, live week: the reporter wears the LIVE tag; before games it doesn't
  { const F = clone(F0); F[L].name = 'Weasels';
    for (const m of F[`${L}/matchups/13`]) { m.starters_points = m.starters.map((_, i) => i % 2 ? 0 : 10.5); m.points = m.starters_points.reduce((a, b) => a + b, 0) }
    let r = await open(browser, F, `http://lab.test/?league=${LID}#next`);
    check(await r.pg.locator('.hero-mascot .live-tag').count() === 1, 'weasels live week: reporter with the LIVE tag');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close();
    r = await open(browser, clone(Object.assign(clone(F0), { [L]: { ...clone(F0[L]), name: 'Weasels' } })), `http://lab.test/?league=${LID}#next`);
    check(await r.pg.locator('.hero-mascot canvas.hm-c, .hero-mascot svg:not(.wkt-prop)').count() === 1 && await r.pg.locator('.hero-mascot .live-tag').count() === 0, 'weasels before games: reporter without the tag');
    await r.ctx.close(); }
  // 3d. calibration: the site reads calibration.json, widens the spread and shows the report
  { const cal = { league: LID, season: '2026', games: 60, weeks: 10, k: 1.8, picked: 0.62, before: { logloss: 0.71, brier: 0.25, bins: [{ from: .5, to: .6, n: 20, said: .55, won: .5 }] }, after: { logloss: 0.66, brier: 0.23, bins: [{ from: .5, to: .6, n: 30, said: .55, won: .52 }] } };
    const pct = async pg => (await pg.innerText('#s-the-games')).match(/(\d+)% to win/g) || [];
    let r = await open(browser, F0, `http://lab.test/?league=${LID}#next`, { files: { 'calibration.json': null } });
    const raw = await pct(r.pg); await r.ctx.close();
    r = await open(browser, F0, `http://lab.test/?league=${LID}#next`, { files: { 'calibration.json': cal } });
    const tuned = await pct(r.pg);
    const spread = a => Math.max(...a.map(x => Math.abs(parseInt(x) - 50)));
    check(raw.length > 0 && spread(tuned) < spread(raw), `calibration widens the spread (${spread(raw)} -> ${spread(tuned)} points from 50%)`);
    check(await r.pg.locator('#s-how-good-are-these-predictions').count() === 1, 'calibration report is on the page');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close(); }
  // 3e. the nightly calibration fits the spread and how far to trust Sleeper's projection over form
  { const F = clone(F0); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let w = 1; w <= 12; w++) { const st = F[`/v1/stats/nfl/regular/2026/${w}`] || {};
      F[`/projections/nfl/2026/${w}`] = Object.entries(st).map(([id, x]) => ({ player_id: id, stats: (v => ({ rush_yd: +(v * 10).toFixed(1), pts_ppr: v }))(+(Math.max(0, (x.pts_ppr || 0) * 0.6 + 6 + (rnd() - 0.5) * 10)).toFixed(2)) })); }
    const { ctx, pg, errs } = await open(browser, F, `http://lab.test/?league=${LID}#standings`, { files: { 'calibration.json': null } });
    const c = await pg.evaluate(() => calibrateWins());
    check(c && c.games >= 12 && c.a >= 0 && c.a <= 1 && c.k >= 0.6 && c.k <= 3 && c.after.mae > 0 && c.after.logloss <= c.before.logloss + 1e-9, `calibration fits k=${c && c.k} and blend a=${c && c.a} over ${c && c.games} games (team error ${c && c.before.mae} -> ${c && c.after.mae})`);
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 3f. weekly themes: a Weasels league wears the week being played's theme on every tab but the review of a finished week
  { const theme = JSON.parse(fs.readFileSync('week-themes.json', 'utf8'));
    const T = theme[Object.keys(theme).find(k => /^\d+$/.test(k))]['13'], RG = theme.regions['2026'];
    const files = { 'week-themes.json': { [LID]: { 13: T }, regions: { 2026: { world: { 13: RG.world['13'] }, uk: { 13: RG.uk['13'] } } } } };
    const F = clone(F0); F[L].name = 'Weasels';
    let r = await open(browser, F, `http://lab.test/?league=${LID}#next`, { files });
    check(await r.pg.locator('.hero.wkt .wkt-tag').count() === 1 && (await r.pg.locator('#heroBody').textContent()).includes('📰'), 'weekly theme: on the week being played, with its one-liners');
    await r.pg.evaluate(() => { location.hash = 'standings' }); await wait(900);
    check(await r.pg.locator('.wkt-tag').count() === 1 && await r.pg.evaluate(() => document.documentElement.hasAttribute('data-wkt')), 'weekly theme: every other tab wears it too, page colours included');
    const worst = () => r.pg.evaluate(() => {   // the page's text colours against their backgrounds, worst case
      const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), pr = document.createElement('i'); document.body.appendChild(pr);
      const rgb = c => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return cv.getImageData(0, 0, 1, 1).data; };
      const L = c => { const d = rgb(c), f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(d[0]) + .7152 * f(d[1]) + .0722 * f(d[2]); };
      const cr = (a, b) => { const A = L(a), B = L(b); return (Math.max(A, B) + .05) / (Math.min(A, B) + .05); };
      const v = n => { pr.style.color = `var(${n})`; return getComputedStyle(pr).color; };
      const m = Math.min(cr(v('--ink'), v('--bg')), cr(v('--ink-2'), v('--bg')), cr(v('--ink-2'), v('--surface')), cr(v('--turf'), v('--bg')), cr(v('--on-btn'), v('--btn'))); pr.remove(); return m; });
    const low = await worst();
    check(low >= 4.5, `weekly theme: page text stays readable (worst contrast ${low.toFixed(1)}:1)`);
    check(await r.pg.evaluate(() => getComputedStyle(document.querySelector('.hero .hero-pad')).backgroundImage.startsWith('url(')) && await r.pg.locator('.hero-mascot .wkt-prop').count() === 1, 'weekly theme: its pictures line the header and sit by the weasel');
    await r.pg.evaluate(() => { location.hash = 'week' }); await wait(900);
    check(await r.pg.locator('.wkt-tag').count() === 0 && !(await r.pg.evaluate(() => document.documentElement.hasAttribute('data-wkt'))), 'weekly theme: not on a finished week without its own theme');
    await r.pg.evaluate(() => { location.hash = 'standings' }); await wait(700);
    await r.pg.click('#setBtn');
    check(await r.pg.locator('[data-wkr="ie"][aria-pressed="true"]').count() === 1, 'weekly theme: a league with its own themes starts on Ireland');
    await r.pg.click('[data-wkr="off"]'); await wait(700);
    check(await r.pg.locator('.wkt-tag').count() === 0 && !(await r.pg.evaluate(() => document.documentElement.hasAttribute('data-wkt'))), 'weekly theme: the setting turns it off');
    await r.pg.click('[data-wkr="ie"]'); await wait(700);
    check((await r.pg.locator('.wkt-tag').textContent()).includes(T.name), 'weekly theme: and back on');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close();
    // every other league: on by default with World news, any region from settings, readable in the classic look too
    r = await open(browser, clone(F0), `http://lab.test/?league=${LID}#next`, { files: { 'week-themes.json': { regions: files['week-themes.json'].regions } } });
    check((await r.pg.locator('.wkt-tag').textContent()).includes(RG.world['13'].name) && await r.pg.evaluate(() => document.documentElement.hasAttribute('data-wkt')) && await r.pg.locator('.hero-mascot').count() === 0, 'weekly theme: other leagues get the World theme by default, without the weasel');
    const lowC = await worst();
    check(lowC >= 4.5, `weekly theme: readable in the classic look (worst contrast ${lowC.toFixed(1)}:1)`);
    await r.pg.click('#setBtn'); await r.pg.click('[data-wkr="uk"]'); await wait(700);
    check((await r.pg.locator('.wkt-tag').textContent()).includes(RG.uk['13'].name), 'weekly theme: picking UK news switches the theme');
    await r.pg.click('[data-wkr="us"]'); await wait(700);
    check((await r.pg.locator('.wkt-tag').textContent()).includes(RG.world['13'].name), 'weekly theme: a region without a theme that week falls back to World');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close(); }
  // 3c. the awards page lists awards and can make a picture
  { const { ctx, pg, errs } = await open(browser, F0, `http://lab.test/?league=${LID}#awards`);
    check(await pg.locator('.award').count() >= 6, 'awards: at least six awards');
    check(await pg.locator('#s-prize-awards .award').count() >= 3 && await pg.locator('#s-player-awards .award').count() >= 8, 'awards: an award for each weekly prize, and the extra player awards');
    const dl = pg.waitForEvent('download', { timeout: 15000 }).catch(() => null);
    await pg.locator('[data-act=shareAwards]').click(); const d = await dl;
    check(!!d && /awards\.png$/.test(d.suggestedFilename()), 'awards: share button makes a picture');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 4. the bare link: opens the league named in home-league.json, and nobody is "you" until they pick
  { const F = clone(F0); F[L].name = 'Weasels';
    const { ctx, pg, errs } = await open(browser, F, 'http://lab.test/#week', { files: { 'home-league.json': { id: LID, name: 'Weasels', season: '2026' } } });
    check((await pg.innerText('#pgSub')).includes('Weasels'), 'bare link opens the home league');
    check(await pg.locator('.myask').count() === 1 && await pg.evaluate(() => !localStorage.getItem('sll_user')), 'bare link does not pick a team for the visitor');
    check(errs.length === 0, `no page errors ${errs.slice(0, 2)}`); await ctx.close(); }
  // 5b. Standard roasts: the review keeps the theme's clean lines and drops every Irish-harsh one; Irish harsh shows them
  { const theme = JSON.parse(fs.readFileSync('week-themes.json', 'utf8')), T = theme[Object.keys(theme).find(k => /^\d+$/.test(k))]['13'];
    const IRISH = /\b(shite|bollocks(ed)?|bellends?|wankers?|gobshites?|arses?|arseways|bastards?|piss(ing|ed)?|muppets?|clowns?|chancers?|banjaxed|eejits?|feck(ing)?|ya|yer)\b|\bah here\b|\bstate of (ya|you)\b/i;
    const F = clone(F0); F[L].name = 'Weasels';
    const r = await open(browser, F, `http://lab.test/?league=${LID}#week`, { files: { 'week-themes.json': { [LID]: { 12: T } } } });
    await wait(800); const std = await r.pg.locator('#view').textContent();
    check(!IRISH.test(std), `standard roasts: no Irish-harsh words on the review (${(std.match(IRISH) || [''])[0]})`);
    const ms = await r.pg.evaluate(() => { const c = document.querySelector('canvas.scene'), sp = c && sceneSpec(+c.dataset.scene); const L = n => JSON.stringify(msLook(n));
      return { mk: sp && sp.mk, prison: L('Prison FC'), cement: L('Cement Nixer'), gen: L('General Booty Dicker'), drawn: (() => { const cv = document.createElement('canvas'); cv.width = 160; cv.height = 220; const c = cv.getContext('2d');
        scBean(c, 80, 200, { mk: 'weasel', label: 'Prison FC', arms: 'up', face: 'shock', run: .3 }); const d = c.getImageData(0, 0, 160, 220).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n > 3000 })(),
      every: Object.entries(msThemeList()).every(([k, t]) => { try { const c = document.createElement('canvas').getContext('2d');
        for (const mk of ['weasel', 'player']) for (const arms of ['down', 'up', 'phone', 'reach']) for (const face of ['open', 'smug', 'worried', 'shock', 'dizzy']) scBean(c, 80, 200, { mk, look: { ...t[1] }, arms, face, char: face === 'dizzy' && arms === 'up' }); return true } catch (e) { return false } }) } });
    check(ms.mk === 'weasel' && /stripes/.test(ms.prison) && /chain/.test(ms.prison) && /hardhat/.test(ms.cement) && /army/.test(ms.gen) && /patch/.test(ms.gen) && ms.drawn && ms.every, `cartoons: the weasel in a Weasels league, dressed from the team name, every theme draws in every pose (${JSON.stringify(ms)})`);
    await r.pg.evaluate(id => { localStorage.setItem('sll_roast_' + id, JSON.stringify('harsh')) }, LID); await r.pg.reload(); await r.pg.waitForSelector('#tabs a', { state: 'attached' }); await wait(1800);
    check(IRISH.test(await r.pg.locator('#view').textContent()), 'Irish harsh: the Irish lines come back');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close(); }
  // 5c. the league's own settings (league-settings.json, set with /league in Discord): everyone's defaults, the
  //     Discord recap's too; each device can still pick its own; other leagues are untouched
  { const IRISH = /\b(shite|bollocks(ed)?|bellends?|wankers?|gobshites?|arses?|arseways|bastards?|piss(ing|ed)?|muppets?|clowns?|chancers?|banjaxed|eejits?|feck(ing)?|ya|yer)\b|\bah here\b|\bstate of (ya|you)\b/i;
    const lg = { [LID]: { look: 'pixel', roasts: 'harsh', cartoons: 'adult', news: 'off', by: 'Commish' } };
    let r = await open(browser, F0, `http://lab.test/?league=${LID}#week`, { width: 390, height: 844, mobile: true, files: { 'league-settings.json': lg, 'home-league.json': { id: LID, name: 'Test', season: '2026' } } });
    await wait(1500); let k = await r.pg.evaluate(() => { const c = document.querySelector('canvas.scene'); return c ? sceneSpec(+c.dataset.scene).k : null });
    check(/^(flush|spray|gas|boot|arsefire|splat|kaboom)$/.test(k || ''), `league settings: 18+ cartoons for everyone when the league says so (${k})`);
    check(await r.pg.evaluate(() => document.documentElement.dataset.style) === 'pixel' && await r.pg.locator('.hero.wkt').count() === 0, 'league settings: the league’s look, and the weekly theme off');
    check(IRISH.test(await r.pg.locator('#view').textContent()), 'league settings: Irish harsh roasts for everyone');
    await r.pg.click('#setBtn'); await wait(300);
    check(await r.pg.locator('#settings .lg-box').count() === 1 && /Commish/.test(await r.pg.innerText('#settings .lg-box')) && await r.pg.locator('[data-roast="harsh"][data-lg][aria-pressed="true"]').count() === 1 && await r.pg.locator('[data-stl="pixel"][data-lg]').count() === 1, 'league settings: settings shows the league’s defaults, starred');
    await r.pg.click('[data-roast="std"]'); await wait(400);
    check(!IRISH.test(await r.pg.locator('#view').textContent()) && await r.pg.locator('#settings [data-act="lg-reset"]').count() === 1, 'league settings: your own pick wins on your device, with a way back');
    await r.pg.click('#settings [data-act="lg-reset"]'); await wait(400);
    check(await r.pg.evaluate(id => localStorage.getItem('sll_roast_' + id), LID) === 'null' && await r.pg.locator('[data-roast="harsh"][aria-pressed="true"]').count() === 1, 'league settings: back to the league’s defaults');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close();
    // the look remembered for the first paint; a device that picked its own keeps it
    r = await open(browser, F0, `http://lab.test/?league=${LID}#week`, { files: { 'league-settings.json': lg, 'home-league.json': { id: LID, name: 'Test', season: '2026' } }, init: `localStorage.setItem('sll_style','"cartoon"')` });
    await wait(1200);
    check(await r.pg.evaluate(() => document.documentElement.dataset.style) === 'cartoon', 'league settings: a device that picked its own look keeps it');
    await r.ctx.close();
    r = await open(browser, F0, `http://lab.test/?league=${LID}#week`, { files: { 'league-settings.json': { '999999999999': lg[LID] }, 'home-league.json': { id: '999999999999', name: 'Other', season: '2026' } } });
    await wait(1200); k = await r.pg.evaluate(() => sceneSpec(+document.querySelector('canvas.scene').dataset.scene).k);
    check(await r.pg.evaluate(() => document.documentElement.dataset.style) === 'cartoon' && !/^(flush|spray|gas|boot|arsefire|splat|kaboom)$/.test(k) && await r.pg.locator('[data-roast]').count() >= 0, 'league settings: another league’s settings change nothing here');
    await r.ctx.close();
    // saving this device's picks for the whole league, through the bot
    r = await open(browser, F0, `http://lab.test/?league=${LID}#week`, { width: 390, height: 844, mobile: true, files: { 'league-settings.json': lg, 'home-league.json': { id: LID, name: 'Test', season: '2026' } }, init: `localStorage.setItem('sll_my_${LID}','3');window.__BOT__={url:'http://bot.test'}` });
    let sent = null;
    await r.ctx.route('http://bot.test/**', route => { const q = route.request(), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
      if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h }); sent = { path: new URL(q.url()).pathname, body: q.postDataJSON() }; return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: '{"ok":true}' }); });
    await r.pg.click('#setBtn'); await wait(300);
    check(await r.pg.locator('[data-act="lg-send"]').count() === 0, 'league settings: nothing to save while this device matches the league');
    await r.pg.click('[data-roast="std"]'); await wait(400);
    await r.pg.click('[data-act="lg-send"]'); await wait(800);
    check(!!sent && sent.path === '/league' && sent.body.league === LID && sent.body.roasts === 'std' && !('look' in sent.body) && !!sent.body.user && /Sent/.test(await r.pg.innerText('#lgMsg')), `league settings: “Save these for the whole league” sends only what changed to the bot (${JSON.stringify(sent)})`);
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close();
    // the save job: writes league-settings.json for the home league and says who changed what
    { const os = await import('node:os'), cp = await import('node:child_process'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-'));
      fs.writeFileSync(path.join(tmp, 'home-league.json'), JSON.stringify({ id: LID })); fs.writeFileSync(path.join(tmp, 'league-settings.json'), '{}');
      const run = env => cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts/league-settings.mjs'), '--save'], { cwd: tmp, env: { PATH: process.env.PATH, SAY_FILE: path.join(tmp, 'say.txt'), ...env }, encoding: 'utf8' });
      run({ IN_LOOK: 'pixel', IN_ROASTS: 'harsh', IN_NEWS: 'mars', IN_BY: 'Tester', IN_VIA: 'discord' });
      const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'league-settings.json'), 'utf8'))[LID] || {}, said = fs.readFileSync(path.join(tmp, 'say.txt'), 'utf8');
      check(saved.look === 'pixel' && saved.roasts === 'harsh' && !saved.news && saved.by === 'Tester' && /Tester changed the league's settings: Look → Pixel, Roasts → Irish harsh/.test(said) && /Skipped/.test(said), `league settings: the save job writes the file and says who changed what (${said.trim()})`);
      run({ IN_LOOK: 'pixel', IN_BY: 'Tester', IN_VIA: 'discord' });
      check(/already has those settings/.test(fs.readFileSync(path.join(tmp, 'say.txt'), 'utf8')), 'league settings: saving the same again changes nothing');
      run({ IN_LOOK: 'cartoon', IN_VIA: 'site', IN_LEAGUE: '123456789', IN_USER: '1' });
      check((JSON.parse(fs.readFileSync(path.join(tmp, 'league-settings.json'), 'utf8'))[LID] || {}).look === 'pixel', 'league settings: the site can only save the home league’s');
      fs.rmSync(tmp, { recursive: true, force: true }); }
    // one list of choices: the site, the bot, Discord and the save job
    const page = await open(browser, F0, `http://lab.test/?league=${LID}#week`, {});
    const site = await page.pg.evaluate(() => Object.fromEntries(Object.entries(lgOptions()).map(([k, v]) => [k, v.map(o => o[0])])));
    await page.ctx.close();
    const worker = Function('return ' + fs.readFileSync('discord/worker.js', 'utf8').match(/const LEAGUE = (\{[^\n]*\});/)[1])();
    const job = Function('return ' + fs.readFileSync('scripts/league-settings.mjs', 'utf8').match(/export const OPTIONS = (\{[\s\S]*?\n\});/)[1])();
    const reg = Function('return ' + fs.readFileSync('scripts/discord-register.mjs', 'utf8').match(/const LEAGUE = (\{[\s\S]*?\n\});/)[1])();
    const keys = o => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v : Object.keys(v.c || v)])));
    check(keys(site) === keys(worker) && keys(site) === keys(job) && keys(site) === keys(reg), `league settings: the site, the bot, Discord and the save job share one list of choices ${keys(site)}`); }
  // 6. phones: the page scrolls inside the app so the bottom tabs never leave; your week, the team sheet, chips, swipes, places
  { const touch = async (pg, pts) => { const c = await pg.context().newCDPSession(pg);
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0][0], y: pts[0][1] }] });
      for (const p of pts.slice(1)) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p[0], y: p[1] }] }); await wait(20); }
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    let r = await open(browser, F0, `http://lab.test/?league=${LID}#next`, { width: 390, height: 844, mobile: true });
    check(await r.pg.locator('#askSheet:not([hidden]) .myask').count() === 1, 'phone: the team question comes up from the bottom');
    await r.pg.click('#askSheet [data-act="ask-later"]'); await wait(300);
    check(await r.pg.locator('#askSheet').isHidden(), 'phone: the team question can wait');
    await r.pg.evaluate(() => { document.body.scrollTop = 1e6 }); await wait(400);
    const bar = await r.pg.evaluate(() => ({ y: scrollY, body: document.body.scrollTop, b: Math.round(document.querySelector('#tabbar').getBoundingClientRect().bottom), h: innerHeight }));
    check(bar.y === 0 && bar.body > 500 && bar.b === bar.h, `phone: the page scrolls inside the app and the bottom tabs stay put (${JSON.stringify(bar)})`);
    check(await r.pg.locator('.hero-more:not([open])').count() === 1 && (await r.pg.locator('.hero-more').textContent()).includes('📰'), 'phone: the header news is behind a tap');
    await r.ctx.close();
    r = await open(browser, F0, `http://lab.test/?league=${LID}#next`, { width: 390, height: 844, mobile: true, init: `localStorage.setItem('sll_my_${LID}','3')` });
    check(await r.pg.locator('#view .yw').count() === 1 && (await r.pg.innerText('#view .yw')).includes('to win'), 'phone: your week comes first on the preview');
    check(await r.pg.locator('#view .game.me').count() === 1, 'phone: your game is picked out');
    const ids = await r.pg.evaluate(() => [...document.querySelectorAll('#view>.jump [data-jump]')].map(b => b.dataset.jump));
    await r.pg.evaluate(id => document.getElementById(id).scrollIntoView(), ids.at(-1)); await wait(700);
    const chip = await r.pg.evaluate(() => { const j = document.querySelector('#view>.jump'); return { top: Math.round(j.getBoundingClientRect().top), cur: (j.querySelector('[aria-current]') || {}).dataset?.jump } });
    check(chip.top === 56 && chip.cur === ids.at(-1), `phone: section chips stay under the top bar and follow the section (${JSON.stringify(chip)})`);
    await r.pg.evaluate(() => { location.hash = 'week' }); await wait(800);
    check(await r.pg.locator('#view .yw').count() === 1, 'phone: your week on the review too');
    await r.pg.waitForSelector('#s-best-team-on-waivers [data-wt]', { timeout: 20000 }).catch(() => {});
    const wt = await r.pg.evaluate(() => { const d = document.querySelector('#s-best-team-on-waivers [data-wt]'); return d ? { head: d.dataset.wtHead, rows: document.querySelectorAll('#s-best-team-on-waivers .lu tr').length, chip: !!document.querySelector('.jump [data-jump="s-best-team-on-waivers"]') } : null });
    check(!!wt && /Best team on waivers: \d+\.\d\d/.test(wt.head) && wt.rows >= 5 && wt.chip, `review: best team on waivers, with its lineup (${JSON.stringify(wt)})`);
    const scn = await r.pg.evaluate(async () => { const c = document.querySelector('#s-highlight-of-the-week canvas.scene'); if (!c) return null; const w = +c.dataset.scene, cv = document.createElement('canvas'), x = cv.getContext('2d');
      const all = ['anvil', 'top', 'roller', 'launch', 'bin', 'zap', 'upset'].every(k => { const sp = sceneSpec(w, k); return sp && [0, .8, 1.4, 2.1, 3, 4.4].every(t => drawScene(x, sp, t, 1)) });
      return { all, gif: (await window.sceneGifB64(w)).slice(0, 8), first: document.querySelector('#view>.jump [data-jump]').dataset.jump } });
    check(!!scn && scn.all && scn.gif === 'R0lGODlh' && scn.first === 's-highlight-of-the-week', `review: the highlight of the week draws every cartoon and records a GIF (${JSON.stringify(scn)})`);
    const a18 = await r.pg.evaluate(async id => { const w = +document.querySelector('canvas.scene').dataset.scene, x = document.createElement('canvas').getContext('2d'), base = ['anvil', 'top', 'roller', 'launch', 'bin', 'zap', 'upset'];
      const clean = base.map(k => sceneSpec(w, k).k).join(); localStorage.setItem('sll_c18_' + id, '"on"');
      const ks = base.map(k => sceneSpec(w, k)), all = [...ks, { ...ks[2], k: 'kaboom' }], ok = all.every(sp => [0, .6, 1.2, 1.6, 2.2, 3.1, 3.6, 4.4].every(t => drawScene(x, sp, t, 1)));
      const gif = (await window.sceneGifB64(w, 'roller')).slice(0, 8); localStorage.removeItem('sll_c18_' + id);
      return { clean, adult: ks.map(s => s.k).join(), ok, gif, line: ks[0].line } }, LID);
    const K18 = { anvil: 'flush', top: 'spray', bin: 'arsefire', roller: 'gas', launch: 'boot', zap: 'splat', upset: 'kaboom' };
    check(a18.clean.startsWith('anvil,top,roller,launch,bin,zap') && a18.adult === a18.clean.split(',').map(k => K18[k]).join() && a18.ok && a18.gif === 'R0lGODlh', `18+ cartoons: every highlight has a crude version, and they all draw (${JSON.stringify(a18)})`);
    check(await r.pg.evaluate(() => sceneSpec(+document.querySelector('canvas.scene').dataset.scene).mk) === 'player', 'cartoons: a football player in other leagues');
    const h0 = await r.pg.evaluate(() => location.hash);
    await touch(r.pg, [[300, 600], [240, 602], [170, 604], [110, 606]]); await wait(700);
    check(await r.pg.evaluate(() => location.hash) === '#next' && h0 === '#week', 'phone: swipe left goes to the next week');
    await touch(r.pg, [[100, 600], [160, 602], [230, 604], [300, 606]]); await wait(700);
    check(await r.pg.evaluate(() => location.hash) === '#week', 'phone: swipe right goes back');
    // (the page scrolls smoothly, so give it time to get there before leaving)
    await r.pg.evaluate(() => { location.hash = 'standings' }); await wait(800); await r.pg.evaluate(() => { document.body.scrollTop = 1200 }); await wait(1000);
    await r.pg.evaluate(() => { location.hash = 'teams' }); await wait(800); await r.pg.evaluate(() => { location.hash = 'standings' }); await wait(800);
    check(Math.abs(await r.pg.evaluate(() => document.body.scrollTop) - 1200) < 60, 'phone: a page opens where you left it');
    check(await r.pg.locator('#view .tbl .stp').count() >= 1, 'standings: settled places are labelled');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close();
    // since you last looked
    const old = JSON.stringify({ t: Date.now() - 2 * 864e5, tx: 0, done: 1, my: 3, seed: null, inj: {} });
    r = await open(browser, F0, `http://lab.test/?league=${LID}#next`, { width: 390, height: 844, mobile: true, init: `localStorage.setItem('sll_my_${LID}','3');if(!sessionStorage.getItem('t')){sessionStorage.setItem('t','1');localStorage.setItem('sll_seen_${LID}',${JSON.stringify(old)})}` });
    check(/Since you last looked, 2 days ago/.test(await r.pg.innerText('#view .since')), 'since you last looked: what changed shows at the top');
    await r.pg.click('.since .x'); await wait(200);
    check(await r.pg.locator('.since').count() === 0, 'since you last looked: it can be hidden');
    await r.ctx.close(); }
  // 7. computers: the side menu stays open, a right-hand column, keys, share any card, light or dark
  { const r = await open(browser, F0, `http://lab.test/?league=${LID}#week`, { width: 1500, height: 950, init: `localStorage.setItem('sll_my_${LID}','3')` });
    check(await r.pg.locator('#drawerList').isVisible() && await r.pg.locator('#tabbar').isHidden(), 'computer: the side menu stays open and the bottom tabs go');
    check(await r.pg.locator('#aside .as-c').count() === 4 && await r.pg.locator('#aside .as-you canvas.mc').count() === 1, 'computer: the right-hand column has you, your matchup, the race and last week’s prizes');
    await r.pg.keyboard.press('ArrowRight'); await wait(700);
    check(await r.pg.evaluate(() => location.hash) === '#next', 'computer: the right arrow goes to the next week');
    await r.pg.keyboard.press('/'); await wait(100);
    check(await r.pg.evaluate(() => document.activeElement.id) === 'jump', 'computer: / jumps to the search');
    await r.pg.keyboard.press('Escape');
    const dl = r.pg.waitForEvent('download', { timeout: 20000 }).catch(() => null);
    await r.pg.click('#view .yw .shr'); const d = await dl;
    check(!!d && /\.png$/.test(d.suggestedFilename()), 'computer: a card can be shared as a picture');
    await r.pg.click('[data-act="settings"]'); await wait(200); await r.pg.click('[data-look="dark"]'); await wait(200);
    check(await r.pg.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'settings: dark look');
    await r.pg.click('[data-look="auto"]'); await wait(200);
    check(await r.pg.evaluate(() => !document.documentElement.dataset.theme), 'settings: back to following the device');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close(); }
  // 8. mascots: pick one in settings (this device at once), the league's shared picks, name tags, and one theme list everywhere
  { const r = await open(browser, F0, `http://lab.test/?league=${LID}#week`, { width: 390, height: 844, init: `localStorage.setItem('sll_my_${LID}','3');window.__MASC__=null` });
    const site = await r.pg.evaluate(() => Object.keys(msThemeList()));
    const worker = fs.readFileSync('discord/worker.js', 'utf8').match(/const THEMES = \[([^\]]*)\]/)[1].match(/'(\w+)'/g).map(s => s.slice(1, -1));
    const job = [...fs.readFileSync('scripts/mascot-request.mjs', 'utf8').match(/export const THEMES = \{([^}]*)\}/)[1].matchAll(/(\w+): '/g)].map(m => m[1]);
    const reg = [...fs.readFileSync('scripts/discord-register.mjs', 'utf8').matchAll(/\['(\w+)', '[^']+'\]/g)].map(m => m[1]).filter(k => k !== 'auto');
    check(JSON.stringify(site) === JSON.stringify(worker) && JSON.stringify(site) === JSON.stringify(reg) && JSON.stringify(site) === JSON.stringify(job), `mascots: the site, the bot, Discord and the save job share one theme list (${site.length})`);
    await r.pg.click('#setBtn'); await wait(300);
    check(await r.pg.locator('#mascTheme').count() === 1 && await r.pg.locator('#mascPrev').count() === 1, 'mascots: settings has your mascot, with a preview');
    check(await r.pg.locator('[data-c18="off"][aria-pressed="true"]').count() === 1, 'settings: highlight cartoons are clean unless you pick 18+');
    await r.pg.click('[data-c18="on"]'); await wait(500);
    check(await r.pg.evaluate(id => JSON.parse(localStorage.getItem('sll_c18_' + id)), LID) === 'on' && await r.pg.locator('[data-c18="on"][aria-pressed="true"]').count() === 1 && await r.pg.evaluate(() => /^(flush|spray|gas|boot|arsefire|splat|kaboom)$/.test(sceneSpec(+document.querySelector('canvas.scene').dataset.scene).k)), 'settings: 18+ cartoons switch on for this device');
    await r.pg.click('[data-c18="off"]'); await wait(400);
    await r.pg.selectOption('#mascTheme', 'skier'); await wait(400);
    const loc = await r.pg.evaluate(() => { const c = document.querySelector('canvas.scene'), sp = c && sceneSpec(+c.dataset.scene); return { mine: msLookFor(3), names: sp ? [sp.uname, sp.ouname] : null } });
    check(loc.mine.theme === 'skier' && loc.mine.hand === 'skis', `mascots: picking a theme shows on this device at once (${JSON.stringify(loc.mine)})`);
    check(loc.names && loc.names[0], `mascots: the cartoon knows whose names to show (${JSON.stringify(loc.names)})`);
    await r.ctx.close();
    const F = clone(F0), rost = F[`/v1/league/${LID}/rosters`].find(x => x.roster_id === 5), owner = rost && rost.owner_id;
    const r2 = await open(browser, F, `http://lab.test/?league=${LID}#week`, { width: 390, height: 844, init: `window.__MASC__=${JSON.stringify({ [LID]: { [owner]: { theme: 'chef', name: 'x' } } })}` });
    check(await r2.pg.evaluate(() => msLookFor(5).hat) === 'chef', 'mascots: the league’s shared picks dress everyone');
    check(r2.errs.length === 0, `no page errors ${r2.errs.slice(0, 2)}`); await r2.ctx.close(); }
  // 9. the redesign: Home first, the face-off, the race, team cards, the recap, and the Cartoon or Pixel look
  { const IRISH = /\b(shite|bollocks(ed)?|bellends?|wankers?|gobshites?|arses?|arseways|bastards?|piss(ing|ed)?|muppets?|clowns?|chancers?|banjaxed|eejits?|feck(ing)?|ya|yer)\b|\bah here\b|\bstate of (ya|you)\b/i;
    const F = clone(F0); F[L].name = 'Weasels';
    const r = await open(browser, F, `http://lab.test/?league=${LID}`, { width: 390, height: 844, mobile: true, init: `localStorage.setItem('sll_my_${LID}','3')` });
    check(await r.pg.evaluate(() => location.hash === '' || location.hash === '#') && await r.pg.locator('#heroBody .you canvas.mc').count() === 1 && await r.pg.locator('#tabs a[aria-current="page"]').innerText() === 'Home', 'home: the bare page opens on you, your mascot first');
    check(await r.pg.locator('#view .nu').count() === 1 && /Face-off/.test(await r.pg.innerText('#view .nu')) && await r.pg.locator('#view .rs-l li:not(.rs-line)').count() === 12 && await r.pg.locator('#view .rs-line').count() === 1, 'home: your next game and the race, with the playoff line');
    check(await r.pg.evaluate(() => { const c = document.querySelector('#heroBody canvas.mc'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n > 5000 }), 'home: the mascot is drawn');
    check(await r.pg.evaluate(() => { const v = getComputedStyle(document.documentElement).getPropertyValue('--mh-3'); return /^url\("?data:image\/png/.test(v.trim()) }) && await r.pg.locator('.mhi, .av.mh').count() > 0, 'pictures: every team has a mascot head next to its name');
    // the recap
    await r.pg.click('#view [data-recap]'); await wait(600);
    const rc = () => r.pg.evaluate(() => { const b = document.querySelector('#recap'); return b && !b.hidden ? { n: b.querySelectorAll('.rc-card').length, cur: [...b.querySelectorAll('.rc-card')].findIndex(c => !c.hidden), scene: !!b.querySelector('.rc-card canvas.scene') } : null });
    let x = await rc();
    check(!!x && x.n >= 4 && x.cur === 0 && x.scene, `recap: the week wrapped opens on the highlight (${JSON.stringify(x)})`);
    await r.pg.click('#recap [data-act="recap-next"]'); await wait(300); x = await rc();
    check(x && x.cur === 1 && /you (won|lost|tied|got upset|top-scored)/i.test(await r.pg.innerText('#recap .rc-card:not([hidden]) h2')), 'recap: the next card is your week');
    await r.pg.keyboard.press('ArrowLeft'); await wait(300); x = await rc();
    check(x && x.cur === 0, 'recap: the left arrow goes back');
    await r.pg.keyboard.press('Escape'); await wait(300);
    check(!(await rc()) && await r.pg.evaluate(() => !document.body.classList.contains('rc-on')), 'recap: Escape closes it');
    // the face-off
    await r.pg.evaluate(() => { location.hash = 'vs' }); await wait(900);
    const vs = await r.pg.innerText('#view .vs');
    check(await r.pg.locator('#heroBody .fo canvas.mc').count() === 2 && /\d+%/.test(vs) && await r.pg.locator('#view .mu-t').count() === 1 && await r.pg.locator('#s-tale-of-the-tape').count() === 1, 'face-off: both mascots, the chances, the tale of the tape and the lineups');
    await r.pg.evaluate(() => { location.hash = 'next' }); await wait(900);
    const g = await r.pg.evaluate(() => [...document.querySelectorAll('#s-the-games a.fo-l')].map(a => a.getAttribute('href').slice(1)).find(h => !/-3-|-3$/.test(h)) || null);
    await r.pg.evaluate(h => { location.hash = h }, g); await wait(900);
    check(!!g && await r.pg.locator('#heroBody .fo').count() === 1 && !(await r.pg.innerText('#view')).includes('hit an error'), 'face-off: any game has one');
    // the race and the team card
    await r.pg.evaluate(() => { location.hash = 'standings' }); await wait(900);
    check(await r.pg.locator('#s-the-race .rl').count() === 12 && await r.pg.locator('#s-the-race .race-line').count() === 1 && await r.pg.locator('#s-the-race .rl.me').count() === 1, 'standings: the race, every team in its lane, the line and you');
    await r.pg.evaluate(() => document.querySelector('#s-the-race').scrollIntoView()); await wait(2600);
    const lanes = await r.pg.evaluate(() => [...document.querySelectorAll('#s-the-race canvas.rl-c')].map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 16) if (d[i]) n++; return n }));
    check(lanes.length === 12 && lanes.every(n => n > 200) && (await r.pg.innerText('#raceCall')).length > 5, `the race: every lane has its mascot running, and a commentator (${lanes.join(',')})`);
    await r.pg.click('[data-act="race-replay"]'); await wait(1500);
    check(/^Week \d+/.test(await r.pg.innerText('#raceCall')) && await r.pg.locator('[data-act="race-replay"][aria-pressed="true"]').count() === 1, 'the race: Replay runs the season week by week');
    await r.pg.click('[data-act="race-replay"]'); await wait(200);
    check(await r.pg.locator('[data-act="race-replay"][aria-pressed="false"]').count() === 1, 'the race: and stops');
    await r.pg.evaluate(() => { location.hash = 'teams' }); await wait(900);
    check(await r.pg.locator('#view .tc .tc-front canvas.mc').count() === 1 && await r.pg.locator('#view .tc-st div').count() >= 12, 'teams: the team card, front and back');
    await r.pg.click('[data-act="tc-flip"]'); await wait(200);
    check(await r.pg.evaluate(() => document.querySelector('#view .tc').classList.contains('flip')), 'teams: the card flips');
    const t0 = await r.pg.evaluate(() => document.querySelector('#teamSel').value); await r.pg.click('[data-tstep="1"]'); await wait(500);
    check(await r.pg.evaluate(() => document.querySelector('#teamSel').value) !== t0, 'teams: the arrows step through the teams');
    // the standard roasts stay clean on the new pages too
    for (const h of ['home', 'vs', 'teams']) { await r.pg.evaluate(x => { location.hash = x }, h); await wait(700); const t = await r.pg.textContent('#view') + await r.pg.textContent('#heroBody');
      check(!IRISH.test(t), `standard roasts: nothing Irish-harsh on ${h} (${(t.match(IRISH) || [''])[0]})`) }
    // settings: Me, League, Display; and the Pixel look
    await r.pg.click('#setBtn'); await wait(300);
    check(await r.pg.locator('#settings .set-g h3').allTextContents().then(a => a.map(t => t.split(/\s/)[0]).join()) === 'Me,League,Display,Switch', 'settings: Me, League and Display, then switching league');
    await r.pg.click('[data-stl="pixel"]'); await wait(800);
    const px = await r.pg.evaluate(async () => { const c = document.createElement('canvas'); c.width = 480; c.height = 270; const x = c.getContext('2d'), w = 12, base = ['anvil', 'top', 'roller', 'launch', 'bin', 'zap', 'upset'];
      const all = base.every(k => { const sp = sceneSpec(w, k); return sp && [0, 1.4, 3, 4.4].every(t => drawScene(x, sp, t, 1)) });
      const d = x.getImageData(0, 0, 480, 270).data, cols = new Set(); for (let i = 0; i < d.length; i += 64) cols.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]);
      return { style: document.documentElement.dataset.style, saved: JSON.parse(localStorage.getItem('sll_style')), all, gif: (await window.sceneGifB64(w)).slice(0, 8), head: getComputedStyle(document.documentElement).getPropertyValue('--mh-3').length > 100 } });
    check(px.style === 'pixel' && px.saved === 'pixel' && px.all && px.gif === 'R0lGODlh' && px.head, `pixel look: the setting sticks, the cartoons draw in pixels and still record a GIF (${JSON.stringify(px)})`);
    await r.pg.click('[data-stl="cartoon"]'); await wait(600);
    check(await r.pg.evaluate(() => document.documentElement.dataset.style) === 'cartoon', 'cartoon look: and back');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close(); }
  // the Pixel look from the first paint, every page
  { const r = await open(browser, F0, `http://lab.test/?league=${LID}#week`, { init: `localStorage.setItem('sll_style','"pixel"');localStorage.setItem('sll_my_${LID}','3')` });
    check(await r.pg.evaluate(() => document.documentElement.dataset.style) === 'pixel', 'pixel look: on before the page draws');
    await everyTab(r.pg, 'pixel');
    check(r.errs.length === 0, `no page errors ${r.errs.slice(0, 2)}`); await r.ctx.close(); }
  // 5. no personal username anywhere in the site
  check(!/doncitrique/i.test(fs.readFileSync('index.html', 'utf8')), 'no personal username in index.html');
} finally { await browser.close(); }
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
