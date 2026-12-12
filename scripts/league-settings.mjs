// Saves the league's shared settings to league-settings.json and says who changed what in the group chat.
// Started by the "League settings" job, which discord/worker.js starts for /league in Discord and for the site's
// "Save these for the whole league" button. Anyone in the league can change them. Everyone gets these settings
// unless they pick their own in the site's settings (that only changes their device), and the Discord recap
// uses them too. Inputs come in as environment variables (never through the shell): IN_LOOK, IN_ROASTS,
// IN_CARTOONS, IN_NEWS and IN_COLOURS (blank leaves that one as it is), IN_VIA (site or discord), IN_BY (the
// Discord name), and from the site IN_LEAGUE and IN_USER (a Sleeper user id, checked against the league).
import fs from 'node:fs';

// the choices: the same as LG_OPTS in index.html, LEAGUE in discord/worker.js and in discord-register.mjs (the tests check)
export const OPTIONS = {
  look: { cartoon: 'Cartoon', pixel: 'Pixel' },
  roasts: { std: 'Standard', harsh: 'Irish harsh' },
  cartoons: { clean: 'Clean', adult: '18+' },
  news: { world: 'World', ie: 'Ireland', uk: 'UK', us: 'USA', ca: 'Canada', off: 'Off' },
  colours: { auto: 'Auto', classic: 'Classic', weasel: 'Weasels' },
};
const NAMES = { look: 'Look', roasts: 'Roasts', cartoons: 'Highlight cartoons', news: 'Weekly theme news', colours: 'Colours' };
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f<>@`]/g, '').trim().slice(0, n);
const env = process.env, HOOK = env.RECAP_WEBHOOK || '';

// --save works out the change and writes what to say to SAY_FILE; --announce posts it (the job runs it after
// the commit, so the chat only hears about settings that were really saved)
const SAY_FILE = env.SAY_FILE || 'league-say.txt';
const post = async text => {
  if (!HOOK || !text) return;
  const discord = /discord(app)?\.com\/api\/webhooks/.test(HOOK);
  const body = discord ? { username: 'Weasel Lab', avatar_url: `${(env.SITE_URL || 'https://cormacosullivan.github.io/FantasyLeaguePage/').replace(/\/?$/, '/')}weasel-avatar.png`, content: text, allowed_mentions: { parse: [] } } : { text };
  if (/^https:\/\//.test(HOOK)) await fetch(HOOK, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
};
if (process.argv.includes('--announce')) { let t = ''; try { t = fs.readFileSync(SAY_FILE, 'utf8').trim(); } catch (e) {} if (t) { console.log(t); await post(t); } process.exit(0); }
const say = async text => { console.log(text); fs.writeFileSync(SAY_FILE, text + '\n'); };

const home = readJSON('home-league.json', null);
if (!home || !home.id) { console.log('No home league yet, so nothing to save.'); process.exit(0); }
const id = String(home.id), via = clean(env.IN_VIA, 8) === 'site' ? 'site' : 'discord';
let by = clean(env.IN_BY, 32);
// the site's requests: only for the home league, and only from someone in it (named as Sleeper has them)
if (via === 'site') {
  const league = clean(env.IN_LEAGUE, 24), user = clean(env.IN_USER, 24);
  if (league !== id) { console.log(`Only the home league's settings are kept here (asked for ${league || 'none'}).`); process.exit(0); }
  let users = [];
  try { const r = await fetch(`https://api.sleeper.app/v1/league/${id}/users`); if (r.ok) users = await r.json(); } catch (e) {}
  const me = users.find(x => String(x.user_id) === user);
  if (users.length && !me) { console.log(`User ${user} isn't in league ${id}.`); process.exit(0); }
  by = (me && me.display_name) || by;
}
const all = readJSON('league-settings.json', {}), L = { ...(all[id] || {}) }, changes = [], bad = [];
for (const k of Object.keys(OPTIONS)) {
  const v = clean(env['IN_' + k.toUpperCase()], 16).toLowerCase();
  if (!v) continue;
  if (!OPTIONS[k][v]) { bad.push(`"${v}" isn't a ${NAMES[k].toLowerCase()} choice`); continue; }
  if (L[k] !== v) { L[k] = v; changes.push(`${NAMES[k]} → ${OPTIONS[k][v]}`); }
}
if (!changes.length) { await say(`⚙️ ${bad.length ? bad.join('; ') + ', so' : 'The league already has those settings, so'} nothing changed.`); process.exit(0); }
L.by = by || 'Someone';
L.at = new Date().toISOString().slice(0, 16) + 'Z';
all[id] = L;
fs.writeFileSync('league-settings.json', JSON.stringify(all, null, 1) + '\n');
await say(`⚙️ ${L.by} changed the league's settings${via === 'site' ? ' from the site' : ''}: ${changes.join(', ')}. Everyone gets that now, and so does the weekly recap here; anyone can still pick their own in the site's settings.${bad.length ? ` (Skipped: ${bad.join('; ')}.)` : ''}`);
