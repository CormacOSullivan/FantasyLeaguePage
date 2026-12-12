# League Lab

A one-page companion for a Sleeper fantasy football league: the week in review, next week's previews, standings, team and player stats, draft grades and regrets, the Crystal ball what-ifs, trades and waivers, playoff odds and league history.

Everything runs in the browser. The page reads Sleeper's public API directly, so there is no server, no login and nothing to install.

## Use it

Open the site, type a Sleeper username, press **Find leagues** and pick a league. The page remembers the choice on that device.

To send leaguemates straight to your league, share the address with `?league=` and the league ID on the end, for example:

```
https://<your-site>/?league=123456789012345678
```

Any page can be linked directly with a hash, such as `#standings`, `#playoffs` or `#whatif-prophecy`.
`#vs` is your face-off this week, `#vs-14-3-9` any game (week, then both roster numbers), and `#recap-13`
opens week 13's recap.

**Home** comes first: your mascot and where you stand (with a line about it), your next game as a face-off,
last week wrapped, and the race to the playoff line. **Face-off** puts one game side by side: the chances,
what it decides, the tale of the tape and both lineups. **The recap** is the week in five swipeable cards:
the highlight, your week, the awards, the table and what's next. The Season page opens on **the race**, and
the Teams page on each team's **trading card** (tap to flip it for the numbers, or share it).

**Two looks**, in Settings → Display → Style: **Cartoon** (smooth, comic-book: ink outlines, hard shadows,
sunburst headers) and **Pixel** (an 8-bit game: pixel fonts, square boxes, pixel mascots, and a pixel version
of the highlight cartoon). Either one works in light or dark. Every team's mascot head sits next to its name
(Settings → Display can switch back to Sleeper's pictures).

On a phone: swipe left and right on the week pages to change week, pull down at the top to refresh, and
add it to the home screen (Settings → Add to home screen) to open it full screen. On a computer: the menu
stays open on the left, your team and the race are on the right, `/` or Ctrl+K searches, and ← → change
week. Your week, the team cards and the recap cards have a share button that makes a picture of them,
the awards page shares as one picture, and the highlight cartoon saves as a GIF.

## How changes go live

Site changes are pushed to the `staging` branch, never straight to `main`. The **Test and publish**
action (`.github/workflows/publish.yml`) runs the site tests in `tests/` against a made-up league,
and only if they all pass merges `staging` into `main`, which is what GitHub Pages serves. A failed
run leaves the live site as it was, and GitHub emails you about it. To run the tests yourself:
`npm i --no-save playwright@1.63.0 && npx playwright install chromium && node tests/smoke.mjs`.

The GIF and player-list jobs only change data files, so they commit to `main` directly.

## Files

- `index.html`: the whole app (HTML, CSS and JavaScript in one file)
- `manifest.webmanifest` and the `icon-*.png` / `favicon-48.png` files: let phones install it as an app
- `sw.js`: lets the installed app open without a connection, showing the last scores it loaded
- `mascots.json`: everyone's mascot pick, written by the Mascot request job; `bot.json`: the worker's URL for the site
- `league-settings.json`: the league's shared settings (look, roasts, cartoons, news, colours), written by the League settings job for `/league`
- `vendor/gifenc.esm.js`: the MIT-licensed GIF encoder that records the scene of the week
- `vendor/html-to-image.js`: the MIT-licensed library behind the share buttons' pictures (loaded only when someone shares)
- `gifs.json`: the Prize review's GIFs, written by the GitHub Action below (don't edit by hand)
- `gif-terms.json`: the GIPHY search terms for each prize; edit these to change the GIFs
- `scripts/fetch-gifs.mjs` and `.github/workflows/gifs.yml`: the job that builds `gifs.json`
- `players.json`: a slim copy of Sleeper's player list, rebuilt daily by `scripts/fetch-players.mjs`
  and `.github/workflows/players.yml`, so phones don't download Sleeper's big list or store it
- `home-league.json`: the league the bare link opens. Written by `scripts/find-home-league.mjs`;
  add a `SLEEPER_USER` repository secret and the daily player job keeps it on each new season's league
- `ball-head.webp`: the head in the Crystal ball (Weasels-themed leagues only)
- `scripts/post-recap.mjs` and `.github/workflows/recap.yml`: post each finished week's theme, prizes and
  a link to the group chat (see Discord below). Off until you add a `RECAP_WEBHOOK` repository secret: a Discord or Slack
  webhook URL, `groupme:<bot id>`, or `telegram:<bot token>:<chat id>`. `recap-posted.json` remembers
  which weeks went out. Run "Post weekly recap" by hand with "force" to send the latest week again.
  The post has the main prizes, the week's best team on waivers (the best lineup of players nobody had), and the
  highlight of the week: a cartoon GIF of the week's biggest moment, good or bad (top score, upset, lowest score,
  biggest beating, closest finish, bench disaster, or losing to the waiver team), with both teams in it when it was a game.
  The mascots are a cartoon weasel (Weasels leagues) or a cartoon football player, dressed from each team's name
  (a crown, a hard hat, prison stripes…). Drawn by the site's own code and recorded by the job, so no pictures are
  stored. The site plays it at the top of each week review.
- `week-themes.json`: each week's theme (one general story and one NFL story, the look, and themed lines).
  The Weasels league has its own (Irish news); every other league picks World, Ireland, UK, USA or Canada
  news in Settings → League (World by default), from the shared `regions` themes. Written by scheduled tasks in Claude at 10:30pm Vancouver time on game nights
  (Thursday, Saturday, Sunday and Monday), 6pm on Sundays after the afternoon games, and on Christmas Day night;
  `scripts/check-themes.mjs` checks it before anything goes live
- `snapshot.json`: the week's scores for that task, saved by `scripts/snapshot.mjs` and
  `.github/workflows/snapshot.yml`, which also rechecks the win chances (`calibration.json`). Each theme
  run asks for a fresh one first by pushing a `snapshot-now/<time>` branch, which starts the job straight
  away (GitHub's own timer can run hours late); the job deletes the branch when it's done
- `tests/`: the site tests and their made-up league data; `.github/workflows/publish.yml` runs them
- `.nojekyll`: tells GitHub Pages to serve the files as-is

## GIFs in the Prize review

Phones never search GIPHY. A GitHub Action does it with a secret key and saves the results in
`gifs.json`, which the site reads:

- It runs straight after every scores snapshot, and every hour as a backup. Once every NFL game in a
  week is final on ESPN's scoreboard, it picks that week's GIFs (one per prize plus three rerolls) and
  republishes the site. Earlier weeks keep their GIFs. Until then, a finished week shows GIFs from the
  pool, so the Prize review is never empty.
- It searches GIPHY only when a prize's terms in `gif-terms.json` change, or when you run it by hand
  with **rebuild** ticked.

Setup, once:

1. In the repo, go to **Settings > Secrets and variables > Actions > New repository secret**.
   Name it `GIPHY_KEY` and paste your GIPHY API key.
2. Go to **Actions > Fetch meme GIFs > Run workflow** to fill in the weeks already played.

## Discord

Everything posts through the `RECAP_WEBHOOK` secret, as "Weasel Lab" with `weasel-avatar.png`:

- **Weekly recap** (`recap.yml`, `scripts/post-recap.mjs`): once per week, when every NFL game that
  week is final. The week's theme and its two news lines, the headline, the main prizes (Top dog, Wooden spoon, Bench warmer, Flattened; `MAIN` at the top of the script), and a link.
- **Sunday update** (`update.yml`, `scripts/post-update.mjs`): once a week after Sunday's games. Live
  scores, projections, win chances and the live highlights for every matchup.
- **/update on request**: anyone in the channel types `/update` and the same update arrives a minute or
  two later. At most one every 15 minutes; the reply to the person asking is only visible to them.

The bot's commands (`/help` lists them in Discord):

| Command | What it does |
|---|---|
| `/update` | This week's live scores, projections and win chances, posted in a minute or two (one every 15 minutes) |
| `/mascot sleeper_name: theme:` | Pick your mascot for the weekly cartoons (`other:` asks for one that isn't on the list) |
| `/league look: roasts: cartoons: news: colours:` | Change the league's settings for everyone, any of them at once |
| `/help` | The list of commands, only for the person asking |

Each post is recorded in the repo before it's sent (`recap-posted.json`, `updates-posted.json`), so a
hiccup can never post the same thing twice. Delete the webhook in Discord to stop everything at once.

### When GitHub runs jobs late

GitHub's own timers (the `schedule:` lines) are best effort and have run this repo's jobs up to 12 hours
late. So nothing important waits on them any more; they're only backups:

- **Scores** (`snapshot.yml`): each theme run starts it by pushing a `snapshot-now/<time>` branch. Push jobs
  start within seconds.
- **GIFs and the weekly recap** (`gifs.yml`, then `recap.yml`): start straight after every snapshot, so the
  10:30pm Monday theme run leads to the recap that night.
- **Sunday update** (`update.yml`): starts straight after the 10:30pm Sunday snapshot. If only the backup
  timer gets to it, and only after 3pm Monday, it's skipped rather than posting a stale picture.
- **Duplicates**: a late backup timer that fires after the job already ran finds it recorded and does nothing.

### Setting up /update (once, about 20 minutes)

1. **Discord app.** At https://discord.com/developers/applications, make a New Application called
   Weasel Lab (upload `weasel-avatar.png` as its picture). From General Information, copy the
   **Application ID** and **Public Key**. On the Bot page, press Reset Token and copy the **token**.
2. **Register the command.** In this repo's Settings → Secrets and variables → Actions, add
   `DISCORD_APP_ID` and `DISCORD_BOT_TOKEN`. Then Actions → "Set up Discord command" → Run workflow.
3. **GitHub token for the worker.** GitHub → Settings → Developer settings → Fine-grained tokens →
   Generate: only this repository, permission **Actions: Read and write**, nothing else. Copy it.
4. **Cloudflare Worker** (free). Workers & Pages → Create → Worker, name it `weasel-lab`, Deploy, then
   Edit code: paste all of `discord/worker.js`, Deploy. In the worker's Settings → Variables and Secrets
   add secrets `DISCORD_PUBLIC_KEY` and `GITHUB_TOKEN`, and a text variable `REPO` =
   `CormacOSullivan/FantasyLeaguePage`. Copy the worker's URL.
5. **Point Discord at it.** Back on the app's General Information page, paste the worker URL into
   Interactions Endpoint URL and save (Discord checks it there and then).
6. **Add it to the server.** On the app's Installation page, use the install link with the
   `applications.commands` scope and pick your server. Type `/update` in the recap channel.

### Mascots (/mascot and the site's settings)

**18+ cartoons.** Each highlight has a cruder version: flushed down the toilet (lowest score), sprayed with a
bottle and burped at (top score), arse on fire (lost to the waiver team), gassed (biggest beating), booted up the
arse (most left on the bench), shat on by a seagull (closest loss) and blown up (biggest upset), with swearing in
the bubbles and captions. Anyone can switch them on for themselves in settings (Highlight cartoons: 18+). To make
them the default for the whole league, and the GIF in the Discord recap, use `/league cartoons:18+` (below).

The cartoons' mascots are a cartoon weasel (Weasels leagues) or a cartoon football player, dressed from each
team's name (or the manager's name if the team name says nothing): a theme gives a hat, an outfit and a
prop, like a skier's goggles, puffer jacket and skis. Anyone can pick one of 24 themes:

- **On the site:** Settings → *Your mascot in the cartoons*. The pick shows on that device at once;
  *Send to the league* saves it for everyone (the cartoons and the Discord GIF) and says so in the channel.
  There's a box for asking for something that isn't on the list; those are saved as a request for you.
- **In Discord:** `/mascot sleeper_name:… theme:…` (or `other:…`).

Both go through the same Cloudflare Worker as `/update`, which starts the **Mascot request** job
(`.github/workflows/mascot.yml`, `scripts/mascot-request.mjs`); it writes `mascots.json` and posts a line
in the chat. To switch it on, after the /update setup above:

1. Paste the new `discord/worker.js` into the worker again and Deploy.
2. Run **Set up Discord command** in Actions again (it now registers `/mascot` too).
3. Put the worker's URL in `bot.json` (`{ "url": "https://weasel-lab.<you>.workers.dev" }`), so the
   site's *Send to the league* button can reach it. Until then the button copies the request for the group chat.

The worker only takes site requests from the site's own address (`SITE_ORIGIN`, which defaults to the
repo owner's github.io), and the job only saves mascots for the home league's managers.

### The league's settings (/league)

The look (Cartoon or Pixel), the roasts (Standard or Irish harsh), the highlight cartoons (Clean or 18+), the
weekly theme news (World, Ireland, UK, USA, Canada or Off) and the colours can be set once for the whole league.
Everyone gets those unless they pick their own in the site's settings (that only changes their device;
Settings → League shows the league's with a ★ and has a button to go back to them). The weekly recap and
`/update` posts use them too, so the Discord GIF comes in the league's look. Anyone in the league can change them:

- **On the site:** pick them in Settings → League and Display, then *Save these for the whole league*
  (you need your team picked). Only the home league's managers can save; the bot names who did it.
- **In Discord:** `/league look:Pixel roasts:Irish harsh` and so on, any of them at once. A server admin can
  limit who can use it in Server Settings → Integrations.

Both start the **League settings** job (`.github/workflows/league-settings.yml`, `scripts/league-settings.mjs`),
which writes `league-settings.json` and says who changed what in the chat. To switch it on, after the setups
above: paste the new `discord/worker.js` into the worker and Deploy, then run **Set up Discord command** in
Actions again (it registers `/league` too). The site's button needs the worker's URL in `bot.json`, like the
mascot button; until then it copies the `/league` command for you to paste in Discord.

## Credits

The look and weekly-review format are borrowed from Jack’s
[Big News Review](https://github.com/JackCronin-JC/big-news-review).
