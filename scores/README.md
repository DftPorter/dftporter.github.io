# The Score

A single-page Philadelphia sports dashboard: live scores, last results, next games, and a news wire for the Phillies, Eagles, Union, 76ers, and Flyers.

## Running it

Static files — no build step, no dependencies. Serve the folder over HTTP:

    cd the-score
    python3 -m http.server 8000

Then open http://localhost:8000. Opening `index.html` via `file://` will fail because the API requests are cross-origin.

## Data

- Scores, schedules, and records come from ESPN's public `site.api.espn.com` endpoints. They are undocumented and unversioned; they can change or rate-limit without notice.
- Headlines come from team RSS feeds routed through a public RSS-to-JSON proxy.
- Schedules are cached in `sessionStorage`; opponent logos and the last rendered payload in `localStorage`, so a cold open paints immediately while fresh data loads.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `dashboard.js` | Main dashboard, drawn from the data in `scores.js` |
| `nfl-week.html`, `nba-day.html`, `league.js` | NFL and NBA pages |
| `dashboard.css` | Styles for every page, light and dark |
| `shared.js` | Helpers and the live band, used by every page |
| `scores.js` | Dashboard fetching, parsing, caching, refresh loop |
| `manifest.json` | PWA manifest (installable, standalone, dark) |
| `sw.js` | Service worker — caches the app shell for offline launch |
| `icon.png`, `icon-192.png`, `icon-512.png` | App icons |

## Deploying

Any static host works; GitHub Pages is fine (the service worker needs HTTPS, which Pages provides). Paths are relative, so a project subpath like `user.github.io/the-score/` works without changes.

To check the live view without a live game, add `?replay=sixers` (or `eagles`, `flyers`, `phillies`, `union`) to the dashboard's address.

When you push updated files, bump `VERSION` at the top of `sw.js` — otherwise installed clients keep serving the previously cached shell.

## Refresh

The page auto-refreshes on an interval that tightens when a game is live and relaxes when nothing is on. If a refresh fails, a notice shows the time of the last good update rather than pretending the data is current.
