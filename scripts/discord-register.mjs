// Registers Weasel Lab's /update and /mascot commands with Discord. Run once from the Actions tab
// ("Set up Discord command"), with the DISCORD_APP_ID and DISCORD_BOT_TOKEN repository secrets set.
const app = process.env.DISCORD_APP_ID, token = process.env.DISCORD_BOT_TOKEN;
if (!app || !token) { console.error('Add the DISCORD_APP_ID and DISCORD_BOT_TOKEN repository secrets first.'); process.exit(1); }
// the mascot themes (the same list as the site's MS_THEMES and discord/worker.js); Discord allows 25 choices
const THEMES = [['skier', 'Skier'], ['golfer', 'Golfer'], ['surfer', 'Surfer'], ['astronaut', 'Astronaut'], ['rockstar', 'Rock star'], ['chef', 'Chef'], ['cowboy', 'Cowboy'], ['pirate', 'Pirate'], ['wizard', 'Wizard'], ['viking', 'Viking'], ['royal', 'Royalty'], ['ninja', 'Ninja'], ['builder', 'Builder'], ['farmer', 'Farmer'], ['jailbird', 'Jailbird'], ['robber', 'Robber'], ['party', 'Party animal'], ['brainbox', 'Brainbox'], ['angel', 'Angel'], ['devil', 'Devil'], ['toff', 'Toff'], ['soldier', 'Soldier'], ['clown', 'Clown'], ['cool', 'Too cool'], ['auto', 'Back to my team name']];
const commands = [
  { name: 'update', type: 1, description: 'Post the latest scores, projections and win chances for this week' },
  { name: 'mascot', type: 1, description: 'Pick your mascot for the weekly cartoons', options: [
    { name: 'sleeper_name', description: 'Your Sleeper name', type: 3, required: true, max_length: 40 },
    { name: 'theme', description: 'Pick one', type: 3, required: false, choices: THEMES.map(([value, name]) => ({ name, value })) },
    { name: 'other', description: 'Or say what you would like (it gets drawn for you)', type: 3, required: false, max_length: 80 }] }];
const r = await fetch(`https://discord.com/api/v10/applications/${app}/commands`, { method: 'PUT', headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(commands) });
if (!r.ok) { console.error(`Discord answered ${r.status}: ${(await r.text()).slice(0, 300)}`); process.exit(1); }
console.log('Registered /update and /mascot. They can take a minute to show up in Discord.');
