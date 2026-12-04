// Writes home-league.json ({ id, name, season }): the league the site's bare link opens.
// Finds it among SLEEPER_USER's leagues (newest season first) by its weasel name, so the
// username only ever lives in a GitHub secret, never in the site's code.
import fs from 'node:fs';

const U = process.env.SLEEPER_USER;
const API = (process.env.SLEEPER_BASE || 'https://api.sleeper.app') + '/v1';
const HOME = /w[ea]{1,2}s[ea]{1,2}l|weasle/i;
if (!U) { console.log('SLEEPER_USER is not set; leaving home-league.json as it is.'); process.exit(0); }
const j = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} from Sleeper`); return r.json(); };
const state = await j(`${API}/state/nfl`);
const user = await j(`${API}/user/${encodeURIComponent(U)}`);
if (!user || !user.user_id) { console.error('That Sleeper account was not found.'); process.exit(1); }
const now = +(state.league_season || state.season);
let found = null;
for (const season of [now, now - 1]) {
  const leagues = (await j(`${API}/user/${user.user_id}/leagues/nfl/${season}`)) || [];
  found = leagues.find(l => HOME.test(l.name || '')) || null;
  if (found) break;
}
if (!found) { console.error('No league with a weasel name was found.'); process.exit(1); }
const out = { id: found.league_id, name: found.name, season: found.season };
const old = fs.existsSync('home-league.json') ? JSON.parse(fs.readFileSync('home-league.json', 'utf8')) : null;
if (old && old.id === out.id) { console.log(`Home league unchanged: ${out.name} (${out.season}).`); process.exit(0); }
fs.writeFileSync('home-league.json', JSON.stringify(out) + '\n');
console.log(`Home league: ${out.name} (${out.season}).`);
