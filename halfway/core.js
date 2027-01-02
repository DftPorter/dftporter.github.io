// halfway: the engine. No DOM in here, so it can be tested from Node.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.HW = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ───────────────────────── What people can do ─────────────────────────
  // `osm` lists OpenStreetMap tag filters; `words` are used only if the main
  // places service is down and we fall back to a plain text search.
  const VIBES = {
    Eat: { tint: "#FFE7B0", osm: ['amenity~"^(restaurant|food_court)$"'], words: ["restaurant", "diner"] },
    Coffee: { tint: "#E6D3BE", osm: ['amenity="cafe"', 'shop~"^(coffee|tea)$"'], words: ["cafe", "coffee shop"] },
    Drinks: { tint: "#F3CFE0", osm: ['amenity~"^(bar|pub|biergarten)$"', 'craft~"^(brewery|winery|distillery)$"'], words: ["pub", "bar"] },
    Shop: { tint: "#D7DCFF", osm: ['shop~"^(books|antiques|second_hand|gift|music|mall|department_store|art|craft|games)$"', 'amenity="marketplace"'], words: ["bookshop", "market"] },
    Relax: { tint: "#CDE3EC", osm: ['leisure~"^(garden|spa|sauna)$"', 'shop="massage"', 'amenity~"^(public_bath|library|spa)$"'], words: ["spa", "garden"] },
    Culture: { tint: "#E0D8F5", osm: ['tourism~"^(museum|gallery)$"', 'amenity~"^(theatre|cinema|arts_centre)$"'], words: ["museum", "theatre"] },
    Outdoors: { tint: "#DCE9BF", osm: ['leisure~"^(park|nature_reserve)$"', 'tourism~"^(viewpoint|picnic_site)$"', 'natural="beach"'], words: ["park", "nature reserve"] },
    Play: { tint: "#FFD3BE", osm: ['leisure~"^(bowling_alley|miniature_golf|disc_golf_course|escape_game|amusement_arcade|trampoline_park|ice_rink|water_park)$"', 'sport~"climbing"', 'tourism~"^(zoo|aquarium|theme_park)$"'], words: ["bowling", "mini golf"] },
  };

  const KINDS = {
    cafe: "Café", food_court: "Food hall", biergarten: "Beer garden", books: "Bookshop", gift: "Gift shop",
    music: "Record shop", art: "Art shop", craft: "Craft shop", games: "Game shop", mall: "Shopping centre",
    second_hand: "Secondhand", coffee: "Coffee shop", tea: "Tea shop", marketplace: "Market", picnic_site: "Picnic spot",
    bowling_alley: "Bowling", disc_golf_course: "Disc golf", miniature_golf: "Mini golf", sports_centre: "Sports centre",
    amusement_arcade: "Arcade", escape_game: "Escape room", public_bath: "Bathhouse", arts_centre: "Arts centre",
  };

  // Speeds are only used to guide the search, and as a marked estimate if the
  // bike/walk router does not answer.
  const MODES = {
    car: { label: "Drive", kmh: 33, detour: 1.3 },
    bike: { label: "Cycle", kmh: 12, detour: 1.25 },
    foot: { label: "Walk", kmh: 4.3, detour: 1.25 },
  };

  const titleise = s => (s ? s.replace(/_/g, " ").replace(/^./, c => c.toUpperCase()) : "");

  // ───────────────────────── Geometry ─────────────────────────
  function km(a, b) {
    const r = Math.PI / 180;
    const s = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
      Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function estimateMins(a, b, mode) {
    const m = MODES[mode] || MODES.car;
    return (km(a, b) * m.detour * 60) / m.kmh;
  }
  // Someone on foot pulls the middle toward them: weight each start by 1/speed.
  function weightedMiddle(people) {
    let w = 0, lat = 0, lon = 0;
    people.forEach(p => {
      const k = 1 / (MODES[p.mode] || MODES.car).kmh;
      w += k; lat += p.lat * k; lon += p.lon * k;
    });
    return { lat: lat / w, lon: lon / w };
  }
  function candidates(c, radiusM) {
    const out = [{ lat: c.lat, lon: c.lon }];
    [1, 0.5].forEach((f, ring) => {
      const dLat = (radiusM * f) / 111000, dLon = dLat / Math.max(0.05, Math.cos((c.lat * Math.PI) / 180));
      for (let i = 0; i < 8; i++) {
        const a = ((i + ring * 0.5) / 8) * Math.PI * 2;
        out.push({ lat: c.lat + Math.sin(a) * dLat, lon: c.lon + Math.cos(a) * dLon });
      }
    });
    return out;
  }
  function parseCoords(s) {
    const m = String(s).trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/);
    if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) return null;
    return { lat: +m[1], lon: +m[2] };
  }

  // ───────────────────────── Fairness ─────────────────────────
  const wholeMins = m => Math.max(1, Math.round(m));
  function measure(mins) {
    const max = Math.max(...mins), min = Math.min(...mins);
    const mean = mins.reduce((a, b) => a + b, 0) / mins.length;
    // Mostly about the gap between people, but a fair hour loses to a fair 20 minutes.
    // The gap people see comes from the whole minutes they see, so the two always add up.
    const shown = mins.map(wholeMins);
    return { spread: Math.max(...shown) - Math.min(...shown), mean, max, score: max - min + mean * 0.35 };
  }
  function fairness(spread) {
    const n = Math.round(spread);
    return n <= 1 ? "Dead even" : fmtMins(n) + " difference";
  }
  function fmtMins(m) {
    m = wholeMins(m);
    if (m < 60) return m + " min";
    const r = m % 60;
    return Math.floor(m / 60) + " hr" + (r ? " " + r : "");
  }
  // "Fairest" runs strictly from the smallest gap up, so the order matches what
  // the cards say. Places that are even only because they're a long way off for
  // everybody go after the rest.
  function sortPlaces(list, by) {
    if (by === "quick") return list.slice().sort((a, b) => a.mean - b.mean);
    if (!list.length) return [];
    const limit = list.reduce((a, b) => (b.score < a.score ? b : a)).mean * 1.3 + 3;
    const gap = p => Math.max(1, Math.round(p.spread));
    return list.slice().sort((a, b) => (a.mean > limit) - (b.mean > limit) || gap(a) - gap(b) || a.mean - b.mean);
  }

  // ───────────────────────── Opening hours ─────────────────────────
  // Covers the common forms of OSM opening_hours. Anything seasonal, conditional
  // or open-ended returns null ("not listed") rather than a confident guess.
  const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const DAY_RE = "(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)";
  function parseHours(oh) {
    if (!oh) return null;
    oh = oh.trim();
    if (/^24\/7$/.test(oh)) return DAYS.map(() => [[0, 1440]]);
    if (/["\[\]|]|sun|dawn|dusk|week|easter|\d\+|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b|\b\d{4}\b/i.test(oh)) return null;
    const week = DAYS.map(() => []);
    let understood = false;
    const rules = oh.replace(/(\d|off|closed),\s*(?=[A-Z][a-z])/g, "$1;").split(";");
    for (const raw of rules) {
      const part = raw.trim();
      if (!part) continue;
      const m = part.match(new RegExp("^(" + DAY_RE + "(?:\\s*-\\s*" + DAY_RE + ")?(?:\\s*,\\s*" + DAY_RE + "(?:\\s*-\\s*" + DAY_RE + ")?)*)\\s*:?\\s*(.*)$"));
      let days = [0, 1, 2, 3, 4, 5, 6], rest = part;
      if (m) {
        rest = m[2]; days = [];
        m[1].split(",").forEach(tok => {
          const [a, b] = tok.split("-").map(x => DAYS.indexOf(x.trim()));
          if (a < 0) return; // public / school holidays: not something we can know
          const end = b == null || b < 0 ? a : b;
          for (let d = a; ; d = (d + 1) % 7) { days.push(d); if (d === end) break; }
        });
      }
      const ranges = [];
      if (!/^(off|closed)$/i.test(rest)) {
        const re = /(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})/g;
        let t, left = rest;
        while ((t = re.exec(rest))) {
          const a = +t[1] * 60 + +t[2]; let b = +t[3] * 60 + +t[4];
          if (b <= a) b += 1440;
          ranges.push([a, b]); left = left.replace(t[0], "");
        }
        if (!ranges.length || /[^\s,]/.test(left)) return null;
      }
      understood = true;
      days.forEach(d => { week[d] = ranges; });
    }
    return understood ? week : null;
  }
  function clock(mins) {
    const d = new Date(2024, 0, 1, Math.floor(mins / 60) % 24, mins % 60);
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/:00(?=\s?[AaPp])/, "");
  }
  function openState(oh, when) {
    const week = parseHours(oh);
    if (!week) return null;
    const at = when || new Date(), dow = at.getDay(), now = at.getHours() * 60 + at.getMinutes();
    const then = when ? clock(now) : "";
    // Yesterday's late hours can still be running in the small hours of today.
    const live = week[dow].concat(week[(dow + 6) % 7].map(([a, b]) => [a - 1440, b - 1440]));
    const cur = live.find(([a, b]) => now >= a && now < b);
    if (cur) {
      if (cur[1] - cur[0] >= 1440) return { open: true, text: "Open all day" };
      return { open: true, text: when ? "Open at " + then + ", until " + clock(cur[1]) : "Open until " + clock(cur[1]) };
    }
    if (when) return { open: false, text: "Closed at " + then };
    for (let i = 0; i < 7; i++) {
      const d = (dow + i) % 7;
      const next = week[d].map(r => r[0]).filter(a => i > 0 || a > now).sort((x, y) => x - y)[0];
      if (next != null) {
        const day = i === 0 ? "" : i === 1 ? "tomorrow " : new Date(2023, 0, 1 + d).toLocaleDateString([], { weekday: "short" }) + " ";
        return { open: false, text: "Closed, opens " + day + clock(next) };
      }
    }
    return { open: false, text: "Closed" };
  }

  // ───────────────────────── Places ─────────────────────────
  function safeUrl(u) {
    if (!u) return "";
    try {
      const x = new URL(/^[a-z][a-z0-9+.-]*:/i.test(u) ? u : "https://" + u);
      return x.protocol === "https:" || x.protocol === "http:" ? x.href : "";
    } catch (e) { return ""; }
  }
  function amenities(t) {
    const out = [];
    if (t.cuisine) out.push(titleise(t.cuisine.split(";")[0].trim()));
    if (t.outdoor_seating === "yes") out.push("Outdoor seats");
    if (t["diet:vegan"] === "yes" || t["diet:vegan"] === "only") out.push("Vegan");
    else if (t["diet:vegetarian"] === "yes" || t["diet:vegetarian"] === "only") out.push("Veggie");
    if (t.internet_access === "wlan") out.push("Wifi");
    if (t.wheelchair === "yes") out.push("Step-free");
    if (t.dog === "yes") out.push("Dogs ok");
    if (t.fee === "no") out.push("Free");
    return out.slice(0, 3);
  }
  function kindOf(t) {
    if (/climbing/.test(t.sport || "")) return "Climbing";
    const v = t.amenity || t.tourism || t.leisure || t.shop || t.craft || t.natural || "";
    return KINDS[v] || titleise(v) || "Place";
  }
  function vibeOf(t, vibes) {
    return vibes.find(v => VIBES[v].osm.some(f => {
      const m = f.match(/^(\w+)(~|=)"(.*)"$/);
      const val = t[m[1]];
      return val != null && (m[2] === "=" ? val === m[3] : new RegExp(m[3]).test(val));
    })) || vibes[0];
  }
  function toPlace(el, vibes) {
    const t = el.tags || {}, lat = el.lat != null ? el.lat : el.center && el.center.lat, lon = el.lon != null ? el.lon : el.center && el.center.lon;
    if (!t.name || lat == null || lon == null) return null;
    if (/^(private|no)$/.test(t.access || "")) return null;
    const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
    return {
      id: el.type[0] + el.id, name: t.name, lat, lon, kind: kindOf(t), vibe: vibeOf(t, vibes),
      address: street ? [street, t["addr:city"]].filter(Boolean).join(", ") : "",
      hours: t.opening_hours || "", website: safeUrl(t.website || t["contact:website"]), chips: amenities(t),
    };
  }
  function dedupe(list) {
    const out = [];
    list.forEach(p => {
      if (!out.some(q => q.id === p.id || (q.name.toLowerCase() === p.name.toLowerCase() && km(p, q) < 0.15))) out.push(p);
    });
    return out;
  }
  // Nearest the fair point first, with a nudge for well-described places, and
  // alternating between vibes so one busy category can't crowd out another.
  // When people travel at different speeds "near the middle" is a poor guide, so
  // those groups are ranked by estimated fairness instead.
  function shortlist(places, centre, radiusM, vibes, people = []) {
    const mixed = people.some(p => p.mode !== "car"), n = mixed ? 45 : 80;
    const far = p => (mixed ? measure(people.map(x => estimateMins(x, p, x.mode))).score / 10 : (km(p, centre) * 1000) / radiusM);
    const groups = vibes.map(v => places.filter(p => p.vibe === v).map(p => ({
      p, s: far(p) - 0.15 * (!!p.hours + !!p.website + !!p.address),
    })).sort((a, b) => a.s - b.s));
    const out = [];
    for (let i = 0; out.length < n && groups.some(g => g[i]); i++) groups.forEach(g => { if (g[i] && out.length < n) out.push(g[i].p); });
    return out;
  }

  // ───────────────────────── Shared links ─────────────────────────
  // A link carries the spot, names and minutes. Never anyone's start address.
  function encodeSpot(s) {
    const json = JSON.stringify({
      v: 1, n: s.name, k: s.kind, b: s.vibe, a: s.address, p: [+s.lat.toFixed(5), +s.lon.toFixed(5)],
      h: s.hours || undefined, w: s.when || undefined, t: (s.trips || []).map(t => [t.name, Math.round(t.mins), t.mode]),
    });
    let bin = "";
    new TextEncoder().encode(json).forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decodeSpot(code) {
    try {
      if (code.length > 6000) return null;
      const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
      const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
      const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
      const [lat, lon] = o.p || [];
      if (!str(o.n, 1) || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      const when = typeof o.w === "string" && !isNaN(new Date(o.w)) ? o.w : "";
      return {
        name: str(o.n, 120), kind: str(o.k, 40) || "Place", vibe: Object.prototype.hasOwnProperty.call(VIBES, o.b) ? o.b : "Eat",
        address: str(o.a, 160), hours: str(o.h, 300), lat, lon, when,
        trips: (Array.isArray(o.t) ? o.t : []).slice(0, 6).filter(t => Array.isArray(t) && Number.isFinite(t[1]) && t[1] >= 0)
          .map(t => ({ name: str(t[0], 30) || "Friend", mins: t[1], mode: Object.prototype.hasOwnProperty.call(MODES, t[2]) ? t[2] : "car" })),
      };
    } catch (e) { return null; }
  }

  // ───────────────────────── Network ─────────────────────────
  class Oops extends Error {} // a message written for the person using the app
  const cancelled = () => Object.assign(new Error("cancelled"), { name: "AbortError" });
  const sleep = (ms, signal) => new Promise((ok, no) => {
    if (signal && signal.aborted) return no(cancelled());
    const t = setTimeout(ok, ms);
    if (signal) signal.addEventListener("abort", () => { clearTimeout(t); no(cancelled()); }, { once: true });
  });

  // These are free community services, so keep a polite gap between calls to the
  // ones that ask for it.
  const GAP = { "nominatim.openstreetmap.org": 1100, "routing.openstreetmap.de": 1100 };
  const nextSlot = {};
  async function getJson(url, { signal, timeout = 10000, body } = {}) {
    const host = new URL(url).host;
    if (GAP[host]) {
      const now = Date.now(), at = Math.max(now, nextSlot[host] || 0);
      nextSlot[host] = at + GAP[host];
      if (at > now) await sleep(at - now, signal);
    }
    if (signal && signal.aborted) throw cancelled();
    const ac = new AbortController(), stop = () => ac.abort();
    const timer = setTimeout(stop, timeout);
    if (signal) signal.addEventListener("abort", stop, { once: true });
    try {
      const opts = { signal: ac.signal };
      if (body) Object.assign(opts, { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
      const r = await fetch(url, opts);
      if (!r.ok) throw new Error("http " + r.status);
      return await r.json();
    } catch (e) {
      if (signal && signal.aborted) throw cancelled();
      throw e;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", stop);
    }
  }
  // Try each source in turn; only a real cancel stops early.
  async function firstOf(fns) {
    let last;
    for (const fn of fns) {
      try { return await fn(); } catch (e) { if (e.name === "AbortError" && e.message === "cancelled") throw e; last = e; }
    }
    throw last;
  }

  function photonLabel(p) {
    const street = [p.housenumber, p.street].filter(Boolean).join(" ");
    const main = p.name || street || p.city || p.county || "";
    const sub = [p.name ? street : "", p.city || p.district || p.county, p.state, p.country]
      .filter((x, i, a) => x && x !== main && a.indexOf(x) === i).join(", ");
    return { main, sub, label: [main, p.city && p.city !== main ? p.city : p.state || p.country].filter(Boolean).join(", ") };
  }
  async function suggest(q, near, signal) {
    let url = "https://photon.komoot.io/api/?limit=5&q=" + encodeURIComponent(q);
    if (near) url += "&lat=" + near.lat.toFixed(2) + "&lon=" + near.lon.toFixed(2);
    const j = await getJson(url, { signal, timeout: 6000 });
    const seen = {};
    return (j.features || []).map(f => Object.assign(photonLabel(f.properties), { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }))
      .filter(s => s.main && !seen[s.main + s.sub] && (seen[s.main + s.sub] = 1));
  }
  // Returns every reasonable match, best first, so the caller can ask "which one?"
  // when the same words mean places far apart.
  async function geocode(q, near, signal) {
    const c = parseCoords(q);
    if (c) return [Object.assign(c, { label: q.trim() })];
    const viaNominatim = async () => {
      const j = await getJson("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&addressdetails=1&q=" + encodeURIComponent(q), { signal });
      if (!j.length) throw new Oops("none");
      return j.map(x => {
        const a = x.address || {}, parts = x.display_name.split(",").map(s => s.trim()), main = x.name || parts.slice(0, /^\d/.test(parts[0]) ? 2 : 1).join(" ");
        const town = a.city || a.town || a.village || a.county, sub = [town, a.state, a.country].filter((v, i, l) => v && v !== main && l.indexOf(v) === i);
        return { lat: +x.lat, lon: +x.lon, main, sub: sub.join(", "), label: [main, sub[0]].filter(Boolean).join(", ") };
      });
    };
    const viaPhoton = async () => { const s = await suggest(q, near, signal); if (!s.length) throw new Oops("none"); return s; };
    try { return await firstOf([viaNominatim, viaPhoton]); }
    catch (e) { if (e instanceof Oops) return []; throw e; }
  }
  // One entry per distinct area; more than one means we should ask.
  function distinct(found, near) {
    const out = [];
    found.forEach(f => { if (!out.some(o => km(o, f) < 25)) out.push(f); });
    return near && out.length > 1 ? out.sort((a, b) => km(a, near) - km(b, near)) : out;
  }
  async function reverse(lat, lon, signal) {
    const j = await getJson("https://photon.komoot.io/reverse?lat=" + lat + "&lon=" + lon, { signal, timeout: 6000 });
    const p = j.features && j.features[0] && j.features[0].properties;
    if (!p) return "";
    const street = p.street ? [p.housenumber, p.street].filter(Boolean).join(" ") : p.type === "street" ? p.name : "";
    return [street || p.district, p.city || p.county].filter(Boolean).join(", ");
  }

  async function overpass(c, radius, vibes, signal) {
    const LIMIT = 500, at = "(around:" + Math.round(radius) + "," + c.lat.toFixed(5) + "," + c.lon.toFixed(5) + ")";
    const q = "[out:json][timeout:12];(" + vibes.flatMap(v => VIBES[v].osm.map(f => "nwr" + at + "[" + f + "][name];")).join("") + ");out center tags " + LIMIT + ";";
    const body = "data=" + encodeURIComponent(q);
    const j = await firstOf(["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
      .map(u => () => getJson(u, { signal, body, timeout: 14000 })));
    // Overpass reports running out of time inside a 200 response.
    if (j.remark && /error|timed out/i.test(j.remark) && !(j.elements || []).length) throw new Error("overpass " + j.remark);
    return { places: dedupe((j.elements || []).map(e => toPlace(e, vibes)).filter(Boolean)), full: (j.elements || []).length >= LIMIT };
  }
  async function textPlaces(c, radius, vibes, signal) {
    const dLat = radius / 111000, dLon = dLat / Math.max(0.05, Math.cos((c.lat * Math.PI) / 180));
    const box = [c.lon - dLon, c.lat + dLat, c.lon + dLon, c.lat - dLat].join(",");
    const out = [];
    let ok = 0, last;
    for (const v of vibes) for (const w of VIBES[v].words.slice(0, vibes.length > 2 ? 1 : 2)) {
      try {
        const j = await getJson("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=30&bounded=1&extratags=1&addressdetails=1&viewbox=" + encodeURIComponent(box) + "&q=" + encodeURIComponent(w), { signal });
        ok++;
        j.forEach(e => {
          if (!e.osm_type) return;
          const a = e.address || {};
          const p = toPlace({ type: e.osm_type, id: e.osm_id, lat: +e.lat, lon: +e.lon, tags: Object.assign({}, e.extratags, {
            name: e.name, [e.category]: e.type, "addr:housenumber": a.house_number, "addr:street": a.road, "addr:city": a.city || a.town || a.village }) }, [v]);
          if (p) out.push(p);
        });
      } catch (e) { if (e.message === "cancelled") throw e; last = e; }
    }
    if (!ok && last) throw last;
    return dedupe(out);
  }
  // Start close to the fair point and widen only if there isn't enough choice.
  async function placesAround(c, startRadius, vibes, signal, { enough = 12, maxRadius = 25000 } = {}) {
    let radius = startRadius, best = [], shrunk = false;
    for (let i = 0; i < 4; i++) {
      let got;
      try { got = await overpass(c, radius, vibes, signal); }
      catch (e) {
        if (e.message === "cancelled") throw e;
        if (best.length) break;
        const wide = Math.max(radius, 4000);
        return { places: await textPlaces(c, wide, vibes, signal), radius: wide };
      }
      best = got.places;
      // A capped answer isn't sorted by distance, so look closer in instead.
      if (got.full && !shrunk && radius > 600) { radius /= 2.5; shrunk = true; continue; }
      if (shrunk || best.length >= enough || radius >= maxRadius) break;
      radius = Math.min(maxRadius, radius * 2.5);
    }
    return { places: best, radius };
  }

  async function osrmTable(mode, from, to, signal) {
    const coords = from.concat(to).map(p => p.lon.toFixed(5) + "," + p.lat.toFixed(5)).join(";");
    const q = "?annotations=duration&sources=" + from.map((_, i) => i).join(";") + "&destinations=" + to.map((_, i) => i + from.length).join(";");
    const spare = "https://routing.openstreetmap.de/routed-" + mode + "/table/v1/driving/" + coords + q;
    const main = "https://router.project-osrm.org/table/v1/driving/" + coords + q;
    const ask = (u, timeout) => async () => {
      const j = await getJson(u, { signal, timeout });
      if (!j.durations) throw new Error("no durations");
      return j.durations.map(row => row.map(s => (s == null ? null : s / 60)));
    };
    return firstOf(mode === "car" ? [ask(main, 9000), ask(spare, 14000)] : [ask(spare, 22000)]);
  }
  // minutes[person][destination]. Bike and walk are estimated unless `exact`,
  // because that router only tolerates the odd request.
  async function travelTimes(people, dests, signal, exact) {
    const out = [], approx = people.map(() => false);
    await Promise.all(Object.keys(MODES).map(async mode => {
      const idx = people.map((p, i) => (p.mode === mode ? i : -1)).filter(i => i >= 0);
      if (!idx.length) return;
      const guess = () => idx.forEach(i => { out[i] = dests.map(d => estimateMins(people[i], d, mode)); approx[i] = true; });
      if (mode !== "car" && !exact) return guess();
      try {
        const rows = await osrmTable(mode, idx.map(i => people[i]), dests, signal);
        idx.forEach((i, r) => { out[i] = rows[r]; });
      } catch (e) {
        if (e.message === "cancelled" || mode === "car") throw e;
        guess();
      }
    }));
    return { mins: out, approx };
  }
  async function routeLine(from, to, signal) {
    const pair = [from, to].map(p => p.lon.toFixed(5) + "," + p.lat.toFixed(5)).join(";");
    const j = await getJson("https://router.project-osrm.org/route/v1/driving/" + pair + "?overview=full&geometries=geojson", { signal });
    return j.routes[0].geometry.coordinates.map(([x, y]) => [y, x]);
  }

  // ───────────────────────── The search ─────────────────────────
  async function findCentre(people, signal) {
    let centre = weightedMiddle(people), reached = false;
    const reach = Math.max(...people.map(p => km(p, centre)));
    let step = Math.max(500, reach * 450);
    for (let pass = 0; pass < 2; pass++) {
      const cands = candidates(centre, step);
      const { mins } = await travelTimes(people, cands, signal, false);
      let best = null;
      cands.forEach((c, j) => {
        const row = mins.map(r => r[j]);
        if (row.some(m => m == null)) return;
        const { score } = measure(row);
        if (!best || score < best.score) best = { c, score };
      });
      if (!best) break;
      reached = true; centre = best.c; step *= 0.35;
    }
    if (!reached) throw new Oops("There's no road linking all of those start points. Check each one is where you meant.");
    return { centre, reach };
  }
  async function scorePlaces(people, places, signal) {
    const { mins, approx } = await travelTimes(people, places, signal, true);
    return places.map((p, j) => {
      const row = mins.map(r => r[j]);
      return row.some(m => m == null) ? null : Object.assign({}, p, measure(row), { mins: row, approx });
    }).filter(Boolean);
  }
  async function search(people, vibes, { signal, onStatus = () => {}, previous } = {}) {
    let ctx = previous;
    if (!ctx) {
      onStatus("Working out where's fair…");
      ctx = await findCentre(people, signal);
    }
    onStatus("Looking around the middle…");
    const start = Math.min(4000, Math.max(700, ctx.reach * 120));
    const { places, radius } = await placesAround(ctx.centre, start, vibes, signal, { enough: Math.min(36, 12 * vibes.length) });
    if (!places.length) throw new Oops("Nothing's mapped near the fair point for that. It lands somewhere pretty empty. Try another category or different start points.");
    onStatus("Timing everyone's trip…");
    const results = await scorePlaces(people, shortlist(places, ctx.centre, radius, vibes, people), signal);
    if (!results.length) throw new Oops("Couldn't work out travel times to anywhere around there.");
    return { results, ctx: { centre: ctx.centre, reach: ctx.reach, radius } };
  }
  async function widen(people, vibes, ctx, known, signal) {
    const radius = Math.min(60000, ctx.radius * 2.2), have = new Set(known.map(p => p.id));
    const found = await placesAround(ctx.centre, radius, vibes, signal, { enough: 0, maxRadius: 60000 });
    const fresh = found.places.filter(p => !have.has(p.id));
    if (!fresh.length) throw new Oops("Nothing else is mapped out that far.");
    const results = await scorePlaces(people, shortlist(fresh, ctx.centre, radius, vibes, people), signal);
    return { results, ctx: Object.assign({}, ctx, { radius }) };
  }

  return {
    VIBES, MODES, Oops, km, estimateMins, weightedMiddle, candidates, parseCoords, measure, fairness, fmtMins, sortPlaces,
    parseHours, openState, safeUrl, toPlace, dedupe, shortlist, encodeSpot, decodeSpot, photonLabel,
    clock, distinct, suggest, geocode, reverse, routeLine, search, widen,
  };
});
