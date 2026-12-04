// Writes snapshot.json for the nightly theme task, which runs in Claude and can't reach Sleeper or
// ESPN itself: the home league's teams, the week that just finished and the week being played
// (scores, starters, best bench players), and which NFL games have finished in the last 36 hours.
// Runs every night on GitHub (snapshot.yml) shortly before the task. The site doesn't read it.
import fs from 'node:fs';

const SLEEPER = process.env.SLEEPER_BASE || 'https://api.sleeper.app';
const ESPN = process.env.ESPN_BASE || 'https://site.api.espn.com';
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} from ${u}`); return r.json(); };

const home = readJSON('home-league.json', null);
if (!home || !home.id) { console.log('No home league yet.'); process.exit(0); }
const P = (readJSON('players.json', { p: {} }).p) || {};
const isDef = id => /^[A-Z]{2,3}$/.test(id);
const who = id => { const x = P[id]; return x ? `${x[0]} (${x[1]}, ${x[2] || 'FA'})` : isDef(id) ? `${id} defence` : String(id); };
const r2 = v => Math.round((+v || 0) * 100) / 100;

const state = await get(`${SLEEPER}/v1/state/nfl`);
const [league, users, rosters] = await Promise.all([
  get(`${SLEEPER}/v1/league/${home.id}`), get(`${SLEEPER}/v1/league/${home.id}/users`), get(`${SLEEPER}/v1/league/${home.id}/rosters`)]);
const season = +league.season;
const U = Object.fromEntries((users || []).map(u => [u.user_id, u]));
const teams = {};
for (const r of rosters || []) {
  const u = U[r.owner_id] || {}, s = r.settings || {};
  teams[r.roster_id] = { team: (u.metadata && u.metadata.team_name) || u.display_name || `Team ${r.roster_id}`, user: u.display_name || '',
    record: `${s.wins || 0}-${s.losses || 0}${s.ties ? '-' + s.ties : ''}`, pf: r2((s.fpts || 0) + (s.fpts_decimal || 0) / 100) };
}

// NFL games for a week from ESPN (regular season; fantasy playoffs are NFL weeks 15-17)
async function nflWeek(w) {
  try {
    const d = await get(`${ESPN}/apis/site/v2/sports/football/nfl/scoreboard?seasontype=2&week=${w}&dates=${season}`);
    return (d.events || []).map(e => {
      const c = (e.competitions || [])[0] || {}, t = (e.status && e.status.type) || {};
      const side = k => { const x = (c.competitors || []).find(y => y.homeAway === k) || {}; return `${(x.team && x.team.abbreviation) || '?'} ${x.score ?? ''}`.trim(); };
      return { game: `${side('away')} at ${side('home')}`, start: e.date, final: !!t.completed, status: t.description || t.name || '' };
    });
  } catch { return null; }
}
const W0 = Math.max(1, +state.week || 1), nfl = {};
for (const w of [W0 - 1, W0, W0 + 1]) if (w >= 1 && w <= 18) nfl[w] = await nflWeek(w);
const over = w => Array.isArray(nfl[w]) && nfl[w].length > 0 && nfl[w].every(g => g.final || Date.parse(g.start) + 4 * 864e5 < Date.now());
let doneWeek = 0; for (const w of Object.keys(nfl).map(Number).sort((a, b) => a - b)) if (over(w)) doneWeek = w;
if (!doneWeek) doneWeek = W0 - 1;
// the league's last week: playoffs start at playoff_week_start, one week a round (round type 1 gives the
// final two weeks, type 2 gives every round two weeks)
const LS = league.settings || {}, pws = +LS.playoff_week_start || 0, nPO = +LS.playoff_teams || 0, rounds = nPO > 1 ? Math.ceil(Math.log2(nPO)) : 0;
const lastWeek = pws && rounds ? pws + rounds - 1 + (+LS.playoff_round_type === 1 ? 1 : +LS.playoff_round_type === 2 ? rounds : 0) : 17;
const liveWeek = doneWeek + 1 <= lastWeek ? doneWeek + 1 : null;
if (liveWeek && !nfl[liveWeek]) nfl[liveWeek] = await nflWeek(liveWeek);

// each team's week: score, opponent, starters, and the best players left on the bench
async function fantasyWeek(w) {
  const ms = await get(`${SLEEPER}/v1/league/${home.id}/matchups/${w}`).catch(() => []);
  const byM = {};
  for (const m of ms || []) (byM[m.matchup_id] ||= []).push(m.roster_id);
  return (ms || []).map(m => {
    const pts = m.players_points || {}, st = (m.starters || []).filter(p => p && p !== '0');
    const opp = m.matchup_id != null ? (byM[m.matchup_id] || []).find(x => x !== m.roster_id) : null;
    return { rid: m.roster_id, team: (teams[m.roster_id] || {}).team, score: r2(m.points), opp: opp ?? null, oppTeam: opp != null ? (teams[opp] || {}).team : null,
      starters: st.map((p, i) => ({ p: who(p), pts: r2((m.starters_points || [])[i] ?? pts[p]) })),
      bench: (m.players || []).filter(p => !st.includes(p)).map(p => ({ p: who(p), pts: r2(pts[p]) })).sort((a, b) => b.pts - a.pts).slice(0, 3) };
  });
}
const weeks = {};
if (doneWeek >= 1) weeks[doneWeek] = { fantasy: await fantasyWeek(doneWeek), nfl: nfl[doneWeek] || [] };
if (liveWeek) weeks[liveWeek] = { fantasy: await fantasyWeek(liveWeek), nfl: nfl[liveWeek] || [] };

const since = Date.now() - 36 * 3600e3;
const recentFinals = Object.values(nfl).flat().filter(g => g && g.final && Date.parse(g.start) >= since).map(g => g.game);
const out = { made: new Date().toISOString(), season, sleeperWeek: +state.week || null, doneWeek, liveWeek, lastWeek,
  league: { id: String(home.id), name: league.name }, teams, weeks, recentFinals };
fs.writeFileSync('snapshot.json', JSON.stringify(out, null, 1) + '\n');
console.log(`Week ${doneWeek} done, week ${liveWeek ?? '-'} next/live; ${recentFinals.length} NFL game(s) finished in the last 36 hours.`);
