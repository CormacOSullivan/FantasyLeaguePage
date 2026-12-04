// Registers Weasel Lab's /update command with Discord. Run once from the Actions tab
// ("Set up Discord command"), with the DISCORD_APP_ID and DISCORD_BOT_TOKEN repository secrets set.
const app = process.env.DISCORD_APP_ID, token = process.env.DISCORD_BOT_TOKEN;
if (!app || !token) { console.error('Add the DISCORD_APP_ID and DISCORD_BOT_TOKEN repository secrets first.'); process.exit(1); }
const commands = [{ name: 'update', type: 1, description: 'Post the latest scores, projections and win chances for this week' }];
const r = await fetch(`https://discord.com/api/v10/applications/${app}/commands`, { method: 'PUT', headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(commands) });
if (!r.ok) { console.error(`Discord answered ${r.status}: ${(await r.text()).slice(0, 300)}`); process.exit(1); }
console.log('Registered /update. It can take a minute to show up in Discord.');
