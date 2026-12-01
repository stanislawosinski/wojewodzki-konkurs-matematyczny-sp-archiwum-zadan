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
    "etapy",
    "Etapy",
    '<path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M1.5 14h4.25v-4.25h4.25V5.5h4.5"/>'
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

// voivodeship names on the Mapa tab, [label inside the region, full name for the ranking]:
// the data keys have no diacritics, and the long double names are cut to fit their region
// (outlines: polska.js)
const WOJ_NAMES = {
  zachodniopomorskie: ["zach.-pom.", "zachodniopomorskie"],
  pomorskie: ["pomorskie", "pomorskie"],
  "warminsko-mazurskie": ["warm.-maz.", "warmińsko-mazurskie"],
  podlaskie: ["podlaskie", "podlaskie"],
  lubuskie: ["lubuskie", "lubuskie"],
  wielkopolskie: ["wielkopolskie", "wielkopolskie"],
  "kujawsko-pomorskie": ["kuj.-pom.", "kujawsko-pomorskie"],
  mazowieckie: ["mazowieckie", "mazowieckie"],
  dolnoslaskie: ["dolnośląskie", "dolnośląskie"],
  lodzkie: ["łódzkie", "łódzkie"],
  swietokrzyskie: ["świętokrz.", "świętokrzyskie"],
  lubelskie: ["lubelskie", "lubelskie"],
  opolskie: ["opolskie", "opolskie"],
  slaskie: ["śląskie", "śląskie"],
  malopolskie: ["małopolskie", "małopolskie"],
  podkarpackie: ["podkarp.", "podkarpackie"]
};

// in-memory detail state (stage per tab, opened cell, map years): survives switching to the list and
// back within a session, not a reload; the tab itself is statsTab (URL)
const statsUi = {
  stage: null,
  mapStage: null,
  cell: null,
  pinSeen: null, // the statsPinned (URL) last applied to stage/cell, so Back/a pasted URL re-applies
  from: null,
  to: null,
  openCat: null
};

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
function levelColor(p) {
  const x = Math.max(0, Math.min(4, (p - 0.1) / 0.2));
  const i = Math.min(3, Math.floor(x));
  return `color-mix(in oklch, var(--lv${i + 2}) ${Math.round((x - i) * 100)}%, var(--lv${i + 1}))`;
}
const levelFill = p => `fill:${levelColor(p)}`;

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
// the stage choice as plain radio buttons: upright in the Arkusze side column, in one line on
// Mapa; the click delegate sees the input's data-stage (a click on the label is forwarded to
// its input)
const stageRadiosHtml = (key, options, row = false) =>
  `<fieldset class="st-radios${row ? " st-radios-row" : ""}"><legend>Etap</legend>${options
    .map(
      s =>
        `<label><input type="radio" name="st-${key}" data-stage="${s}" data-key="${key}"${s === statsUi[key] ? " checked" : ""}> ${STAGE_NAMES[s]}</label>`
    )
    .join("")}</fieldset>`;

function gridHtml(ps) {
  const stages = stagesIn(ps);
  if (!stages.length) {
    return '<p class="st-empty">Brak ocenionych zadań w tym widoku.</p>';
  }
  if (statsPinned !== statsUi.pinSeen) {
    statsUi.pinSeen = statsPinned;
    if (statsPinned) {
      statsUi.cell = statsPinned;
      statsUi.stage = statsPinned.split("|")[0]; // the grid of the pinned paper's stage
    }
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
        `<p class="st-rank">Trudniejszy niż ${pct(Difficulty.rankAmong(p.w, bankWs))} arkuszy etapu ${esc(STAGE_GENITIVE[p.stage])} w archiwum · <button type="button" class="st-link" data-open="${esc(p.key)}">Pokaż ten arkusz</button></p>` +
        `<div class="st-paper">${paperBarsHtml(p)}<div class="st-facts">` +
        levelListHtml(p.levels) +
        viewNote +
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
  // a short pause before the card opens, so passing over the bars doesn't flash it; once open
  // it follows from bar to bar at once
  const qbar = e.target.closest("[data-q]");
  barHighlight(qbar?.dataset.q);
  if (!qbar) {
    hideQPop();
  } else if (qPop && !qPop.hidden) {
    showQPop(qbar);
  } else {
    clearTimeout(qPopTimer);
    qPopTimer = setTimeout(() => showQPop(qbar), 250);
  }
  const woj = e.target.closest("[data-woj]")?.dataset.woj;
  mapHighlight(woj && statsBody.querySelector(`.st-woj[data-woj="${CSS.escape(woj)}"]`));
  const t = e.target.closest("[data-cell]");
  clearTimeout(hoverTimer);
  if (!t || t.dataset.cell === statsUi.cell) {
    return;
  }
  hoverTimer = setTimeout(() => showProfile(t.dataset.cell), HOVER_MS);
}

// A region's hover outline is a copy of its path drawn above all regions: on the region itself
// half of the stroke along each shared border would sit under the neighbour painted after it.
function mapHighlight(woj) {
  const hl = statsBody.querySelector(".st-woj-hl");
  if (!hl) {
    return;
  }
  if (woj) {
    hl.setAttribute("d", woj.getAttribute("d"));
  } else {
    hl.removeAttribute("d");
  }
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

  // no <title>: hovering a bar shows the question itself above it (showQPop), with this line
  // as its head
  const bar = (x, w, qp, tip, hash) => {
    const l = Facets.difficultyLevel(qp);
    const bh = Math.max(3, qp * H);
    const head = `${tip}: ${TRUD_LABELS[l].toLowerCase()}, trudniejsze niż ${pct(qp)} zadań w archiwum`;
    return `<rect x="${x}" y="${base - bh}" width="${w}" height="${bh}" rx="${w > 6 ? 3 : 1.5}" style="fill:var(--lv${l})" data-q="${hash}" data-tip="${esc(head)}"/>`;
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
        return `<rect class="st-cell empty" x="${x0}" y="${base - 6}" width="${sw - 4}" height="6" rx="2" data-q="${q.hash}" data-tip="${esc(`Zad. ${q.number}: bez oceny`)}"/>${label}`;
      }
      if (parts.length) {
        return (
          parts
            .map((c, i) =>
              bar(x0 + i * PW, PW - 2, c.pct, `Zad. ${q.number}, część ${i + 1} (1 pkt)`, q.hash)
            )
            .join("") + label
        );
      }
      return bar(x0, BW - 4, q.trud_pct, `Zad. ${q.number} (${q.points} pkt)`, q.hash) + label;
    })
    .join("");
  const w = x + 2;
  return `<div class="st-scroll"><svg class="st-svg" width="${w}" height="${base + 20}" viewBox="0 0 ${w} ${base + 20}" role="img" aria-label="Trudność kolejnych zadań arkusza">${grid}${bars}</svg></div>`;
}

// The question behind a hovered bar of the paper profile, in a card above the bar: its text,
// figures and choices, no answer. A fixed-position element of its own, outside the stats view,
// so the profile's re-renders don't touch it; anchored by its bottom edge, so figures loading
// late grow it upwards, away from the bar. Below the bar when there's no room above.
let qPop = null,
  qPopTimer = 0;
function showQPop(bar) {
  const q = byHash[bar.dataset.q];
  if (!q) {
    return;
  }
  if (!qPop) {
    qPop = document.body.appendChild(document.createElement("div"));
    qPop.className = "st-qpop";
  }
  qPop.innerHTML =
    `<div class="st-qpop-body"><div class="st-qpop-head">${esc(bar.dataset.tip)}</div>` +
    `<div class="prompt">${q.prompt_html}</div>` +
    figuresHtml(q, svgOverrides.get(q.hash) || (vectorPriority ? "svg" : "png")) +
    `${choicesHtml(q)}</div>`;
  qPop.style.cssText = "top:0;left:0;visibility:hidden";
  qPop.hidden = false;
  layoutChoices(qPop);
  const r = bar.getBoundingClientRect(),
    w = qPop.offsetWidth,
    h = qPop.offsetHeight;
  const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
  const above = r.top - h - 10 >= 8 || r.top > innerHeight - r.bottom;
  qPop.classList.toggle("below", !above);

  // the arrow points at the bar's middle even where the card is pushed in from the window edge
  qPop.style.cssText =
    `left:${left}px;--ax:${r.left + r.width / 2 - left}px;` +
    (above ? `bottom:${innerHeight - r.top + 10}px` : `top:${r.bottom + 10}px`);
}
// the hovered question's bars (all its parts) light up at once, ahead of the card's delay
function barHighlight(hash) {
  for (const b of statsBody.querySelectorAll(".st-svg .hl")) {
    if (b.dataset.q !== hash) {
      b.classList.remove("hl");
    }
  }
  if (hash) {
    for (const b of statsBody.querySelectorAll(`.st-svg [data-q="${CSS.escape(hash)}"]`)) {
      b.classList.add("hl");
    }
  }
}
const hideQPop = () => {
  clearTimeout(qPopTimer);
  if (qPop) {
    qPop.hidden = true;
  }
};

// --- Mapa: per-voivodeship difficulty on one stage over a year range ------------------------
function mapHtml(ps) {
  const stages = stagesIn(ps);
  if (!stages.length) {
    return '<p class="st-empty">Brak ocenionych zadań w tym widoku.</p>';
  }
  const stage = pickStage("mapStage", stages, stages[0]); // szkolny, as on Arkusze
  const years = [
    ...new Set(ps.filter(p => p.stage === stage && p.w != null).map(p => p.year))
  ].sort();
  return (
    `<div class="st-controls">${stageRadiosHtml("mapStage", stages, true)}${yearSliderHtml(years)}</div>` +
    mapRowHtml(ps, stage) +
    legendHtml("łatwe", "trudne") +
    `<p class="st-note">Kolor województwa: średnia trudność wszystkich jego zadań z tego etapu w wybranych latach, ważona punktami, w tej samej skali co poziomy trudności zadań i kolory arkuszy.</p>`
  );
}

// the map with its ranking for statsUi's years: redrawn on its own while the year slider moves
function mapRowHtml(ps, stage) {
  const rows = new Map(
    Difficulty.byWoj(ps, stage, statsUi.from, statsUi.to, bankPapers()).map(r => [r.woj, r])
  );
  const skewed = yearSkew(ps, stage, rows);
  return `<div class="st-maprow">${mapSvg(rows, skewed)}<div class="st-rank-col">${mapRankHtml(rows, skewed)}${skewWarnHtml(skewed)}</div></div>`;
}

// The year window shared by Mapa and Etapy (statsUi.from / to), kept inside the tab's years.
// Default 2019/20 onwards: from then on (almost) every voivodeship is in the bank.
function yearSliderHtml(years) {
  if (!years.includes(statsUi.from)) {
    statsUi.from = years.find(y => y >= "2019/2020") || years[0];
  }
  if (!years.includes(statsUi.to) || statsUi.to < statsUi.from) {
    statsUi.to = years[years.length - 1];
  }
  const fi = years.indexOf(statsUi.from),
    ti = years.indexOf(statsUi.to);
  const last = years.length - 1 || 1;
  return (
    `<div class="st-range"><span><span class="st-range-head">Lata</span> <span class="st-range-val">${esc(yearsLabel(statsUi.from, statsUi.to))}</span></span>` +
    `<span class="st-dual${fromOnTop(fi, ti, last) ? " from-top" : ""}" data-years="${esc(years.join(","))}" style="--a:${fi / last};--b:${ti / last}">` +
    `<input type="range" data-range="from" min="0" max="${years.length - 1}" value="${fi}" aria-label="Od roku">` +
    `<input type="range" data-range="to" min="0" max="${years.length - 1}" value="${ti}" aria-label="Do roku"></span></div>`
  );
}

// Which thumb takes the pointer when the two meet: the one that can still move. At the right
// end only "from" can (leftwards), at the left end only "to"; in between, whichever has more
// room on its side.
const fromOnTop = (fi, ti, last) => fi === ti && fi > last / 2;

// "2019/2020" … "2025/2026" → "2019/20 – 2025/26"
const yearsLabel = (from, to) => {
  const short = y => y.replace(/^(\d{4})\/\d\d(\d\d)$/, "$1/$2");
  return from === to ? short(from) : `${short(from)} – ${short(to)}`;
};

// Voivodeships whose papers in the range sit on average more than 1.5 years before or after
// everyone's: papers get harder over the years, so their mean partly measures *when*, not
// *who*. woj -> "earlier" | "later".
function yearSkew(ps, stage, rows) {
  const year = p => Number.parseInt(p.year, 10);
  const inRange = ps.filter(
    p =>
      p.stage === stage &&
      p.w != null &&
      rows.has(p.woj) &&
      p.year >= statsUi.from &&
      p.year <= statsUi.to
  );
  const out = new Map();
  if (!inRange.length) {
    return out;
  }
  const all = inRange.reduce((s, p) => s + year(p), 0) / inRange.length;
  for (const woj of rows.keys()) {
    const own = inRange.filter(p => p.woj === woj);
    const d = own.reduce((s, p) => s + year(p), 0) / own.length - all;
    if (Math.abs(d) > 1.5) {
      out.set(woj, d < 0 ? "earlier" : "later");
    }
  }
  return out;
}

// under the ranking, not above the map: the map stays put while the slider moves
const skewWarnHtml = skewed =>
  skewed.size
    ? `<p class="st-warn">⚠ ${skewed.size === 1 ? "1 województwo ma" : `${skewed.size} ${isPolishFew(skewed.size) ? "województwa mają" : "województw ma"}`} arkusze głównie z innych lat niż reszta. Arkusze z roku na rok robią się trudniejsze, więc miejsce w rankingu może wynikać z lat, a nie z województwa.</p>`
    : "";
const SKEW_WORDS = {
  earlier: "arkusze głównie z wcześniejszych lat niż u reszty",
  later: "arkusze głównie z późniejszych lat niż u reszty"
};

// Beside the map: the voivodeships in the view, hardest first, with the same percentile as the
// map labels and their paper count (a mean of one or two papers is a shaky one). Rows share
// data-woj with the regions: hover outlines the region, click shows its questions.
function mapRankHtml(rows, skewed) {
  const list = [...rows.values()].sort((a, b) => b.w - a.w);
  return `<ol class="st-rank-list">${list
    .map(r => {
      const p = bankScale(r.w);
      return `<li data-woj="${esc(r.woj)}"><span class="st-swatch" style="background:${levelColor(p)}" aria-hidden="true"></span><span class="st-rank-name">${esc(WOJ_NAMES[r.woj]?.[1] ?? r.woj)}</span><span class="st-rank-pct">${pct(p)}</span><span class="st-rank-n">${r.n} ark.</span><span class="st-rank-warn"${skewed.has(r.woj) ? ` title="${esc(SKEW_WORDS[skewed.get(r.woj)])}">⚠` : ">"}</span></li>`;
    })
    .join("")}</ol>`;
}

// the voivodeship outlines (polska.js) coloured by byWoj rows; labels drawn last, on top
function mapSvg(rows, skewed) {
  const shapes = [],
    labels = [];
  for (const [woj, [d, lx, ly]] of Object.entries(POLSKA.woj)) {
    const row = rows.get(woj);
    const name = WOJ_NAMES[woj][0];

    // the outer levels are the strongest colours in either theme: flip the label ink there
    const p = row && bankScale(row.w);
    const ink = row && (p < 0.2 || p >= 0.8) ? " st-ink-light" : "";
    labels.push(
      `<g class="st-woj-label${ink}"><text class="st-tile-name" x="${lx}" y="${ly}" text-anchor="middle">${name}</text><text class="st-tile-n" x="${lx}" y="${ly + 12}" text-anchor="middle">${row ? pct(p) : "brak"}</text></g>`
    );
    shapes.push(
      row
        ? `<path class="st-woj" data-woj="${esc(woj)}" d="${d}" style="${levelFill(p)}"><title>${esc(`${woj}: ${row.n} ark. w widoku, ${levelWords(row.w, "trudne")}\n${row.place}. najtrudniejsze z ${row.of} województw w archiwum w tych latach\n${skewed.has(woj) ? `⚠ ${SKEW_WORDS[skewed.get(woj)]}\n` : ""}kliknij, aby pokazać zadania z tego województwa`)}</title></path>`
        : `<path class="st-woj empty" d="${d}"><title>${esc(woj)}: brak arkuszy w tym zakresie</title></path>`
    );
  }
  return `<svg class="st-svg st-map" width="${POLSKA.w}" height="${POLSKA.h}" viewBox="-2 -2 ${POLSKA.w + 4} ${POLSKA.h + 4}" role="img" aria-label="Trudność arkuszy według województw">${shapes.join("")}<path class="st-woj-hl"/>${labels.join("")}</svg>`;
}

// --- Etapy: every voivodeship's stages side by side on the one scale -----------------------
const STAGE_LETTERS = { szkolny: "s", rejonowy: "r", wojewodzki: "w" };

function stagesHtml(ps) {
  const years = [...new Set(ps.filter(p => p.w != null).map(p => p.year))].sort();
  if (!years.length) {
    return '<p class="st-empty">Brak ocenionych zadań w tym widoku.</p>';
  }
  const marker = s =>
    `<svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true"><circle class="st-pm-key" r="7"/><text class="st-pm-letter" y="3.2" text-anchor="middle">${STAGE_LETTERS[s]}</text></svg>`;
  return (
    `<div class="st-controls">${yearSliderHtml(years)}</div>` +
    progHtml(ps) +
    `<div class="st-legend">${STAGES.map(s => `${marker(s)}<span>${STAGE_NAMES[s]}</span>`).join("")}<span class="st-legend-sep">strzałka do kolejnego etapu: nad linią — trudniejszy, pod linią — łatwiejszy</span></div>` +
    legendHtml("łatwe", "trudne") +
    '<p class="st-note">Kropka: średnia trudność zadań etapu w wybranych latach, ważona punktami, w tej samej skali co na mapie i w arkuszach. Czas: typowy (mediana) szacowany czas pracy nad jednym arkuszem etapu. Kolejność: od najtrudniejszego etapu wojewódzkiego.</p>'
  );
}

// One row per voivodeship: its stages as lettered dots on one line, x = difficulty only (colour
// = level, as everywhere), linked in stage order by arrows: an arrow to a harder stage arcs
// above the line, one to an easier stage below it, so a drop stands out. Stages too close to
// tell apart share one pill ("rw"). Then the typical working time per paper, which often grows
// more than the per-task difficulty does. Redrawn on its own while the year slider moves.
function progHtml(ps) {
  const inRange = ps.filter(p => p.w != null && p.year >= statsUi.from && p.year <= statsUi.to);
  const byStage = Object.fromEntries(
    STAGES.map(st => [
      st,
      new Map(Difficulty.byWoj(ps, st, statsUi.from, statsUi.to, bankPapers()).map(r => [r.woj, r]))
    ])
  );
  const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
  const year = p => Number.parseInt(p.year, 10);
  const rows = Object.keys(WOJ_NAMES).map(woj => {
    const stages = {};
    for (const st of STAGES) {
      const r = byStage[st].get(woj);
      if (r) {
        const own = inRange.filter(p => p.woj === woj && p.stage === st);
        stages[st] = {
          p: bankScale(r.w),
          w: r.w,
          n: r.n,
          q: median(own.map(p => p.qs.length)),
          min: median(own.map(p => p.qs.reduce((s, q) => s + (q.est_min || 0), 0))),
          year: own.reduce((s, p) => s + year(p), 0) / own.length
        };
      }
    }

    // stages drawn from different years: papers get harder over time (see yearSkew)
    const ys = Object.values(stages).map(x => x.year);
    const skew = ys.length > 1 && Math.max(...ys) - Math.min(...ys) > 1.5;
    return { woj, stages, skew };
  });

  // hardest final stage first; a voivodeship without one after those, by its hardest stage
  const key = r =>
    r.stages.wojewodzki
      ? [0, -r.stages.wojewodzki.p]
      : [1, -Math.max(-1, ...Object.values(r.stages).map(x => x.p))];
  rows.sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    return ka[0] - kb[0] || ka[1] - kb[1];
  });

  const LW = 150,
    PW = 460,
    TW = 150,
    RH = 36,
    HEAD = 26;
  const x = p => LW + p * PW;
  const h = HEAD + rows.length * RH + 4;
  const bands = [1, 2, 3, 4, 5]
    .map(
      l =>
        `<text class="st-prog-head" x="${x((l - 0.5) / 5)}" y="14" text-anchor="middle">${TRUD_LABELS[l].toLowerCase()}</text>` +
        (l < 5
          ? `<line class="st-prog-grid" x1="${x(l / 5)}" x2="${x(l / 5)}" y1="${HEAD - 6}" y2="${h}"/>`
          : "")
    )
    .join("");
  const body = rows
    .map((r, i) => {
      const cy = HEAD + i * RH + RH / 2;
      const present = STAGES.filter(st => r.stages[st]);

      // dots closer than a dot's width merge into one pill, letters in stage order
      const groups = [];
      for (const st of [...present].sort((a, b) => r.stages[a].p - r.stages[b].p)) {
        const g = groups[groups.length - 1];
        if (g && x(r.stages[st].p) - g.lastX < 13) {
          g.stages.push(st);
          g.lastX = x(r.stages[st].p);
        } else {
          groups.push({ stages: [st], lastX: x(r.stages[st].p) });
        }
      }
      for (const g of groups) {
        g.stages.sort((a, b) => STAGES.indexOf(a) - STAGES.indexOf(b));
        g.p = g.stages.reduce((s, st) => s + r.stages[st].p, 0) / g.stages.length;
        g.cx = x(g.p);
        g.half = 7 + (g.stages.length - 1) * 4.5;
      }
      const groupOf = st => groups.find(g => g.stages.includes(st));
      const arrows = present
        .slice(1)
        .map((st, k) => {
          const [a, b] = [groupOf(present[k]), groupOf(st)];
          if (a === b) {
            return "";
          }
          const dir = b.cx > a.cx ? 1 : -1;
          const x1 = a.cx + dir * (a.half + 1),
            x2 = b.cx - dir * (b.half + 3);
          if ((x2 - x1) * dir < 6) {
            return ""; // touching dots: no room for an arrow, the letters' order still tells
          }

          // shallow for short hops, so the arrowhead keeps pointing along the line
          const bow = Math.min(12, Math.max(2.5, Math.abs(x2 - x1) / 5));
          return `<path class="st-prog-line" d="M${x1} ${cy - dir * 2}Q${(x1 + x2) / 2} ${cy - dir * bow} ${x2} ${cy - dir * 2}" marker-end="url(#stArrow)"/>`;
        })
        .join("");
      const tipOf = st => {
        const d = r.stages[st];
        return `${WOJ_NAMES[r.woj][1]}, etap ${STAGE_NAMES[st]}: ${pct(d.p)}, ${levelWords(d.w, "trudne")}\n${d.n} ark., typowo ${d.q} ${pluralQuestions(d.q)} i ≈${fmtMin(d.min)} pracy na arkusz`;
      };
      const dots = groups
        .map(g => {
          const ink = g.p < 0.2 || g.p >= 0.8 ? " st-ink-light" : "";
          const one = g.stages.length === 1;
          const tip = `${g.stages.map(tipOf).join("\n\n")}\nkliknij, aby pokazać ${one ? "te zadania" : "zadania z tego województwa"}`;
          const letters = g.stages
            .map(
              (st, k) =>
                `<text class="st-pm-letter" x="${(k - (g.stages.length - 1) / 2) * 9}" y="3.2" text-anchor="middle">${STAGE_LETTERS[st]}</text>`
            )
            .join("");
          return `<g class="st-pm${ink}" data-woj="${esc(r.woj)}"${one ? ` data-etap="${g.stages[0]}"` : ""} transform="translate(${g.cx},${cy})"><title>${esc(tip)}</title><rect x="${-g.half}" y="-7" width="${2 * g.half}" height="14" rx="7" style="${levelFill(g.p)}"/>${letters}</g>`;
        })
        .join("");
      const times = STAGES.map(st => (r.stages[st] ? r.stages[st].min : "–")).join(" → ");
      const warn = r.skew
        ? `<text class="st-prog-warn" x="${LW + PW + TW}" y="${cy + 4}"><title>etapy tego województwa pochodzą głównie z różnych lat, a arkusze z roku na rok robią się trudniejsze</title>⚠</text>`
        : "";
      return (
        `<g class="st-erow" data-woj="${esc(r.woj)}"><rect class="st-erow-bg" x="0" y="${cy - RH / 2}" width="${LW + PW + TW + 16}" height="${RH}" rx="4"/>` +
        `<text class="st-prog-name" x="${LW - 14}" y="${cy + 4}" text-anchor="end">${esc(WOJ_NAMES[r.woj][1])}</text>` +
        (present.length
          ? `${arrows}${dots}<text class="st-prog-time" x="${LW + PW + 18}" y="${cy + 4}">${times} min</text>${warn}`
          : `<text class="st-prog-none" x="${x(0)}" y="${cy + 4}">brak arkuszy w tym zakresie</text>`) +
        "</g>"
      );
    })
    .join("");
  const w = LW + PW + TW + 16;
  return `<div class="st-scroll st-prog"><svg class="st-svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Trudność kolejnych etapów w województwach"><defs><marker id="stArrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0.5 8 4 0 7.5z" class="st-arrow-head"/></marker></defs>${bands}<text class="st-prog-head" x="${LW + PW + 18}" y="14">czas na arkusz</text>${body}</svg></div>`;
}

// --- Działy: level distribution per catalog category, hardest first -------------------------
// One bar per category or topic; each level's segment shows those questions in the list
// (`target`: the data attribute naming what the segment narrows to, data-cat or data-leaf).
const levelBar = (levels, target) => {
  const n = levels.reduce((s, x) => s + x, 0);
  return `<span class="st-bar">${levels
    .map((c, i) =>
      c
        ? `<button type="button" ${target} data-lvl="${i + 1}" style="flex:${c};background:var(--lv${i + 1})" title="${esc(`${TRUD_LABELS[i + 1]}: ${c} z ${n} — kliknij, aby pokazać te zadania`)}"></button>`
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

  // a category's row unfolds its topics in place (filters untouched); the bars' segments are
  // what leads to the questions
  return `<div class="st-rows">${rows
    .map(r => {
      const open = r.cat === statsUi.openCat;
      const target = `data-cat="${esc(r.cat)}"`;
      const leaves = open
        ? Difficulty.leafRows(qs, (CATALOG.find(([c]) => c === r.cat) || [null, []])[1])
            .map(
              l =>
                `<div class="st-row st-leaf"><span class="st-row-label">${esc(l.topic)}</span><span class="st-row-n">${l.n}</span>${levelBar(l.levels, `data-leaf="${esc(l.topic)}"`)}</div>`
            )
            .join("")
        : "";
      return (
        `<div class="st-row st-trow"><button type="button" class="st-row-label st-fold" ${target} aria-expanded="${open}"><span class="st-caret" aria-hidden="true">${open ? "▾" : "▸"}</span>${esc(r.cat)}</button>` +
        `<span class="st-row-n">${r.n}</span>${levelBar(r.levels, target)}</div>${leaves}`
      );
    })
    .join("")}</div>${levelLegend()}`;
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
    (marked
      ? ""
      : '<p class="st-empty">W tym widoku nie ma jeszcze oznaczonych zadań — przycisk ✓ przy zadaniu oznacza je jako zrobione (drugi klik: ✗ do poprawy).</p>') +
    `<div class="st-rows">${rows
      .map(r => {
        const done = r.zrob + r.blad;
        const bar = done
          ? `${seg(r, "zrob", "ok", "zrobione")}${seg(r, "blad", "bad", "do poprawy")}`
          : '<span class="none" style="flex:1"></span>';
        return (
          `<div class="st-row st-prow"><span class="st-row-label">${TRUD_LABELS[r.level]}</span>` +
          `<span class="st-bar">${bar}</span>` +
          // the two shares as complements, so the rounded pair always adds up to 100%
          `<span class="st-row-n">✓ ${r.zrob}${done ? ` (${pct(r.zrob / done)})` : ""}</span>` +
          `<span class="st-row-n">✗ ${r.blad}${done ? ` (${100 - Math.round((r.zrob / done) * 100)}%)` : ""}</span></div>`
        );
      })
      .join("")}</div>` +
    '<div class="st-legend"><span class="st-swatch" style="background:var(--st-ok)"></span><span>✓ zrobione</span><span class="st-swatch" style="background:var(--st-bad)"></span><span>✗ do poprawy</span></div>' +
    noteStatsHtml(qs)
  );
}

// The note's situations in this view: one row per tag in use, under its group's name, with
// its questions per difficulty level — so "błąd rachunkowy" mostly on easy questions reads as
// carelessness, on hard ones as a real gap. A segment shows those questions in the list.
function noteStatsHtml(qs) {
  const tagsOf = new Map(qs.map(q => [q, progressMarks.get(q.hash)?.t || []]));
  const groups = NOTE_TAGS.map(([group, tags]) => {
    // most frequent first within a group (stable sort keeps NOTE_TAGS order on ties); the
    // label | bar | count columns are the ✓/✗ rows' above, so the bars line up with theirs
    const rows = tags
      .map(([id, label]) => ({ id, label, list: qs.filter(q => tagsOf.get(q).includes(id)) }))
      .filter(r => r.list.length)
      .sort((a, b) => b.list.length - a.list.length)
      .map(
        ({ id, label, list }) =>
          `<div class="st-row st-prow"><span class="st-row-label">${esc(label)}</span>${levelBar(Difficulty.levelCounts(list), `data-uwagi="${id}"`)}<span class="st-row-n">${list.length}</span></div>`
      )
      .join("");
    return rows ? `<div class="st-row-group">${esc(group)}</div>${rows}` : "";
  }).join("");
  return (
    '<h3 class="st-subh">Notatki</h3>' +
    (groups
      ? `<div class="st-rows">${groups}</div>${levelLegend()}`
      : '<p class="st-empty">W tym widoku nie ma notatek z zaznaczoną sytuacją — zaznaczysz ją w notatce ✎ przy zadaniu.</p>')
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
    etapy: () => stagesHtml(ps),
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
  statsUi.cell = statsUi.pinSeen = statsPinned = null;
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

// "Show these questions": a click on a chart narrows the filters by one more facet and opens
// the list (everything else kept; Back returns to the chart). Staying on the chart would only
// redraw it for the narrowed set — one region of the map, one stage's dot — which says little.
function statsNarrow(patch) {
  const o = { ...serialize(), ...patch };
  delete o.widok;
  if (patch.topic) {
    delete o.tmode; // a category = its leaves OR-ed
  }
  statsGo(o);
  scrollTo(0, 0);
}

// a region / ranking row (Mapa) or a stage dot (Etapy): that voivodeship's questions, in the list
const showWojOf = ({ woj, etap }) => statsNarrow({ woj: [woj], ...(etap ? { etap: [etap] } : {}) });

// a Działy bar segment: that category's (or topic's) questions at that level, in the list;
// a Notatki one (Moje postępy): that note situation's questions at that level
function showLevelOf({ leaf, cat, uwagi, lvl }) {
  if (uwagi) {
    return statsNarrow({ uwagi: [uwagi], trud: [lvl] }); // a Notatki row (Moje postępy)
  }
  const leaves = leaf ? [leaf] : (CATALOG.find(([c]) => c === cat) || [null, []])[1];
  statsNarrow({ topic: leaves.filter(l => INDEX.topic?.[l]), trud: [lvl] });
}

// one delegate for every control inside the stats view
function onStatsClick(e) {
  const icon = e.target.closest(".info-i[data-info]");
  if (icon) {
    showInfotip(icon, icon.dataset.info);
    return;
  }
  const t = e.target.closest(
    "[data-tab], [data-stage], [data-cell], [data-act], [data-open], [data-woj], [data-lvl], [data-cat], [data-post]"
  );
  if (!t) {
    return;
  }
  if (t.dataset.tab) {
    statsTab = t.dataset.tab;
    statsUi.cell = statsUi.pinSeen = statsPinned = null;
    writeUrl(false); // tabs within the view replace, like the other non-filter state
  } else if (t.dataset.stage) {
    statsUi[t.dataset.key] = t.dataset.stage;
    if (t.dataset.key === "stage") {
      statsUi.cell = statsUi.pinSeen = statsPinned = null; // a profile from another stage under this grid would mislead
      writeUrl(false);
    }
  } else if (t.dataset.cell) {
    clearTimeout(hoverTimer);
    statsPinned = statsUi.pinSeen = t.dataset.cell; // a click pins it in the URL, to share
    writeUrl(false);
    return showProfile(t.dataset.cell);
  } else if (t.dataset.open) {
    return openPaper(t.dataset.open);
  } else if (t.dataset.woj) {
    return showWojOf(t.dataset);
  } else if (t.dataset.lvl) {
    return showLevelOf(t.dataset);
  } else if (t.dataset.cat) {
    statsUi.openCat = statsUi.openCat === t.dataset.cat ? null : t.dataset.cat;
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
  statsBody.addEventListener("mouseleave", () => {
    mapHighlight(null);
    barHighlight(null);
    hideQPop();
  });

  // the year slider: two range inputs over one track. The chart under it follows every step of
  // a drag (at most one per year, a few ms each); the slider itself is left alone, as a full
  // re-render would drop the drag.
  const sliderYears = e => {
    const dual = e.target.closest(".st-dual");
    const [from, to] = dual.querySelectorAll("input");
    if (Number(from.value) > Number(to.value)) {
      e.target.value = (e.target === from ? to : from).value;
    }
    const years = dual.dataset.years.split(",");
    const last = years.length - 1 || 1;
    dual.style.setProperty("--a", from.value / last);
    dual.style.setProperty("--b", to.value / last);
    dual.classList.toggle("from-top", fromOnTop(Number(from.value), Number(to.value), last));
    return [years[from.value], years[to.value]];
  };
  statsBody.addEventListener("input", e => {
    if (e.target.dataset.range) {
      [statsUi.from, statsUi.to] = sliderYears(e);
      statsBody.querySelector(".st-range-val").textContent = yearsLabel(statsUi.from, statsUi.to);
      if (statsTab === "mapa") {
        statsBody.querySelector(".st-maprow").outerHTML = mapRowHtml(statsPapers, statsUi.mapStage);
      } else {
        statsBody.querySelector(".st-prog").outerHTML = progHtml(statsPapers);
      }
    }
  });
}
