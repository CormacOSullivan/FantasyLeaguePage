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
- `config.json`: settings the site reads when it loads (currently the GIPHY key)
- `.nojekyll`: tells GitHub Pages to serve the files as-is

## GIFs in the Meme review

The This week page can caption reaction GIFs from GIPHY. Get a free API key at developers.giphy.com
(Create an App, choose API), then edit `config.json` here on GitHub and paste it in:

```json
{ "giphyKey": "your-key-here" }
```

The key is visible to anyone who opens the site, which is normal for GIPHY web keys.

## Install it on a phone

- **Android (Chrome):** open the site, tap ⋮ then **Install app** (or **Add to Home screen**).
- **iPhone (Safari):** tap Share then **Add to Home Screen**.

## Updating

Replace `index.html` and push. GitHub Pages republishes within a minute or two.
