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
- `gifs.json`: the Prize review's GIFs, written by the GitHub Action below (don't edit by hand)
- `gif-terms.json`: the GIPHY search terms for each prize; edit these to change the GIFs
- `scripts/fetch-gifs.mjs` and `.github/workflows/gifs.yml`: the job that builds `gifs.json`
- `players.json`: a slim copy of Sleeper's player list, rebuilt daily by `scripts/fetch-players.mjs`
  and `.github/workflows/players.yml`, so phones don't download Sleeper's big list or store it
- `home-league.json`: the league the bare link opens. Written by `scripts/find-home-league.mjs`;
  add a `SLEEPER_USER` repository secret and the daily player job keeps it on each new season's league
- `ball-head.webp`: the head in the Crystal ball (Weasels-themed leagues only)
- `scripts/post-recap.mjs` and `.github/workflows/recap.yml`: post each finished week's prizes, GIF and
  a link to the group chat. Off until you add a `RECAP_WEBHOOK` repository secret: a Discord or Slack
  webhook URL, `groupme:<bot id>`, or `telegram:<bot token>:<chat id>`. `recap-posted.json` remembers
  which weeks went out. Run "Post weekly recap" by hand with "force" to send the latest week again.
- `week-themes.json`: each week's theme for Weasels leagues (one general story and one NFL story, the
  look, and themed lines). Written by a scheduled task in Claude at about 12:40am Vancouver time on the nights after games
  (Friday, Sunday, Monday and Tuesday mornings);
  `scripts/check-themes.mjs` checks it before anything goes live
- `snapshot.json`: the week's scores for that task, saved on those nights by `scripts/snapshot.mjs` and
  `.github/workflows/snapshot.yml`, which also rechecks the win chances (`calibration.json`)
- `tests/`: the site tests and their made-up league data; `.github/workflows/publish.yml` runs them
- `.nojekyll`: tells GitHub Pages to serve the files as-is

## GIFs in the Prize review

Phones never search GIPHY. A GitHub Action does it with a secret key and saves the results in
`gifs.json`, which the site reads:

- It checks every hour. Once every NFL game in a week is final on ESPN's scoreboard, it picks that
  week's GIFs (one per prize plus three rerolls) and republishes the site. Earlier weeks keep their GIFs.
- It searches GIPHY only when a prize's terms in `gif-terms.json` change, or when you run it by hand
  with **rebuild** ticked.

Setup, once:

1. In the repo, go to **Settings > Secrets and variables > Actions > New repository secret**.
   Name it `GIPHY_KEY` and paste your GIPHY API key.
2. Go to **Actions > Fetch meme GIFs > Run workflow** to fill in the weeks already played.

## Credits

The look and weekly-review format are borrowed from Jack’s
[Big News Review](https://github.com/JackCronin-JC/big-news-review).
