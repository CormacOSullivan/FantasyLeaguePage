// Weasel Lab's Discord command, as a Cloudflare Worker (free plan). Discord sends the /update command
// here; this checks it really came from Discord, then starts the "Post live update" job on GitHub,
// which posts the update into the channel through the recap webhook a minute or two later.
//
// Settings (Cloudflare → the worker → Settings → Variables and Secrets):
//   DISCORD_PUBLIC_KEY  secret: the app's Public Key from the Discord Developer Portal
//   GITHUB_TOKEN        secret: a fine-grained token for this repo only, with "Actions: Read and write"
//   REPO                text:   CormacOSullivan/FantasyLeaguePage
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

export default {
  async fetch(req, env) {
    if (req.method !== 'POST') return new Response('Weasel Lab bot is running.');
    const sig = req.headers.get('x-signature-ed25519'), ts = req.headers.get('x-signature-timestamp'), body = await req.text();
    if (!sig || !ts || !(await verify(env.DISCORD_PUBLIC_KEY || '', sig, ts + body))) return new Response('Bad signature', { status: 401 });
    const i = JSON.parse(body);
    if (i.type === 1) return json({ type: 1 });   // Discord checking the endpoint
    if (i.type !== 2 || !i.data || i.data.name !== 'update') return say('I only know /update.', true);
    const who = ((i.member && i.member.user) || i.user || {}).global_name || ((i.member && i.member.user) || i.user || {}).username || '';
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
