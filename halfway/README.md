# halfway

Finds places to meet that are about the same trip for everyone. Static site, no build step, no keys.

## Deploy (GitHub Pages)

1. Push the contents of this folder to a repo (root, or a `docs/` folder).
2. Settings → Pages → *Deploy from a branch*, then pick the branch and folder.
3. Open the https URL. iPhone: Share → Add to Home Screen. Android: Chrome menu → Install app.

Location, installing, offline and halfway share links all need https. Over plain http, shared messages carry a Google Maps link instead.

## Files

- `index.html`, `styles.css`, `app.js`: the interface
- `core.js`: the search, fairness scoring, opening hours and share links (no DOM)
- `sw.js`: offline shell. Bump `SHELL` if a font, icon or vendor file changes
- `vendor/`, `fonts/`, `icons/`: Leaflet 1.9.4, Bricolage Grotesque, DM Sans and the category icons, all served locally

## Working on it

In the local project (the tests and dev server are not deployed), from the folder above: `node dev-server.js` then http://localhost:4173, and `node --test` for the tests.

## Where the data comes from

| What | Service | If it's down |
| --- | --- | --- |
| Address suggestions | Photon | type the address in full |
| Address lookup | Nominatim | Photon |
| Places | Overpass (two servers) | Nominatim text search |
| Driving times, routes | OSRM demo server | FOSSGIS OSRM (times only) |
| Cycling, walking times | FOSSGIS OSRM | distance-based estimate, shown with `~` |
| Map | OpenStreetMap tiles | |

All are free community services meant for light use. Fine for friends; swap in keyed providers before it gets popular. People's start points are sent to these services to work out the answer.

- Drive times don't include traffic.
- OpenStreetMap has no ratings or reviews, and many places don't list hours.
- Share links contain the spot, names and minutes. Never start addresses.
