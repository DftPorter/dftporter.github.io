// halfway: the interface. All the working-out lives in core.js.
(function () {
  "use strict";
  const $ = id => document.getElementById(id), L = window.L;
  const COLORS = ["#FF5E3A", "#14B88A", "#9B8CFF", "#F0A93B", "#3B9EE0", "#E0609F"];
  const MAX_PEOPLE = COLORS.length, PAGE = 12;
  const HEADLINES = [["Nobody", "drives further."], ["Let's meet", "halfway."], ["Meet me", "there."], ["Fair on", "everyone's time."], ["Split the", "drive evenly."]];
  const wide = matchMedia("(min-width:860px)"), calm = matchMedia("(prefers-reduced-motion:reduce)");

  // ───────── small helpers ─────────
  // Text always goes in as text: place names come from a public map and shared
  // links, so nothing here is ever parsed as HTML.
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const k in props || {}) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k === "style") for (const s in v) n.style.setProperty(s, v[s]);
      else n.setAttribute(k, v === true ? "" : v);
    }
    n.append(...kids.flat(Infinity).filter(k => k != null && k !== false && k !== ""));
    return n;
  }
  function icon(name, cls) {
    const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), u = document.createElementNS(ns, "use");
    s.setAttribute("class", "i " + (cls || "")); s.setAttribute("aria-hidden", "true"); u.setAttribute("href", "#i-" + name); s.append(u);
    return s;
  }
  const vibeIcon = v => el("img", { src: "./icons/" + v.toLowerCase() + ".webp", alt: "", width: 46, height: 46 });
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const isCancel = e => e && e.message === "cancelled";

  // ───────── state ─────────
  const newPerson = () => ({ name: "", text: "", lat: null, lon: null, mode: "car" });
  function loadPlan() {
    const p = store.get("hw-plan", null) || {};
    const people = (Array.isArray(p.people) ? p.people : []).slice(0, MAX_PEOPLE).filter(x => x && typeof x === "object").map(x => ({
      name: String(x.name || ""), text: String(x.text || ""), mode: HW.MODES[x.mode] ? x.mode : "car",
      lat: Number.isFinite(x.lat) ? x.lat : null, lon: Number.isFinite(x.lon) ? x.lon : null,
    }));
    while (people.length < 2) people.push(newPerson());
    const vibes = (Array.isArray(p.vibes) ? p.vibes : []).filter(v => Object.keys(HW.VIBES).includes(v));
    return { people, vibes: vibes.length ? vibes : ["Eat"] };
  }
  const S = Object.assign(loadPlan(), {
    view: "plan", when: "", results: [], ctx: null, shown: PAGE, sort: "fair", onlyOpen: false, pick: null,
    shared: null, trip: [], saved: loadSaved(), zoomed: false,
  });
  let run = null; // the AbortController of whatever is in flight

  function loadSaved() {
    const list = store.get("hw-saved", null);
    if (Array.isArray(list)) return list.filter(x => x && typeof x.name === "string");
    // The first version only remembered names.
    return Object.keys(store.get("hw-liked", {}) || {}).map(name => ({ id: "old:" + name, name, kind: "", vibe: "Eat", address: "" }));
  }
  const savePlan = () => store.set("hw-plan", { people: S.people, vibes: S.vibes });
  const located = () => S.people.filter(p => p.lat != null);
  const label = (p, i) => p.name.trim() || (i === 0 ? "You" : S.people.length > 2 ? "Friend " + i : "Friend");
  const whenDate = () => (S.when ? new Date(S.when) : null);

  // ───────── map ─────────
  const map = L.map("map", { zoomControl: false, zoomAnimation: !calm.matches });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · routes by OSRM',
  }).addTo(map);
  const lines = L.layerGroup().addTo(map), pins = L.layerGroup().addTo(map);
  const region = (navigator.language || "").split("-")[1];
  map.setView(...({ US: [[39.5, -96], 4], GB: [[53.5, -2.5], 6], CA: [[50, -95], 4], AU: [[-27, 134], 4], IE: [[53.4, -7.8], 7] }[region] || [[30, 5], 2]));

  const pin = (lat, lon, node, opts) => L.marker([lat, lon], Object.assign({ icon: L.divIcon({ className: "m", html: node, iconSize: [0, 0] }), keyboard: false }, opts)).addTo(pins);
  const startPins = list => list.forEach(({ p, name, i }) =>
    pin(p.lat, p.lon, el("div", { class: "m-start" }, el("i", { style: { background: COLORS[i] } }), el("span", {}, name)), { zIndexOffset: 500, interactive: false }));

  function fitTo(pts, maxZoom = 15) {
    if (!pts.length) return;
    const small = !wide.matches, h = map.getSize().y;
    const low = small && S.view === "results" ? Math.min(h * 0.65, $("cards").offsetHeight + (S.shared ? 50 : 125)) : 60;
    map.fitBounds(pts, { paddingTopLeft: [50, small ? (S.view === "results" && !$("far-note").hidden ? 170 : S.shared ? 260 : 120) : 80], paddingBottomRight: [70, low], maxZoom, animate: !calm.matches });
  }
  function drawPlan(fit) {
    pins.clearLayers(); lines.clearLayers();
    const list = S.people.map((p, i) => ({ p, i, name: label(p, i) })).filter(x => x.p.lat != null);
    startPins(list);
    if (list.length > 1) {
      const mid = HW.weightedMiddle(list.map(x => x.p));
      list.forEach(x => L.polyline([[x.p.lat, x.p.lon], [mid.lat, mid.lon]], { color: COLORS[x.i], weight: 3, dashArray: "1 9", interactive: false }).addTo(lines));
    }
    if (fit) fitTo(list.map(x => [x.p.lat, x.p.lon]), 13);
  }
  const keyOf = r => r.id || r.name;
  function drawResults() {
    pins.clearLayers();
    startPins(S.trip.map((p, i) => ({ p, i, name: p.label })).filter(x => x.p.lat != null));
    visible().forEach((r, i) => {
      if (keyOf(r) === S.pick) {
        pin(r.lat, r.lon, el("div", {}, el("div", { class: "m-tail" }), el("div", { class: "m-top" }, r.name)), { zIndexOffset: 1000, interactive: false });
      } else {
        pin(r.lat, r.lon, el("div", { class: "m-spot" }, el("b", {}, String(i + 1))), { zIndexOffset: 400 - i, title: r.name }).on("click", () => select(keyOf(r), true));
      }
    });
  }
  const resultPoints = () => {
    const r = picked(), pts = S.zoomed ? visible().map(x => [x.lat, x.lon]) : S.trip.filter(p => p.lat != null).map(p => [p.lat, p.lon]);
    return r ? pts.concat([[r.lat, r.lon]]) : pts;
  };

  // Real road lines for the selected spot; drawn straight and dashed for
  // cyclists and walkers, whose router can't take the extra traffic.
  const routeCache = new Map();
  let lineRun = null, lineTimer;
  function drawRoutes() {
    clearTimeout(lineTimer); if (lineRun) lineRun.abort();
    lines.clearLayers();
    const r = picked();
    if (!r) return;
    const ac = (lineRun = new AbortController());
    const draw = (pts, i, dash) => {
      if (ac.signal.aborted) return;
      L.polyline(pts, { color: "#fff", weight: 7, opacity: dash ? 0 : 0.75, interactive: false }).addTo(lines);
      L.polyline(pts, { color: COLORS[i], weight: 4, dashArray: dash ? "1 9" : null, interactive: false }).addTo(lines);
    };
    S.trip.forEach((p, i) => {
      if (p.lat == null) return;
      const straight = [[p.lat, p.lon], [r.lat, r.lon]], key = [p.lat, p.lon, r.lat, r.lon].join();
      if (p.mode !== "car") return draw(straight, i, true);
      if (routeCache.has(key)) draw(routeCache.get(key), i);
    });
    lineTimer = setTimeout(async () => {
      for (const [i, p] of S.trip.entries()) {
        const key = [p.lat, p.lon, r.lat, r.lon].join();
        if (p.lat == null || p.mode !== "car" || routeCache.has(key)) continue;
        try { const pts = await HW.routeLine(p, r, ac.signal); routeCache.set(key, pts); draw(pts, i); }
        catch (e) { if (isCancel(e)) return; draw([[p.lat, p.lon], [r.lat, r.lon]], i, true); }
      }
    }, 450);
  }

  // ───────── views ─────────
  function show(view) {
    S.view = view; document.body.dataset.view = view;
    if (view !== "results") document.body.classList.remove("is-shared");
    ["plan", "results", "saved"].forEach(v => { $("view-" + v).hidden = v !== view; });
    map.invalidateSize();
  }
  function go(view, { push = true } = {}) {
    if (push && view !== S.view) history.pushState({ view }, "", location.pathname + location.search);
    show(view);
    if (view === "plan") { planVibes(); planWhen(); drawPlan(true); }
    if (view === "saved") renderSaved();
  }
  function home() {
    stop(); if (S.shared) S.when = ""; S.shared = null;
    if (S.view !== "plan") go("plan");
  }
  addEventListener("popstate", e => {
    document.querySelectorAll("dialog[open]").forEach(d => d.close()); $("toast").hidden = true;
    stop();
    const v = (e.state && e.state.view) || "plan";
    if (v === "results" && S.results.length) { show("results"); renderResults(true); }
    else go(v === "saved" ? "saved" : "plan", { push: false });
  });
  function stop() { if (run) run.abort(); run = null; busy(""); }
  let slowTimer;
  function busy(text) {
    const was = $("busy").hidden;
    document.body.classList.toggle("is-busy", !!text); $("busy").hidden = !text; $("busy-text").textContent = text;
    if (!text) { clearTimeout(slowTimer); $("busy-slow").hidden = true; }
    else if (was) slowTimer = setTimeout(() => { $("busy-slow").hidden = false; }, 9000);
  }
  function fail(msg) { $("error").textContent = msg; $("error").hidden = !msg; if (msg) $("error").scrollIntoView({ block: "nearest" }); }

  // ───────── plan form ─────────
  function renderPeople() {
    const box = $("people"), many = S.people.length > 2;
    box.replaceChildren(...S.people.map((p, i) => personRow(p, i, many)),
      S.people.length < MAX_PEOPLE ? el("button", { type: "button", class: "add", onclick: () => {
        S.people.push(newPerson()); renderPeople(); savePlan(); box.querySelectorAll(".addr")[S.people.length - 1].focus();
      } }, icon("plus"), "Add someone else") : "");
  }
  function personRow(p, i, many) {
    const who = () => label(p, i), listId = "opts-" + i;
    let options = [], active = -1, timer, ac, resume = false;
    const list = el("ul", { class: "opts", role: "listbox", id: listId, "aria-label": "Suggestions", hidden: true });
    const addr = el("input", { class: "addr", type: "text", placeholder: "Street, postcode or place", "aria-label": "Start point for " + who(), role: "combobox",
      "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": listId, enterkeyhint: "search", autocapitalize: "words",
      oninput: () => {
        p.text = addr.value; p.lat = p.lon = null; row.classList.remove("missing"); fail(""); savePlan(); drawPlan();
        clearTimeout(timer); if (ac) ac.abort();
        const q = addr.value.trim();
        if (q.length < 3 || HW.parseCoords(q)) return close();
        timer = setTimeout(async () => {
          ac = new AbortController(); const mine = ac;
          try { const got = await HW.suggest(q, located()[0], mine.signal); if (!mine.signal.aborted && document.activeElement === addr) open(got); }
          catch (e) { if (!mine.signal.aborted) close(); } // suggestions are a bonus; the search still geocodes
        }, 260);
      },
      onkeydown: e => {
        if (list.hidden) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); mark((active + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length); }
        else if (e.key === "Enter" && active >= 0) { e.preventDefault(); choose(options[active]); }
        else if (e.key === "Escape") { e.preventDefault(); close(); }
      },
      onblur: () => { clearTimeout(timer); if (ac) ac.abort(); close(); } });
    addr.value = p.text;
    const items = () => [...list.querySelectorAll("[role=option]")];
    function open(got, question) {
      options = got; active = -1; resume = !!question;
      list.replaceChildren(question ? el("li", { class: "ask", role: "presentation" }, question) : "", ...got.map((s, k) => el("li", { role: "option", id: listId + "-" + k, "aria-selected": "false",
        onpointerdown: e => e.preventDefault(), onmouseenter: () => mark(k), onclick: () => choose(s) }, el("b", {}, s.main), s.sub && el("small", {}, s.sub))));
      list.hidden = !got.length; addr.setAttribute("aria-expanded", String(!!got.length));
    }
    function close() { list.hidden = true; active = -1; addr.setAttribute("aria-expanded", "false"); addr.removeAttribute("aria-activedescendant"); }
    function mark(k) {
      active = k; items().forEach((li, n) => li.setAttribute("aria-selected", String(n === k)));
      addr.setAttribute("aria-activedescendant", listId + "-" + k); items()[k].scrollIntoView({ block: "nearest" });
    }
    function choose(s) {
      Object.assign(p, { lat: s.lat, lon: s.lon, text: s.label }); addr.value = s.label; row.classList.remove("missing"); fail(""); savePlan(); drawPlan(true);
      const carryOn = resume; close();
      if (carryOn) return find(); // they'd already pressed the button
      const next = [...$("people").querySelectorAll(".addr")].find(x => !x.value.trim());
      if (next) next.focus(); else addr.blur();
    }
    const name = el("input", { class: "name", type: "text", placeholder: i === 0 ? "Your name" : many ? "Their name" : "Friend's name", "aria-label": "Name of person " + (i + 1), maxlength: 24, enterkeyhint: "next",
      oninput: () => { p.name = name.value; addr.setAttribute("aria-label", "Start point for " + who()); savePlan(); drawPlan(); } });
    name.value = p.name;
    const mode = el("select", { class: "mode", "aria-label": "How " + who() + " is travelling", onchange: () => { p.mode = mode.value; savePlan(); drawPlan(); } },
      Object.keys(HW.MODES).map(m => el("option", { value: m, selected: m === p.mode }, HW.MODES[m].label)));
    const side = many ? el("button", { type: "button", class: "side", "aria-label": "Remove " + who(), onclick: () => {
      S.people.splice(i, 1); renderPeople(); savePlan(); drawPlan(true);
    } }, icon("x")) : "";
    const here = i === 0 ? el("button", { type: "button", class: "side", "aria-label": "Use my location", title: "Use my location", onclick: () => locate(p, addr, here) }, icon("pin")) : "";
    const row = el("div", { class: "person", style: { "--c": COLORS[i] } }, el("span", { class: "dot" }), el("div", { class: "fields" }, el("div", { class: "row" }, name, mode), addr), here, side, list);
    row.ask = (got, question) => { addr.focus({ preventScroll: true }); open(got, question); row.scrollIntoView({ block: "start" }); };
    return row;
  }
  function locate(p, input, btn) {
    if (!navigator.geolocation) return fail("This browser won't share a location. Type an address instead.");
    btn.classList.add("wait"); fail("");
    navigator.geolocation.getCurrentPosition(async pos => {
      const lat = +pos.coords.latitude.toFixed(5), lon = +pos.coords.longitude.toFixed(5);
      const put = t => { p.text = input.value = t; savePlan(); };
      Object.assign(p, { lat, lon }); put("My location"); drawPlan(true); btn.classList.remove("wait");
      try { const a = await HW.reverse(lat, lon); if (a && p.lat === lat && p.text === "My location") put(a); } catch (e) { /* the pin is what matters */ }
    }, err => {
      btn.classList.remove("wait");
      fail(err.code === 1 ? "Location is blocked. Allow it in your browser settings, or type an address instead." : "Couldn't get your location just now. Type an address instead.");
    }, { timeout: 10000, maximumAge: 60000 });
  }
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  // Both pickers appear twice (the form, and the "Change" sheet). Each returns a
  // function that redraws it from the current value.
  function vibePicker(box, get, set) {
    box.append(...Object.keys(HW.VIBES).map(v => el("button", { type: "button", class: "chip", "data-v": v, onclick: () => {
      set(get().includes(v) ? get().filter(x => x !== v) : get().concat(v)); draw();
    } }, vibeIcon(v), v)));
    const draw = () => box.querySelectorAll(".chip").forEach(c => c.setAttribute("aria-pressed", String(get().includes(c.dataset.v))));
    draw(); return draw;
  }
  const localStamp = d => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  function evening() { const d = new Date(); if (d.getHours() >= 18) d.setDate(d.getDate() + 1); d.setHours(19, 0, 0, 0); return localStamp(d); }
  function whenPicker(box, name, get, set) {
    const radio = (v, text) => el("label", {}, el("input", { type: "radio", name: "when-" + name, value: v, onchange: () => { set(v === "now" ? "" : at.value || evening()); draw(); } }), el("span", {}, text));
    const at = el("input", { type: "datetime-local", class: "when-at", "aria-label": "Date and time", onchange: () => { set(at.value || evening()); draw(); } });
    box.append(el("div", { class: "seg", role: "radiogroup", "aria-label": "When" }, radio("now", "Now"), radio("later", "Later")), at);
    const draw = () => {
      const v = get(); at.hidden = !v; at.min = localStamp(new Date()); if (v) at.value = v;
      box.querySelectorAll("[type=radio]").forEach(r => { r.checked = (r.value === "later") === !!v; });
    };
    draw(); return draw;
  }

  // ───────── searching ─────────
  async function find(keepCentre) {
    const live = S.people.filter(p => p.text.trim());
    if (live.length < 2) {
      fail("Two start points, minimum. Otherwise you're just going out alone.");
      const rows = [...document.querySelectorAll(".person")], gap = S.people.findIndex(p => !p.text.trim());
      if (gap >= 0) { rows[gap].classList.add("missing"); rows[gap].querySelector(".addr").focus(); }
      return;
    }
    if (!S.vibes.length) return fail("Pick at least one thing to do.");
    stop(); fail("");
    const mine = (run = new AbortController()), signal = mine.signal, from = S.view;
    if (document.activeElement) document.activeElement.blur();
    try {
      let ctx = keepCentre ? S.ctx : null;
      if (!ctx) {
        busy("Finding everyone…");
        for (const p of live) {
          if (p.lat != null) continue;
          const asked = p.text.trim(), near = located()[0], found = HW.distinct(await HW.geocode(asked, near, signal), near), g = found[0];
          if (found.length > 1) {
            stop(); savePlan(); renderPeople();
            const row = document.querySelectorAll(".person")[S.people.indexOf(p)];
            row.ask(found.slice(0, 6), "Which “" + asked + "”?");
            return fail("There's more than one “" + asked + "”. Pick the right one and we'll carry on.");
          }
          if (!g) { const row = document.querySelectorAll(".person")[S.people.indexOf(p)]; if (row) row.classList.add("missing"); throw new HW.Oops("Couldn't find “" + asked + "”. Try adding a town or postcode."); }
          Object.assign(p, { lat: g.lat, lon: g.lon, text: g.label });
        }
        savePlan(); renderPeople();
        S.trip = S.people.map((p, i) => ({ lat: p.lat, lon: p.lon, mode: p.mode, label: label(p, i), given: p.name.trim() }));
        S.results = []; S.shared = null; S.pick = null; S.zoomed = false;
      }
      const going = S.trip.filter(p => p.lat != null);
      if (S.view !== "results") go("results");
      renderLoading();
      const { results, ctx: next } = await HW.search(going, S.vibes, { signal, previous: ctx, onStatus: t => { if (run === mine) busy(t); } });
      if (run !== mine) return;
      // Keep one slot per person so colours stay put if someone was left blank.
      const slots = S.trip.map((p, i) => (p.lat != null ? i : -1)).filter(i => i >= 0);
      S.results = results.map(r => Object.assign(r, { slots })); S.ctx = next; S.shown = PAGE; S.onlyOpen = false; $("only-open").checked = false; S.pick = null;
      stop(); renderResults(true);
    } catch (e) {
      if (isCancel(e) || run !== mine) return;
      stop(); console.warn("halfway:", e);
      const msg = e instanceof HW.Oops ? e.message : navigator.onLine === false ? "You're offline. Reconnect and try again." : "The free map services didn't answer in time. Worth another go.";
      if (keepCentre && from === "results") { renderEmpty(msg, "Try again", () => find(true)); return; }
      go("plan", { push: false }); history.replaceState({ view: "plan" }, ""); fail(msg);
    }
  }
  async function widen(btn) {
    btn.disabled = true; btn.textContent = "Looking further out…";
    stop(); const mine = (run = new AbortController()), base = S.ctx;
    try {
      const { results, ctx } = await HW.widen(S.trip.filter(p => p.lat != null), S.vibes, base, S.results, mine.signal);
      if (run !== mine) return;
      const slots = S.results[0].slots; run = null;
      S.ctx = ctx; S.results = S.results.concat(results.map(r => Object.assign(r, { slots }))); S.shown += PAGE;
      renderResults();
    } catch (e) {
      if (isCancel(e) || run !== mine) return;
      run = null; btn.disabled = false; btn.textContent = "Try again";
      btn.previousSibling.textContent = e instanceof HW.Oops ? e.message : "Couldn't look further out just now.";
    }
  }

  // ───────── results ─────────
  const pool = () => HW.sortPlaces(S.results, S.sort).filter(r => !S.onlyOpen || (HW.openState(r.hours, whenDate()) || {}).open);
  const visible = () => (S.shared ? [S.shared] : pool().slice(0, S.shown));
  const picked = () => visible().find(r => keyOf(r) === S.pick);
  const saved = r => S.saved.some(x => x.id === keyOf(r));

  function renderLoading() {
    $("tools").hidden = false; $("shared-note").hidden = $("far-note").hidden = true; $("count").textContent = "Looking…"; labelResults();
    $("cards").replaceChildren(...(wide.matches ? [0, 1, 2].map(() => el("div", { class: "skel" })) : []));
    pins.clearLayers(); drawPlan(true);
  }
  function renderEmpty(msg, action, fn) {
    $("count").textContent = "No spots";
    $("cards").replaceChildren(el("div", { class: "more" }, el("span", {}, msg), el("button", { type: "button", class: "ghost", onclick: fn }, action)));
    S.pick = null; drawResults(); drawRoutes();
  }
  function renderResults(fit) {
    const list = visible(), all = S.shared ? list : pool();
    $("tools").hidden = !!S.shared; $("shared-note").hidden = !S.shared;
    document.body.classList.toggle("is-shared", !!S.shared);
    labelResults(); farNote();
    if (!list.length) return renderEmpty("None of these list opening hours that fit. Plenty of places just don't publish them.", "Show all", () => { $("only-open").checked = S.onlyOpen = false; renderResults(true); });
    $("count").textContent = all.length + (all.length === 1 ? " spot" : " spots");
    if (!list.some(r => keyOf(r) === S.pick)) S.pick = keyOf(list[0]);
    const scale = Math.max(...list.map(r => Math.max(...r.mins, 1)));
    const cards = list.map((r, i) => card(r, i, scale));
    if (!S.shared) {
      const rest = all.length - list.length;
      cards.push(el("div", { class: "more" }, el("span", {}, rest > 0 ? "Further down the list, less even." : "That's everything close to the middle."),
        rest > 0 ? el("button", { type: "button", class: "ghost", onclick: () => { S.shown += PAGE; renderResults(); } }, "Show " + Math.min(rest, PAGE) + " more")
          : el("button", { type: "button", class: "ghost", onclick: e => widen(e.currentTarget) }, "Look further out")));
    }
    const box = $("cards"), x = box.scrollLeft, y = box.scrollTop;
    box.replaceChildren(...cards); box.scrollLeft = fit ? 0 : x; box.scrollTop = fit ? 0 : y;
    drawResults(); drawRoutes(); fillAddress();
    if (fit) fitTo(resultPoints());
  }
  function card(r, i, scale) {
    const open = HW.openState(r.hours, whenDate()), key = keyOf(r);
    const like = el("button", { type: "button", class: "like", "aria-label": "Save " + r.name, "aria-pressed": String(saved(r)), onclick: () => {
      toggleSave(r); like.setAttribute("aria-pressed", String(saved(r)));
    } }, icon("heart"));
    return el("article", { class: "card" + (key === S.pick ? " on" : ""), "data-key": key, style: { "--tint": HW.VIBES[r.vibe].tint } },
      el("div", { class: "strip" }, el("span", { class: "even" }, !S.shared && el("span", { class: "rank" }, String(i + 1)), HW.fairness(r.spread)), like),
      el("div", { class: "in" },
        el("div", { class: "who" }, vibeIcon(r.vibe), el("div", { style: { "min-width": 0 } },
          el("h3", {}, el("button", { type: "button", onclick: () => select(key, true) }, r.name)),
          el("p", { class: "meta" }, r.kind, " · ", el("span", { class: open ? (open.open ? "yes" : "no") : "" }, open ? open.text : "Hours not listed")))),
        el("p", { class: "extra" }, el("span", { "data-addr": true }, r.address || ""), (r.chips || []).length ? (r.address ? " · " : "") + r.chips.join(" · ") : "",
          r.website && [" · ", el("a", { href: r.website, target: "_blank", rel: "noopener noreferrer" }, "Website")]),
        el("div", { class: "trips" }, r.mins.map((m, n) => {
          const k = r.slots[n], p = S.trip[k];
          return [el("span", { class: "n" }, p.label), el("span", { class: "track", style: { "--c": COLORS[k], "--w": Math.max(4, (m / scale) * 100) } }, el("i")),
            el("span", { class: "t", title: HW.MODES[p.mode].label + (r.approx[n] ? " (estimate)" : "") }, (r.approx[n] ? "~" : "") + HW.fmtMins(m))];
        })),
        el("div", { class: "acts" }, el("a", { href: mapsLink(r), target: "_blank", rel: "noopener noreferrer" }, "Directions", icon("out")),
          el("button", { type: "button", class: "share", onclick: () => openShare(r) }, "Share this spot"))));
  }
  const mapsLink = r => "https://www.google.com/maps/dir/?api=1&destination=" + r.lat + "," + r.lon;

  function select(key, scroll) {
    const change = key !== S.pick; S.pick = key;
    const box = $("cards"); let node;
    [...box.children].forEach(c => { const on = c.dataset.key === key; c.classList.toggle("on", on); if (on) node = c; });
    if (scroll && node) {
      if (wide.matches) node.scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" });
      else box.scrollTo({ left: node.offsetLeft - (box.clientWidth - node.offsetWidth) / 2, behavior: calm.matches ? "auto" : "smooth" });
    }
    if (!change) return;
    drawResults(); drawRoutes(); fillAddress();
    const r = picked(), low = wide.matches ? 40 : box.offsetHeight + 110, pt = map.latLngToContainerPoint([r.lat, r.lon]), size = map.getSize();
    if (pt.x < 60 || pt.x > size.x - 60 || pt.y < 90 || pt.y > size.y - low) fitTo(resultPoints());
  }
  let swipe;
  $("cards").addEventListener("scroll", () => {
    if (wide.matches) return;
    clearTimeout(swipe);
    swipe = setTimeout(() => {
      const box = $("cards"), mid = box.scrollLeft + box.clientWidth / 2;
      const near = [...box.children].reduce((a, c) => { const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); return !a || d < a.d ? { c, d } : a; }, null);
      if (near && near.c.dataset.key && near.c.dataset.key !== S.pick) select(near.c.dataset.key);
    }, 120);
  }, { passive: true });

  // Many places have no address on the map, so look up the one being viewed.
  let addrTimer;
  function fillAddress() {
    clearTimeout(addrTimer);
    const r = picked();
    if (!r || r.address || r.looked) return;
    addrTimer = setTimeout(async () => {
      r.looked = true;
      try {
        r.address = await HW.reverse(r.lat, r.lon);
        const node = r.address && document.querySelector('.card[data-key="' + CSS.escape(keyOf(r)) + '"] [data-addr]');
        if (node) node.textContent = r.address + (node.nextSibling && !node.nextSibling.textContent.startsWith(" · ") ? " · " : "");
      } catch (e) { /* fine without */ }
    }, 500);
  }
  const timeOnly = d => HW.clock(d.getHours() * 60 + d.getMinutes());
  function labelResults() {
    const at = whenDate();
    $("summary-text").textContent = S.vibes.join(", ") + " · " + (at ? at.toLocaleDateString([], { weekday: "short" }) + " " + timeOnly(at) : "Now");
    $("open-label").textContent = at ? "Open at " + timeOnly(at) : "Open now";
    $("fit").querySelector("span").textContent = S.zoomed ? "Show everyone" : "Zoom to spots";
  }
  // A huge trip usually means a start point matched the wrong town.
  function farNote() {
    const best = !S.shared && S.results.length && HW.sortPlaces(S.results)[0], far = best && best.mean > 150;
    $("far-note").hidden = !far;
    if (far) $("far-note").replaceChildren(el("p", {}, el("b", {}, "That's about " + HW.fmtMins(best.mean) + " each."), " Are these right? " + S.people.filter(p => p.lat != null).map(p => p.text).join(" and ") + "."),
      el("button", { type: "button", onclick: home }, "Edit"));
  }
  const draft = { vibes: [], when: "" };
  let draftVibes, draftWhen;
  function openChange() {
    draft.vibes = S.vibes; draft.when = S.when; $("change-error").hidden = true;
    if (!draftVibes) {
      draftVibes = vibePicker($("change-vibes"), () => draft.vibes, v => { draft.vibes = v; $("change-error").hidden = true; });
      draftWhen = whenPicker($("change-when"), "change", () => draft.when, v => { draft.when = v; });
    }
    draftVibes(); draftWhen(); $("change").showModal();
  }
  function applyChange(e) {
    e.preventDefault();
    if (!draft.vibes.length) { $("change-error").textContent = "Pick at least one thing to do."; $("change-error").hidden = false; return; }
    const again = !sameSet(draft.vibes, S.vibes) || !S.results.length;
    S.vibes = draft.vibes; S.when = draft.when; savePlan(); $("change").close();
    if (again) find(true); else { S.pick = null; renderResults(true); }
  }

  // ───────── saved ─────────
  function toggleSave(r) {
    const id = keyOf(r);
    S.saved = S.saved.some(x => x.id === id) ? S.saved.filter(x => x.id !== id)
      : [{ id, name: r.name, kind: r.kind, vibe: r.vibe, address: r.address, lat: r.lat, lon: r.lon }].concat(S.saved);
    store.set("hw-saved", S.saved); countSaved();
    if (S.view === "results") saved(r) ? toast("Saved", "View saved", () => go("saved")) : toast("Removed from saved");
  }
  const countSaved = () => { $("saved-count").textContent = $("saved-count-2").textContent = S.saved.length || ""; };
  let toastTimer;
  function toast(text, action, fn) {
    clearTimeout(toastTimer);
    $("toast").replaceChildren(el("span", {}, text), action ? el("button", { type: "button", onclick: () => { $("toast").hidden = true; fn(); } }, action) : "");
    $("toast").hidden = false; toastTimer = setTimeout(() => { $("toast").hidden = true; }, 4500);
  }
  function renderSaved() {
    $("saved-list").replaceChildren(...(S.saved.length ? S.saved.map(r => el("li", { class: "keep", style: { "--tint": (HW.VIBES[r.vibe] || HW.VIBES.Eat).tint } },
      vibeIcon(HW.VIBES[r.vibe] ? r.vibe : "Eat"),
      el("div", {}, el("h3", {}, r.name), el("p", {}, [r.kind, r.address].filter(Boolean).join(" · ") || "Saved earlier"),
        el("p", {}, el("a", { href: r.lat != null ? mapsLink(r) : "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(r.name), target: "_blank", rel: "noopener noreferrer" }, r.lat != null ? "Directions" : "Find on map"))),
      el("button", { type: "button", class: "side", "aria-label": "Remove " + r.name, onclick: () => { toggleSave(r); renderSaved(); } }, icon("x"))))
      : [el("li", { class: "empty" }, "Nothing saved yet. Tap the heart on a spot to keep it here.")]));
    pins.clearLayers(); lines.clearLayers();
    const on = S.saved.filter(r => r.lat != null);
    on.forEach(r => pin(r.lat, r.lon, el("div", {}, el("div", { class: "m-tail" }), el("div", { class: "m-top" }, r.name)), { interactive: false }));
    fitTo(on.map(r => [r.lat, r.lon]), 14);
  }

  // ───────── sharing ─────────
  function openShare(r) {
    const n = r.mins.length;
    // Written from the sender's side: "you" on their screen is "me" in the message.
    const trips = r.mins.map((m, k) => { const p = S.trip[r.slots[k]]; return { mins: m, mode: p.mode, given: p.given, mine: r.slots[k] === 0, label: p.label }; });
    const who = t => t.given || (S.shared ? t.label : t.mine ? "me" : n === 2 ? "you" : t.label);
    const at = whenDate(), day = at && at.toLocaleString([], { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
    const canLink = location.protocol === "https:";
    const link = canLink ? location.origin + location.pathname + "#s=" + HW.encodeSpot(Object.assign({}, r, { when: S.when,
      trips: trips.map(t => ({ name: t.given || (S.shared ? t.label : t.mine ? "Your friend" : n === 2 ? "You" : t.label), mins: t.mins, mode: t.mode })) }))
      : "https://www.google.com/maps/search/?api=1&query=" + r.lat + "," + r.lon;
    const verb = { car: "", bike: " by bike", foot: " on foot" };
    $("share-text").value = ["Let's meet halfway at " + r.name + (r.kind ? " (" + r.kind.toLowerCase() + ")" : "") + (day ? ", " + day : "") + ".", r.address,
      "Travel times: " + trips.map(t => who(t) + " " + HW.fmtMins(t.mins) + verb[t.mode]).join(", ") + ". " + HW.fairness(r.spread) + ".", link].filter(Boolean).join("\n");
    $("share-title").textContent = n === 2 && S.trip[1] && S.trip[1].given && !S.shared ? "Propose it to " + S.trip[1].given : n > 2 ? "Propose it to the group" : "Propose it";
    $("share-copy").textContent = "Copy message"; $("share-native").hidden = !navigator.share;
    $("share").showModal(); $("share-copy").focus();
  }
  async function copy() {
    const box = $("share-text"); let ok = false;
    try { await navigator.clipboard.writeText(box.value); ok = true; } catch (e) { box.select(); try { ok = document.execCommand("copy"); } catch (e2) { /* below */ } }
    $("share-copy").textContent = ok ? "Copied" : "Select the text and copy it";
    setTimeout(() => { $("share-copy").textContent = "Copy message"; }, 2200);
  }
  function openShared() {
    const m = location.hash.match(/^#s=([\w-]+)$/), s = m && HW.decodeSpot(m[1]);
    if (!s) return false;
    stop();
    S.trip = s.trips.map(t => ({ label: t.name, given: t.name, mode: t.mode, lat: null, lon: null }));
    const mins = s.trips.map(t => t.mins);
    S.shared = Object.assign(s, mins.length ? HW.measure(mins) : { spread: 0 }, { id: "s" + s.lat + "," + s.lon, mins, approx: [], slots: mins.map((_, i) => i), chips: [] });
    S.when = s.when; S.results = []; S.ctx = null; S.pick = S.shared.id;
    const at = whenDate();
    $("shared-note").replaceChildren(el("div", {},
      el("h2", {}, "You're invited to meet here"), at && el("p", { class: "at" }, at.toLocaleString([], { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })),
      el("p", {}, "halfway finds places that are a similar trip for everyone. " + (mins.length ? "The bars show how long each person would travel." : ""))),
      el("button", { type: "button", onclick: home }, "Plan your own meetup"));
    show("results"); renderResults(true);
    return true;
  }

  // ───────── wiring ─────────
  $("plan").addEventListener("submit", e => { e.preventDefault(); find(); });
  $("home").onclick = home; $("back").onclick = home;
  $("saved-back").onclick = () => history.back();
  $("open-saved").onclick = () => { stop(); go("saved"); };
  $("cancel").onclick = () => { stop(); if (S.results.length) renderResults(true); else home(); };
  $("fit").onclick = () => { S.zoomed = !S.zoomed; labelResults(); fitTo(resultPoints()); };
  $("open-saved-2").onclick = $("open-saved").onclick;
  $("summary").onclick = openChange; $("change-form").onsubmit = applyChange;
  $("only-open").onchange = e => { S.onlyOpen = e.target.checked; S.pick = null; renderResults(true); };
  document.querySelectorAll("[name=sort]").forEach(r => { r.onchange = () => { S.sort = r.value; S.pick = null; renderResults(true); }; });
  document.querySelectorAll("dialog").forEach(d => {
    d.addEventListener("click", e => { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
  });
  $("share-copy").onclick = copy;
  $("share-native").onclick = () => navigator.share({ text: $("share-text").value }).catch(() => {});
  addEventListener("hashchange", openShared);
  wide.addEventListener("change", () => { map.invalidateSize(); if (S.view === "results") { const k = S.pick; fitTo(resultPoints()); select(k, true); } else if (S.view === "plan") drawPlan(true); });

  const turn = (store.get("hw-head", -1) + 1) % HEADLINES.length || 0;
  store.set("hw-head", turn);
  $("headline").append(...HEADLINES[turn].map(t => el("span", {}, t)));
  renderPeople(); countSaved(); labelResults();
  const planVibes = vibePicker($("plan-vibes"), () => S.vibes, v => { S.vibes = v; fail(""); savePlan(); });
  const planWhen = whenPicker($("plan-when"), "plan", () => S.when, v => { S.when = v; });
  if (!openShared()) { history.replaceState({ view: "plan" }, ""); drawPlan(true); }

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("./sw.js").catch(() => {});
})();
