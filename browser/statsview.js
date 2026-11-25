// biome-ignore-all lint/correctness/noUnusedVariables: top-level bindings here are cross-file globals, used by the later classic scripts (see index.html load order)
"use strict";

// The "Statystyki" view: shown in the main area in place of the question list (the
// Zadania / Statystyki switch in the topbar; hash key "widok", see statsTab in state.js).
// Trudność aggregated over the CURRENT view (lastMatched — the sidebar filters, the search, or
// a "Pokaż id" worksheet), re-rendered by update() on every filter change. It has no filters
// of its own: the sidebar stays live next to it, and clicking a map region / row / bar narrows the
// sidebar filters (a pushed history entry, so Back returns) while staying here. Colours and
// ranks are measured against the whole bank, so a filter that only drops whole papers (woj,
// year, etap) never repaints the rest; one that drops some of a paper's questions (topic,
// difficulty, type…) does, as the paper's mean is then taken over what is left. The numbers
// come from difficulty.js (pure, node-tested); this file only draws them, as hand-made SVG or
// flex bars — the app has no runtime dependencies.

const statsBody = $("statsView");
const STAGE_NAMES = { szkolny: "szkolny", rejonowy: "rejonowy", wojewodzki: "wojewódzki" };

// [hash value, label, icon]: the icons are inline SVG paths in a 16×16 box, the same idiom as
// the Zadania / Statystyki switch in index.html
const STATS_TABS = [
  [
    "arkusze",
    "Arkusze",
    '<path fill="currentColor" d="M1.5 2h3.5v3.5h-3.5zM6.25 2h3.5v3.5h-3.5zM11 2h3.5v3.5h-3.5zM1.5 6.25h3.5v3.5h-3.5zM6.25 6.25h3.5v3.5h-3.5zM11 6.25h3.5v3.5h-3.5zM1.5 10.5h3.5v3.5h-3.5zM6.25 10.5h3.5v3.5h-3.5zM11 10.5h3.5v3.5h-3.5z"/>'
  ],
  [
    "mapa",
    "Mapa",
    '<path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M1.5 3.5 5.5 2l5 2 4-1.5v10l-4 1.5-5-2-4 1.5zM5.5 2v10M10.5 4v10"/>'
  ],
  [
    "dzialy",
    "Działy",
    '<rect x="1.5" y="2" width="13" height="3" rx="1" fill="currentColor"/><rect x="1.5" y="6.5" width="9.5" height="3" rx="1" fill="currentColor"/><rect x="1.5" y="11" width="6" height="3" rx="1" fill="currentColor"/>'
  ],
  [
    "postepy",
    "Moje postępy",
    '<circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m5 8.2 2 2 4-4.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'
  ]
];

// official two-letter voivodeship codes, the labels on the Mapa tab (outlines: polska.js)
const WOJ_CODES = {
  zachodniopomorskie: "ZP",
  pomorskie: "PM",
  "warminsko-mazurskie": "WN",
  podlaskie: "PD",
  lubuskie: "LB",
  wielkopolskie: "WP",
  "kujawsko-pomorskie": "KP",
  mazowieckie: "MZ",
  dolnoslaskie: "DS",
  lodzkie: "LD",
  swietokrzyskie: "SK",
  lubelskie: "LU",
  opolskie: "OP",
  slaskie: "SL",
  malopolskie: "MA",
  podkarpackie: "PK"
};

// in-memory detail state (stage per tab, opened cell, map years): survives switching to the list and
// back within a session, not a reload; the tab itself is statsTab (URL)
const statsUi = { stage: null, mapStage: null, cell: null, from: null, to: null };

// papers over the whole bank: the fixed yardstick for "harder than X% of papers"
let bankPapersCache = null;
const bankPapers = () => {
  bankPapersCache ||= Difficulty.papers(DATA);
  return bankPapersCache;
};

// logit -> share of the bank's questions that are easier: the one scale every colour uses
let bankScaleCache = null;
const bankScale = w => {
  bankScaleCache ||= Difficulty.questionScale(DATA);
  return bankScaleCache(w);
};

const shortYear = y => y.replace(/^\d\d(\d\d)\/\d\d(\d\d)$/, "$1/$2"); // 2009/2010 → 09/10
const pct = x => `${Math.round(x * 100)}%`;

// One colour rule for every view: a mean logit gets the colour of a question with that logit.
// p = bankScale(logit), the question percentile; the level colours --lv1..5 sit at the middle
// of their quintiles (10, 30, … 90%) and p in between is mixed from the two nearest, so a
// paper as hard as an average "trudne" question is exactly --lv4, in either theme.
function levelFill(p) {
  const x = Math.max(0, Math.min(4, (p - 0.1) / 0.2));
  const i = Math.min(3, Math.floor(x));
  return `fill:color-mix(in oklch, var(--lv${i + 2}) ${Math.round((x - i) * 100)}%, var(--lv${i + 1}))`;
}

// the colour in words: "średnio tak trudny jak zadanie z poziomu „trudne”"
const levelWords = (w, adj = "trudny") =>
  `średnio tak ${adj} jak zadanie z poziomu „${TRUD_LABELS[Facets.difficultyLevel(bankScale(w))].toLowerCase()}”`;

// the paper's questions per level, one swatch line each, hardest first
const levelListHtml = levels =>
  `<ul class="st-levels">${levels
    .map((n, i) =>
      n
        ? `<li><span class="st-swatch" style="background:var(--lv${i + 1})" aria-hidden="true"></span>${n} ${TRUD_LABELS[i + 1].toLowerCase()}</li>`
        : ""
    )
    .reverse()
    .join("")}</ul>`;

// stages present among the view's judged papers, in STAGES order: the switch offers only
// what the etap filter lets through
const stagesIn = ps => STAGES.filter(s => ps.some(p => p.stage === s && p.w != null));

// keep the tab's chosen stage while the filters still offer it; else fall back to `dflt`
function pickStage(key, options, dflt) {
  if (!options.includes(statsUi[key])) {
    statsUi[key] = dflt;
  }
  return statsUi[key];
}

// the stage switch of one tab; stages are never mixed in one colour
const stageTabsHtml = (key, options) =>
  `<div class="viewseg st-seg" role="group" aria-label="Etap">${options
    .map(
      s =>
        `<button type="button" data-stage="${s}" data-key="${key}"${s === statsUi[key] ? ' aria-pressed="true"' : ""}>${STAGE_NAMES[s]}</button>`
    )
    .join("")}</div>`;

const legendHtml = (lo, hi, extra = "") =>
  `<div class="st-legend"><span>${lo}</span><span class="st-ramp" aria-hidden="true"></span><span>${hi}</span>` +
  `<span class="st-swatch empty" aria-hidden="true"></span><span>brak arkusza w archiwum</span>${extra}</div>`;

// The colour scale stood upright beside a chart: easy at the bottom, hard at the top, ticked
// (unlabelled) at the level boundaries — every 20th percentile of the bank's questions — with
// the level names between them, then the chart's other marks as [swatch html, label] pairs.
function scaleLegendHtml(items, info) {
  const ticks = [0, 20, 40, 60, 80, 100]
    .map(p => `<span class="st-vtick" style="bottom:${p}%"></span>`)
    .join("");
  const names = [1, 2, 3, 4, 5]
    .map(
      l =>
        `<span class="st-vname" style="bottom:${l * 20 - 10}%">${TRUD_LABELS[l].toLowerCase()}</span>`
    )
    .join("");
  const rest = items
    .map(([swatch, label]) => `<span aria-hidden="true">${swatch}</span><span>${label}</span>`)
    .join("");
  return (
    `<div class="st-vlegend"><div class="st-vhead">trudność${infoIcon(info)}</div>` +
    `<div class="st-vscale"><span class="st-vramp" aria-hidden="true"></span>${ticks}${names}</div>` +
    `<div class="st-vitems">${rest}</div></div>`
  );
}

// --- Arkusze: voivodeship × year grid for one stage; a hovered cell's profile shows below --
// the same choice as plain radio buttons, for the Arkusze side column; the click delegate
// sees the input's data-stage (a click on the label is forwarded to its input)
const stageRadiosHtml = (key, options) =>
  `<fieldset class="st-radios"><legend>Etap</legend>${options
    .map(
      s =>
        `<label><input type="radio" name="st-${key}" data-stage="${s}" data-key="${key}"${s === statsUi[key] ? " checked" : ""}> ${STAGE_NAMES[s]}</label>`
    )
    .join("")}</fieldset>`;

// the default stage of a tab: the one with the most papers in the view
const busiestStage = (ps, stages) => {
  const count = s => ps.filter(p => p.stage === s).length;
  return [...stages].sort((a, b) => count(b) - count(a))[0];
};

function gridHtml(ps) {
  const stages = stagesIn(ps);
  if (!stages.length) {
    return '<p class="st-empty">Brak ocenionych zadań w tym widoku.</p>';
  }
  const stage = pickStage("stage", stages, stages[0]); // szkolny first, when the filters let it through
  return `<div class="st-gridrow">${stageRadiosHtml("stage", stages)}${gridSvg(ps, stage)}${scaleLegendHtml(
    [
      ['<span class="st-swatch empty"></span>', "brak arkusza w archiwum"],
      [
        '<svg class="st-swatch" viewBox="0 0 12 12"><circle class="st-max" cx="6" cy="6" r="3.5"/></svg>',
        "najtrudniejszy rok"
      ]
    ],
    "Kolor arkusza to średnia trudność jego zadań ważona punktami, w tej samej skali co poziomy trudności zadań: arkusz w kolorze „trudne” jest średnio tak trudny jak zadanie z poziomu „trudne”. Podziałka to percentyl wśród wszystkich zadań archiwum. Linia w wierszu: im wyżej punkt, tym trudniejszy arkusz."
  )}</div>${profilePanelHtml(ps)}`;
}

function gridSvg(ps, stage) {
  const g = Difficulty.grid(ps, stage, bankPapers());
  const LW = 150,
    CW = 34,
    CH = 26, // row pitch: a 24px cell + 2px gap
    HEAD = 24;

  // the trend line's vertical scale, the same for every row so slopes compare across
  // voivodeships: the stage's papers in the bank from the 5th to the 95th percentile (the
  // full range would flatten every line to fit a few outliers, which sit on the edge)
  const bankWs = bankPapers()
    .filter(p => p.stage === stage && p.w != null)
    .map(p => p.w)
    .sort((x, y) => x - y);
  const lo = bankWs[Math.floor(bankWs.length * 0.05)],
    span = bankWs[Math.floor(bankWs.length * 0.95)] - lo || 1;
  const yIn = (top, w) =>
    top + TREND_PAD + (1 - Math.max(0, Math.min(1, (w - lo) / span))) * (CH - 2 - 2 * TREND_PAD);
  const w = LW + g.years.length * CW,
    h = HEAD + g.wojs.length * CH;
  const head = g.years
    .map(
      (y, i) =>
        `<text class="st-axis" x="${LW + i * CW + CW / 2 - 1}" y="15" text-anchor="middle">${esc(shortYear(y))}</text>`
    )
    .join("");
  const cellW = list => list.reduce((s, p) => s + p.w, 0) / list.length;
  const rows = g.wojs
    .map((woj, r) => {
      const y = HEAD + r * CH;

      // the hardest paper in the row gets a dot; a row with a single paper has nothing to compare
      const present = g.years.filter(yr => g.cells.has(`${woj}|${yr}`));
      const hardest =
        present.length > 1
          ? present.reduce((a, b) =>
              cellW(g.cells.get(`${woj}|${b}`)) > cellW(g.cells.get(`${woj}|${a}`)) ? b : a
            )
          : null;
      const points = present.map(yr => ({
        c: g.years.indexOf(yr),
        x: LW + g.years.indexOf(yr) * CW + (CW - 2) / 2,
        y: yIn(y, cellW(g.cells.get(`${woj}|${yr}`))),
        top: yr === hardest
      }));
      const cells = g.years
        .map((yr, c) => {
          const x = LW + c * CW;
          const list = g.cells.get(`${woj}|${yr}`);
          if (!list) {
            return `<rect class="st-cell empty" x="${x}" y="${y}" width="${CW - 2}" height="${CH - 2}" rx="3"/>`;
          }
          const wm = cellW(list);
          return `<rect class="st-cell${statsUi.cell === `${stage}|${woj}|${yr}` ? " cur" : ""}" data-cell="${esc(`${stage}|${woj}|${yr}`)}" x="${x}" y="${y}" width="${CW - 2}" height="${CH - 2}" rx="3" style="${levelFill(bankScale(wm))}"/>`; // no <title>: the profile under the grid follows the hover
        })
        .join("");
      return `<text class="st-label" x="${LW - 8}" y="${y + CH / 2 + 3}" text-anchor="end">${esc(woj)}</text>${cells}${trendSvg(points)}`;
    })
    .join("");
  return `<div class="st-scroll st-gridwrap" style="--lw:${LW}px"><svg class="st-svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(`Trudność arkuszy etapu ${STAGE_GENITIVE[stage]}: województwa i lata`)}">${head}${rows}</svg></div>`;
}

const TREND_PAD = 5; // px between a cell's edge and the highest / lowest trend point

// One row's difficulty over the years, drawn over its cells: points at the cell centres,
// solid between consecutive years, dashed across years without a paper; the row's hardest
// paper is the big dot. A halo in the surface colour keeps the line visible on any fill.
function trendSvg(points) {
  let solid = "",
    dashed = "";
  points.forEach((pt, i) => {
    if (i) {
      const prev = points[i - 1];
      const seg = `M${prev.x} ${prev.y.toFixed(1)}L${pt.x} ${pt.y.toFixed(1)}`;
      if (pt.c - prev.c > 1) {
        dashed += seg;
      } else {
        solid += seg;
      }
    }
  });
  const lines = [
    [solid, ""],
    [dashed, " st-gap"]
  ]
    .filter(([d]) => d)
    .map(([d, cls]) => `<path class="st-halo" d="${d}"/><path class="st-trend${cls}" d="${d}"/>`)
    .join("");
  const dots = points
    .map(
      pt =>
        `<circle class="${pt.top ? "st-max" : "st-pt"}" cx="${pt.x}" cy="${pt.y.toFixed(1)}" r="${pt.top ? 3.5 : 2}"/>`
    )
    .join("");
  return `<g class="st-trendg">${lines}${dots}</g>`;
}

// --- profile of the paper(s) behind one grid cell -------------------------------------------
function profileHtml(ps, cell) {
  const [stage, woj, year] = cell.split("|");
  const list = ps.filter(p => p.woj === woj && p.year === year && p.stage === stage && p.w != null);
  const bankWs = bankPapers()
    .filter(p => p.stage === stage && p.w != null)
    .map(p => p.w);
  return list
    .map(p => {
      const estMin = p.qs.reduce((s, q) => s + (q.est_min || 0), 0);
      const viewNote =
        p.qs.length < bankPapers().find(b => b.key === p.key).qs.length
          ? `<p>Widok zawiera ${p.qs.length} zadań tego arkusza — profil i ocena dotyczą tylko ich.</p>`
          : "";

      // header, rank under it, then the bars with the level list beside them
      return (
        `<h3>${esc(p.woj)} · ${esc(p.year)} · etap ${esc(STAGE_NAMES[p.stage])}${p.school === "gimnazjum" ? " · gimnazjum" : ""}<span class="st-sub"> · ${p.qs.length} ${pluralQuestions(p.qs.length)}, ${p.points} pkt${estMin ? `, ≈${fmtMin(estMin)}` : ""}</span></h3>` +
        `<p class="st-rank">Trudniejszy niż ${pct(Difficulty.rankAmong(p.w, bankWs))} arkuszy etapu ${esc(STAGE_GENITIVE[p.stage])} w archiwum</p>` +
        `<div class="st-paper">${paperBarsHtml(p)}<div class="st-facts">` +
        levelListHtml(p.levels) +
        viewNote +
        `<button type="button" class="st-open" data-open="${esc(p.key)}">Pokaż ten arkusz</button>` +
        "</div></div>"
      );
    })
    .join('<hr class="st-hr">');
}

// The panel under the grid: the profile of the hovered (or clicked, on touch) cell. It keeps
// the last one when the pointer leaves the grid, so its "Pokaż ten arkusz" stays reachable.
const profilePanelHtml = ps =>
  `<div class="st-profile" id="stProfile">${
    statsUi.cell
      ? profileHtml(ps, statsUi.cell)
      : '<p class="st-empty">Najedź na komórkę tabeli, aby zobaczyć profil arkusza.</p>'
  }</div>`;

// hover: the profile follows the pointer after a short pause, so sweeping across the grid
// doesn't redraw the panel for every cell passed on the way
const HOVER_MS = 150;
let hoverTimer = 0;
function onCellHover(e) {
  const t = e.target.closest("[data-cell]");
  clearTimeout(hoverTimer);
  if (!t || t.dataset.cell === statsUi.cell) {
    return;
  }
  hoverTimer = setTimeout(() => showProfile(t.dataset.cell), HOVER_MS);
}
function showProfile(cell) {
  statsUi.cell = cell;
  $("stProfile").outerHTML = profilePanelHtml(statsPapers);
  for (const r of statsBody.querySelectorAll(".st-cell.cur")) {
    r.classList.remove("cur");
  }
  statsBody.querySelector(`[data-cell="${CSS.escape(cell)}"]`)?.classList.add("cur");
}

// one bar per question in paper order: height = trud_pct, colour = level; a task judged part
// by part gets a wider slot with one thin bar per part, so a 22-clue crossword reads as 22 easy
// points rather than one hard question. The gridlines sit on the level boundaries (fifths of
// the bank), so a bar's height reads as its percentile without hovering.
function paperBarsHtml(p) {
  const BW = 24,
    PW = 7,
    H = 110,
    TOP = 6,
    AX = 34;
  const base = TOP + H;
  const bar = (x, w, qp, tip) => {
    const l = Facets.difficultyLevel(qp);
    const bh = Math.max(3, qp * H);
    return `<rect x="${x}" y="${base - bh}" width="${w}" height="${bh}" rx="${w > 6 ? 3 : 1.5}" style="fill:var(--lv${l})"><title>${esc(`${tip}: ${TRUD_LABELS[l].toLowerCase()}, trudniejsze niż ${pct(qp)} zadań w archiwum`)}</title></rect>`;
  };
  const grid = [0.2, 0.4, 0.6, 0.8, 1]
    .map(f => {
      const y = base - f * H;
      return `<line class="st-grid" x1="${AX}" x2="100%" y1="${y}" y2="${y}"/><text class="st-axis" x="${AX - 6}" y="${y + 3.5}" text-anchor="end">${pct(f)}</text>`;
    })
    .join("");
  let x = AX + 2;
  const bars = p.qs
    .map(q => {
      const parts = q.trud_czesci || [];
      const sw = parts.length ? Math.max(BW, parts.length * PW + 4) : BW;
      const x0 = x;
      x += sw;
      const label = `<text class="st-axis" x="${x0 + (sw - 4) / 2}" y="${base + 14}" text-anchor="middle">${esc(String(q.number))}</text>`;
      if (!Facets.difficultyLevel(q.trud_pct)) {
        return `<rect class="st-cell empty" x="${x0}" y="${base - 6}" width="${sw - 4}" height="6" rx="2"><title>Zad. ${esc(String(q.number))}: bez oceny</title></rect>${label}`;
      }
      if (parts.length) {
        return (
          parts
            .map((c, i) =>
              bar(x0 + i * PW, PW - 2, c.pct, `Zad. ${q.number}, część ${i + 1} (1 pkt)`)
            )
            .join("") + label
        );
      }
      return bar(x0, BW - 4, q.trud_pct, `Zad. ${q.number} (${q.points} pkt)`) + label;
    })
    .join("");
  const w = x + 2;
  return `<div class="st-scroll"><svg class="st-svg" width="${w}" height="${base + 20}" viewBox="0 0 ${w} ${base + 20}" role="img" aria-label="Trudność kolejnych zadań arkusza">${grid}${bars}</svg></div>`;
}

// --- Mapa: per-voivodeship difficulty on one stage over a year range ------------------------
function mapHtml(ps) {
  const stages = stagesIn(ps);
  if (!stages.length) {
    return '<p class="st-empty">Brak ocenionych zadań w tym widoku.</p>';
  }
  const stage = pickStage("mapStage", stages, busiestStage(ps, stages));
  const years = [
    ...new Set(ps.filter(p => p.stage === stage && p.w != null).map(p => p.year))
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
    Difficulty.byWoj(ps, stage, statsUi.from, statsUi.to, bankPapers()).map(r => [r.woj, r])
  );
  return (
    stageTabsHtml("mapStage", stages) +
    `<div class="st-range">Lata: <select data-range="from" aria-label="Od roku">${opts(statsUi.from)}</select> – <select data-range="to" aria-label="Do roku">${opts(statsUi.to)}</select></div>` +
    mapSvg(rows) +
    legendHtml("łatwe", "trudne") +
    `<p class="st-note">Kolor województwa: średnia trudność wszystkich jego zadań z tego etapu w wybranych latach, ważona punktami, w tej samej skali co poziomy trudności zadań i kolory arkuszy. Miejsce na tle innych województw pokazuje podpowiedź. Porównuj te same lata: archiwum obejmuje 2 województwa w 2009/10, a 15–16 dopiero od 2019/20. Kliknij województwo, aby zawęzić do niego filtry.</p>`
  );
}

// the voivodeship outlines (polska.js) coloured by byWoj rows; labels drawn last, on top
function mapSvg(rows) {
  const shapes = [],
    labels = [];
  for (const [woj, [d, lx, ly]] of Object.entries(POLSKA.woj)) {
    const row = rows.get(woj);
    const code = WOJ_CODES[woj];

    // the outer levels are the strongest colours in either theme: flip the label ink there
    const p = row && bankScale(row.w);
    const ink = row && (p < 0.2 || p >= 0.8) ? " st-ink-light" : "";
    labels.push(
      `<g class="st-woj-label${ink}"><text class="st-tile-code" x="${lx}" y="${ly}" text-anchor="middle">${code}</text><text class="st-tile-n" x="${lx}" y="${ly + 12}" text-anchor="middle">${row ? `${row.n} ark.` : "brak"}</text></g>`
    );
    shapes.push(
      row
        ? `<path class="st-woj" data-woj="${esc(woj)}" d="${d}" style="${levelFill(p)}"><title>${esc(`${woj}: ${row.n} ark. w widoku, ${levelWords(row.w, "trudne")}\n${row.place}. najtrudniejsze z ${row.of} województw w archiwum w tych latach\nkliknij, aby pokazać zadania z tego województwa`)}</title></path>`
        : `<path class="st-woj empty" d="${d}"><title>${esc(woj)}: brak arkuszy w tym zakresie</title></path>`
    );
  }
  return `<svg class="st-svg st-map" width="${POLSKA.w}" height="${POLSKA.h}" viewBox="-2 -2 ${POLSKA.w + 4} ${POLSKA.h + 4}" role="img" aria-label="Trudność arkuszy według województw">${shapes.join("")}${labels.join("")}</svg>`;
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
najtrudniejszego. Z blisko 200 tysięcy takich porównań powstała jedna wspólna skala.</p>
<p><b>Kryterium.</b> Jak często silny, dobrze przygotowany uczeń klas 7–8 nie zdobędzie za zadanie
kompletu punktów — przez brak pomysłu, pułapkę w rachunku, haczyk czy wymóg uzasadnienia. Liczba
punktów zadania nie była kryterium.</p>
<p><b>Zadania wieloczęściowe.</b> Gdy każdy punkt zadania to osobna część (zdania prawda/fałsz,
hasła krzyżówki, luki do uzupełnienia), każdą część oceniono osobno, a poziom zadania to średnia
części — inaczej 20 łatwych haseł krzyżówki dawałoby „bardzo trudne” zadanie tylko dlatego, że
łatwo pomylić się choć raz. Szczegóły (najtrudniejsza część, ocena całości) są w opisie znacznika
trudności, a w profilu arkusza każda część ma własny słupek.</p>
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

  // "skala" was a tab before "Jak czytać" became a popover; old links land on Arkusze with
  // the popover open (the hash value stays valid, see STATS_VIEWS)
  if (statsTab === "skala") {
    statsTab = "arkusze";
    writeUrl(false);
    $("scalePop").showPopover();
  }
  const qs = lastMatched;
  const ps = Difficulty.papers(qs);
  statsPapers = ps;
  const tabs = STATS_TABS.map(
    ([k, label, icon]) =>
      `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === statsTab}" title="${label}"><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">${icon}</svg><span class="vlabel">${label}</span></button>`
  ).join("");
  const views = {
    arkusze: () => gridHtml(ps),
    mapa: () => mapHtml(ps),
    dzialy: () => topicsHtml(qs),
    postepy: () => progressHtml(qs)
  };
  statsBody.innerHTML =
    `<div class="st-head"><h2 id="statsTitle">Trudność zadań <button type="button" class="info-i st-help" popovertarget="scalePop" title="Jak czytać trudność" aria-label="Jak czytać trudność">ⓘ</button></h2><div class="viewseg st-tabs" role="tablist">${tabs}</div></div>` +
    `<div class="st-view">${views[statsTab]()}</div>`;
}

// the papers of the current render, for the hover panel (which redraws without a full render)
let statsPapers = [];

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
  const icon = e.target.closest(".info-i[data-info]");
  if (icon) {
    showInfotip(icon, icon.dataset.info);
    return;
  }
  const t = e.target.closest(
    "[data-tab], [data-stage], [data-cell], [data-act], [data-open], [data-woj], [data-cat], [data-post]"
  );
  if (!t) {
    return;
  }
  if (t.dataset.tab) {
    statsTab = t.dataset.tab;
    statsUi.cell = null;
    writeUrl(false); // tabs within the view replace, like the other non-filter state
  } else if (t.dataset.stage) {
    statsUi[t.dataset.key] = t.dataset.stage;
    if (t.dataset.key === "stage") {
      statsUi.cell = null; // a profile from another stage under this grid would mislead
    }
  } else if (t.dataset.cell) {
    clearTimeout(hoverTimer);
    return showProfile(t.dataset.cell);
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
  $("scaleBody").innerHTML = SCALE_HTML;
  statsBody.addEventListener("click", onStatsClick);
  statsBody.addEventListener("mouseover", onCellHover);
  statsBody.addEventListener("change", e => {
    const r = e.target.dataset.range;
    if (r) {
      statsUi[r] = e.target.value;
      renderStatsView();
    }
  });
}
