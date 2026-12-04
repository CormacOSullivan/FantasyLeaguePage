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

## Files

- `index.html`: the whole app (HTML, CSS and JavaScript in one file)
- `manifest.webmanifest` and the `icon-*.png` / `favicon-48.png` files: let phones install it as an app
- `gifs.json`: the Prize review's GIFs, written by the GitHub Action below (don't edit by hand)
- `gif-terms.json`: the GIPHY search terms for each prize; edit these to change the GIFs
- `scripts/fetch-gifs.mjs` and `.github/workflows/gifs.yml`: the job that builds `gifs.json`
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
