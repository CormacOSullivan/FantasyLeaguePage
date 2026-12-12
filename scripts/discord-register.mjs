// Registers Weasel Lab's /update, /mascot, /league and /help commands with Discord. Run once from the Actions tab
// ("Set up Discord command"), with the DISCORD_APP_ID and DISCORD_BOT_TOKEN repository secrets set.
const app = process.env.DISCORD_APP_ID, token = process.env.DISCORD_BOT_TOKEN;
if (!app || !token) { console.error('Add the DISCORD_APP_ID and DISCORD_BOT_TOKEN repository secrets first.'); process.exit(1); }
// the mascot themes (the same list as the site's MS_THEMES and discord/worker.js); Discord allows 25 choices
const THEMES = [['skier', 'Skier'], ['golfer', 'Golfer'], ['surfer', 'Surfer'], ['astronaut', 'Astronaut'], ['rockstar', 'Rock star'], ['chef', 'Chef'], ['cowboy', 'Cowboy'], ['pirate', 'Pirate'], ['wizard', 'Wizard'], ['viking', 'Viking'], ['royal', 'Royalty'], ['ninja', 'Ninja'], ['builder', 'Builder'], ['farmer', 'Farmer'], ['jailbird', 'Jailbird'], ['robber', 'Robber'], ['party', 'Party animal'], ['brainbox', 'Brainbox'], ['angel', 'Angel'], ['devil', 'Devil'], ['toff', 'Toff'], ['soldier', 'Soldier'], ['clown', 'Clown'], ['cool', 'Too cool'], ['auto', 'Back to my team name']];
// the league settings /league can change: the same as OPTIONS in league-settings.mjs and LEAGUE in discord/worker.js
const LEAGUE = {
  look: { d: 'How the site looks', c: { cartoon: 'Cartoon', pixel: 'Pixel' } },
  roasts: { d: 'How rude the roasts are', c: { std: 'Standard', harsh: 'Irish harsh' } },
  cartoons: { d: 'The highlight cartoons', c: { clean: 'Clean', adult: '18+' } },
  news: { d: 'The news behind each week’s theme', c: { world: 'World', ie: 'Ireland', uk: 'UK', us: 'USA', ca: 'Canada', off: 'Off' } },
  colours: { d: 'The site’s colours', c: { auto: 'Auto', classic: 'Classic', weasel: 'Weasels' } },
};
const commands = [
  { name: 'update', type: 1, description: 'Post the latest scores, projections and win chances for this week' },
  { name: 'mascot', type: 1, description: 'Pick your mascot for the weekly cartoons', options: [
    { name: 'sleeper_name', description: 'Your Sleeper name', type: 3, required: true, max_length: 40 },
    { name: 'theme', description: 'Pick one', type: 3, required: false, choices: THEMES.map(([value, name]) => ({ name, value })) },
    { name: 'other', description: 'Or say what you would like (it gets drawn for you)', type: 3, required: false, max_length: 80 }] },
  // anyone in the server can use it (a server admin can limit who in Server Settings → Integrations)
  { name: 'league', type: 1, description: 'Change the league’s settings for everyone: the look, roasts, cartoons, news or colours', contexts: [0],
    options: Object.entries(LEAGUE).map(([name, o]) => ({ name, description: o.d, type: 3, required: false, choices: Object.entries(o.c).map(([value, n]) => ({ name: n, value })) })) },
  { name: 'help', type: 1, description: 'What Weasel Lab can do: the commands, and the site' }];
const r = await fetch(`https://discord.com/api/v10/applications/${app}/commands`, { method: 'PUT', headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(commands) });
if (!r.ok) { console.error(`Discord answered ${r.status}: ${(await r.text()).slice(0, 300)}`); process.exit(1); }
console.log('Registered /update, /mascot, /league and /help. They can take a minute to show up in Discord.');
