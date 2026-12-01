// biome-ignore-all lint/correctness/noUnusedVariables: top-level bindings here are cross-file globals, used by the later classic scripts (see index.html load order)
"use strict";

// Element references, all mutable app state, data loading and the URL-hash
// serialization. The JS structures here are the working truth; the hash is their
// serialization (see serialize/applyState/writeUrl at the bottom). Hash keys and
// the 'zadania-settings' localStorage shape are wire format — do not rename.

const $ = id => document.getElementById(id);
const search = $("search"),
  inc = $("include"),
  incWarn = $("incWarn"),
  exc = $("exclude"),
  setsummary = $("setsummary"),
  selsummary = $("selsummary"),
  qlist = $("qlist"),
  answerkey = $("answerkey"),
  facetsEl = $("facets"),
  clearFacets = $("clearFacets"),
  clearSearch = $("clearSearch"),
  kolSel = $("kolSel"),
  selAll = $("selAll"),
  printBtn = $("printBtn"),
  printMenuBtn = $("printMenuBtn"),
  printMenu = $("printMenu"),
  printKeyBtn = $("printKeyBtn"),
  printOnlyKeyBtn = $("printOnlyKeyBtn"),
  sheetTitle = $("sheetTitle"),
  settingsBtn = $("settingsBtn"),
  settingsPop = $("settingsPop"),
  themeBtn = $("themeBtn"),
  filtersBtn = $("filtersBtn"),
  filtersBadge = $("filtersBadge"),
  snapBtn = $("snapBtn"),
  drawerClose = $("drawerClose"),
  settingsClose = $("settingsClose");
const pagers = [...document.querySelectorAll(".pager")];

// built by buildTopicFacet (render.js) inside #facets, so they don't exist until init runs;
// assigned in app.js init() after buildFacetUI — cross-file globals (no initializer → not useConst)
let topicSearchEl, topicCountEl;

// biome-ignore lint/style/useConst: DATA/INDEX/universe are reassigned by app.js init() — cross-file globals
let DATA = [],
  byHash = {},
  INDEX = {},
  universe = new Set();
let page = 1;

// Main-area view: null = the question list, else the "Statystyki" tab shown in its place
// (statsview.js). Shareable view state — hash key "widok", values = STATS_VIEWS (wire
// format); absent = the list, so every older URL opens the list. Reassigned by statsview.js —
// kept let, cross-file global.
const STATS_VIEWS = ["arkusze", "mapa", "etapy", "dzialy", "postepy", "skala"];
let statsTab = null;

// Arkusze: the grid cell clicked to pin its paper profile, "stage|woj|year" — hash key
// "arkusz" (wire format), so a shared URL opens with that profile under the grid. A hovered
// cell only shows its profile; it never reaches the URL. Reassigned by statsview.js.
let statsPinned = null;

// Eksperymenty toggles (settings popup, localStorage-persisted). showAI: reveal the AI verification
// (Weryfikacja facet + AI answers/key status), on by default. vectorPriority: figures default to the
// SVG redraw (△ then switches to PNG) instead of the reverse, on by default. The false inits here are
// placeholders — wireSettings() reads the actual defaults from the checked attributes in index.html.
// Read by renderQuestion/renderKeyEntry.
// showPrzyroda: include the przyroda-tagged questions (old śląskie format), off by default —
// update()'s gate drops them everywhere, a pasted id list included (the ⚠ idbox warning
// surfaces that).
// biome-ignore lint/style/useConst: reassigned by app.js wireSettings() — cross-file globals
let showAI = false,
  vectorPriority = false,
  showPrzyroda = false;
// Temat facet match mode: false = OR (any selected topic), true = AND (all selected topics).
// Shareable view state, so it round-trips through the URL hash (key "tmode"; absent = OR).
// reassigned by app.js (mode toggle) and restoreTopicMode below — kept let, cross-file global
let topicAnd = false;
// Temat facet presentation: "tree" (grouped by category, the default) or "flat" (a single
// list sorted by question count, descending). Device setting, own localStorage key (like
// "theme"/"snap"), read here so buildTopicFacet's first build already matches — no flash.
let topicView = "tree";
try {
  if (localStorage.getItem("topicView") === "flat") {
    topicView = "flat";
  }
} catch (_e) {
  // localStorage blocked → default tree
}
const selectedSet = new Set(); // hashes; lives outside the DOM — articles are destroyed on re-render
const scratchOverrides = new Map(); // hash -> 'half' | 'full'; per-question brudnopis override (default not stored)
const svgOverrides = new Map(); // hash -> 'png' | 'svg'; per-question figure format pin (default follows vectorPriority; cleared when the setting changes). Serialized to the hash so it survives reload/sharing.
const figSizeOverrides = new Map(); // hash -> nonzero int step; per-question figure size (CSS zoom = figZoom(step)). Default 0 not stored. Serialized to the hash (key "fs") so it survives reload/sharing.
const mentalOverrides = new Map(); // hash -> 'on' | 'off'; per-question "W pamięci" marker override, display only (the data and the pamiec facet are untouched). Serialized to the hash (keys "pt"/"pn").
const scratchMode = () => document.querySelector('input[name="pageMode"]:checked').value;

// ✓/✗ progress marks: hash -> { s: 'zrob' | 'blad', d: 'YYYY-MM-DD', n: note }. s+d and n
// are each optional (a note may outlive its mark); a record with neither is deleted. Device
// data with its own localStorage key — deliberately outside 'zadania-settings' (so tinkering
// with settings can never wipe training history) and outside the URL (sharing a sheet must
// not carry anyone's progress or notes). Marks for hashes absent from this build are kept:
// they may come back with a data update, and an import from another device must round-trip
// losslessly.
const PROGRESS_KEY = "zadania-progress";
const progressMarks = new Map();

// (Re-)read the stored marks into memory. saveProgress writes the WHOLE map, so mutating a
// stale in-memory copy would wipe whatever another tab saved since this tab loaded — every
// mutation (and the export) therefore re-syncs first, and the storage listener in app.js
// re-syncs when another tab writes. Parse before clear: a blocked/corrupt store must not
// wipe the marks this tab already holds.
function syncProgressFromStorage() {
  try {
    const stored = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}");
    progressMarks.clear();
    for (const h of Object.keys(stored)) {
      const r = progressRecord(stored[h]);
      if (r) {
        progressMarks.set(h, r);
      }
    }
  } catch (_e) {
    // localStorage blocked or corrupt → keep the current map (empty at startup)
  }
}
syncProgressFromStorage();
function saveProgress() {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(Object.fromEntries(progressMarks)));
  } catch (_e) {
    // localStorage blocked → marks won't survive a reload
  }
}

// Sheet title (the .sheet-title header + document.title). titleOverride = a user-typed title
// (sticky, wins over auto); null = derive it. lastMatched/lastUseInc cache update()'s result so a
// title edit can refresh without a re-render. See computeTitle / setTitle.
let titleOverride = null,
  lastMatched = [],
  lastUseInc = false;
const DEFAULT_TITLE = "Wszystkie zadania";

// most frequent topic leaf across the questions; ties → shortest name; capitalized. null if none tagged.
function autoTitle(qs) {
  const freq = new Map();
  for (const q of qs) {
    for (const t of q.topics || []) {
      freq.set(t, (freq.get(t) || 0) + 1);
    }
  }
  let best = null,
    bestN = 0;
  for (const [t, n] of freq) {
    if (n > bestN || (n === bestN && t.length < best.length)) {
      best = t;
      bestN = n;
    }
  }
  return best ? capitalize(best) : null;
}

// override wins; else with a pasted id list → the dominant topic; else the plain default
const computeTitle = (matched, useInc) =>
  titleOverride != null ? titleOverride : useInc ? autoTitle(matched) || "Zadania" : DEFAULT_TITLE;

// reflect the computed title into the header + tab (and the favicon mark derived from it);
// skipped mid-edit so typing isn't clobbered
function setTitle() {
  if (sheetTitle.isContentEditable) {
    return;
  }
  document.title = sheetTitle.textContent = computeTitle(lastMatched, lastUseInc);
  applyMarker();
}
const selections = {}; // facetKey -> Set<value>
for (const f of FACETS) {
  selections[f.key] = new Set();
}

// file:// blocks fetch(), so load JS-wrapped shards via <script>; http(s) fetches plain JSON
function loadData() {
  if (location.protocol === "file:") {
    window.DATA = [];
    return Promise.all(
      STAGES.map(
        s =>
          new Promise(res => {
            const el = document.createElement("script");
            el.src = `data.${s}.js`;
            el.onload = el.onerror = res; // missing shard (stage not extracted yet) = silent skip
            document.head.append(el);
          })
      )
    ).then(() => window.DATA);
  }

  // cache:'no-cache' => revalidate the shards every load (conditional GET), so a redeploy's
  // new data shows up immediately; unchanged data still 304s cheaply. Avoids stale-data confusion.
  return Promise.all(
    STAGES.map(s =>
      fetch(`data.${s}.json`, { cache: "no-cache" })
        .then(r => (r.ok ? r.json() : []))
        .catch(() => [])
    )
  ).then(a => a.flat());
}

// inverted index for faceting: facet -> value -> [hash, ...]. Built from DATA at startup
// (~1 ms for ~3k questions), which the browser holds fully in memory anyway.
function buildIndexFromData() {
  const idx = Object.fromEntries(FACETS.map(f => [f.key, {}]));
  for (const q of DATA) {
    for (const f of FACETS) {
      for (const v of f.values(q)) {
        if (v != null) {
          idx[f.key][v] ||= [];
          idx[f.key][v].push(q.hash);
        }
      }
    }
  }
  return idx;
}

// The Postęp and Notatka facets index device state (progressMarks), not the data, so their
// INDEX slices are recomputed after every mark or note change — the rest of INDEX stays
// static per session. Seeding every bucket (even empty) keeps every checkbox present from
// the first render; the Notatka rows of tags nobody has used yet are hidden instead (the
// facet itself too, until there is a first note), unless still ticked.
function rebuildProgressIndex() {
  const post = FACETS.find(x => x.key === "post"),
    uwagi = FACETS.find(x => x.key === "uwagi");
  INDEX.post = { zrob: [], blad: [], nie: [] };
  INDEX.uwagi = Object.fromEntries(uwagi.order.map(v => [v, []]));
  for (const q of DATA) {
    INDEX.post[post.values(q)[0]].push(q.hash);
    for (const v of uwagi.values(q)) {
      INDEX.uwagi[v]?.push(q.hash);
    }
  }
  syncNoteFacetRows();
}

// show the Notatka rows in use (or ticked), each group head only above a shown row, and the
// facet only once there is a note; a no-op before buildFacetUI has made the rows
function syncNoteFacetRows() {
  const box = facetsEl.querySelector('.facet[data-facet="uwagi"]');
  if (!box) {
    return;
  }
  let head = null,
    shown = false;
  for (const li of box.querySelectorAll(".facet-list > li")) {
    if (li.classList.contains("facet-group")) {
      head = li;
      head.hidden = true;
      continue;
    }
    const v = li.querySelector("input").value;
    li.hidden = !INDEX.uwagi[v].length && !selections.uwagi.has(v);
    if (!li.hidden && head) {
      head.hidden = false;
    }
    shown ||= !li.hidden;
  }
  box.hidden = !shown;
}

// the hashes of the print-selected questions, in original document order
const selectedHashes = () => DATA.filter(q => selectedSet.has(q.hash)).map(q => q.hash);

// --- URL hash <-> state. The JS structures are the working truth; the hash is their
// serialization. Written on every change (facet toggles push a history entry, everything
// else replaces — see writeUrl). Read on load and on Back/Forward (popstate). page is not
// stored. pushState/replaceState are silent (no popstate/hashchange), so writes never loop.

// split an override Map's hashes into [value === val, the rest]
function partitionByValue(map, val) {
  const yes = [],
    no = [];
  for (const [h, v] of map) {
    (v === val ? yes : no).push(h);
  }
  return [yes, no];
}

// store a hash list under `key` only when it has entries — an empty key would just bloat the URL
function putList(o, key, list) {
  if (list.length) {
    o[key] = list;
  }
}

// re-add only the hashes that still exist in the data (stale ids in a shared URL are dropped)
function restoreOverrides(map, hashes, val) {
  for (const h of hashes || []) {
    if (byHash[h]) {
      map.set(h, val);
    }
  }
}

// figure-size entries are "<hash>.<step>"; drop stale hashes and out-of-range/zero steps
function restoreFigSizes(entries) {
  for (const s of entries || []) {
    const dot = s.indexOf(".");
    const h = s.slice(0, dot),
      step = clampFigStep(parseInt(s.slice(dot + 1), 10));
    if (dot > 0 && byHash[h] && step) {
      figSizeOverrides.set(h, step);
    }
  }
}

function serialize() {
  const o = {};
  for (const f of FACETS) {
    if (selections[f.key].size) {
      o[f.key] = [...selections[f.key]];
    }
  }
  if (search.value.trim()) {
    o.q = [search.value.trim()];
  }
  const incIds = idList(inc.value);
  if (incIds.length) {
    o.inc = incIds;
  }
  const excIds = idList(exc.value);
  if (excIds.length) {
    o.exc = excIds;
  }
  if (selectedSet.size) {
    o.sel = selectedHashes();
  }

  // brudnopis overrides split by target height; defaults aren't stored (absent = follow the global setting)
  const [bh, bf] = partitionByValue(scratchOverrides, "half");
  putList(o, "bh", bh);
  putList(o, "bf", bf);

  // per-question figure format pins, split by target format (default follows the vectorPriority setting, not stored)
  const [fv, fr] = partitionByValue(svgOverrides, "svg");
  putList(o, "fr", fr);
  putList(o, "fv", fv);

  // per-question "W pamięci" marker overrides, split by direction (pt = pokaż, pn = nie pokazuj)
  const [pt, pn] = partitionByValue(mentalOverrides, "on");
  putList(o, "pt", pt);
  putList(o, "pn", pn);

  // per-question figure size steps: each entry is "<hash>.<step>" (hash is hex, so the dot is unambiguous)
  const fs = [];
  for (const [h, step] of figSizeOverrides) {
    fs.push(`${h}.${step}`);
  }
  if (fs.length) {
    o.fs = fs;
  }
  if (titleOverride != null) {
    o.title = [titleOverride]; // only the edited title; auto/default aren't stored
  }
  if (topicAnd) {
    o.tmode = ["and"]; // OR is the default and isn't stored, so old URLs load as OR
  }
  if (kolSel.value) {
    o.kol = [kolSel.value]; // "Kolejność" by Trudność; the default order isn't stored
  }
  if (statsTab) {
    o.widok = [statsTab];
  }
  if (statsTab === "arkusze" && statsPinned) {
    o.arkusz = [statsPinned];
  }
  return o;
}

// Keep the per-question overrides in step with the "Pokaż id" worksheet: when an explicit id
// list is active, an override for a question no longer on the list is dropped, so bh/bf/fr/fv never
// outlive the sheet (Maps stay == hash). No list → overrides apply globally, nothing to prune.
function pruneScratchToInclude() {
  const incIds = idList(inc.value);
  if (!incIds.length) {
    return;
  }
  const keep = new Set(incIds);
  for (const m of [scratchOverrides, svgOverrides, figSizeOverrides, mentalOverrides]) {
    for (const h of [...m.keys()]) {
      if (!keep.has(h)) {
        m.delete(h);
      }
    }
  }
}

function writeUrl(push) {
  pruneScratchToInclude();
  const h = Facets.encodeHash(serialize());
  if (h === location.hash.slice(1)) {
    return; // unchanged: don't spawn a dup history entry
  }
  history[push ? "pushState" : "replaceState"](
    null,
    "",
    h ? `#${h}` : location.pathname + location.search
  );
}

// Temat AND/OR mode from the hash (absent = OR), reflected into the toggle, then the
// parent checkboxes rederived from the leaves applyState just synced.
function restoreTopicMode(o) {
  topicAnd = (o.tmode || [])[0] === "and";
  const val = topicAnd ? "and" : "or";
  facetsEl.querySelector(`input[name="topicMode"][value="${val}"]`).checked = true;
  syncTopicParents();
}

// may this hash value be restored into a selection? Unknown/stale values are dropped so
// state matches the checkboxes that exist, and hidden facets never filter (pasted URLs
// included): Weryfikacja with AI off, the przyroda Temat leaf with przyroda off.
function restorableFacetValue(key, v) {
  if (key === "weryf" && !showAI) {
    return false;
  }
  if (key === "topic" && v === "przyroda" && !showPrzyroda) {
    return false;
  }
  return Boolean(INDEX[key]?.[v]);
}

// "Kolejność" and the main-area view from the hash; unknown values fall back to the defaults
function restoreViewState(o) {
  const kol = (o.kol || [])[0];
  kolSel.value = kol === "latwe" || kol === "trudne" ? kol : "";
  const widok = (o.widok || [])[0];
  statsTab = STATS_VIEWS.includes(widok) ? widok : null;
  statsPinned = (o.arkusz || [])[0]?.split("|").length === 3 ? o.arkusz[0] : null;
}

function applyState() {
  const o = Facets.decodeHash(location.hash.slice(1));
  for (const f of FACETS) {
    selections[f.key] = new Set((o[f.key] || []).filter(v => restorableFacetValue(f.key, v)));
  }
  facetsEl.querySelectorAll(".facet-opt input").forEach(inp => {
    inp.checked = selections[inp.closest(".facet").dataset.facet].has(inp.value);
  });
  restoreTopicMode(o);
  restoreViewState(o);
  search.value = (o.q || []).join(" ");
  inc.value = (o.inc || []).join(", ");
  exc.value = (o.exc || []).join(", ");
  selectedSet.clear();
  for (const h of o.sel || []) {
    if (byHash[h]) {
      selectedSet.add(h);
    }
  }
  scratchOverrides.clear();
  restoreOverrides(scratchOverrides, o.bh, "half");
  restoreOverrides(scratchOverrides, o.bf, "full");
  svgOverrides.clear();
  restoreOverrides(svgOverrides, o.fr, "png");
  restoreOverrides(svgOverrides, o.fv, "svg");
  figSizeOverrides.clear();
  restoreFigSizes(o.fs);
  mentalOverrides.clear();
  restoreOverrides(mentalOverrides, o.pt, "on");
  restoreOverrides(mentalOverrides, o.pn, "off");
  titleOverride = o.title && o.title[0] != null ? o.title[0] : null; // update() below reflects it via setTitle
  page = 1;
  update();
}
