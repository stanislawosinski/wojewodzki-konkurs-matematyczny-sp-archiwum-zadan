// biome-ignore-all lint/correctness/noUnusedVariables: top-level bindings here are cross-file globals, used by the later classic scripts (see index.html load order)
"use strict";

// HTML producers + shared DOM widgets: the question/key-sheet renderers, the facet
// checkbox UI, the print kratka SVG and the copy/info popovers. Reads mutable app
// state (state.js, loaded after this file) at call time only — nothing here runs
// before all scripts have loaded, except the self-contained widget setup below.

// Print brudnopis kratka: the 5 mm grid must be a real inline <svg> (vector), NOT a CSS
// background-image. Chrome's print-to-PDF rasterizes background-images (gradient AND svg alike) at
// ~screen DPI, then upscales to the physical size → blurry. An inline <svg> path is emitted as
// vector (and, being foreground, prints without the "Background graphics" toggle). Defined once as a
// <defs> path in absolute px (1 CSS px = 1/96 in, so 5 mm prints true); each .scratch <use>s it and
// its own 100%-sized viewport clips the grid to the (variable) scratch height. MAX ≥ any A4 scratch.
const [GRID_DEF, GRID_SVG] = (() => {
  const PXMM = 96 / 25.4,
    MAX = 300,
    px = mm => +(mm * PXMM).toFixed(2),
    sw = px(0.125);
  let d = "";
  for (let mm = 5; mm <= MAX; mm += 5) {
    d += `M0 ${px(mm)}H${px(MAX)}M${px(mm)} 0V${px(MAX)}`; // interior lines only (start 5); the CSS border draws the box edges
  }
  const def =
    `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>` +
    `<path id="grid5mm" d="${d}" fill="none" stroke="#d6d6d6" stroke-width="${sw}"/></defs></svg>`;

  // Just the interior grid; the frame/edges are a CSS border on the box (see app.css .grid rule),
  // which round()-snaps to whole 5 mm cells so the border sits one cell past the last line, no sliver.
  const svg = `<svg class="grid" width="100%" height="100%" aria-hidden="true"><use href="#grid5mm"/></svg>`;
  return [def, svg];
})();
document.body.insertAdjacentHTML("afterbegin", GRID_DEF); // deferred script → body exists

// copy to clipboard via a throwaway textarea + execCommand — works off file:// too,
// where navigator.clipboard (secure-context only) is unavailable
const copyText = t => {
  const ta = document.createElement("textarea");
  ta.value = t;
  ta.style.cssText = "position:fixed;top:0;opacity:0";
  document.body.append(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } catch (_e) {}
  ta.remove();
};

// reusable "copied" popover, shown just below whatever was clicked; auto-hides after 1s
const copytip = Object.assign(document.createElement("div"), {
  className: "copytip",
  textContent: "Skopiowano do schowka",
  hidden: true
});
document.body.append(copytip);
let copytipTimer;
const flashCopied = el => {
  const r = el.getBoundingClientRect();
  copytip.style.left = `${r.left + r.width / 2}px`;
  copytip.style.top = `${r.bottom}px`;
  copytip.hidden = false;
  clearTimeout(copytipTimer);
  copytipTimer = setTimeout(() => {
    copytip.hidden = true;
  }, 1000);
};

// shared info popover for the facet ⓘ icons: click an icon to show its note under it,
// click the same icon / anywhere else / Escape to dismiss. Positioned fixed, clamped to viewport.
const infotip = Object.assign(document.createElement("div"), {
  className: "infotip",
  hidden: true
});
document.body.append(infotip);
let infotipFor = null;
const hideInfotip = () => {
  infotip.hidden = true;
  infotipFor = null;
};
const showInfotip = (icon, text) => {
  if (infotipFor === icon) {
    return hideInfotip(); // same icon again = toggle off
  }
  infotip.textContent = text;
  infotip.hidden = false;
  infotipFor = icon;
  const r = icon.getBoundingClientRect(),
    w = infotip.offsetWidth;
  infotip.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`;
  infotip.style.top = `${r.bottom + 6}px`;
};

// topic tree: present leaves grouped under their catalog categories in catalog order;
// leaves missing from the catalog trail under "(poza katalogiem)". [{cat, leaves:[...]}, ...]
function topicGroups(present) {
  const has = new Set(present),
    seen = new Set(),
    out = [];
  for (const [cat, leaves] of CATALOG) {
    const hit = leaves.filter(l => has.has(l));
    if (!hit.length) {
      continue;
    }
    out.push({ cat, leaves: hit });
    for (const l of hit) {
      seen.add(l);
    }
  }
  const extra = present.filter(l => !seen.has(l)).sort();
  if (extra.length) {
    out.push({ cat: "(poza katalogiem)", leaves: extra });
  }
  return out;
}

// ordered checkbox entries for a non-topic facet ({value} rows). The topic facet builds its
// own tree in buildTopicFacet, so it never reaches here.
function facetEntries(f, present) {
  let vals;
  if (f.order) {
    vals = [
      ...f.order.filter(v => present.includes(v)),
      ...present.filter(v => !f.order.includes(v)).sort()
    ];
  } else if (f.numeric) {
    vals = present.slice().sort((a, b) => Number(a) - Number(b));
  } else {
    vals = present.slice().sort();
  }
  return vals.map(v => ({ value: v }));
}

const countSpans = {}; // facetKey -> { value: <span> }

// the ⓘ explanation button; empty string when there's no note for this row
const infoIcon = t =>
  t
    ? ` <button type="button" class="info-i" aria-label="Wyjaśnienie" data-info="${esc(t)}">ⓘ</button>`
    : "";

// a non-topic facet's checkbox rows (their count spans registered in countSpans)
function facetList(f, info) {
  const ul = document.createElement("ul");
  ul.className = "facet-list";
  let group;
  for (const entry of facetEntries(f, Object.keys(INDEX[f.key] || {}))) {
    const v = entry.value,
      label = f.labelFor ? f.labelFor(v) : v,
      li = document.createElement("li");

    // a facet with groups (Notatka) gets a small head above each group's first row
    const g = f.groupOf?.(v);
    if (g && g !== group) {
      const head = document.createElement("li");
      head.className = "facet-group";
      head.textContent = g;
      ul.append(head);
    }
    group = g;
    li.className = "facet-opt";
    li.innerHTML =
      `<label><input type="checkbox" value="${esc(v)}">` +
      `<span class="opt-l">${esc(label)}</span><span class="opt-c"></span></label>` +
      infoIcon(info[v]); // ⓘ sits outside the label so clicking it never toggles the checkbox
    countSpans[f.key][v] = li.querySelector(".opt-c");
    ul.append(li);
  }
  return ul;
}

function buildFacetUI() {
  for (const f of FACETS) {
    countSpans[f.key] = {};
    const box = document.createElement("div");
    box.className = "facet";
    box.dataset.facet = f.key;
    if (f.key === "topic") {
      buildTopicFacet(box);
      facetsEl.append(box);
      continue;
    }
    const info = FACET_INFO[f.key] || {};

    // the Postęp header carries its two actions, right-aligned like the Temat mode toggle:
    // "✓ widoczne" stamps the whole current sheet (wired in app.js, no confirmation — only
    // unmarked questions change, so a slip is cheap to undo per question; enabled only in
    // "Pokaż id" mode, see update(), so it can't stamp the whole bank); ⇄ opens the
    // native import/export popover (#progPop, index.html) — no JS, popovertarget does it
    const actions =
      f.key === "post"
        ? `<span class="prog-actions">` +
          `<button type="button" class="prog-markall" disabled>✓ widoczne</button>` +
          `<button type="button" class="prog-xfer" popovertarget="progPop" title="Przenieś oznaczenia na inne urządzenie (eksport / import)">⇄</button>` +
          `</span>`
        : "";
    box.innerHTML = `<div class="facet-h">${esc(f.label)}${infoIcon(info._)}${actions}</div>`;
    box.append(facetList(f, info));
    facetsEl.append(box);
  }
}

// one leaf <li> — shared by the tree and flat list builders below
function topicLeafLi(v) {
  const li = document.createElement("li");
  li.className = "facet-opt";
  li.innerHTML =
    `<label><input type="checkbox" value="${esc(v)}">` +
    `<span class="opt-l" data-label="${esc(v)}">${esc(v)}</span><span class="opt-c"></span></label>` +
    infoIcon(TOPIC_DESC[v]);
  countSpans.topic[v] = li.querySelector(".opt-c");
  return li;
}

// grouped by catalog category, leaves nested under a parent checkbox that toggles them all
function buildTopicListTree() {
  const ul = document.createElement("ul");
  ul.className = "facet-list";
  for (const { cat, leaves } of topicGroups(Object.keys(INDEX.topic || {}))) {
    const catLi = document.createElement("li");
    catLi.className = "facet-cat";

    // parent checkbox + category label; data-label keeps the plain text for search highlighting
    catLi.innerHTML =
      `<label><input type="checkbox" class="cat-check">` +
      `<span class="cat-l" data-label="${esc(cat)}">${esc(cat)}</span></label>`;
    const kids = document.createElement("ul");
    kids.className = "topic-leaves";
    for (const v of leaves) {
      kids.append(topicLeafLi(v));
    }
    catLi.append(kids);
    ul.append(catLi);
  }
  return ul;
}

// single flat list, sorted by question count descending (ties broken alphabetically). Built
// in whole-corpus order; refreshFacetCounts re-sorts it live (sortTopicFlatList below) so the
// ranking tracks the current drill-down counts as other filters come and go
function buildTopicListFlat() {
  const ul = document.createElement("ul");
  ul.className = "facet-list";
  const present = Object.keys(INDEX.topic || {});
  present.sort((a, b) => INDEX.topic[b].length - INDEX.topic[a].length || a.localeCompare(b, "pl"));
  for (const v of present) {
    ul.append(topicLeafLi(v));
  }
  return ul;
}

// reorder the flat list by the live drill-down counts, descending; the tree keeps catalog order
function sortTopicFlatList(counts) {
  const ul = facetsEl.querySelector('.facet[data-facet="topic"] .facet-list');
  const lis = [...ul.children];
  lis.sort((a, b) => {
    const va = a.querySelector("input").value,
      vb = b.querySelector("input").value;
    return (counts[vb] || 0) - (counts[va] || 0) || va.localeCompare(vb, "pl");
  });
  ul.append(...lis); // appending existing nodes moves them; checkbox state survives
}

const buildTopicList = () => (topicView === "flat" ? buildTopicListFlat() : buildTopicListTree());

// The view toggle advertises the view it switches TO: list bars in tree view, an indent-guide
// tree in flat view. Both are same-size inline SVGs (currentColor, like the topbar bulb), so
// toggling never shifts the radios and the icon follows the theme ink (emoji wouldn't).
const TOPIC_VIEW_BTN = {
  tree: {
    title: "Pokaż jako listę",
    icon:
      `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">` +
      `<rect fill="currentColor" x="1" y="2.4" width="14" height="2.2" rx="1.1"/>` +
      `<rect fill="currentColor" x="1" y="6.9" width="14" height="2.2" rx="1.1"/>` +
      `<rect fill="currentColor" x="1" y="11.4" width="14" height="2.2" rx="1.1"/></svg>`
  },
  flat: {
    title: "Pokaż jako drzewo",
    icon:
      `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">` +
      `<path fill="none" stroke="currentColor" stroke-width="1.5" d="M3 2v9a2 2 0 0 0 2 2h2M3 6.5h4"/>` +
      `<rect fill="currentColor" x="9" y="1" width="6" height="3.2" rx="1"/>` +
      `<rect fill="currentColor" x="9" y="6" width="6" height="3.2" rx="1"/>` +
      `<rect fill="currentColor" x="9" y="11" width="6" height="3.2" rx="1"/></svg>`
  }
};

// The Temat facet: a tree/flat toggle (right of the label), an OR/AND mode toggle, an
// in-tree search box, and a live selected-count. Leaves stay .facet-opt so the generic
// selection/count/URL code (which targets ".facet-opt input") reaches them; the tree's
// .cat-check is deliberately not a ".facet-opt input" so it never round-trips into the URL —
// it's pure UI derived from leaves.
function buildTopicFacet(box) {
  box.innerHTML =
    `<div class="facet-h">Temat` +
    `<span class="topic-mode" role="radiogroup" aria-label="Dopasowanie tematów">` +
    `<span class="mode-opt"><label><input type="radio" name="topicMode" value="or" checked> dowolny</label>` +
    infoIcon("Zadanie pasuje, jeśli ma choć jeden z zaznaczonych tematów.") +
    `</span><span class="mode-opt"><label><input type="radio" name="topicMode" value="and"> każdy</label>` +
    infoIcon("Zadanie pasuje tylko wtedy, gdy ma wszystkie zaznaczone tematy naraz.") +
    `</span></span>` +
    `<button type="button" class="topic-view-toggle" title="${TOPIC_VIEW_BTN[topicView].title}" aria-label="Przełącz widok tematów: drzewo / lista">${TOPIC_VIEW_BTN[topicView].icon}</button></div>` +
    `<input type="text" class="topic-search" placeholder="szukaj tematu…" aria-label="Szukaj tematu">`;
  box.append(buildTopicList());
  box.insertAdjacentHTML("beforeend", `<div class="topic-count"></div>`);
}

// reflect each topic parent checkbox from its leaves: all on = checked, some on = indeterminate
function syncTopicParents() {
  for (const catLi of facetsEl.querySelectorAll('.facet[data-facet="topic"] .facet-cat')) {
    const cb = catLi.querySelector(".cat-check");
    const kids = [...catLi.querySelectorAll(".facet-opt input")];
    const on = kids.filter(k => k.checked).length;
    cb.checked = on > 0 && on === kids.length;
    cb.indeterminate = on > 0 && on < kids.length;
  }
}

// wrap every case-insensitive occurrence of q (non-empty, lowercased) in <mark>; text is escaped
function highlightMatch(text, q) {
  const low = text.toLowerCase();
  let out = "",
    i = 0;
  for (;;) {
    const j = low.indexOf(q, i);
    if (j < 0) {
      return out + esc(text.slice(i));
    }
    out += `${esc(text.slice(i, j))}<mark class="thl">${esc(text.slice(j, j + q.length))}</mark>`;
    i = j + q.length;
  }
}

// live topic-tree search: show leaves whose name contains the query (a whole category shows
// when ITS name matches), hide the rest, and highlight the match. Empty query restores everything.
// Selection is untouched — this only changes what's visible.
function filterTopicTree(query) {
  const q = query.toLowerCase();
  for (const catLi of facetsEl.querySelectorAll('.facet[data-facet="topic"] .facet-cat')) {
    const catL = catLi.querySelector(".cat-l"),
      catText = catL.dataset.label,
      catMatch = !!q && catText.toLowerCase().includes(q);
    catL.innerHTML = catMatch ? highlightMatch(catText, q) : esc(catText);
    let anyLeaf = false;
    for (const leafLi of catLi.querySelectorAll(".facet-opt")) {
      const opt = leafLi.querySelector(".opt-l"),
        text = opt.dataset.label,
        leafMatch = !!q && text.toLowerCase().includes(q),
        show = !q || catMatch || leafMatch;
      leafLi.hidden = !show;
      anyLeaf = anyLeaf || show;
      opt.innerHTML = leafMatch ? highlightMatch(text, q) : esc(text);
    }
    catLi.hidden = !(!q || catMatch || anyLeaf);
  }
}

// live topic-list search, the flat-view counterpart of filterTopicTree: no category layer,
// so each leaf just matches or hides on its own name.
function filterTopicFlat(query) {
  const q = query.toLowerCase();
  for (const leafLi of facetsEl.querySelectorAll(
    '.facet[data-facet="topic"] .facet-list > .facet-opt'
  )) {
    const opt = leafLi.querySelector(".opt-l"),
      text = opt.dataset.label,
      match = !!q && text.toLowerCase().includes(q);
    leafLi.hidden = !(!q || match);
    opt.innerHTML = match ? highlightMatch(text, q) : esc(text);
  }
}

// single verification badge for the reveal, given how many AI answers are shown (aiCount).
// The badge tracks the SHOWN answers so it never contradicts them (e.g. one dissenting Opus
// answer under a green "zgodne" badge). null = stay quiet (keyed, unresolved, nothing to show).
function verifBadge(q, aiCount) {
  const a = q.answer || {},
    m = a.model || {},
    hasKey = a.correct != null && a.correct !== "";
  if (q.suspect) {
    const b = {
      // badge label & colour by Opus verdict; blank verdict → generic suspect flag
      KEY_WRONG: { cls: "suspect", text: "Klucz prawdopodobnie błędny" },
      KEY_CORRECT: { cls: "ok", text: "Poprawność klucza potwierdzona" },
      SOLUTION_WRONG: { cls: "warn", text: "Klucz poprawny, ale rozwiązanie błędne" }
    }[q.suspect_verdict] || { cls: "suspect", text: "Klucz podejrzany — możliwy błąd w kluczu" };
    return { ...b, reason: q.suspect_reason };
  }

  // no key → the reveal's "Brak klucza" note states the status; no green "confirmed" badge (nothing to confirm against), only flag genuine AI disagreement
  if (!hasKey) {
    return aiCount > 1 ? { cls: "warn", text: "Modele AI niezgodne" } : null;
  }
  if (aiCount > 1) {
    return { cls: "warn", text: "Modele AI niezgodne" }; // key + ≥2 differing AI answers
  }
  if (aiCount === 1) {
    return { cls: "warn", text: "Niezgodne z kluczem" }; // one AI answer differs from key
  }
  if (m.agrees === true) {
    return { cls: "ok", text: "Zgodne z kluczem" }; // AI matched key, nothing to show
  }
  return null;
}

// AI answers worth showing: none when the key is confirmed (agrees); the AI's own answer when
// there's no key or the AI dissented; plus a distinct Opus dissent. Shared by the reveal + key sheet.
function aiAnswers(q) {
  const m = q.answer?.model || {},
    correct = q.answer?.correct;
  const hasKey = correct != null && correct !== "",
    primaryLabel = MODEL_LABELS[m.by] || "AI";
  const ai = [];
  if (!hasKey) {
    if (m.answer != null) {
      ai.push({ label: primaryLabel, answer: m.answer, sol: m.solution_html });
    }
  } else if (m.agrees === false && m.answer != null) {
    ai.push({ label: primaryLabel, answer: m.answer, sol: m.solution_html });
  }
  if (m.dissent && m.dissent.answer != null) {
    ai.push({ label: "Opus", answer: m.dissent.answer, sol: m.dissent.solution_html });
  }
  return ai;
}
const aiLine = x =>
  `Odpowiedź AI${x.label && x.label !== "AI" ? ` (${esc(x.label)})` : ""}: <b>${esc(x.answer)}</b>`;

// Compact answer-key entry for the print-only key sheet: number + answer + official derivation
// + AI verification. Three things print regardless of the showAI toggle, because without them
// the sheet misleads: the AI answer where no key exists (it is the only answer there is), a
// wrong-key warning, and the annulment note. The rest of the AI commentary stays behind showAI.
// the headline answer: the official key, the annulment note, or the AI stand-in for a missing key
function keyAnswerLine(q, hasKey, cancelled) {
  const m = q.answer?.model || {};
  if (hasKey) {
    return ` <span class="ka">Odpowiedź: <b>${answerHtml(q.answer.correct)}</b></span>`;
  }
  if (cancelled) {
    return ` <span class="ka">Zadanie anulowane — bez poprawnej odpowiedzi</span>`;
  }
  if (m.answer != null) {
    return `<div class="kai">${aiLine({ label: MODEL_LABELS[m.by] || "AI", answer: m.answer })}</div>`;
  }
  return "";
}

// AI verification lines for the key sheet: the wrong-key warning always, the rest behind showAI
function keyVerifLines(q, hasKey) {
  const m = q.answer?.model || {},
    p = [];
  if (q.suspect_verdict === "KEY_WRONG") {
    // a wrong key without a warning is worse than no key at all
    const aiAns = m.answer != null ? ` — odpowiedź AI: <b>${esc(m.answer)}</b>` : "";
    p.push(
      `<div class="kverif">Weryfikacja AI: <b class="suspect">Klucz prawdopodobnie błędny</b>${aiAns}</div>`
    );
    if (q.suspect_reason) {
      p.push(`<div class="kreason">${esc(q.suspect_reason)}</div>`);
    }
    return p;
  }
  if (!showAI) {
    return p;
  }
  const all = aiAnswers(q),
    extra = hasKey ? all : all.slice(1); // the keyless primary answer already printed above
  const badge = verifBadge(q, all.length);
  if (badge) {
    p.push(
      `<div class="kverif">Weryfikacja AI: <b class="${badge.cls}">${esc(badge.text)}</b></div>`
    );
    if (badge.reason) {
      p.push(`<div class="kreason">${esc(badge.reason)}</div>`);
    }
  }
  for (const x of extra) {
    p.push(`<div class="kai">${aiLine(x)}</div>`);
  }
  return p;
}

// One-line provenance note closing the key sheet, whenever any AI content printed on it. When the
// AI derivations are the only such content the note carries their class too, so the "Rozwiązania AI
// w kluczu" print toggle hides both — a note about AI content that isn't printing would be a lie.
function keyLegendHtml(keyEntries) {
  const verif = keyEntries.includes('class="kai"') || keyEntries.includes('class="kverif"');
  if (!verif && !keyEntries.includes("kai-sol")) {
    return "";
  }
  return `<div class="klegend${verif ? "" : " klegend-solai"}">Odpowiedzi, rozwiązania i adnotacje „AI” pochodzą od modeli AI — nie są częścią oficjalnego klucza.</div>`;
}

function renderKeyEntry(q, seq) {
  const a = q.answer || {},
    hasKey = a.correct != null && a.correct !== "";
  const cancelled = !hasKey && !!q.annulled;
  const p = [
    `<div class="kq"><span class="kn">Zadanie ${seq ?? q.number}.</span> <span class="hash">(${q.hash})</span>`,
    keyAnswerLine(q, hasKey, cancelled),
    ...keyVerifLines(q, hasKey)
  ];

  // the derivation: the official one whenever the organiser published it, the AI's where its
  // answer stands in for a missing key. *_html fields are trusted HTML by design.
  const sol = hasKey || cancelled ? a.solution_html : a.model?.solution_html;
  if (sol) {
    p.push(
      hasKey || cancelled
        ? `<div class="ksol">${sol}</div>`
        : `<div class="ksol kai-sol"><em>Rozwiązanie AI:</em> ${sol}</div>`
    );
  } else if (q.sol_ai) {
    p.push(`<div class="ksol kai-sol"><em>Rozwiązanie AI:</em> ${q.sol_ai}</div>`);
  }

  // the organiser's scoring scheme, where the key printed one
  if (a.rubric_html) {
    p.push(`<div class="ksol krubric">${a.rubric_html}</div>`);
  }
  return `${p.join("")}</div>`;
}

// The marker actually shown for a question: the data's own judgement (q.mental), unless the
// gutter button overrode it for this view. Display only — the "W pamięci" facet keeps filtering
// on q.mental, so an override never changes which questions a shared filter returns.
function mentalLevel(q) {
  const o = mentalOverrides.get(q.hash);
  if (o === "off") {
    return "";
  }
  if (o === "on") {
    return q.mental || "wprost"; // forced onto a question the pass didn't flag → the plain 🧠
  }
  return q.mental || "";
}

// The 🧠/💡 marker in the question header. Where the judgement came with a hint the marker is a
// clicking the glyph opens the hint in the shared ⓘ popover (data-info carries it, same as the
// facet icons). The hint is a "start here" nudge that never names the result, so it deliberately
// sits OUTSIDE .reveal — you can read it without spoiling the answer.
function mentalMarkHtml(q) {
  const lvl = mentalLevel(q);
  if (!lvl) {
    return "";
  }

  // the hint belongs to the data's own judgement; a marker forced on from the gutter has none
  const hint = lvl === q.mental ? q.mental_hint : "";
  const title = hint ? `${MENTAL_TITLE[lvl]} — kliknij po podpowiedź` : MENTAL_TITLE[lvl];
  const info = hint ? ` data-info="${esc(hint)}"` : "";
  return `<span class="mmark" title="${esc(title)}"${info}>${MENTAL_GLYPH[lvl]}</span>`;
}

// The 🪤/⚠️ trap marker in the question header; clicking it opens the note in the shared ⓘ
// popover, like the 💡 hint. The note names the trap (never the result), so it is click-only, and
// the marker is screen-only (app.css @media print) — on a printed sheet it would give it away.
// "Trudność" marker: five rising bars, the first `level` filled (Facets.difficultyLevel). The
// glyph opens the details in the shared .infotip popover, like the 🧠/🪤 markers. Numbers only
// in the text (percentiles, a fixed stage name), so esc() on data-info is belt and braces.
// a multi-part task judged part by part: its level is the mean of its 1-point parts, so say
// so and name the hardest part and the level of getting the whole task flawless
function partsInfo(q) {
  const parts = q.trud_czesci;
  if (!parts?.length) {
    return "";
  }
  const lv = p => Facets.difficultyLevel(p);
  let hardest = 0;
  parts.forEach((c, i) => {
    if (c.pct > parts[hardest].pct) {
      hardest = i;
    }
  });
  return (
    `Zadanie ocenione po częściach (${parts.length} × 1 pkt): poziom to średnia części; ` +
    `najtrudniejsza część ${hardest + 1}: ${lv(parts[hardest].pct)}/5, ` +
    `całość bez żadnego błędu: ${lv(q.trud_cale.pct)}/5. `
  );
}

function difficultyMarkHtml(q) {
  const level = Facets.difficultyLevel(q.trud_pct);
  if (!level) {
    return "";
  }
  const bars = [1, 2, 3, 4, 5]
    .map(
      i =>
        `<rect x="${(i - 1) * 4}" y="${12 - 2 * i - 2}" width="3" height="${2 * i + 2}"${i > level ? ' class="off"' : ""}/>`
    )
    .join("");
  const label = TRUD_LABELS[level];

  // relative to whichever side is the majority ("harder than 0%" says nothing), capped at 99%
  // because the very hardest/easiest question would otherwise read "than 100%"
  const rel = p =>
    p >= 0.5
      ? `trudniejsze niż ${Math.min(99, Math.round(p * 100))}%`
      : `łatwiejsze niż ${Math.min(99, Math.round((1 - p) * 100))}%`;
  const info =
    `Trudność ${level}/5 (${label.toLowerCase()}): ${rel(q.trud_pct)} zadań w archiwum` +
    (q.trud_pct_etap == null
      ? ""
      : `, ${rel(q.trud_pct_etap)} zadań etapu ${STAGE_GENITIVE[q.stage] || q.stage}`) +
    `. ${partsInfo(q)}`.trimEnd();
  return (
    `<span class="dmark" title="${esc(`Trudność ${level}/5: ${label.toLowerCase()} — kliknij po szczegóły`)}" data-info="${esc(info)}">` +
    `<svg viewBox="0 0 19 12" width="19" height="12" aria-label="Trudność ${level}/5">${bars}</svg></span>`
  );
}

function trapMarkHtml(q) {
  if (!q.trap_sila) {
    return "";
  }
  const title = `${TRAP_TITLE[q.trap_sila]} — kliknij, aby zobaczyć, na czym polega`;
  return `<span class="tmark" title="${esc(title)}" data-info="${esc(q.trap_note)}">${TRAP_GLYPH[q.trap_sila]}</span>`;
}

const mentalBtnTitle = q =>
  mentalLevel(q)
    ? "Znacznik „w pamięci” włączony — kliknij, aby zdjąć go z tego zadania"
    : "Znacznik „w pamięci” wyłączony — kliknij, aby oznaczyć to zadanie";

// The ×N duplicate chip (the same question on other sheets) and the ~N variant chip (the
// same problem with different numbers) — build.mjs stamps the cluster's hashes into
// q.dup / q.sim. Hover lists the other sheets; click shows the cluster via "Pokaż id"
// (wired in app.js).
const clusterSheets = (q, hashes) =>
  hashes
    .filter(h => h !== q.hash)
    .map(h => byHash[h])
    .filter(Boolean)
    .map(s => `${s.wojewodztwo} ${s.school_year} (${s.stage})`)
    .join(", ");

function dupMarkHtml(q) {
  if (!q.dup) {
    return "";
  }
  const title = `To samo zadanie występuje też w: ${clusterSheets(q, q.dup)} — kliknij, aby zobaczyć wszystkie wystąpienia`;
  return `<button type="button" class="dupmark" title="${esc(title)}" aria-label="pokaż wszystkie wystąpienia zadania">×${q.dup.length}</button>`;
}

function simMarkHtml(q) {
  if (!q.sim) {
    return "";
  }
  const title = `Wariant tego zadania (inne liczby lub inne ujęcie) występuje w: ${clusterSheets(q, q.sim)} — kliknij, aby zobaczyć wszystkie warianty`;
  return `<button type="button" class="simmark" title="${esc(title)}" aria-label="pokaż wszystkie warianty zadania">~${q.sim.length}</button>`;
}

// The ✓/✗ progress chip, after the dup/sim chips: click cycles none → ✓ zrobione →
// ✗ do poprawy → none (persisted in progressMarks). A header chip, not a gutter pin, so it
// stays tappable on phones, where the whole gutter is hidden. Shows the question's OWN mark
// only; a mark inherited from a duplicate affects the Postęp facet (progressStatus), not
// this chip — the facet ⓘ explains that rule.
function progMarkHtml(q) {
  const m = progressMarks.get(q.hash),
    s = m?.s || ""; // a note-only record renders as unmarked
  return `<button type="button" class="progmark${s ? ` ${s}` : ""}" title="${esc(progTitle(m))}" aria-label="oznacz postęp zadania">${PROG_GLYPH[s]}</button>`;
}

// ✎ note chip, after the ✓/✗ chip: opens the shared per-question note editor (#notePop).
// Rendered for every question but hidden until the question has a mark or a note — no
// clutter on untouched questions, and toggleProgressMark can reveal it in place.
function progNoteHtml(q) {
  const m = progressMarks.get(q.hash);
  return (
    `<button type="button" class="prognote${m?.n || m?.t ? " has" : ""}"${m ? "" : " hidden"}` +
    ` title="${esc(noteTitle(m))}" aria-label="notatka do zadania">✎</button>`
  );
}

// the left-gutter block (select box + optional reorder arrows) and the three per-question
// pin buttons ("w pamięci" marker, brudnopis size, figure format) that sit beside the question body
function questionControlsHtml(q, seq, half, override, figFmt, figDefault) {
  // left-gutter controls wrapped in one .gutter group so they dim together and hover as a unit
  const reorder =
    seq == null
      ? "" // ordered "Pokaż id" mode: arrows reorder the id list, × drops it
      : `<button type="button" class="reorder remove" title="Usuń z listy id" aria-label="usuń">×</button>` +
        `<button type="button" class="reorder up" title="Przesuń w górę" aria-label="w górę"><span>▾</span></button>` +
        `<button type="button" class="reorder down" title="Przesuń w dół" aria-label="w dół">▾</button>`;
  const parts = [
    `<div class="gutter">${reorder}<label class="selectbox" title="zaznacz do wydruku"><input type="checkbox"${selectedSet.has(q.hash) ? " checked" : ""}></label></div>`
  ];

  // per-question brudnopis override, left of the eye; hidden in print & when global brudnopis is off.
  // grey glyph = the size "auto" resolves to under the current global mode; green (.on) = a pinned override.
  const autoSize = autoScratch(half, scratchMode());
  parts.push(
    `<button type="button" class="scratch-toggle${override ? " on" : ""}" title="${scratchTitle(override, autoSize)}" aria-label="brudnopis zadania" data-scratch="${override}">${scratchGlyph(override || autoSize)}</button>`
  );

  // "W pamięci" marker override, left of the brudnopis control. Display-only: it flips the 🧠/💡
  // in the header (screen + print), never the data. Green (.on) = this view disagrees with the pass.
  const lvl = mentalLevel(q);
  parts.push(
    `<button type="button" class="mental-toggle${mentalOverrides.has(q.hash) ? " on" : ""}" title="${esc(mentalBtnTitle(q))}" aria-label="znacznik w pamięci">${lvl ? MENTAL_GLYPH[lvl] : "–"}</button>`
  );
  if ((q.figsvg || []).length) {
    parts.push(
      // only for questions whose figures have a vector redraw
      // glyph = current format (⊞ raster / △ vector); green (.on) = pinned away from the current default (see the click handler)
      `<button type="button" class="svgtoggle${figFmt !== figDefault ? " on" : ""}" title="${figFmt === "svg" ? "Pokaż rysunek rastrowy (PNG)" : "Pokaż rysunek wektorowy (SVG)"}" aria-label="przełącz format rysunku">${figFmt === "svg" ? "△" : "⊞"}</button>`
    );
  }

  parts.push(figSizeButtonsHtml(q)); // –/+ figure-size row; "" when the question has no figure
  return parts.filter(Boolean).join("\n");
}

// the –/+ figure-size buttons (figure-controls row); "" when there's nothing to resize.
// Both light green (.on) while a size is pinned for this question.
function figSizeButtonsHtml(q) {
  if (!(q.figures || []).length) {
    return "";
  }
  const on = figSizeOverrides.get(q.hash) ? " on" : "";
  return (
    `<button type="button" class="figsize dec${on}" title="Zmniejsz rysunek" aria-label="zmniejsz rysunek" data-dir="-1">−</button>` +
    `<button type="button" class="figsize inc${on}" title="Powiększ rysunek" aria-label="powiększ rysunek" data-dir="1">+</button>`
  );
}

// The exact redraw shares the figure's viewBox, so stretched over it the two line up; it
// stays invisible until the reveal's 📐 button fades it in (see toggleExactFigure).
function withExactOverlay(q, fig, img) {
  if (!(q.figexact || []).includes(fig)) {
    return img;
  }
  return `<span class="figwrap">${img}<img class="fig-exact" src="figures/exact/${esc(fig.replace(/\.png$/, ".svg"))}" loading="lazy" alt=""></span>`;
}

// the lazy <img> tags for a question's figures, honouring the current format pin
function figuresHtml(q, figFmt, seq) {
  const hasSvg = new Set(q.figsvg || []);
  const step = figSizeOverrides.get(q.hash) || 0;

  // per-question size pin (CSS zoom; prints too). max-width:none is load-bearing: a
  // percentage max-width re-resolves in the zoomed coordinate space and would cancel the
  // zoom out entirely — the .figs flex parent re-centers whatever overflows the column.
  const zoom = step ? ` style="zoom:${figZoom(step)};max-width:none"` : "";
  const parts = [];
  for (const fig of q.figures || []) {
    // A 400 dpi figure is laid out at its 200 dpi size, so the extra pixels go to
    // sharpness rather than to a picture twice as large. (srcset "2x" does NOT do this:
    // src joins the candidate list as 1x and wins on a non-retina display.)
    const d = q.figdim?.[fig];
    const dim = d ? ` width="${d[0]}" height="${d[1]}"` : "";

    // the gutter △ swaps src between these two; the SVG shares the bitmap's viewBox, so dim still holds
    const hasVec = hasSvg.has(fig),
      png = `figures/${esc(fig)}`,
      svg = `figures/svg/${esc(fig.replace(/\.png$/, ".svg"))}`;
    const swap = hasVec ? ` data-png="${png}" data-svg="${svg}"` : "";
    parts.push(
      withExactOverlay(
        q,
        fig,
        `<img class="fig" src="${hasVec && figFmt === "svg" ? svg : png}"${dim}${zoom}${swap} loading="lazy" alt="rysunek do zadania ${seq ?? q.number}">`
      )
    );
  }
  if (!parts.length) {
    return "";
  }
  return `<div class="figs">\n${parts.join("\n")}\n</div>`;
}

// the A–D choice list; the correct one is tagged for the reveal styling
function choicesHtml(q, correct) {
  if (!q.choices?.length) {
    return "";
  }
  const parts = ['<ol class="choices">'];
  for (const c of q.choices) {
    parts.push(
      `<li class="choice${c.label === correct ? " correct" : ""}"><span class="lbl">${esc(c.label)}.</span> ${c.html}</li>`
    );
  }
  parts.push("</ol>");
  return parts.join("\n");
}

// the AI answers shown in the reveal: everything when the toggle is on; with it off, still the
// keyless stand-in — where no key exists the AI answer and its derivation are the only path
// there is (the printed key's reasoning) — and, like the printed key, the AI answer next to a
// wrong-key warning (in the key sheet's compact form: no derivation). The rest of the AI
// commentary stays behind the toggle.
const revealAi = q => {
  if (showAI) {
    return aiAnswers(q);
  }
  if (q.suspect_verdict === "KEY_WRONG") {
    return aiAnswers(q)
      .slice(0, 1)
      .map(x => ({ label: x.label, answer: x.answer }));
  }
  return q.answer?.correct || q.annulled ? [] : aiAnswers(q).slice(0, 1);
};

// what follows the answer line: the key's own derivation and, where the key printed one,
// its scoring scheme — either may be absent
function solutionBlocks(sol, rubric) {
  return [
    sol && `<div class="answer solution">${sol}</div>`,
    rubric && `<div class="answer rubric">${rubric}</div>`
  ].filter(Boolean);
}

// the key line(s) at the top of the reveal: the answer (or the annulled note) and, for a
// figure with an exact redraw, the 📐 toggle plus what the original gets wrong. 📐 sits inside
// the reveal on purpose: an exact figure often gives the answer away.
function keyLines(q, correct) {
  const fxBtn = q.figexact
    ? '<button type="button" class="fxtoggle">📐 Pokaż dokładny rysunek</button>'
    : "";
  const lines = [];
  if (correct) {
    lines.push(`<div class="answer">Odpowiedź: <b>${answerHtml(correct)}</b>${fxBtn}</div>`);
  } else if (q.annulled) {
    // no key because there is nothing to answer — a different gap than a paper published
    // without keys; the key sheet's wording
    lines.push('<div class="answer nokey">Zadanie anulowane — bez poprawnej odpowiedzi</div>');
  }
  if (q.figexact) {
    lines.push(`<div class="answer fx-note">${correct ? "" : fxBtn}${esc(q.fx_note)}</div>`);
  }
  return lines;
}

// the collapsed answer reveal: official key (answer + derivation), the "Brak klucza"
// note, and — when the AI experiment is on — the verification badge and AI answers
function revealHtml(q) {
  const correct = q.answer?.correct;
  const sol = q.answer?.solution_html;
  const rubric = q.answer?.rubric_html;

  // the wrong-key warning shows regardless of showAI — same rule as the printed key
  // (a wrong key without a warning is worse than no key at all)
  const ai = revealAi(q),
    badge = showAI || q.suspect_verdict === "KEY_WRONG" ? verifBadge(q, ai.length) : null;

  // the eye is always shown; no-key questions state "Brak klucza" (the AI stand-in follows below)
  const parts = [
    '<details class="reveal"><summary title="Pokaż odpowiedź"><span class="eye">👁</span></summary>'
  ];
  parts.push(...keyLines(q, correct));
  parts.push(...solutionBlocks(sol, rubric));

  // the AI-written derivation stands in wherever no published one exists — for those questions it is
  // the only path there is, so it shows regardless of the showAI toggle, labelled as AI
  if (!sol && q.sol_ai) {
    parts.push(`<div class="answer solution ai-sol"><em>Rozwiązanie AI:</em> ${q.sol_ai}</div>`);
  }
  if (!correct && !sol && !q.annulled) {
    parts.push('<div class="answer nokey">Brak klucza</div>'); // no official key → always state it
  }
  if (badge) {
    // AI section: 2rem gap divides it from the key content above
    parts.push(
      `<p class="verif">Weryfikacja AI: <b class="${badge.cls}">${esc(badge.text)}</b></p>`
    );
    if (badge.reason) {
      parts.push(`<p class="verif-reason">${esc(badge.reason)}</p>`); // AI's justification for questioning/confirming the key
    }
  }
  for (const x of ai) {
    parts.push(`<div class="answer ai">${aiLine(x)}</div>`);
  }
  if (ai.length === 1 && ai[0].sol) {
    parts.push(`<div class="answer solution ai-sol">${ai[0].sol}</div>`); // sole AI answer → show its reasoning
  }
  parts.push("</details>");
  return parts.join("\n");
}

function renderQuestion(q, seq) {
  // print "Brudnopis: auto" sizing: short closed (a–d) questions get half a page (two per sheet);
  // open, true/false series and anything with a figure get a whole page.
  const half = q.type === "closed_single" && !(q.figures || []).length;
  const geom = (q.topics || []).some(t => GEOM_LEAVES.has(t)) ? " geometry" : ""; // kratka "tylko w geometrii" target
  const override = scratchOverrides.get(q.hash) || ""; // '' | 'half' | 'full' — per-question brudnopis override

  // figure format shown for this question: a per-question pin (svgOverrides) or the global default (vectorPriority).
  const figDefault = vectorPriority ? "svg" : "png",
    figFmt = svgOverrides.get(q.hash) || figDefault;

  // meta tags inline in the header, right-aligned; each type toggled from the settings popup
  const metaHtml = [
    q.wojewodztwo && `<span class="tag ctx region">${esc(q.wojewodztwo)}</span>`,
    q.school_year && `<span class="tag ctx year">${esc(q.school_year)}</span>`,
    q.stage && `<span class="tag ctx stage">${esc(q.stage)}</span>`,
    ...(q.topics || []).map(t => `<span class="tag topic">${esc(t)}</span>`)
  ]
    .filter(Boolean)
    .join("");
  return [
    `<article class="q ${half ? "phalf" : "pfull"}${geom}${override ? ` scratch-pin-${override}` : ""}" id="${esc(q.id)}" data-hash="${q.hash}">`,
    questionControlsHtml(q, seq, half, override, figFmt, figDefault),
    '<div class="qbody">', // wraps the content so the print brudnopis .scratch below can flex-fill the rest of the page
    `<div class="qhead"><span class="qnum">Zadanie ${seq ?? q.number}.</span>` +
      `<span class="qid">(${q.points}p, ${q.est_min ? `<span class="estmin">≈${q.est_min} min, </span>` : ""}<span class="hash" title="kliknij, aby skopiować id">${q.hash}</span>)</span>` +
      mentalMarkHtml(q) +
      trapMarkHtml(q) +
      difficultyMarkHtml(q) +
      dupMarkHtml(q) +
      simMarkHtml(q) +
      progMarkHtml(q) +
      progNoteHtml(q) +
      `<span class="qmeta">${metaHtml}</span></div>`,
    `<div class="prompt">${q.prompt_html}</div>`,
    figuresHtml(q, figFmt, seq),
    choicesHtml(q, q.answer?.correct),
    revealHtml(q),
    "</div>", // /.qbody
    `<div class="scratch" aria-hidden="true">${GRID_SVG}</div>`, // print brudnopis filler (grows to fill the reserved page space; carries the 5 mm kratka)
    "</article>"
  ]
    .filter(Boolean)
    .join("\n");
}

// Short A–D choices read better as one row than as four lines. But "short" is a rendered
// width — a fraction in MathML is two characters and half a line tall — so nothing is
// guessed from the text: every list is laid out inline and the row is kept only where it
// measurably did not wrap. Batched write → read → write, so a page costs one reflow.
function layoutChoices(root) {
  const lists = [...root.querySelectorAll(".choices")].filter(
    ol => ol.children.length > 1 && !ol.querySelector("img")
  ); // an image not yet loaded measures 0 wide
  for (const ol of lists) {
    ol.classList.add("inline");
  }
  const wrapped = lists.filter(ol => {
    const k = ol.children;
    return k[0].offsetTop !== k[k.length - 1].offsetTop || ol.scrollWidth > ol.clientWidth;
  });
  for (const ol of wrapped) {
    ol.classList.remove("inline");
  }
}
