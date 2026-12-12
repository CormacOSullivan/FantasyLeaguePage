// Posts a week's recap (the week's theme, headline, the main prizes, the best team on waivers, a link,
// and the highlight of the week: a cartoon GIF of the week's biggest moment, good or bad, recorded off the site) to the league's group chat
// once that NFL week is final. The prizes are read off the site itself (rendered headless), so
// the chat always says exactly what the site says.
//
//   node scripts/post-recap.mjs --check   says whether there is a new week to post (for the workflow)
//   node scripts/post-recap.mjs --mark    records the week in recap-posted.json BEFORE posting: the workflow
//                                         pushes that first, so a hiccup can never post the same week twice
//   node scripts/post-recap.mjs --send    renders the week and posts it (doesn't touch recap-posted.json)
//   node scripts/post-recap.mjs           both (--mark then --send), for running by hand
//
// RECAP_WEBHOOK (a GitHub secret) says where to post:
//   Discord: https://discord.com/api/webhooks/…     Slack: https://hooks.slack.com/services/…
//   GroupMe: groupme:<bot id>                        Telegram: telegram:<bot token>:<chat id>
//   anything else that starts with https:// gets a plain {"text": …} POST
import fs from 'node:fs';
import path from 'node:path';

const HOOK = process.env.RECAP_WEBHOOK || '';
// the prizes that go in the chat, in this order; the rest stay on the site's full review
const MAIN = ['top', 'low', 'nap', 'blow'];
const FORCE = process.env.FORCE === 'true';
const SITE = (process.env.SITE_URL || 'https://cormacosullivan.github.io/FantasyLeaguePage/').replace(/\/?$/, '/');
const out = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

const gifs = readJSON('gifs.json', {});
const seasons = Object.keys(gifs.picks || {}).filter(s => Object.keys(gifs.picks[s] || {}).length).sort();
const season = seasons.at(-1);
const week = season ? Math.max(...Object.keys(gifs.picks[season]).map(Number)) : null;
const posted = readJSON('recap-posted.json', {});
const home = readJSON('home-league.json', null);
const already = !!(season && (posted[season] || []).includes(week));

if (!HOOK) { console.log('No RECAP_WEBHOOK secret, so nothing to post.'); out('post', 'false'); process.exit(0); }
if (!week || !home || !home.id) { console.log('No finished week or no home league yet.'); out('post', 'false'); process.exit(0); }
// --send comes after --mark in the workflow, so the week is already recorded by then; --check made the decision
if (already && !FORCE && !process.argv.includes('--send')) { console.log(`Week ${week} of ${season} was already posted.`); out('post', 'false'); process.exit(0); }
if (process.argv.includes('--check')) { console.log(`Week ${week} of ${season} is ready to post.`); out('post', 'true'); process.exit(0); }
const record = () => { posted[season] = [...new Set([...(posted[season] || []), week])].sort((a, b) => a - b); fs.writeFileSync('recap-posted.json', JSON.stringify(posted) + '\n'); };
if (process.argv.includes('--mark')) { record(); console.log(`Week ${week} of ${season} recorded as posted.`); process.exit(0); }

// ---- render the week's review and read it
const { chromium } = await import('playwright');
const ROOT = process.cwd();
const FIX = process.env.FIXTURES ? readJSON(process.env.FIXTURES, null) : null;   // tests only
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const browser = await chromium.launch();
let recap;
try {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 1200 } });
  // the league's own settings (league-settings.json, set with /league): the look of the GIF, 18+ cartoons, the
  // roasts and the news. The page reads the same file; setting them here makes them certain before it draws.
  const lg = (readJSON('league-settings.json', {}) || {})[String(home.id)] || {};
  await ctx.addInitScript(([id, lg]) => { try {
    const set = (k, v) => localStorage.setItem('sll_' + k, JSON.stringify(v));
    set('my_' + id, 0);
    if (lg.look) set('style', lg.look === 'pixel' ? 'pixel' : 'cartoon');
    if (lg.cartoons) set('c18_' + id, lg.cartoons === 'adult' ? 'on' : 'off');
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
    if (FIX && u.host === 'api.sleeper.app') return FIX[u.pathname] !== undefined ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FIX[u.pathname]) }) : route.fulfill({ status: 404, body: 'null' });
    if (FIX) return route.abort();
    return route.continue();
  });
  const pg = await ctx.newPage();
  await pg.goto(`http://lab.test/?league=${home.id}#week-${week}`);
  await pg.waitForSelector('#s-prize-review figure.meme', { timeout: 60000 });
  // the weekly theme loads a moment later and re-draws the review with its lines; wait for it if this week has one
  const themed = !!((readJSON('week-themes.json', {})[String(home.id)] || {})[String(week)]);
  if (themed) { await pg.waitForSelector('.hero.wkt', { timeout: 15000 }).catch(() => {}); await pg.waitForTimeout(500); }
  // the best team on waivers needs the full NFL stats, which load a few seconds after the page
  await pg.waitForSelector('#s-best-team-on-waivers [data-wt]', { timeout: 45000 }).catch(() => {});
  recap = await pg.evaluate(() => ({
    league: (document.querySelector('#heroBody .kicker') || {}).textContent || '',
    title: (document.querySelector('#heroBody h1') || {}).textContent || '',
    prizes: [...document.querySelectorAll('#s-prize-review figure.meme')].map(m => [m.dataset.gs, m.querySelector('figcaption')]).filter(([, f]) => f).map(([id, f]) => ({ id,
      tag: (f.querySelector('.prize-tag') || {}).textContent || '', who: (f.querySelector('.prize-who') || {}).textContent || '', stat: (f.querySelector('.prize-stat') || {}).textContent || '' })),
    wt: (d => d ? { head: d.dataset.wtHead || '', stat: d.dataset.wtStat || '' } : null)(document.querySelector('#s-best-team-on-waivers [data-wt]')),
  }));
  // the highlight of the week, recorded as a looping GIF by the site's own code; the week's projections load
  // last (they decide whether there was an upset), so let the page go quiet first
  await pg.waitForSelector('canvas.scene', { state: 'attached', timeout: 15000 }).catch(() => {});
  await pg.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {}); await pg.waitForTimeout(800);
  recap.scene = await pg.evaluate(w => (window.sceneGifB64 ? window.sceneGifB64(w) : ''), week).catch(e => { console.error('No scene:', e.message); return ''; });
} finally { await browser.close(); }
if (!recap || !recap.prizes.length) { console.error('The review had no prizes; not posting.'); process.exit(1); }

const link = `${SITE}?league=${home.id}#week-${week}`;
const top = (gifs.picks[season][week] || {}).top || [], g = top.length && gifs.pool.top && gifs.pool.top[top[0]];
const gif = g ? (g.img || g.url) : '';
const title = recap.title.replace(/\s+/g, ' ').trim();
const sq = t => t.replace(/\s+/g, ' ').trim();
const kind = process.env.RECAP_KIND || (/discord(app)?\.com\/api\/webhooks/.test(HOOK) ? 'discord' : /hooks\.slack\.com/.test(HOOK) ? 'slack' : /^groupme:/.test(HOOK) ? 'groupme' : /^telegram:/.test(HOOK) ? 'telegram' : 'generic');
const B = t => kind === 'discord' ? `**${t}**` : kind === 'slack' ? `*${t}*` : t;   // bold where the chat supports it
// each prize gets its own little block: the prize and who won it in bold, the numbers and the joke underneath
const main = MAIN.map(id => recap.prizes.find(p => p.id === id)).filter(Boolean);
const lines = (main.length ? main : recap.prizes.slice(0, 4)).map(p => `${B(`${sq(p.tag)}: ${sq(p.who)}`)}\n${sq(p.stat)}`);
// then the best lineup nobody had: free agents only
if (recap.wt && recap.wt.head) lines.push(`${B(`🗑️ ${sq(recap.wt.head)}`)}\n${sq(recap.wt.stat)}`);
// the week's theme on top: its name and the two news one-liners (swear-free only, like the site's default)
const themes = readJSON('week-themes.json', {}), T = (themes[String(home.id)] || {})[String(week)] || null;
// the same Standard filter as the site: no swears and no Irish insults in the chat
const SWEAR = /\b(shite|bollocks(ed)?|bellends?|wankers?|gobshites?|arses?|arseways|bastards?|piss(ing|ed)?|muppets?|clowns?|chancers?|banjaxed|eejits?|feck(ing)?|ya|yer)\b|\bah here\b|\bstate of (ya|you)\b/i;
const head = T ? [B(`🗞️ Week ${week} theme: ${T.name}`), ...(T.news || []).filter(x => x && x.line && !SWEAR.test(x.line)).map(x => `${x.kind === 'nfl' ? '🏈' : '📰'} ${x.line}`)].join('\n') + '\n\n' : '';
const text = `${head}${B(`🏁 Week ${week} is final`)}${title ? `\n${title}` : ''}\n\n${lines.join('\n\n')}\n\nFull review: ${link}`;
const color = T && T.palette && /^#[0-9a-f]{6}$/i.test(T.palette.accent || '') ? parseInt(T.palette.accent.slice(1), 16) : undefined;
console.log(text);
const scene = recap.scene ? Buffer.from(recap.scene, 'base64') : null;
if (scene) console.log(`Highlight of the week: ${Math.round(scene.length / 1024)} KB GIF`);

// ---- post it
const post = async (url, body) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`The chat answered ${r.status}: ${(await r.text()).slice(0, 200)}`); };
if (kind === 'discord') {
  const content = text.length > 1900 ? text.slice(0, 1890) + '…' : text;
  const payload = { username: 'Weasel Lab', avatar_url: `${SITE}weasel-avatar.png`, content, allowed_mentions: { parse: [] }, embeds: [{ title: T ? `Week ${week} review: ${T.name}` : `Week ${week} review`, url: link, color, ...(scene ? { image: { url: 'attachment://scene.gif' } } : {}) }] };
  if (scene) {   // the GIF goes up with the message, so nothing is stored anywhere else
    const fd = new FormData();
    fd.append('payload_json', JSON.stringify({ ...payload, attachments: [{ id: 0, filename: 'scene.gif' }] }));
    fd.append('files[0]', new Blob([scene], { type: 'image/gif' }), 'scene.gif');
    const r = await fetch(HOOK, { method: 'POST', body: fd });
    if (!r.ok) throw new Error(`The chat answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  } else await post(HOOK, payload);
} else if (kind === 'slack') {
  await post(HOOK, { text: text + (gif ? `\n${gif}` : '') });
} else if (kind === 'groupme') {
  const t = text.length > 990 ? text.slice(0, 980) + '…\n' + link : text;
  await post('https://api.groupme.com/v3/bots/post', { bot_id: HOOK.slice(8), text: t });
} else if (kind === 'telegram') {
  const [, token, chat] = HOOK.split(':').length > 3 ? [null, HOOK.split(':').slice(1, 3).join(':'), HOOK.split(':')[3]] : HOOK.split(':');
  const api = `https://api.telegram.org/bot${token}`;
  if (scene) { const fd = new FormData(); fd.append('chat_id', chat); fd.append('animation', new Blob([scene], { type: 'image/gif' }), 'scene.gif'); await fetch(`${api}/sendAnimation`, { method: 'POST', body: fd }); }
  else if (gif) await post(`${api}/sendAnimation`, { chat_id: chat, animation: gif });
  await post(`${api}/sendMessage`, { chat_id: chat, text, disable_web_page_preview: false });
} else {
  await post(HOOK, { text, gif, link });
}
if (!process.argv.includes('--send')) record();
console.log(`Posted week ${week} to ${kind}.`);
