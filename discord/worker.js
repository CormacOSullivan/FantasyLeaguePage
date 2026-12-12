// Weasel Lab's Discord commands and the website's mascot requests, as a Cloudflare Worker (free plan).
//   /update   checks it really came from Discord, then starts the "Post live update" job on GitHub,
//             which posts the update into the channel through the recap webhook a minute or two later.
//   /mascot   and the "Send to the league" button in the site's settings both start the "Mascot request"
//             job, which saves the mascot for everyone and says so in the channel.
//   /league   and the "Save these for the whole league" button in the site's settings both start the "League
//             settings" job, which saves the league's shared settings (the look, roasts, highlight cartoons,
//             weekly theme news and colours) and says who changed what in the channel.
//   /help     lists the commands (only the asker sees it).
//
// Settings (Cloudflare → the worker → Settings → Variables and Secrets):
//   DISCORD_PUBLIC_KEY  secret: the app's Public Key from the Discord Developer Portal
//   GITHUB_TOKEN        secret: a fine-grained token for this repo only, with "Actions: Read and write"
//   REPO                text:   CormacOSullivan/FantasyLeaguePage
//   SITE_ORIGIN         text:   (optional) the site's address, e.g. https://cormacosullivan.github.io; only
//                               pages from there can send mascot requests. Defaults to the REPO owner's github.io.
const COOLDOWN_MIN = 15;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const say = (content, mine) => json({ type: 4, data: { content, flags: mine ? 64 : 0, allowed_mentions: { parse: [] } } });   // 64: only the asker sees it
const hex = h => new Uint8Array((h.match(/../g) || []).map(b => parseInt(b, 16)));

async function verify(key, sig, msg) {
  try {
    const k = await crypto.subtle.importKey('raw', hex(key), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, k, hex(sig), new TextEncoder().encode(msg));
  } catch (e) {
    try {   // older Workers runtimes
      const k = await crypto.subtle.importKey('raw', hex(key), { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }, false, ['verify']);
      return await crypto.subtle.verify('NODE-ED25519', k, hex(sig), new TextEncoder().encode(msg));
    } catch (e2) { return false; }
  }
}
const gh = (env, p, init = {}) => fetch(`https://api.github.com/repos/${env.REPO}${p}`, { ...init, headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'weasel-lab-bot', 'content-type': 'application/json', ...(init.headers || {}) } });

// the mascot themes the site can draw (kept in step with MS_THEMES in index.html; the tests check)
const THEMES = ['skier', 'golfer', 'surfer', 'astronaut', 'rockstar', 'chef', 'cowboy', 'pirate', 'wizard', 'viking', 'royal', 'ninja', 'builder', 'farmer', 'jailbird', 'robber', 'party', 'brainbox', 'angel', 'devil', 'toff', 'soldier', 'clown', 'cool'];
const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f<>@`]/g, '').trim().slice(0, n);
// the league settings /league can change (kept in step with LG_OPTS in index.html; the tests check)
const LEAGUE = { look: ['cartoon', 'pixel'], roasts: ['std', 'harsh'], cartoons: ['clean', 'adult'], news: ['world', 'ie', 'uk', 'us', 'ca', 'off'], colours: ['auto', 'classic', 'weasel'] };
const mascotJob = (env, inputs) => gh(env, '/actions/workflows/mascot.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main', inputs }) });

// where the site's requests may come from, and the answers they get
function siteCors(req, env) {
  const origin = req.headers.get('origin') || '', allowed = (env.SITE_ORIGIN || `https://${String(env.REPO || '').split('/')[0].toLowerCase()}.github.io`).replace(/\/$/, '');
  const cors = { 'access-control-allow-origin': allowed, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' };
  return { ok: origin.replace(/\/$/, '') === allowed, out: (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...cors } }), cors };
}
// the website's "Save these for the whole league" button
async function siteLeague(req, env) {
  const { ok, out, cors } = siteCors(req, env);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (!ok) return out({ ok: false, error: 'Requests only come from the league site.' }, 403);
  let b = {}; try { b = await req.json(); } catch (e) { return out({ ok: false, error: 'That request didn’t make sense.' }, 400); }
  const league = clean(b.league, 24), user = clean(b.user, 24), name = clean(b.name, 40), inputs = { league, user, via: 'site', asked_by: name }, set = [];
  if (!/^\d{6,24}$/.test(league) || !/^\d{3,24}$/.test(user)) return out({ ok: false, error: 'Pick your team in settings first.' }, 400);
  for (const k of Object.keys(LEAGUE)) {
    const v = clean(b[k], 16).toLowerCase(); if (!v) continue;
    if (!LEAGUE[k].includes(v)) return out({ ok: false, error: `That ${k} isn’t one of the choices.` }, 400);
    inputs[k] = v; set.push(k);
  }
  if (!set.length) return out({ ok: false, error: 'Nothing to change.' }, 400);
  const r = await gh(env, '/actions/workflows/league-settings.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main', inputs }) });
  return r.ok ? out({ ok: true }) : out({ ok: false, error: 'Couldn’t save it just now. Try again in a few minutes.' }, 502);
}
// the website's "Send to the league" button
async function siteMascot(req, env) {
  const origin = req.headers.get('origin') || '', allowed = (env.SITE_ORIGIN || `https://${String(env.REPO || '').split('/')[0].toLowerCase()}.github.io`).replace(/\/$/, '');
  const cors = { 'access-control-allow-origin': allowed, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' };
  const out = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...cors } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (origin.replace(/\/$/, '') !== allowed) return out({ ok: false, error: 'Requests only come from the league site.' }, 403);
  let b = {}; try { b = await req.json(); } catch (e) { return out({ ok: false, error: 'That request didn’t make sense.' }, 400); }
  const league = clean(b.league, 24), user = clean(b.user, 24), theme = clean(b.theme, 16).toLowerCase(), note = clean(b.note, 80), name = clean(b.name, 40);
  if (!/^\d{6,24}$/.test(league) || !/^\d{3,24}$/.test(user)) return out({ ok: false, error: 'Pick your team in settings first.' }, 400);
  if (theme !== 'auto' && !THEMES.includes(theme)) return out({ ok: false, error: 'That theme isn’t on the list.' }, 400);
  if (theme === 'auto' && !note) return out({ ok: false, error: 'Pick a theme or say what you’d like.' }, 400);
  const r = await mascotJob(env, { league, user, who: name, theme, note, via: 'site' });
  return r.ok ? out({ ok: true }) : out({ ok: false, error: 'Couldn’t save it just now. Try again in a few minutes.' }, 502);
}

export default {
  async fetch(req, env) {
    const pth = new URL(req.url).pathname.replace(/\/$/, '');
    if (pth === '/mascot') return siteMascot(req, env);
    if (pth === '/league') return siteLeague(req, env);
    if (req.method !== 'POST') return new Response('Weasel Lab bot is running.');
    const sig = req.headers.get('x-signature-ed25519'), ts = req.headers.get('x-signature-timestamp'), body = await req.text();
    if (!sig || !ts || !(await verify(env.DISCORD_PUBLIC_KEY || '', sig, ts + body))) return new Response('Bad signature', { status: 401 });
    const i = JSON.parse(body);
    if (i.type === 1) return json({ type: 1 });   // Discord checking the endpoint
    if (i.type !== 2 || !i.data || !['update', 'mascot', 'league', 'help'].includes(i.data.name)) return say('I know /update, /mascot, /league and /help.', true);
    if (i.data.name === 'help') {
      const [owner, repo] = String(env.REPO || '').split('/'), site = (env.SITE_URL || (owner && repo ? `https://${owner.toLowerCase()}.github.io/${repo}/` : '')).replace(/\/?$/, '/');
      return say(['**Weasel Lab commands**',
        '`/update`: this week\'s live scores, projections and win chances, posted here in a minute or two (one every 15 minutes).',
        '`/mascot sleeper_name: theme:`: pick your mascot for the weekly cartoons. Or `other:` to ask for one that isn\'t on the list.',
        '`/league look: roasts: cartoons: news: colours:`: change the league\'s settings for everyone, any of them at once (Cartoon or Pixel, Standard or Irish harsh, Clean or 18+, which news, which colours). Each person can still pick their own on the site.',
        '`/help`: this list.',
        site !== '/' ? `The site: ${site} (Settings has the same mascot and league options).` : ''].filter(Boolean).join('\n'), true);
    }
    const who = ((i.member && i.member.user) || i.user || {}).global_name || ((i.member && i.member.user) || i.user || {}).username || '';
    if (i.data.name === 'mascot') {
      const opt = k => ((i.data.options || []).find(o => o.name === k) || {}).value || '';
      const sleeper = clean(opt('sleeper_name'), 40), theme = clean(opt('theme'), 16).toLowerCase() || 'auto', note = clean(opt('other'), 80);
      if (!sleeper) return say('Add your Sleeper name, so I know whose mascot it is.', true);
      if (theme !== 'auto' && !THEMES.includes(theme)) return say('That theme isn’t on the list.', true);
      if (theme === 'auto' && !note) return say('Pick a theme, or say what you’d like in "other".', true);
      const r = await mascotJob(env, { league: '', user: '', who: sleeper, theme, note, via: 'discord', asked_by: clean(who, 32) });
      if (!r.ok) return say('Couldn’t save it just now. Try again in a few minutes.', true);
      return say(`🎨 Got it. ${sleeper}'s mascot will be ${theme === 'auto' ? `"${note}" once it's drawn` : `a ${theme}`}; I'll say here when it's in.`, true);
    }
    if (i.data.name === 'league') {
      const opt = k => clean(((i.data.options || []).find(o => o.name === k) || {}).value, 16).toLowerCase();
      const inputs = { asked_by: clean(who, 32), via: 'discord' }, set = [];
      for (const k of Object.keys(LEAGUE)) {
        const v = opt(k); if (!v) continue;
        if (!LEAGUE[k].includes(v)) return say(`"${v}" isn't one of the ${k} choices.`, true);
        inputs[k] = v; set.push(k);
      }
      if (!set.length) return say('Pick at least one to change: look, roasts, cartoons, news or colours.', true);
      const r = await gh(env, '/actions/workflows/league-settings.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main', inputs }) });
      if (!r.ok) return say('Couldn’t save that just now. Try again in a few minutes.', true);
      return say(`⚙️ Got it. Changing the league's ${set.join(', ')}; I'll say here when it's saved.`, true);
    }
    // one update every 15 minutes: look at when the job last ran
    try {
      const r = await gh(env, '/actions/workflows/update.yml/runs?per_page=1');
      const last = r.ok ? ((await r.json()).workflow_runs || [])[0] : null;
      const mins = last ? (Date.now() - Date.parse(last.created_at)) / 60e3 : Infinity;
      if (mins < COOLDOWN_MIN) return say(`An update went out ${Math.max(1, Math.round(mins))} minute${Math.round(mins) === 1 ? '' : 's'} ago. The next one's available in ${Math.ceil(COOLDOWN_MIN - mins)} minute${Math.ceil(COOLDOWN_MIN - mins) === 1 ? '' : 's'}.`, true);
    } catch (e) { /* if GitHub can't say, the job's own 15-minute check still applies */ }
    const r = await gh(env, '/actions/workflows/update.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main', inputs: { mode: 'request', requested_by: who.slice(0, 32) } }) });
    if (!r.ok) return say('Couldn’t start the update just now. Try again in a few minutes.', true);
    return say('📡 On it. The latest scores, projections and win chances will land here in a minute or two.', true);
  },
};
