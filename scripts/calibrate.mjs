// Writes calibration.json: how well the site's pre-game win chances matched this season's results,
// and the spread multiplier k that fits best. Runs the site's own calibrateWins() headless against
// the home league, so the check uses exactly the site's model. The site reads k on load.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const home = readJSON('home-league.json', null);
if (!home || !home.id) { console.log('No home league yet.'); process.exit(0); }
const FIX = process.env.FIXTURES ? readJSON(process.env.FIXTURES, null) : null;   // tests only
const TYPES = { '.html': 'text/html', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png' };
const browser = await chromium.launch();
let res;
try {
  const ctx = await browser.newContext();
  await ctx.addInitScript(id => { try { localStorage.setItem('sll_my_' + id, '0'); } catch (e) {} }, String(home.id));
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.host === 'lab.test') {
      const f = decodeURIComponent(u.pathname.replace(/^\//, '')) || 'index.html', fp = path.join(ROOT, f);
      if (f === 'calibration.json') return route.fulfill({ status: 404, body: '' });          // measure the raw model
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(fp) });
      return route.fulfill({ status: 404, body: '' });
    }
    if (FIX && u.host === 'api.sleeper.app') return FIX[u.pathname] !== undefined ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FIX[u.pathname]) }) : route.fulfill({ status: 404, body: 'null' });
    if (FIX) return route.abort();
    return route.continue();
  });
  const pg = await ctx.newPage();
  await pg.goto(`http://lab.test/?league=${home.id}#standings`);
  // the bottom tabs are hidden on a wide screen (the side menu takes over), so wait for them to exist, not to show
  await pg.waitForSelector('#tabs a', { state: 'attached', timeout: 90000 });
  res = await pg.evaluate(() => calibrateWins());
} finally { await browser.close(); }
if (!res) { console.error('Calibration returned nothing.'); process.exit(1); }
const old = readJSON('calibration.json', null);
if (old && old.k === res.k && old.games === res.games && old.league === res.league) { console.log(`No change: k=${res.k} over ${res.games} games.`); process.exit(0); }
fs.writeFileSync('calibration.json', JSON.stringify(res) + '\n');
console.log(`k=${res.k} over ${res.games} games; favourite won ${res.picked}; log loss ${res.before && res.before.logloss} -> ${res.after && res.after.logloss}`);
