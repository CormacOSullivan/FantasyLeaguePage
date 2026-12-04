// Builds players.json: a slim copy of Sleeper's NFL player list for the site, so phones don't
// download Sleeper's multi-megabyte list or keep it in storage.
//
// players.json = { t: build time (ms), p: { playerId: [name, pos, team, injury, fantasyPositions, age, yearsExp, injuredBodyPart] } }
// (the same shape the site used to cache on each phone). Sleeper asks for this list at most once a day.
import fs from 'node:fs';

const SLEEPER = process.env.SLEEPER_BASE || 'https://api.sleeper.app';
const r = await fetch(`${SLEEPER}/v1/players/nfl`);
if (!r.ok) { console.error(`Sleeper answered ${r.status}`); process.exit(1); }
const raw = await r.json();
const p = {};
for (const [id, x] of Object.entries(raw)) {
  if (!x) continue;
  const pos = x.position || (x.fantasy_positions || [])[0];
  if (!pos) continue;
  const nm = x.full_name || [x.first_name, x.last_name].filter(Boolean).join(' ') || id;
  p[id] = [nm, pos, x.team || '', x.injury_status || '', (x.fantasy_positions || [pos]).join('/'), x.age || '', x.years_exp ?? '', x.injury_body_part || ''];
}
const n = Object.keys(p).length;
if (n < 100) { console.error(`Only ${n} players came back; keeping the old file.`); process.exit(1); }
const old = fs.existsSync('players.json') ? JSON.parse(fs.readFileSync('players.json', 'utf8')) : null;
const same = old && JSON.stringify(old.p) === JSON.stringify(p);
// rewrite when anything changed, and at least every 2 days so the site's freshness check stays happy
if (same && Date.now() - old.t < 2 * 864e5) { console.log(`No change (${n} players).`); process.exit(0); }
fs.writeFileSync('players.json', JSON.stringify({ t: Date.now(), p }));
console.log(`Wrote players.json: ${n} players, ${(fs.statSync('players.json').size / 1024).toFixed(0)} KB.`);
