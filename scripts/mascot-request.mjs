// Saves a mascot request to mascots.json and says so in the group chat. Started by the "Mascot request"
// job, which discord/worker.js starts for /mascot in Discord and for the site's "Send to the league" button.
// Inputs come in as environment variables (never through the shell):
//   IN_LEAGUE, IN_USER (Sleeper user id, from the site) or IN_WHO (a Sleeper name, from Discord),
//   IN_THEME (one of THEMES, or "auto" for the team-name look), IN_NOTE (anything else they'd like), IN_VIA
import fs from 'node:fs';

// the same list as MS_THEMES in index.html (the tests check they match)
export const THEMES = { skier: 'skier', golfer: 'golfer', surfer: 'surfer', astronaut: 'astronaut', rockstar: 'rock star', chef: 'chef', cowboy: 'cowboy', pirate: 'pirate', wizard: 'wizard', viking: 'viking', royal: 'royal', ninja: 'ninja', builder: 'builder', farmer: 'farmer', jailbird: 'jailbird', robber: 'robber', party: 'party animal', brainbox: 'brainbox', angel: 'angel', devil: 'devil', toff: 'toff', soldier: 'soldier', clown: 'clown', cool: 'too-cool-for-school type' };
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f<>@`]/g, '').trim().slice(0, n);
const env = process.env, HOOK = env.RECAP_WEBHOOK || '';
const home = readJSON('home-league.json', null);
const league = clean(env.IN_LEAGUE, 24) || (home && String(home.id)) || '';
const theme = clean(env.IN_THEME, 16).toLowerCase() || 'auto', note = clean(env.IN_NOTE, 80);
let user = clean(env.IN_USER, 24), name = clean(env.IN_WHO, 40);

// --save works out the change and writes what to say to SAY_FILE; --announce posts it (the job runs it after
// the commit, so the chat only hears about mascots that were really saved)
const SAY_FILE = env.SAY_FILE || 'mascot-say.txt';
const post = async text => {
  if (!HOOK || !text) return;
  const discord = /discord(app)?\.com\/api\/webhooks/.test(HOOK);
  const body = discord ? { username: 'Weasel Lab', avatar_url: `${(env.SITE_URL || 'https://cormacosullivan.github.io/FantasyLeaguePage/').replace(/\/?$/, '/')}weasel-avatar.png`, content: text, allowed_mentions: { parse: [] } } : { text };
  if (/^https:\/\//.test(HOOK)) await fetch(HOOK, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
};
if (process.argv.includes('--announce')) { let t = ''; try { t = fs.readFileSync(SAY_FILE, 'utf8').trim(); } catch (e) {} if (t) { console.log(t); await post(t); } process.exit(0); }
const say = async text => { console.log(text); fs.writeFileSync(SAY_FILE, text + '\n'); };

if (!home || String(home.id) !== league) { console.log(`Only the home league's mascots are kept here (asked for ${league || 'none'}).`); process.exit(0); }
if (theme !== 'auto' && !THEMES[theme]) { await say(`🎨 "${theme}" isn't one of the mascot themes, so nothing changed.`); process.exit(0); }

// who is it? the site sends the Sleeper user id; Discord sends a name to look up
let users = [];
try { const r = await fetch(`https://api.sleeper.app/v1/league/${league}/users`); if (r.ok) users = await r.json(); } catch (e) {}
if (!/^\d+$/.test(user)) {
  const k = name.toLowerCase(), u = users.find(x => (x.display_name || '').toLowerCase() === k) || users.find(x => ((x.metadata || {}).team_name || '').toLowerCase() === k);
  if (!u) { await say(`🎨 Couldn't find anyone called "${name}" in the league, so no mascot changed. Use your Sleeper name.`); process.exit(0); }
  user = String(u.user_id);
}
const me = users.find(x => String(x.user_id) === user);
if (users.length && !me) { console.log(`User ${user} isn't in league ${league}.`); process.exit(0); }
name = (me && me.display_name) || name || 'Someone';

const all = readJSON('mascots.json', {}), L = all[league] = all[league] || {}, at = new Date().toISOString().slice(0, 16) + 'Z';
let text;
if (theme !== 'auto') {
  L[user] = { name, theme, at, ...(note ? { request: note } : {}) };
  text = `🎨 ${name} is now a ${THEMES[theme]} in the weekly cartoons.${note ? ` (Also asked for: "${note}".)` : ''}`;
} else if (note) {
  L[user] = { ...(L[user] || {}), name, request: note, at };
  text = `🎨 ${name} asked for a mascot: "${note}". That one needs drawing first, so it's on the list.`;
} else {
  delete L[user];
  text = `🎨 ${name} is back to the mascot that comes from their team name.`;
}
if (!Object.keys(L).length) delete all[league];
fs.writeFileSync('mascots.json', JSON.stringify(all, null, 1) + '\n');
await say(text);
