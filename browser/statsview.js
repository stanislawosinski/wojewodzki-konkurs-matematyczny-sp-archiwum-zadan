// biome-ignore-all lint/correctness/noUnusedVariables: top-level bindings here are cross-file globals, used by the later classic scripts (see index.html load order)
"use strict";

// The "Statystyki" view: shown in the main area in place of the question list (the
// Zadania / Statystyki switch in the topbar; hash key "widok", see statsTab in state.js).
// Trudność aggregated over the CURRENT view (lastMatched — the sidebar filters, the search, or
// a "Pokaż id" worksheet), re-rendered by update() on every filter change. It has no filters
// of its own: the sidebar stays live next to it, and clicking a tile / row / bar narrows the
// sidebar filters (a pushed history entry, so Back returns) while staying here. Colours and
// ranks are measured against the whole bank, so narrowing never repaints a paper. The numbers
// come from difficulty.js (pure, node-tested); this file only draws them, as hand-made SVG or
// flex bars — the app has no runtime dependencies.

const statsBody = $("statsView");
const STAGE_NAMES = { szkolny: "szkolny", rejonowy: "rejonowy", wojewodzki: "wojewódzki" };
const STATS_TABS = [
  ["arkusze", "Arkusze"],
  ["mapa", "Mapa"],
  ["dzialy", "Działy"],
  ["postepy", "Moje postępy"],
  ["skala", "Jak czytać"]
];

// tile-map layout: [column, row, official two-letter code], roughly where each voivodeship
// sits on the map — a 4×4 grid needs no border geometry and keeps every tile the same size
const WOJ_TILES = {
  zachodniopomorskie: [0, 0, "ZP"],
  pomorskie: [1, 0, "PM"],
  "warminsko-mazurskie": [2, 0, "WN"],
  podlaskie: [3, 0, "PD"],
  lubuskie: [0, 1, "LB"],
  wielkopolskie: [1, 1, "WP"],
  "kujawsko-pomorskie": [2, 1, "KP"],
  mazowieckie: [3, 1, "MZ"],
  dolnoslaskie: [0, 2, "DS"],
  lodzkie: [1, 2, "LD"],
  swietokrzyskie: [2, 2, "SK"],
  lubelskie: [3, 2, "LU"],
  opolskie: [0, 3, "OP"],
  slaskie: [1, 3, "SL"],
  malopolskie: [2, 3, "MA"],
  podkarpackie: [3, 3, "PK"]
};

// in-memory detail state (stage, opened cell, map years): survives switching to the list and
// back within a session, not a reload; the tab itself is statsTab (URL)
const statsUi = { stage: null, cell: null, from: null, to: null };

// papers over the whole bank: the fixed yardstick for every colour and "harder than X%"
let bankPapersCache = null;
const bankPapers = () => {
  bankPapersCache ||= Difficulty.papers(DATA);
  return bankPapersCache;
};

const shortYear = y => y.replace(/^\d\d(\d\d)\/\d\d(\d\d)$/, "$1/$2"); // 2009/2010 → 09/10
const pct = x => `${Math.round(x * 100)}%`;

// diverging fill for a position t in -1..1 (easier ↔ harder), mixed in CSS so the light and
// dark themes each use their own poles and neutral midpoint (see the --div-* tokens)
const divFill = t =>
  `fill:color-mix(in oklch, var(${t < 0 ? "--div-lo" : "--div-hi"}) ${Math.round(Math.abs(t) * 100)}%, var(--div-mid))`;

const levelSummary = levels =>
  levels
    .map((n, i) => (n ? `${n} ${TRUD_LABELS[i + 1].toLowerCase()}` : ""))
    .filter(Boolean)
    .join(", ");

// stages present among the view's judged papers, in STAGES order; keeps the chosen one if
// it is still there, else the current etap filter, else the one with the most papers
function pickStage(ps) {
  const present = STAGES.filter(s => ps.some(p => p.stage === s && p.w != null));
  if (!present.includes(statsUi.stage)) {
    const count = s => ps.filter(p => p.stage === s).length;
    statsUi.stage = [...present].sort((a, b) => count(b) - count(a))[0] || null;
  }
  return present;
}

function stageTabsHtml(present) {
  return `<div class="st-seg" role="group" aria-label="Etap">${present
    .map(
      s =>
        `<button type="button" data-stage="${s}"${s === statsUi.stage ? ' aria-pressed="true"' : ""}>${STAGE_NAMES[s]}</button>`
    )
    .join("")}</div>`;
}

const legendHtml = (lo, hi) =>
  `<div class="st-legend"><span>${lo}</span><span class="st-ramp" aria-hidden="true"></span><span>${hi}</span>` +
  '<span class="st-swatch empty" aria-hidden="true"></span><span>brak arkusza w archiwum</span></div>';

// --- Arkusze: voivodeship × year grid for one stage; a cell opens the paper profile ---------
function gridHtml(ps) {
  const present = pickStage(ps);
  if (!statsUi.stage) {
    return '<p class="st-empty">Brak ocenionych zadań w tym widoku.</p>';
  }
  const g = Difficulty.grid(ps, statsUi.stage, bankPapers());
  const LW = 150,
    CW = 34,
    CH = 22,
    HEAD = 24;
  const w = LW + g.years.length * CW,
    h = HEAD + g.wojs.length * CH;
  const head = g.years
    .map(
      (y, i) =>
        `<text class="st-axis" x="${LW + i * CW + CW / 2 - 1}" y="15" text-anchor="middle">${esc(shortYear(y))}</text>`
    )
    .join("");
  const rows = g.wojs
    .map((woj, r) => {
      const y = HEAD + r * CH;
      const cells = g.years
        .map((yr, c) => {
          const x = LW + c * CW;
          const list = g.cells.get(`${woj}|${yr}`);
          if (!list) {
            return `<rect class="st-cell empty" x="${x}" y="${y}" width="${CW - 2}" height="${CH - 2}" rx="3"/>`;
          }
          const wm = list.reduce((s, p) => s + p.w, 0) / list.length;
          const tip = list
            .map(
              p =>
                `${p.woj} ${p.year}${list.length > 1 ? ` (${p.school})` : ""}: ${p.qs.length} zadań, trudniejszy niż ${pct(g.rank(p.w))} arkuszy etapu ${STAGE_GENITIVE[p.stage]} w archiwum`
            )
            .join("\n");
          return `<rect class="st-cell" data-cell="${esc(`${woj}|${yr}`)}" x="${x}" y="${y}" width="${CW - 2}" height="${CH - 2}" rx="3" style="${divFill(g.t(wm))}"><title>${esc(`${tip}\nkliknij, aby zobaczyć profil arkusza`)}</title></rect>`;
        })
        .join("");
      return `<text class="st-label" x="${LW - 8}" y="${y + CH / 2 + 3}" text-anchor="end">${esc(woj)}</text>${cells}`;
    })
    .join("");
  return (
    stageTabsHtml(present) +
    '<p class="st-note">Kolor arkusza: średnia trudność jego zadań ważona punktami, na tle wszystkich arkuszy tego etapu w archiwum — zawężanie filtrów nie zmienia kolorów. Kliknij komórkę, aby zobaczyć profil arkusza.</p>' +
    `<div class="st-scroll"><svg class="st-svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Trudność arkuszy: województwa i lata">${head}${rows}</svg></div>` +
    legendHtml("łatwiejszy", "trudniejszy")
  );
}

// --- profile of the paper(s) behind one grid cell -------------------------------------------
function profileHtml(ps) {
  const [woj, year] = statsUi.cell.split("|");
  const list = ps.filter(
    p => p.woj === woj && p.year === year && p.stage === statsUi.stage && p.w != null
  );
  const bankWs = bankPapers()
    .filter(p => p.stage === statsUi.stage && p.w != null)
    .map(p => p.w);
  const back = '<button type="button" class="st-back" data-act="back">← wróć do tabeli</button>';
  return (
    back +
    list
      .map(p => {
        const viewNote =
          p.qs.length < bankPapers().find(b => b.key === p.key).qs.length
            ? `<p class="st-note">Widok zawiera ${p.qs.length} zadań tego arkusza — profil i ocena dotyczą tylko ich.</p>`
            : "";
        return (
          `<h3>${esc(p.woj)} · ${esc(p.year)} · etap ${esc(STAGE_NAMES[p.stage])}${p.school === "gimnazjum" ? " · gimnazjum" : ""}</h3>` +
          `<p>${p.qs.length} zadań, ${p.points} pkt · trudniejszy niż ${pct(Difficulty.rankAmong(p.w, bankWs))} arkuszy etapu ${esc(STAGE_GENITIVE[p.stage])} w archiwum</p>` +
          `<p class="st-note">${esc(levelSummary(p.levels))}</p>` +
          viewNote +
          paperBarsHtml(p) +
          `<button type="button" class="st-open" data-open="${esc(p.key)}">Pokaż ten arkusz</button>`
        );
      })
      .join('<hr class="st-hr">')
  );
}

// one bar per question in paper order: height = trud_pct, colour = level
function paperBarsHtml(p) {
  const BW = 24,
    H = 110,
    w = p.qs.length * BW + 4;
  const bars = p.qs
    .map((q, i) => {
      const x = 2 + i * BW;
      const label = `<text class="st-axis" x="${x + (BW - 4) / 2}" y="${H + 14}" text-anchor="middle">${esc(String(q.number))}</text>`;
      const l = Facets.difficultyLevel(q.trud_pct);
      if (!l) {
        return `<rect class="st-cell empty" x="${x}" y="${H - 6}" width="${BW - 4}" height="6" rx="2"><title>Zad. ${esc(String(q.number))}: bez oceny</title></rect>${label}`;
      }
      const bh = Math.max(3, q.trud_pct * H);
      return `<rect x="${x}" y="${H - bh}" width="${BW - 4}" height="${bh}" rx="3" style="fill:var(--lv${l})"><title>${esc(`Zad. ${q.number} (${q.points} pkt): ${TRUD_LABELS[l].toLowerCase()}, trudniejsze niż ${pct(q.trud_pct)} zadań w archiwum`)}</title></rect>${label}`;
    })
    .join("");
  return `<div class="st-scroll"><svg class="st-svg" width="${w}" height="${H + 20}" viewBox="0 0 ${w} ${H + 20}" role="img" aria-label="Trudność kolejnych zadań arkusza">${bars}</svg></div>`;
}

// --- Mapa: per-voivodeship mean paper difficulty over a year range --------------------------
function mapHtml(ps) {
  const present = pickStage(ps);
  if (!statsUi.stage) {
    return '<p class="st-empty">Brak ocenionych zadań w tym widoku.</p>';
  }
  const years = [
    ...new Set(ps.filter(p => p.stage === statsUi.stage && p.w != null).map(p => p.year))
  ].sort();

  // default window 2019/20 onwards: from then on (almost) every voivodeship is in the bank
  if (!years.includes(statsUi.from)) {
    statsUi.from = years.find(y => y >= "2019/2020") || years[0];
  }
  if (!years.includes(statsUi.to) || statsUi.to < statsUi.from) {
    statsUi.to = years[years.length - 1];
  }
  const opts = sel =>
    years.map(y => `<option${y === sel ? " selected" : ""}>${esc(y)}</option>`).join("");
  const rows = new Map(
    Difficulty.byWoj(ps, statsUi.stage, statsUi.from, statsUi.to, bankPapers()).map(r => [r.woj, r])
  );
  const TW = 92,
    TH = 60,
    G = 6;
  const tiles = Object.entries(WOJ_TILES)
    .map(([woj, [c, r, code]]) => {
      const x = c * (TW + G),
        y = r * (TH + G),
        row = rows.get(woj);
      const label = `<text class="st-tile-code" x="${x + TW / 2}" y="${y + 27}" text-anchor="middle">${code}</text><text class="st-tile-n" x="${x + TW / 2}" y="${y + 45}" text-anchor="middle">${row ? `${row.n} ark.` : "brak"}</text>`;
      if (!row) {
        return `<rect class="st-cell empty" x="${x}" y="${y}" width="${TW}" height="${TH}" rx="6"><title>${esc(woj)}: brak arkuszy w tym zakresie</title></rect>${label}`;
      }
      // strongly coloured tiles need light ink to stay readable
      const ink = Math.abs(row.t) > 0.55 ? " st-ink-light" : "";
      return `<g class="st-tile${ink}" data-woj="${esc(woj)}"><rect x="${x}" y="${y}" width="${TW}" height="${TH}" rx="6" style="${divFill(row.t)}"/>${label}<title>${esc(`${woj}: ${row.place}. najtrudniejsze z ${Object.keys(WOJ_TILES).length} w archiwum w tych latach (${row.n} arkuszy w widoku)\nkliknij, aby pokazać zadania z tego województwa`)}</title></g>`;
    })
    .join("");
  const W = 4 * TW + 3 * G,
    H = 4 * TH + 3 * G;
  return (
    stageTabsHtml(present) +
    `<div class="st-range">Lata: <select data-range="from" aria-label="Od roku">${opts(statsUi.from)}</select> – <select data-range="to" aria-label="Do roku">${opts(statsUi.to)}</select></div>` +
    '<p class="st-note">Średnia trudność arkuszy województwa na tle wszystkich województw w archiwum w tym samym zakresie lat. Porównuj te same lata: archiwum obejmuje 2 województwa w 2009/10, a 15–16 dopiero od 2019/20. Kliknij województwo, aby zawęzić do niego filtry.</p>' +
    `<svg class="st-svg st-map" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trudność arkuszy według województw">${tiles}</svg>` +
    legendHtml("łatwiejsze", "trudniejsze")
  );
}

// --- Działy: level distribution per catalog category, hardest first -------------------------
const levelBar = levels => {
  const n = levels.reduce((s, x) => s + x, 0);
  return `<span class="st-bar">${levels
    .map((c, i) =>
      c
        ? `<span style="flex:${c};background:var(--lv${i + 1})" title="${esc(`${TRUD_LABELS[i + 1]}: ${c} z ${n}`)}"></span>`
        : ""
    )
    .join("")}</span>`;
};
const levelLegend = () =>
  `<div class="st-legend">${[1, 2, 3, 4, 5]
    .map(
      l =>
        `<span class="st-swatch" style="background:var(--lv${l})" aria-hidden="true"></span><span>${TRUD_LABELS[l]}</span>`
    )
    .join("")}</div>`;

function topicsHtml(qs) {
  const rows = Difficulty.topicRows(qs, CATALOG);
  if (!rows.length) {
    return '<p class="st-empty">Brak ocenionych zadań z tematem w tym widoku.</p>';
  }
  return (
    '<p class="st-note">Udział poziomów trudności w każdym dziale, od najtrudniejszego (średnio). Kliknij dział, aby zawęzić do niego filtry.</p>' +
    levelLegend() +
    `<div class="st-rows">${rows
      .map(
        r =>
          `<button type="button" class="st-row" data-cat="${esc(r.cat)}"><span class="st-row-label">${esc(r.cat)}</span><span class="st-row-n">${r.n}</span>${levelBar(r.levels)}</button>`
      )
      .join("")}</div>`
  );
}

// --- Moje postępy: ✓ / ✗ / unmarked per level ----------------------------------------------
function progressHtml(qs) {
  const rows = Difficulty.progressByLevel(qs, q =>
    Facets.progressStatus(q.hash, q.dup, progressMarks)
  );
  const marked = rows.reduce((s, r) => s + r.zrob + r.blad, 0);
  const seg = (r, key, cls, label) =>
    // the bar is ✓ vs ✗ among the marked ones only: next to ~1500 unmarked questions per
    // level, a pupil's few dozen marks would shrink to a sliver
    r[key]
      ? `<button type="button" class="${cls}" style="flex:${r[key]}" data-level="${r.level}" data-post="${key}" title="${esc(`${TRUD_LABELS[r.level]}: ${label} ${r[key]} — kliknij, aby je pokazać`)}"></button>`
      : "";
  return (
    '<p class="st-note">Twoje oznaczenia ✓ / ✗ według poziomu trudności (z tej przeglądarki): pasek pokazuje, jaka część oznaczonych zadań jest zrobiona. Kliknij fragment paska albo „do zrobienia”, aby zawęzić do nich filtry.</p>' +
    (marked
      ? ""
      : '<p class="st-empty">W tym widoku nie ma jeszcze oznaczonych zadań — przycisk ✓ przy zadaniu oznacza je jako zrobione (drugi klik: ✗ do poprawy).</p>') +
    '<div class="st-legend"><span class="st-swatch" style="background:var(--st-ok)"></span><span>✓ zrobione</span><span class="st-swatch" style="background:var(--st-bad)"></span><span>✗ do poprawy</span></div>' +
    `<div class="st-rows">${rows
      .map(r => {
        const done = r.zrob + r.blad;
        const bar = done
          ? `${seg(r, "zrob", "ok", "zrobione")}${seg(r, "blad", "bad", "do poprawy")}`
          : '<span class="none" style="flex:1"></span>';
        return (
          `<div class="st-row st-prow"><span class="st-row-label">${TRUD_LABELS[r.level]}</span>` +
          `<span class="st-bar">${bar}</span>` +
          `<span class="st-row-n">${done ? `${pct(r.zrob / done)} zrobionych · ` : ""}✓ ${r.zrob} · ✗ ${r.blad} · ` +
          `<button type="button" class="st-link" data-level="${r.level}" data-post="nie">do zrobienia: ${r.nie}</button></span></div>`
        );
      })
      .join("")}</div>`
  );
}

const SCALE_HTML = `
<p><b>Skąd się bierze trudność.</b> Każde zadanie z archiwum AI (Claude Opus) porównało z innymi:
sędziowie dostawali piątki zadań bez informacji o arkuszu, etapie i roku i układali je od
najtrudniejszego. Z ponad 150 tysięcy takich porównań powstała jedna wspólna skala.</p>
<p><b>Kryterium.</b> Jak często silny, dobrze przygotowany uczeń klas 7–8 nie zdobędzie za zadanie
kompletu punktów — przez brak pomysłu, pułapkę w rachunku, haczyk czy wymóg uzasadnienia. Liczba
punktów zadania nie była kryterium.</p>
<p><b>Poziomy 1–5</b> to piąte części całego archiwum: „bardzo trudne” to najtrudniejsze 20% zadań.
Dlatego w całym archiwum każdego poziomu jest tyle samo.</p>
<p><b>Czego to nie mówi.</b> To kolejność trudności, nie szansa na rozwiązanie ani przewidywany wynik.
Uczeń odniesienia zna materiał wszystkich etapów, więc zadania szkolne wymagające materiału z
późniejszych etapów wychodzą trochę za łatwe dla kogoś, kto go jeszcze nie przerabiał. Bardzo
bliskie wartości to szum — dwa zadania z sąsiednich poziomów mogą być równie trudne.</p>
<p><b>Trudność arkusza</b> to średnia trudność jego zadań ważona punktami, żeby wiele krótkich
zadań zamkniętych nie przeważyło kilku otwartych, które decydują o wyniku.</p>`;

// Called at the end of every update(): flips the main area between the list and the stats
// and, in stats mode, redraws them for the new lastMatched. The list itself keeps rendering
// underneath (hidden on screen only), so "Drukuj" prints the questions in either mode.
function renderStatsView() {
  document.body.classList.toggle("stats-mode", Boolean(statsTab));
  statsBody.hidden = !statsTab;
  $("viewList").setAttribute("aria-pressed", String(!statsTab));
  $("viewStats").setAttribute("aria-pressed", String(Boolean(statsTab)));
  if (!statsTab) {
    return;
  }
  const qs = lastMatched;
  const ps = Difficulty.papers(qs);
  const tabs = STATS_TABS.map(
    ([k, label]) =>
      `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === statsTab}">${label}</button>`
  ).join("");
  const views = {
    arkusze: () => (statsUi.cell ? profileHtml(ps) : gridHtml(ps)),
    mapa: () => mapHtml(ps),
    dzialy: () => topicsHtml(qs),
    postepy: () => progressHtml(qs),
    skala: () => SCALE_HTML
  };
  statsBody.innerHTML =
    '<h2 id="statsTitle">Trudność zadań</h2>' +
    `<p class="st-scope">Liczone dla ${qs.length} ${pluralQuestions(qs.length)} z bieżących filtrów. ` +
    `<button type="button" class="st-link" data-act="list">Pokaż te zadania</button></p>` +
    `<div class="st-tabs" role="tablist">${tabs}</div><div class="st-view">${views[statsTab]()}</div>`;
}

// switch the main area: null = the list, else a stats tab (a pushed history entry)
function setView(tab) {
  statsTab = tab;
  statsUi.cell = null;
  writeUrl(true);
  update();
  scrollTo(0, 0);
}

// apply a whole new state (a pushed history entry); applyState re-renders through update()
function statsGo(o) {
  history.pushState(null, "", `#${Facets.encodeHash(o)}`);
  applyState();
}

// "Pokaż ten arkusz": the paper's own woj + year + stage (+ school type, which tells a
// primary and a gimnazjum paper of the same year apart), in the list; replaces the filters
function openPaper(key) {
  const p = bankPapers().find(b => b.key === key);
  const twin = bankPapers().some(
    b => b.key !== key && b.woj === p.woj && b.year === p.year && b.stage === p.stage
  );
  statsGo({
    woj: [p.woj],
    year: [p.year],
    etap: [p.stage],
    ...(twin ? { school: [p.school] } : {})
  });
  scrollTo(0, 0);
}

// narrow the current view by one more facet; everything else is kept, the stats tab included
function statsNarrow(patch) {
  const o = { ...serialize(), ...patch };
  if (patch.topic) {
    delete o.tmode; // a category = its leaves OR-ed
  }
  statsGo(o);
}

// one delegate for every control inside the stats view
function onStatsClick(e) {
  const t = e.target.closest(
    "[data-tab], [data-stage], [data-cell], [data-act], [data-open], .st-tile, [data-cat], [data-post]"
  );
  if (!t) {
    return;
  }
  if (t.dataset.tab) {
    statsTab = t.dataset.tab;
    statsUi.cell = null;
    writeUrl(false); // tabs within the view replace, like the other non-filter state
  } else if (t.dataset.act === "list") {
    return setView(null);
  } else if (t.dataset.stage) {
    statsUi.stage = t.dataset.stage;
  } else if (t.dataset.cell) {
    statsUi.cell = t.dataset.cell;
  } else if (t.dataset.act === "back") {
    statsUi.cell = null;
  } else if (t.dataset.open) {
    return openPaper(t.dataset.open);
  } else if (t.dataset.woj) {
    return statsNarrow({ woj: [t.dataset.woj] });
  } else if (t.dataset.cat) {
    const leaves = (CATALOG.find(([c]) => c === t.dataset.cat) || [null, []])[1];
    return statsNarrow({ topic: leaves.filter(l => INDEX.topic?.[l]) });
  } else if (t.dataset.post) {
    return statsNarrow({ trud: [t.dataset.level], post: [t.dataset.post] });
  }
  renderStatsView();
}

function wireStats() {
  $("viewList").onclick = () => statsTab && setView(null);
  $("viewStats").onclick = () => statsTab || setView("arkusze");
  statsBody.addEventListener("click", onStatsClick);
  statsBody.addEventListener("change", e => {
    const r = e.target.dataset.range;
    if (r) {
      statsUi[r] = e.target.value;
      renderStatsView();
    }
  });
}
