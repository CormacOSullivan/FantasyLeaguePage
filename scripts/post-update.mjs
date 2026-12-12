// Posts a "where it stands" update for the week being played to the league's Discord (or other chat),
// read off the site's Next/Live page (rendered headless), so it says exactly what the site says.
//
//   MODE=sunday   once a week, after Sunday's games (scheduled in update.yml); never twice for a week
//   MODE=request  someone typed /update in Discord (discord/worker.js starts it); at most one every 15 minutes
//
//   node scripts/post-update.mjs --check   says whether to post (for the workflow)
//   node scripts/post-update.mjs --mark    records it in updates-posted.json BEFORE posting (the workflow
//                                          pushes that first, so a hiccup can never post twice)
//   node scripts/post-update.mjs --send    renders the page and posts it
//
// RECAP_WEBHOOK (a GitHub secret) says where to post, the same as the weekly recap.
import fs from 'node:fs';
import path from 'node:path';

const HOOK = process.env.RECAP_WEBHOOK || '';
const MODE = process.env.MODE === 'sunday' ? 'sunday' : 'request';
const BY = (process.env.REQUESTED_BY || '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 32);
const COOLDOWN = 15 * 60e3;
const SITE = (process.env.SITE_URL || 'https://cormacosullivan.github.io/FantasyLeaguePage/').replace(/\/?$/, '/');
const out = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const stop = msg => { console.log(msg); out('post', 'false'); process.exit(0); };

const home = readJSON('home-league.json', null);
const snap = readJSON('snapshot.json', {});
const log = readJSON('updates-posted.json', { last: null, sunday: {} });
const FIXW = process.env.FIXTURES ? readJSON(process.env.FIXTURES, null) : null;
let state = FIXW ? FIXW['/v1/state/nfl'] : null;
if (!state) { try { state = await (await fetch(`${process.env.SLEEPER_BASE || 'https://api.sleeper.app'}/v1/state/nfl`)).json(); } catch { state = null; } }
// the week being played: tonight's snapshot if there is one, otherwise Sleeper's own current week
const week = +snap.liveWeek || +(state && state.week) || null, season = String(snap.season || (state && (state.league_season || state.season)) || home?.season || '');
if (!HOOK) stop('No RECAP_WEBHOOK secret, so nothing to post.');
if (!home || !home.id) stop('No home league yet.');
if (MODE === 'sunday') {
  if (!week) stop('No week being played (season over?).');
  if ((log.sunday[season] || []).includes(week)) stop(`The Sunday update for week ${week} already went out.`);
  // if GitHub only gets round to it once Monday night's game is close, the "after Sunday" picture is stale: skip it
  const van = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
  const day = van.find(x => x.type === 'weekday').value, hr = +van.find(x => x.type === 'hour').value;
  if (!(day === 'Sun' && hr >= 17) && !(day === 'Mon' && hr < 15) && !process.argv.includes('--send')) stop(`Too late for the Sunday update (it's ${day} ${hr}:00 in Vancouver), so it's skipped this week.`);
} else if (log.last && Date.now() - Date.parse(log.last) < COOLDOWN && !process.argv.includes('--send')) {
  stop(`An update went out at ${log.last}; one every 15 minutes at most.`);
}
if (process.argv.includes('--check')) { console.log(`Posting a ${MODE} update.`); out('post', 'true'); process.exit(0); }
if (process.argv.includes('--mark')) {
  log.last = new Date().toISOString();
  if (MODE === 'sunday') log.sunday[season] = [...new Set([...(log.sunday[season] || []), week])].sort((a, b) => a - b);
  fs.writeFileSync('updates-posted.json', JSON.stringify(log) + '\n');
  console.log('Recorded.'); process.exit(0);
}

// ---- render the Next/Live page and read it
const { chromium } = await import('playwright');
const ROOT = process.cwd();
const FIX = process.env.FIXTURES ? readJSON(process.env.FIXTURES, null) : null;   // tests only
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const browser = await chromium.launch();
let st;
try {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 1200 } });
  // the league's own settings (league-settings.json, set with /league): the roasts and the news behind the lines
  const lg = (readJSON('league-settings.json', {}) || {})[String(home.id)] || {};
  await ctx.addInitScript(([id, lg]) => { try {
    const set = (k, v) => localStorage.setItem('sll_' + k, JSON.stringify(v));
    set('my_' + id, 0);
    if (lg.roasts) set('roast_' + id, lg.roasts === 'harsh' ? 'harsh' : 'std');
    if (lg.colours) set('theme_' + id, lg.colours);
    if (lg.news === 'off') set('wkt_' + id, 'off'); else if (lg.news) { set('wkt_' + id, 'on'); set('wkr_' + id, lg.news); }
  } catch (e) {} }, [String(home.id), lg]);
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.host === 'lab.test') {
      const f = decodeURIComponent(u.pathname.replace(/^\//, '')) || 'index.html', fp = path.join(ROOT, f);
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(fp) });
      return route.fulfill({ status: 404, body: '' });
    }
    if (FIX && (u.host === 'api.sleeper.app' || u.host === 'api.sleeper.com')) return FIX[u.pathname] !== undefined ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FIX[u.pathname]) }) : route.fulfill({ status: 404, body: 'null' });
    if (FIX) return route.abort();
    return route.continue();
  });
  const pg = await ctx.newPage();
  await pg.goto(`http://lab.test/?league=${home.id}#next`);
  await pg.waitForSelector('#s-the-games article.game', { timeout: 60000 });
  await pg.waitForTimeout(4000);   // live scores, projections and the weekly theme arrive a moment later
  st = await pg.evaluate(() => {
    const t = e => (e ? e.textContent : '').replace(/\s+/g, ' ').trim();
    const tag = t(document.querySelector('.wkt-tag')).replace(/^This week:\s*/i, '');
    const kicker = t(document.querySelector('#heroBody .kicker'));
    const live = [...document.querySelectorAll('#s-live-summary figure figcaption')].map(f => f.innerText.split('\n').map(x => x.trim()).filter(Boolean));
    const games = [...document.querySelectorAll('#s-the-games article.game')].map(g => {
      const side = el => { if (!el) return null; const sm = [...el.querySelectorAll('.sm')].map(t); const m = /Projected ([\d.]+)(?: · ([^ ]+) to win)?/.exec(sm[0] || ''); return { n: t(el.querySelector('.tm b')), s: t(el.querySelector('.s')), proj: m ? m[1] : '', win: m && m[2] ? m[2] : '' }; };
      const kids = [...g.children].filter(c => c.querySelector && c.querySelector('.tm'));
      return { label: t(g.querySelector('.story-tag')).split(':')[0], a: side(kids[0]), b: side(kids[1]) };
    }).filter(g => g.a && g.b);
    return { tag, kicker, live, games };
  });
} finally { await browser.close(); }
if (!st || !st.games.length) { console.error('The page had no games; not posting.'); process.exit(1); }

const wk = (/Week (\d+)/.exec(st.kicker) || [])[1] || week || '';
const isLive = /\(live\)/i.test(st.kicker);
const kind = /discord(app)?\.com\/api\/webhooks/.test(HOOK) ? 'discord' : /hooks\.slack\.com/.test(HOOK) ? 'slack' : 'generic';
const B = t => kind === 'discord' ? `**${t}**` : kind === 'slack' ? `*${t}*` : t;   // bold where the chat supports it
const head = [
  st.tag ? B(`🗞️ Week ${wk} theme: ${st.tag}`) : null,
  B(`📡 Week ${wk} ${MODE === 'sunday' ? 'after Sunday’s games' : isLive ? 'so far' : 'preview'}`) + (MODE === 'request' && BY ? ` (asked for by ${BY})` : ''),
].filter(Boolean).join('\n');
// each live card on its own: the prize and who's on course in bold, the numbers underneath
const liveLines = st.live.map(L => `${B(`${L[0]}: ${L[1] || ''}`)}${L[2] ? `\n${L[2]}` : ''}`);
const gameLines = st.games.map(g => {
  const fav = g.a.win && g.b.win ? (parseFloat(g.a.win) >= parseFloat(g.b.win) ? `${g.a.n} ${g.a.win}` : `${g.b.n} ${g.b.win}`) : '';
  const score = isLive || MODE === 'sunday' ? `${g.a.n} ${g.a.s} – ${g.b.s} ${g.b.n}` : `${g.a.n} v ${g.b.n}`;
  const proj = g.a.proj && g.b.proj ? ` · projected ${Math.round(+g.a.proj)}–${Math.round(+g.b.proj)}` : '';
  return `• ${score}${proj}${fav ? ` · ${fav} to win` : ''}`;
});
const link = `${SITE}?league=${home.id}#next`;
let text = `${head}\n\n${liveLines.length ? liveLines.join('\n\n') + '\n\n' : ''}${gameLines.join('\n')}\n\nLive page: ${link}`;
if (text.length > 1900) text = text.slice(0, 1890) + '…';
console.log(text);

const post = async (url, body) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`The chat answered ${r.status}: ${(await r.text()).slice(0, 200)}`); };
if (kind === 'discord') await post(HOOK, { username: 'Weasel Lab', avatar_url: `${SITE}weasel-avatar.png`, content: text, allowed_mentions: { parse: [] } });
else await post(HOOK, { text });
console.log(`Posted a ${MODE} update to ${kind}.`);
