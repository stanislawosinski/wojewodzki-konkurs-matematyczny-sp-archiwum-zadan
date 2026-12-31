"use strict";

// Question browser: loads per-stage data shards, filters in memory, renders at most
// PAGE_SIZE questions into the DOM (paged). Runs off file:// and http(s). The facet
// index is built from DATA at startup (~1 ms); facet counts (browser/facets.js) update
// live per the drill-down rule.
//
// This file orchestrates: update() (filter → page → render) and the event wiring.
// Definitions live in defs.js, HTML producers in render.js, state + URL-hash
// serialization in state.js — classic deferred scripts sharing the global scope,
// loaded in that order (see index.html).

// phone layout active? Mirrors the app.css phone block — the 600 must stay in sync with it.
// Checked at event time, so crossing the breakpoint needs no resize listeners.
const isPhone = () => matchMedia("(max-width: 600px)").matches;

// diacritic fold for the free-text search, applied to both the index and the query so
// "trojkat" finds "trójkąt". NFD strips the combining marks; ł has no decomposition
// and needs its own mapping. Input is already lowercased.
const foldDiacritics = s =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l");

// The facet-filtered sheet (facets + search + exclusions) — update()'s default branch, the
// narrowing applied to a pasted "Pokaż id" list, and the pool "🎲 Wylosuj" samples from.
// `pasted`: the "Pokaż id" ids, exempt from the przyroda setting — an id asked for by name is
// shown; the setting only keeps przyroda out of browsing and drawing.
function facetMatched(pasted = null) {
  const excSet = new Set(idList(exc.value));
  const terms = foldDiacritics(search.value.toLowerCase()).split(/\s+/).filter(Boolean);

  // topic AND mode: a question must carry ALL selected topics (default OR = any of them)
  const andKeys = topicAnd ? new Set(["topic"]) : new Set();
  const gate = h =>
    !excSet.has(h) &&
    (showPrzyroda || pasted?.has(h) || !byHash[h].topics?.includes("przyroda")) &&
    terms.every(t => byHash[h]._search.includes(t));
  const hits = new Set(Facets.matchedHashes(INDEX, selections, gate, universe, andKeys));

  // DATA order = original document order
  return { matched: DATA.filter(q => hits.has(q.hash)), hits, gate, excSet, terms, andKeys };
}

// carry open reveals over to a freshly rendered qlist — re-rendering must not snap open
// answers shut (marking ✓ right after checking the answer is the normal flow)
const openRevealHashes = () =>
  new Set([...qlist.querySelectorAll(".reveal[open]")].map(d => d.closest(".q").dataset.hash));
function reopenReveals(hashes) {
  if (!hashes.size) {
    return;
  }
  for (const el of qlist.querySelectorAll(".q")) {
    if (hashes.has(el.dataset.hash)) {
      el.querySelector(".reveal").open = true;
    }
  }
}

// facet counts (drill-down) + per-value dimming. countBase = the shared gated pass that
// allFacetCounts would otherwise recompute (it equals the current matched set's hashes).
// Inputs are stashed so a ✓/✗ chip toggle can refresh counts without a full re-render;
// every filter change goes through update(), which re-stashes them.
let lastCountArgs = null;
function refreshFacetCounts(countSel, countGate, andKeys, countBase) {
  lastCountArgs = { countSel, countGate, andKeys, countBase };
  const allCounts = Facets.allFacetCounts(
    INDEX,
    countSel,
    countGate,
    FACETS.map(f => f.key),
    universe,
    andKeys,
    countBase
  );
  for (const f of FACETS) {
    const counts = allCounts[f.key];
    const spans = countSpans[f.key];
    for (const v in spans) {
      const n = counts[v] || 0;
      spans[v].textContent = n;
      spans[v].closest(".facet-opt").classList.toggle("dim", n === 0 && !selections[f.key].has(v));
    }
  }
  if (topicView === "flat") {
    sortTopicFlatList(allCounts.topic);
  }
}

function update() {
  const incIds = idList(inc.value),
    useInc = incIds.length > 0;

  // "Pokaż id": the pasted ids, in pasted order, deduped
  const seen = new Set();
  const pasted = incIds.filter(h => byHash[h] && !seen.has(h) && seen.add(h));

  // computed in both branches so the draw + default view share one query; ~7k Set ops, cheap
  const facet = facetMatched(useInc ? new Set(pasted) : null);
  const { excSet, terms, andKeys } = facet;

  let matched, countSel, countGate, countBase;
  let incDropped = 0; // pasted ids the regular filters hide (drives the ⚠ idbox warning)
  if (useInc) {
    // the pasted ids narrowed by the regular filters (facets + search + exclusions + gate)
    // like any other view. Facet counts stay live, scoped to the pasted set, so drilling
    // down within a worksheet works.
    const kept = pasted.filter(h => facet.hits.has(h));
    incDropped = pasted.length - kept.length;
    matched = kept.map(h => byHash[h]);
    const incSet = new Set(pasted);
    countSel = selections;
    countGate = h => incSet.has(h) && facet.gate(h);
    countBase = new Set(kept);
  } else {
    matched = facet.matched;

    // reviewing your own work: newest-marked first. d is day-granular, so same-day marks
    // keep corpus order (stable sort); unmarked ones (a "nie" also ticked) have no d and sink.
    if (selections.post.has("zrob") || selections.post.has("blad")) {
      const d = new Map(matched.map(q => [q, Facets.progressDate(q.hash, q.dup, progressMarks)]));
      matched.sort((a, b) => d.get(b).localeCompare(d.get(a)));
    }

    sortByKolejnosc(matched);
    countSel = selections;
    countGate = facet.gate;
    countBase = facet.hits; // the matched-set pass doubles as the shared count base
  }

  // page + render
  const pages = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
  page = Math.min(Math.max(1, page), pages);
  const start = (page - 1) * PAGE_SIZE;
  const shownPage = matched.slice(start, start + PAGE_SIZE);
  const openReveals = openRevealHashes();
  qlist.innerHTML = shownPage
    .map((q, i) => renderQuestion(q, useInc ? start + i + 1 : null))
    .join("\n");
  reopenReveals(openReveals);
  layoutChoices(qlist);
  for (const p of pagers) {
    p.hidden = pages === 1;
    p.querySelector(".pageinfo").textContent = `Strona ${page} z ${pages}`;
    p.querySelector(".prev").disabled = page === 1;
    p.querySelector(".next").disabled = page === pages;
  }

  refreshFacetCounts(countSel, countGate, andKeys, countBase);

  // topic selected-count (independent of the tree's own search box, which only hides rows)
  const kTopics = selections.topic.size;
  topicCountEl.innerHTML = kTopics
    ? `Zaznaczono ${kTopics} ${pluralTopics(kTopics)} <button type="button" class="topic-clear">(wyczyść)</button>`
    : "";

  const anyFacet = FACETS.some(f => selections[f.key].size);
  const active = useInc || excSet.size > 0 || terms.length > 0 || anyFacet;

  // "Wyczyść filtry" clears everything; its row keeps its reserved slot and the button just
  // blanks (visibility) when there's nothing to clear, so the sidebar never reflows on desktop.
  clearFacets.classList.toggle("blank", !active);

  // phone hamburger badge (iPhone-style count bubble on the ☰ corner); runs at all widths
  // (harmless while the button is display:none). Facet selections + one per active id list /
  // search / exclusion, so a chip-tapped id filter shows on phones, where the id box is hidden.
  const nSel =
    FACETS.reduce((n, f) => n + selections[f.key].size, 0) +
    (useInc ? 1 : 0) +
    (terms.length ? 1 : 0) +
    (excSet.size ? 1 : 0);
  filtersBadge.textContent = nSel || "";
  filtersBadge.hidden = !nSel;

  // keep --tbh (the snap-mode scroll offsets) in step with the real topbar height, which the
  // button toggles above can change. Not re-measured on resize — a rotation while in snap mode
  // shows stale offsets until the next filter change, accepted.
  document.documentElement.style.setProperty(
    "--tbh",
    `${document.querySelector(".topbar").offsetHeight}px`
  );

  // ⚠ next to the "Pokaż id" header whenever the regular filters hide some pasted ids;
  // the link's own label names the culprit, so no prose is needed (tooltip has the rest)
  incWarn.hidden = !incDropped;
  if (incDropped) {
    incWarn.innerHTML =
      `⚠ ${incDropped} z ${incDropped + matched.length} ` +
      `<button type="button" class="inc-clear topic-clear">(wyczyść filtry)</button>`; // topic-clear = the shared link look
  }

  // "✓ widoczne" only over a "Pokaż id" worksheet: on a facet view one click could stamp
  // thousands of questions
  const markAll = document.querySelector(".prog-markall");
  markAll.disabled = !useInc;
  markAll.title = useInc
    ? "Oznacz wszystkie zadania z aktualnej listy jako zrobione (✓); nadane już oznaczenia ✓/✗ zostają"
    : "Dostępne tylko dla listy z „Pokaż id” — żeby nie oznaczyć przypadkiem całego zbioru";

  syncOrderControls(useInc);
  clearSearch.hidden = !search.value; // the "×" inside the search box
  shownCount = matched.length;
  shownMin = matched.reduce((s, q) => s + (q.est_min || 0), 0);
  shownLevels = Difficulty.levelCounts(matched);
  renderSummary();
  lastMatched = matched;
  lastUseInc = useInc;
  setTitle();
  renderStatsView(); // the Statystyki view, when it's the one showing (statsview.js)

  // the list bar sticks under the topbar, so snap mode offsets by both; measured after
  // renderStatsView, which hides the bar in the Statystyki view (→ 0)
  document.documentElement.style.setProperty(
    "--lbh",
    `${document.querySelector(".listbar").offsetHeight}px`
  );
}

// trud_pct comparator, ascending or descending; unjudged questions (no trud_pct) always sink
const byDifficulty = desc => (a, b) => {
  const x = a.trud_pct,
    y = b.trud_pct;
  if (x == null || y == null) {
    return (x == null) - (y == null);
  }
  return desc ? y - x : x - y;
};

// "Kolejność" by Trudność; runs after the newest-marked order in update() and wins over it
// (stable sort, so ties keep that order)
function sortByKolejnosc(matched) {
  if (kolSel.value) {
    matched.sort(byDifficulty(kolSel.value === "trudne"));
  }
}

// a "Pokaż id" worksheet shows its own order: "Kolejność" sorts only the facet view, and
// "⇅ Od łatwych" only has a list to reorder in that mode
function syncOrderControls(useInc) {
  kolSel.disabled = useInc;
  kolSel.title = useInc ? "Lista z „Pokaż id” ma własną kolejność — użyj „⇅ Od łatwych”" : "";
  $("orderBtn").disabled = !useInc;
}

// "⇅ Od łatwych": rewrite the "Pokaż id" list easiest-first — the worksheet keeps its pasted
// order, so this reorders the list itself (and the URL with it) instead of sorting the view
function orderIdListByDifficulty() {
  const ids = idList(inc.value).filter(h => byHash[h]);
  if (!ids.length) {
    return;
  }
  inc.value = ids
    .map(h => byHash[h])
    .sort(byDifficulty(false))
    .map(q => q.hash)
    .join(", ");
  writeUrl(false);
  update();
}

// The print-only key sheet mirrors the questions on the current page, in the same order
// (see @media print). Built on beforeprint, not on every update — on screen it sits in a
// display:none section, so rebuilding it per keystroke was pure waste.
function buildAnswerKey() {
  const start = (page - 1) * PAGE_SIZE;
  const shownPage = lastMatched.slice(start, start + PAGE_SIZE);
  const keyEntries = shownPage
    .map((q, i) => renderKeyEntry(q, lastUseInc ? start + i + 1 : null))
    .join("");
  answerkey.innerHTML = shownPage.length
    ? `<h2>Klucz odpowiedzi</h2>${keyEntries}${keyLegendHtml(keyEntries)}`
    : "";
}

// summary (topbar): "<n> zadanie/zadania/zadań [· ≈X min] [· a łatwe · b średnie · c trudne]";
// the print selection's "<k> zaznaczone/zaznaczonych [· ≈Y min]" goes to the list bar (#selsummary).
// The ≈min sums add est_min (the time-bucket campaign, data/time/) over the filtered set and
// the print selection — the session-planning number. shownCount/shownMin are cached so ticking
// a print checkbox can refresh just this line (no full re-render).
let shownCount = 0;
let shownMin = 0;
let shownLevels = [0, 0, 0, 0, 0]; // Trudność levels 1..5 over the filtered set

// the Trudność split of the filtered set, folded to three words (levels 1–2 / 3 / 4–5); its
// own span so it can drop on narrow bars and with the "Trudność" display setting off
const trudSplitHtml = () => {
  const [l1, l2, l3, l4, l5] = shownLevels;

  // the adjective agrees with the count like "zaznaczone": 1–4 łatwe, 5 łatwych, 22 łatwe…
  const n = (k, few, many) => `${k} ${k === 1 || isPolishFew(k) ? few : many}`;
  return l1 + l2 + l3 + l4 + l5
    ? `<span class="trudsplit" title="Trudność filtrowanych zadań: łatwe = poziomy 1–2, średnie = 3, trudne = 4–5"> · ${n(l1 + l2, "łatwe", "łatwych")} · ${n(l3, "średnie", "średnich")} · ${n(l4 + l5, "trudne", "trudnych")}</span>`
    : "";
};

// the "widoczne" box in the list bar: on when the whole page is ticked, the dash when anything
// short of that is selected (on this page or another — unticking it clears all), disabled on
// an empty page
function syncSelectAll() {
  const boxes = [...qlist.querySelectorAll(".selectbox input")];
  selAll.checked = boxes.length > 0 && boxes.every(b => b.checked);
  selAll.indeterminate = selectedSet.size > 0 && !selAll.checked;
  selAll.disabled = !boxes.length;
}

const renderSummary = () => {
  const k = selectedSet.size; // content is numbers + fixed words, so innerHTML is safe here
  const selMin = k ? [...selectedSet].reduce((s, h) => s + (byHash[h]?.est_min || 0), 0) : 0;
  setsummary.innerHTML =
    `${shownCount} ${pluralQuestions(shownCount)}` +
    (shownMin ? ` · ≈${fmtMin(shownMin)}` : "") +
    trudSplitHtml();
  selsummary.innerHTML = k
    ? `<span class="selcopy" title="kliknij, aby skopiować listę id">${k} ${pluralSelected(k)}</span>${selMin ? ` · ≈${fmtMin(selMin)}` : ""}`
    : "";
  syncSelectAll(); // every selection change ends here
};

const refilter = () => {
  page = 1;
  update();
  scrollTo(0, 0);
}; // filter change: back to page 1, top

// uncheck every facet checkbox (state + DOM); callers push the URL and refilter
function clearFacetSelections() {
  for (const f of FACETS) {
    selections[f.key].clear();
  }
  facetsEl.querySelectorAll(".facet-opt input").forEach(i => {
    i.checked = false;
  });
  syncTopicParents(); // clear the derived parent checkboxes (checked/indeterminate) too
}

// Temat "(wyczyść)": drop just the topic selection (state + its checkboxes), push + refilter
function clearTopicSelection() {
  selections.topic.clear();
  facetsEl.querySelectorAll('.facet[data-facet="topic"] .facet-opt input').forEach(i => {
    i.checked = false;
  });
  syncTopicParents(); // clear the derived parent checkboxes too
  writeUrl(true);
  refilter(); // push, so Back restores the cleared topics
}

// reset every filter (facets + search + include/exclude); leaves the print selection alone
function clearAllFilters() {
  clearFacetSelections();
  search.value = inc.value = exc.value = "";
  writeUrl(true);
  refilter(); // push, so Back restores the filters you cleared
}

// "(wyczyść)" inside the ⚠ idbox warning: drop everything that narrows the pasted ids
// (facets + search + exclusions) but keep the id list itself
function clearFiltersKeepIds() {
  clearFacetSelections();
  search.value = exc.value = "";
  writeUrl(true);
  refilter(); // push, so Back restores the cleared filters
}

// Temat tree/list toggle: swap the presentation, keep selections/search/counts intact.
// Rebuilds only the <ul>, so topicSearchEl/topicCountEl (cached once at init) stay valid.
function toggleTopicView() {
  topicView = topicView === "tree" ? "flat" : "tree";
  try {
    localStorage.setItem("topicView", topicView);
  } catch (_e) {
    // localStorage blocked → view choice just won't persist
  }
  const box = facetsEl.querySelector('.facet[data-facet="topic"]');
  const toggleBtn = box.querySelector(".topic-view-toggle");
  toggleBtn.innerHTML = TOPIC_VIEW_BTN[topicView].icon;
  toggleBtn.title = TOPIC_VIEW_BTN[topicView].title;
  box.querySelector(".facet-list").replaceWith(buildTopicList());
  facetsEl.querySelectorAll('.facet[data-facet="topic"] .facet-opt input').forEach(inp => {
    inp.checked = selections.topic.has(inp.value);
  });
  syncTopicParents();
  const q = topicSearchEl.value.trim();
  if (q) {
    (topicView === "flat" ? filterTopicFlat : filterTopicTree)(q);
  }
  const c = lastCountArgs;
  refreshFacetCounts(c.countSel, c.countGate, c.andKeys, c.countBase);
}

// Temat parent checkbox: select/deselect every present leaf under this category
function toggleTopicCategory(catCheck) {
  const on = catCheck.checked;
  for (const leaf of catCheck.closest(".facet-cat").querySelectorAll(".facet-opt input")) {
    leaf.checked = on;
    on ? selections.topic.add(leaf.value) : selections.topic.delete(leaf.value);
  }
  catCheck.indeterminate = false;
}

// delegated facet change: mode toggle, parent checkbox, or a leaf toggle — all push + refilter
function onFacetChange(e) {
  const t = e.target;

  // Temat AND/OR mode: reshapes the whole result set, so re-filter like a facet toggle
  if (t.matches('input[name="topicMode"]')) {
    topicAnd = t.value === "and";
  } else if (t.matches(".cat-check")) {
    toggleTopicCategory(t);
  } else if (t.matches(".facet-opt input")) {
    const key = t.closest(".facet").dataset.facet;
    t.checked ? selections[key].add(t.value) : selections[key].delete(t.value);
    if (key === "topic") {
      syncTopicParents(); // keep the parent checkbox/indeterminate in step with its leaves
    }
  } else {
    return;
  }
  writeUrl(true);
  refilter(); // push, so Back undoes it
}

function wireFacets() {
  facetsEl.addEventListener("change", onFacetChange);
  facetsEl.addEventListener("click", e => {
    // ⓘ info icons: show the explanation popover
    const icon = e.target.closest(".info-i");
    if (icon) {
      e.preventDefault();
      e.stopPropagation();
      showInfotip(icon, icon.dataset.info);
      return;
    }

    // "(wyczyść)" next to the topic selected-count
    if (e.target.closest(".topic-clear")) {
      clearTopicSelection();
      return;
    }

    // Temat tree/list view toggle
    if (e.target.closest(".topic-view-toggle")) {
      toggleTopicView();
      return;
    }

    // "✓ widoczne" in the Postęp header (its ⇄ neighbour is pure popovertarget, no JS)
    if (e.target.closest(".prog-markall")) {
      markAllDone();
    }
  });

  // topic search: purely visual (hide/highlight rows); never touches the filter or URL
  topicSearchEl.oninput = () =>
    (topicView === "flat" ? filterTopicFlat : filterTopicTree)(topicSearchEl.value.trim());

  // Postęp export/import (the ⇄ popover): the ✓/✗ marks as JSON in a textarea — the
  // lifeboat for moving progress between devices (localStorage is per-browser). Import
  // merges: pasted marks win per question, everything else is kept; malformed entries are
  // dropped, not imported. Ctrl/⌘+click replaces instead (after a confirm), the only way
  // to drop marks the other device no longer has.
  $("progExport").onclick = e => {
    syncProgressFromStorage(); // export the freshest union, other tabs' marks included
    const ta = $("progressIO");
    ta.value = JSON.stringify(Object.fromEntries(progressMarks));
    ta.select();
    copyText(ta.value);
    flashCopied(e.currentTarget);
    const n = progressMarks.size;
    $("progIOStatus").textContent = `Skopiowano ${n} ${pluralMarks(n)} do schowka.`;
  };
  const parsePasted = () => {
    try {
      const o = JSON.parse($("progressIO").value);
      return o && typeof o === "object" && !Array.isArray(o) ? o : null;
    } catch (_e) {
      return null;
    }
  };
  $("progImport").onclick = e => {
    const replace = e.ctrlKey || e.metaKey;
    const o = parsePasted();
    if (!o) {
      $("progIOStatus").textContent =
        "Nieprawidłowy format — wklej tu to, co skopiował przycisk „Eksportuj”.";
      return;
    }
    syncProgressFromStorage(); // merge into the freshest state, not this tab's stale copy
    if (replace) {
      const k = progressMarks.size;
      if (
        !confirm(
          `Zastąpić wszystkie obecne oznaczenia (${k}) wklejonymi? Tej operacji nie można cofnąć.`
        )
      ) {
        return;
      }
      progressMarks.clear();
    }
    let n = 0;
    for (const h of Object.keys(o)) {
      const r = progressRecord(o[h]);
      if (r) {
        progressMarks.set(h, r);
        n++;
      }
    }
    $("progIOStatus").textContent =
      `${replace ? "Zastąpiono — wczytano" : "Wczytano"} ${n} ${pluralMarks(n)}.`;
    saveProgress();
    rebuildProgressIndex();
    update();
  };

  // another tab saved its marks (storage fires only in OTHER tabs): adopt them and refresh
  // everything derived — the Postęp INDEX slice, the chips, the counts. update() re-renders
  // the current page; open reveals survive (openRevealHashes).
  addEventListener("storage", e => {
    if (e.key === PROGRESS_KEY) {
      syncProgressFromStorage();
      rebuildProgressIndex();
      update();
    }
  });
}

// "Pokaż id" autocomplete: a 3–7 char hex fragment under the caret lists the matching
// hashes below the box (not at the caret — positioning inside a textarea buys nothing).
// No shortcut to open it: Ctrl+Space is the macOS input-source switch.
// ponytail: linear scan of byHash per keystroke — fine at ~8k questions
function wireIdSuggest() {
  const box = $("incSuggest");
  let tok = null, // { start, end } of the fragment being completed
    pick = 0;
  const close = () => {
    box.hidden = true;
    tok = null;
  };
  const mark = () => {
    for (const [i, li] of [...box.children].entries()) {
      li.classList.toggle("on", i === pick);
    }
  };
  const show = () => {
    const v = inc.value,
      pos = inc.selectionStart;
    const start = pos - v.slice(0, pos).match(/[0-9a-f]*$/i)[0].length;
    const end = pos + v.slice(pos).match(/^[0-9a-f]*/i)[0].length;
    const frag = v.slice(start, end).toLowerCase();
    const hits =
      frag.length >= 3 && frag.length < 8 && inc.selectionEnd === pos
        ? Object.keys(byHash)
            .filter(h => h.startsWith(frag))
            .slice(0, 10)
        : [];
    if (!hits.length) {
      close();
      return;
    }
    tok = { start, end };
    pick = 0;
    box.innerHTML = hits
      .map(h => {
        const q = byHash[h];
        return `<li data-hash="${h}"><code>${h}</code> ${esc(`${q.wojewodztwo} ${q.school_year} ${q.stage} · zad. ${q.number}`)}</li>`;
      })
      .join("");
    box.hidden = false;
    mark();
  };

  // swap the fragment for the full hash + ", " (swallowing any separator already there),
  // then re-filter + write the URL exactly as typing would
  const accept = h => {
    const head = `${inc.value.slice(0, tok.start)}${h}, `;
    inc.value = head + inc.value.slice(tok.end).replace(/^[\s,]*/, "");
    inc.setSelectionRange(head.length, head.length);
    close();
    inc.dispatchEvent(new Event("input"));
  };
  inc.addEventListener("input", show);
  inc.addEventListener("blur", close);
  inc.addEventListener("mousedown", close); // a click moves the caret off the fragment
  inc.addEventListener("keydown", e => {
    if (box.hidden) {
      return;
    }
    const n = box.children.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      pick = (pick + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
      mark();
    } else if (e.key === "Enter" || e.key === "Tab") {
      accept(box.children[pick].dataset.hash);
    } else if (e.key === "Escape") {
      close();
      e.stopPropagation(); // only the list, not the global Escape closers
    } else {
      close(); // caret moves / edits: the input event reopens it if a fragment is still there
      return;
    }
    e.preventDefault();
  });

  // mousedown, not click: preventDefault keeps focus in the box, so blur doesn't close it first
  box.addEventListener("mousedown", e => {
    e.preventDefault();
    const li = e.target.closest("li");
    if (li) {
      accept(li.dataset.hash);
    }
  });
}

function wireSearch() {
  const replace = () => {
    writeUrl(false);
    refilter();
  };
  search.oninput = debounce(() => {
    // push only when a search first appears (empty -> non-empty), so the pre-search view is one
    // Back away; edits within the burst replace in place. Keeps the URL live either way.
    const had = new URLSearchParams(location.hash.slice(1)).has("q");
    writeUrl(had ? false : !!search.value.trim());
    refilter();
  }, 200);
  inc.oninput = exc.oninput = debounce(replace, 200); // id boxes re-filter after the typing burst, like search
  search.addEventListener("input", () => {
    clearSearch.hidden = !search.value;
  }); // instant, not debounced
  clearSearch.onclick = () => {
    if (!search.value) {
      return;
    }
    search.value = "";
    clearSearch.hidden = true;
    search.focus();
    writeUrl(false);
    refilter(); // clearing removes q in place, like backspacing to empty
  };
}

function wirePagers() {
  for (const p of pagers) {
    p.querySelector(".prev").onclick = () => {
      page--;
      update();
      scrollTo(0, 0);
    };
    p.querySelector(".next").onclick = () => {
      page++;
      update();
      scrollTo(0, 0);
    };
  }
}

// per-question pin buttons: CSS selector → handler. △ format, –/½/1 brudnopis, –/+ figure size,
// 🧠/– "w pamięci" marker.
const PIN_BUTTONS = [
  [".svgtoggle", toggleFigureFormat],
  [".scratch-toggle", toggleScratchPin],
  [".mental-toggle", toggleMentalMark],
  [".figsize", adjustFigureSize],
  [".dupmark", b => showCluster(b, "dup")], // not pins, but dispatched the same way
  [".simmark", b => showCluster(b, "sim")],
  [".progmark", toggleProgressMark], // the ✓/✗ header chip — also not a pin
  [".prognote", openNotePop], // the ✎ note chip next to it
  [".fxtoggle", toggleExactFigure] // 📐 in the reveal
];

// 📐: fade the exact redraw in over the original (CSS transition on .fx-on). A demonstration,
// not a view setting — deliberately not persisted (no URL hash, no localStorage).
function toggleExactFigure(btn) {
  const on = btn.closest(".q").classList.toggle("fx-on");
  btn.textContent = on ? "📐 Pokaż oryginalny rysunek" : "📐 Pokaż dokładny rysunek";
}

// ×N duplicate / ~N variant chip: show the whole cluster as an explicit id list;
// pushed into history, so Wstecz returns to the previous sheet
function showCluster(btn, field) {
  const q = byHash[btn.closest(".q").dataset.hash];
  inc.value = (q[field] || []).join(", ");
  writeUrl(true);
  refilter();
}

// "🎲 Wylosuj": replace the sheet with N questions sampled from the current facet filters.
// The id box's current content is ignored, so a second click rerolls from the same pool;
// pushed into history, so Wstecz returns to the previous sheet.
function drawRandom() {
  const pool = facetMatched().matched.map(q => q.hash);
  if (!pool.length) {
    return;
  }
  const n = Math.min(Math.max(1, Math.floor($("drawN").valueAsNumber) || 10), pool.length);

  // partial Fisher–Yates: only the n slots we keep need shuffling
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(Math.random() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  inc.value = pool.slice(0, n).join(", ");
  document.body.classList.remove("drawer-open"); // phone: close the drawer to show the result
  writeUrl(true);
  refilter();
}

function wireQlist() {
  qlist.addEventListener("change", e => {
    if (!e.target.matches(".selectbox input")) {
      return;
    }
    const h = e.target.closest(".q").dataset.hash;
    e.target.checked ? selectedSet.add(h) : selectedSet.delete(h);
    renderSummary();
    writeUrl(false);
  });
  // one delegate for the per-question controls; each action has its own handler below
  qlist.addEventListener("click", e => {
    const qnum = e.target.closest(".qnum"); // click "Zadanie N" to flip its print checkbox
    if (qnum) {
      if (isPhone()) {
        return; // the checkbox is hidden on phones — don't silently edit the selection
      }
      const cb = qnum.closest(".q").querySelector(".selectbox input");
      cb.checked = !cb.checked;
      cb.dispatchEvent(new Event("change", { bubbles: true })); // reuse the selection handler
      return;
    }
    // "W pamięci" / "Haczyk" / "Trudność" marker: click the glyph for its hint, trap note or
    // difficulty details, in the same popover as the facet ⓘ icons
    const mark = e.target.closest(".mmark[data-info], .tmark, .dmark");
    if (mark) {
      showInfotip(mark, mark.dataset.info);
      return;
    }
    const hashEl = e.target.closest(".hash"); // click the id to copy it to the clipboard
    if (hashEl) {
      copyText(hashEl.closest(".q").dataset.hash);
      flashCopied(hashEl);
      return;
    }
    // the per-question pin buttons all share the shape "find, dispatch, done"
    for (const [sel, fn] of PIN_BUTTONS) {
      const b = e.target.closest(sel);
      if (b) {
        fn(b);
        return;
      }
    }
    handleReorderClick(e); // × remove / ▴▾ reorder, "Pokaż id" mode only
  });
}

// reorder-arrow gutter clicks (id-list mode): × drops the hash, ▴/▾ swap it with its neighbour
function handleReorderClick(e) {
  const rm = e.target.closest(".reorder.remove");
  if (rm) {
    inc.value = idList(inc.value)
      .filter(h => h !== rm.closest(".q").dataset.hash)
      .join(", ");
    writeUrl(false);
    refilter();
    return;
  }
  const btn = e.target.closest(".reorder");
  if (btn) {
    reorderIdList(btn);
  }
}

function toggleFigureFormat(svgBtn) {
  const q = svgBtn.closest(".q"),
    h = q.dataset.hash,
    def = vectorPriority ? "svg" : "png";
  const next = (svgOverrides.get(h) || def) === "svg" ? "png" : "svg";
  if (next === def) {
    svgOverrides.delete(h);
  } else {
    svgOverrides.set(h, next); // only the pin ≠ default is stored
  }
  const showSvg = next === "svg";
  for (const img of q.querySelectorAll(".fig[data-svg]")) {
    img.src = showSvg ? img.dataset.svg : img.dataset.png;
  }
  svgBtn.classList.toggle("on", next !== def);
  svgBtn.textContent = showSvg ? "△" : "⊞"; // glyph reflects the now-current format
  svgBtn.title = showSvg ? "Pokaż rysunek rastrowy (PNG)" : "Pokaż rysunek wektorowy (SVG)";
  writeUrl(false); // persist the pin in the URL hash
}

function adjustFigureSize(btn) {
  const q = btn.closest(".q"),
    h = q.dataset.hash;
  const step = clampFigStep((figSizeOverrides.get(h) || 0) + Number(btn.dataset.dir));
  step ? figSizeOverrides.set(h, step) : figSizeOverrides.delete(h); // 0 = default, not stored
  const zoom = figZoom(step);
  for (const img of q.querySelectorAll(".fig")) {
    if (step) {
      img.style.zoom = zoom;
      img.style.maxWidth = "none"; // see figuresHtml: percentage max-width would cancel the zoom
    } else {
      img.style.removeProperty("zoom");
      img.style.removeProperty("max-width");
    }
  }
  for (const b of q.querySelectorAll(".figsize")) {
    b.classList.toggle("on", step !== 0); // both –/+ light green while a size is pinned
  }
  writeUrl(false); // persist the pin in the URL hash (replace state)
}

function toggleScratchPin(scratchBtn) {
  const q = scratchBtn.closest(".q"),
    h = q.dataset.hash;
  const auto = autoScratch(q.classList.contains("phalf"), scratchMode());

  // 2-state toggle: default (grey = auto) ↔ the only override that changes the size (the value ≠ auto).
  // Pinning the value equal to auto is dropped — it wouldn't change the print, just grey→green.
  const s = scratchBtn.dataset.scratch ? "" : auto === "half" ? "full" : "half";
  scratchBtn.dataset.scratch = s;
  scratchBtn.textContent = scratchGlyph(s || auto); // grey shows the auto size, green the pinned size
  scratchBtn.title = scratchTitle(s, auto);
  scratchBtn.classList.toggle("on", !!s);
  q.classList.toggle("scratch-pin-half", s === "half");
  q.classList.toggle("scratch-pin-full", s === "full");
  if (s) {
    scratchOverrides.set(h, s);
  } else {
    scratchOverrides.delete(h); // scratchOverrides is the truth; render + hash read it
  }
  writeUrl(false);
}

// "W pamięci" marker override: a display-only 2-state toggle, so flipping back to what the data
// says drops the entry rather than storing a redundant one (same rule as the pins above — only a
// view that disagrees with the data is worth carrying in the URL).
function toggleMentalMark(btn) {
  const q = btn.closest(".q"),
    h = q.dataset.hash,
    data = byHash[h],
    want = !mentalLevel(data); // the state we want after this click
  if (want === Boolean(data.mental)) {
    mentalOverrides.delete(h);
  } else {
    mentalOverrides.set(h, want ? "on" : "off");
  }

  // swap the header marker in place, then the button itself
  hideInfotip(); // its anchor may be the marker we are about to drop
  q.querySelector(".mmark")?.remove();
  const mark = mentalMarkHtml(data);
  if (mark) {
    q.querySelector(".qid").insertAdjacentHTML("afterend", mark);
  }
  const lvl = mentalLevel(data);
  btn.textContent = lvl ? MENTAL_GLYPH[lvl] : "–";
  btn.title = mentalBtnTitle(data);
  btn.classList.toggle("on", mentalOverrides.has(h));
  writeUrl(false);
}

// ✓/✗ progress chip: 3-state cycle none → zrobione → do poprawy → none. Device data
// (saveProgress), never the URL. The Postęp INDEX slice is derived from the marks, so
// refresh it — then, with a Postęp filter active, re-run update(): the marked question
// drops out of view right away (mark-as-you-go through the "Do zrobienia" pile). Without
// one, membership can't change, so the chip is swapped in place (the clicked button — and
// keyboard focus — survives) and only the facet counts refresh, off the stashed inputs.
function toggleProgressMark(btn) {
  syncProgressFromStorage(); // adopt other tabs' marks so the full-map save can't wipe them
  const h = btn.closest(".q").dataset.hash;
  const prev = progressMarks.get(h) || {};
  const next = PROG_NEXT[prev.s || ""];
  if (next) {
    progressMarks.set(h, { ...prev, s: next, d: todayISO() });
  } else if (prev.n || prev.t) {
    const { s, d, ...note } = prev;
    progressMarks.set(h, note); // unmark, but the note keeps the record alive
  } else {
    progressMarks.delete(h);
  }
  saveProgress();
  rebuildProgressIndex();
  if (selections.post.size) {
    update();
    return;
  }
  const m = progressMarks.get(h),
    s = m?.s || "";
  btn.className = `progmark${s ? ` ${s}` : ""}`;
  btn.textContent = PROG_GLYPH[s];
  btn.title = progTitle(m);
  btn.nextElementSibling.hidden = !m; // the ✎ note chip appears with the first mark
  const c = lastCountArgs;
  refreshFacetCounts(c.countSel, c.countGate, c.andKeys, c.countBase);
}

// Per-question note (the record's `t` tags — NOTE_TAGS checkboxes — and free text `n`, mainly
// "what went wrong"): one shared #notePop box anchored under the clicked ✎ chip. Saved on close
// (Zapisz, an outside click, Escape, or re-clicking the chip; Anuluj drops the edit, Usuń the
// note) through the same sync-then-write path as the marks, so notes survive concurrent tabs
// too. A record left with neither mark nor note is dropped.
let noteFor = null; // hash whose note is being edited; null = editor closed

function closeNotePop(save = true) {
  if (noteFor === null) {
    return;
  }
  if (!save) {
    noteFor = null;
    $("notePop").hidden = true;
    return;
  }
  const h = noteFor,
    n = $("noteText").value.trim(),
    t = [...$("noteTags").querySelectorAll("input:checked")].map(i => i.value);
  noteFor = null;
  $("notePop").hidden = true;
  syncProgressFromStorage();
  const m = progressMarks.get(h) || {};
  if (n) {
    m.n = n;
  } else {
    delete m.n;
  }
  if (t.length) {
    m.t = t;
  } else {
    delete m.t;
  }
  if (m.s || m.n || m.t) {
    progressMarks.set(h, m);
  } else {
    progressMarks.delete(h);
  }
  saveProgress();

  // patch the ✎ chip in place; a re-render may have replaced or dropped it — re-query, guard
  const btn = qlist.querySelector(`.q[data-hash="${h}"] .prognote`);
  if (btn) {
    btn.classList.toggle("has", Boolean(n || t.length));
    btn.hidden = !progressMarks.has(h);
    btn.title = noteTitle(progressMarks.get(h));
  }

  // the Notatka facet indexes the notes: with it active the question may enter or leave the
  // view (re-render); otherwise only its counts move
  rebuildProgressIndex();
  if (selections.uwagi.size) {
    update();
    return;
  }
  const c = lastCountArgs;
  refreshFacetCounts(c.countSel, c.countGate, c.andKeys, c.countBase);
}

// the note's checkboxes, one fieldset per NOTE_TAGS group (filled in openNotePop), and its
// buttons: Usuń = save an empty note (the record keeps only its ✓/✗, if any)
function wireNotePop() {
  $("noteSave").onclick = () => closeNotePop();
  $("noteCancel").onclick = () => closeNotePop(false);
  $("noteDelete").onclick = () => {
    $("noteText").value = "";
    for (const i of $("noteTags").querySelectorAll("input")) {
      i.checked = false;
    }
    closeNotePop();
  };
  $("noteTags").innerHTML = NOTE_TAGS.map(
    ([group, tags]) =>
      `<fieldset><legend>${esc(group)}</legend>${tags
        .map(([id, label]) => `<label><input type="checkbox" value="${id}"> ${esc(label)}</label>`)
        .join("")}</fieldset>`
  ).join("");
}

function openNotePop(btn) {
  const h = btn.closest(".q").dataset.hash;
  if (noteFor === h) {
    return closeNotePop(); // same chip again = close (and save)
  }
  closeNotePop(); // switching questions: commit the previous edit first
  syncProgressFromStorage();
  noteFor = h;
  const pop = $("notePop");
  const m = progressMarks.get(h);
  $("noteText").value = m?.n || "";
  for (const i of $("noteTags").querySelectorAll("input")) {
    i.checked = Boolean(m?.t?.includes(i.value));
  }
  pop.hidden = false;
  const r = btn.getBoundingClientRect(),
    w = pop.offsetWidth;
  const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
  pop.style.left = `${left}px`;

  // below the ✎ by default; above it when the card doesn't fit underneath (a question near the
  // viewport's bottom) and there is more room above
  const ph = pop.offsetHeight,
    above = r.bottom + 6 + ph > innerHeight - 8 && r.top > innerHeight - r.bottom;
  pop.classList.toggle("above", above);
  pop.style.top = `${above ? Math.max(8, r.top - 6 - ph) : r.bottom + 6}px`;
  pop.style.setProperty("--ax", `${r.left + r.width / 2 - left}px`); // the arrow under the ✎
  $("noteText").focus();
}

// "✓ widoczne" (the Postęp facet header): stamp every question of the current sheet (all
// pages) as zrobione. Unmarked ones only — an existing ✗ must survive a blanket "we did
// this sheet". No confirmation: nothing is overwritten and a slip is undone per question.
function markAllDone() {
  syncProgressFromStorage(); // adopt other tabs' marks so the full-map save can't wipe them
  const fresh = lastMatched.filter(q => !progressMarks.get(q.hash)?.s); // note-only = unmarked
  if (!fresh.length) {
    return;
  }
  const d = todayISO();
  for (const q of fresh) {
    progressMarks.set(q.hash, { ...progressMarks.get(q.hash), s: "zrob", d });
  }
  saveProgress();
  rebuildProgressIndex();
  update();
}

function reorderIdList(btn) {
  const ids = idList(inc.value);
  const i = ids.indexOf(btn.closest(".q").dataset.hash);
  const j = i + (btn.classList.contains("up") ? -1 : 1);
  if (i < 0 || j < 0 || j >= ids.length) {
    return;
  }
  [ids[i], ids[j]] = [ids[j], ids[i]];
  inc.value = ids.join(", ");
  writeUrl(false);
  update(); // keep current page & scroll, just re-render in the new order
}

function wireToolbar() {
  // "Zaznaczone ↑": drop the print-selected question ids into the "Pokaż id" box
  $("useSel").onclick = () => {
    inc.value = selectedHashes().join(", ");
    writeUrl(false);
    refilter();
  };

  // "Skopiuj": copy the id box to the clipboard
  $("copySel").onclick = e => {
    inc.select();
    try {
      document.execCommand("copy");
    } catch (_e) {}
    flashCopied(e.currentTarget);
  };

  // "Wyczyść": clear only the "Pokaż id" textarea (selection has its own link in the bar)
  $("clearSel").onclick = () => {
    inc.value = "";
    writeUrl(false);
    refilter();
  };
  $("drawBtn").onclick = drawRandom;
  $("orderBtn").onclick = orderIdListByDifficulty;
  kolSel.onchange = () => {
    writeUrl(false);
    refilter();
  };
  $("drawN").onchange = saveSettings; // persist the count with the other device settings
  clearFacets.onclick = e => {
    e.preventDefault();
    clearAllFilters();
  };

  // the "(wyczyść)" link inside the ⚠ warning (re-created on every update, so delegate);
  // stop propagation — the span sits inside the idbox <label>, a plain click focuses the textarea
  incWarn.onclick = e => {
    if (e.target.closest(".inc-clear")) {
      e.preventDefault();
      clearFiltersKeepIds();
    }
  };
  // Drukuj split button (Salt anatomy): the main segment prints the questions alone; the
  // chevron opens a menu with the key variants — questions + key sheet, or the key sheet
  // alone (an after-the-fact print for a worksheet already handed out). The body classes
  // only matter inside @media print; afterprint clears them so Cmd+P always means a plain
  // questions printout.
  const printWith = mode => {
    document.body.classList.toggle("print-key", mode !== "plain");
    document.body.classList.toggle("print-key-only", mode === "keyonly");
    window.print();
  };
  const closePrintMenu = () => {
    printMenu.hidden = true;
    printMenuBtn.setAttribute("aria-expanded", "false");
  };
  printBtn.onclick = () => printWith("plain");
  printMenuBtn.onclick = () => {
    const open = printMenu.hidden;
    printMenu.hidden = !open;
    printMenuBtn.setAttribute("aria-expanded", String(open));
  };
  printKeyBtn.onclick = () => {
    closePrintMenu();
    printWith("key");
  };
  printOnlyKeyBtn.onclick = () => {
    closePrintMenu();
    printWith("keyonly");
  };
  document.addEventListener("click", e => {
    if (!e.target.closest(".splitbtn")) {
      closePrintMenu();
    }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      closePrintMenu();
    }
  });
  window.addEventListener("beforeprint", buildAnswerKey); // fires for the menu AND Cmd+P
  window.addEventListener("afterprint", () =>
    document.body.classList.remove("print-key", "print-key-only")
  );

  // "O serwisie" <-> "Wskazówki" cross-links: a popovertarget button *inside* a popover nests the
  // new one under the old, so closing it would fall back to the opener. Close the opener first.
  document.addEventListener("click", e => {
    const link = e.target.closest(".about-xlink button");
    if (link) {
      link.closest("[popover]").hidePopover();
    }
  });

  // Dark-mode toggle: a device setting with its own localStorage key (separate from the settings
  // blob). The initial class is set pre-paint by the inline <head> script; here we sync the glyph.
  const syncThemeButton = () => {
    const dark = document.documentElement.classList.contains("dark");
    themeBtn.textContent = dark ? "☀" : "🌙";
    themeBtn.title = dark ? "Włącz jasny motyw" : "Włącz ciemny motyw";
  };
  syncThemeButton();
  themeBtn.onclick = () => {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch (_e) {
      // localStorage blocked → theme just won't persist
    }
    syncThemeButton();
  };
  // phone filter drawer: body class only (all mechanics in the app.css phone block); the
  // outside-click and Escape closers live with the settings ones in wireSettings()
  filtersBtn.onclick = e => {
    e.stopPropagation();
    document.body.classList.toggle("drawer-open");
  };
  drawerClose.onclick = () => document.body.classList.remove("drawer-open");

  // Tryb kartkowy (phone-only button): one question per swipe via scroll-snap. Same shape as
  // the theme toggle above — html class + own localStorage key, not URL state. Class applied
  // here, before the first render, so there's no snap-in jump.
  const syncSnapButton = () => {
    const snap = document.documentElement.classList.contains("snap");
    snapBtn.textContent = snap ? "▤" : "□";
    snapBtn.title = snap ? "Wyłącz tryb kartkowy" : "Tryb kartkowy: jedno zadanie na ekran";
  };
  try {
    if (localStorage.getItem("snap") === "on") {
      document.documentElement.classList.add("snap");
    }
  } catch (_e) {
    // localStorage blocked → snap just won't persist
  }
  syncSnapButton();
  snapBtn.onclick = () => {
    const snap = document.documentElement.classList.toggle("snap");
    try {
      localStorage.setItem("snap", snap ? "on" : "off");
    } catch (_e) {
      // localStorage blocked → snap just won't persist
    }
    syncSnapButton();
  };
  // "widoczne": ticking selects every question on the current page for printing; unticking
  // clears the WHOLE selection (other pages included) — it replaced "Wyczyść zaznaczenie"
  selAll.onchange = () => {
    if (!selAll.checked) {
      selectedSet.clear();
    }
    for (const b of qlist.querySelectorAll(".selectbox input")) {
      b.checked = selAll.checked;
      if (selAll.checked) {
        selectedSet.add(b.closest(".q").dataset.hash);
      }
    }
    renderSummary();
    writeUrl(false);
  };

  // click the "N zaznaczone" in the list bar to copy the selected ids (", "-separated, DATA order)
  selsummary.addEventListener("click", e => {
    const sc = e.target.closest(".selcopy");
    if (sc) {
      copyText(selectedHashes().join(", "));
      flashCopied(sc);
    }
  });
}

// Settings persistence: every settings-popup control (checkboxes by id, radios by name) in
// localStorage. ponytail: one generic pass over #settingsPop inputs, not per-control wiring.
// The key and the stored id/name strings are wire format — do not rename.
const SETTINGS_KEY = "zadania-settings";

function saveSettings() {
  const s = {};
  for (const i of settingsPop.querySelectorAll("input")) {
    if (i.type === "radio") {
      if (i.checked) {
        s[i.name] = i.value;
      }
    } else {
      s[i.id] = i.checked;
    }
  }
  s.drawN = $("drawN").value; // the one persisted control outside the popup ("Wylosuj" count)
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}

function restoreSettings() {
  let s;
  try {
    s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
  } catch {}
  if (!s) {
    return;
  }
  for (const i of settingsPop.querySelectorAll("input")) {
    if (i.type === "radio") {
      if (i.value === s[i.name]) {
        i.checked = true;
      }
    } else if (typeof s[i.id] === "boolean") {
      i.checked = s[i.id];
    }
  }
  if (s.drawN) {
    $("drawN").value = s.drawN; // garbage-safe: drawRandom() falls back to 10 and clamps
  }
}

function wireSettings() {
  restoreSettings(); // BEFORE the apply* handlers below, so the body classes reflect saved state
  settingsPop.addEventListener("change", () => {
    saveSettings();
    applyMarker(); // the mark depends on two settings checkboxes (showMarker, metaTitle)
  });

  // print page-break mode (radio): one/two questions per page, or none. Only affects print.
  const applyPageMode = () => {
    const mode = document.querySelector('input[name="pageMode"]:checked').value;
    document.body.classList.toggle("scratch-auto", mode === "auto");
    document.body.classList.toggle("scratch-half", mode === "half");
    document.body.classList.toggle("scratch-full", mode === "full");
    document.body.classList.toggle("scratch-off", mode === "off"); // hides the per-question override buttons

    // 'off' → no scratch-auto/half/full class → continuous print
    // default (unpinned) buttons show what "auto" now resolves to; pinned ones keep their own size
    for (const btn of qlist.querySelectorAll(".scratch-toggle")) {
      if (btn.dataset.scratch) {
        continue;
      }
      const auto = autoScratch(btn.closest(".q").classList.contains("phalf"), mode);
      btn.textContent = scratchGlyph(auto);
      btn.title = scratchTitle("", auto);
    }
  };
  for (const r of document.querySelectorAll('input[name="pageMode"]')) {
    r.onchange = applyPageMode;
  }
  applyPageMode();

  // "Brudnopis w kratkę" (default nigdy): body.grid draws the print-only grid; body.grid-geometry-only
  // (see app.css) then hides it on non-.geometry questions so it shows only under geometry ones.
  // The radio name "kratka" is wire format (localStorage settings key) — do not rename.
  const applyGrid = () => {
    const mode = document.querySelector('input[name="kratka"]:checked').value;
    document.body.classList.toggle("grid", mode !== "never");
    document.body.classList.toggle("grid-geometry-only", mode === "geom");
  };
  for (const r of document.querySelectorAll('input[name="kratka"]')) {
    r.onchange = applyGrid;
  }
  applyGrid();

  // meta type toggles: each checkbox hides its tag type via a body class (default checked = shown).
  // screen uses hide-*; print uses print-* (independent — see app.css @media print), same generic wiring.
  // The Polish ids (metaWoj, ...) are wire format — localStorage settings are keyed by them — while
  // the classes are internal and English; hence the mixed-language pairs.
  for (const [id, cls] of [
    ["metaTitle", "hide-title"],
    ["metaWoj", "hide-region"],
    ["metaRok", "hide-year"],
    ["metaEtap", "hide-stage"],
    ["metaTopics", "hide-topics"],
    ["metaCzas", "hide-estmin"],
    ["metaMental", "hide-mental"],
    ["metaTrap", "hide-trap"],
    ["metaTrud", "hide-trud"],
    ["printTitle", "print-hide-title"],
    ["printWoj", "print-hide-region"],
    ["printRok", "print-hide-year"],
    ["printEtap", "print-hide-stage"],
    ["printTopics", "print-hide-topics"],
    ["printCzas", "print-hide-estmin"],
    ["printMental", "print-hide-mental"],
    ["printTrud", "print-hide-trud"],
    ["printSolAi", "print-hide-solai"]
  ]) {
    const cb = $(id),
      apply = () => document.body.classList.toggle(cls, !cb.checked);
    cb.onchange = apply;
    apply();
  }

  // Eksperymenty — "Pokaż weryfikację AI" (default on): body.hide-ai hides the Weryfikacja facet;
  // showAI gates the AI content in renderQuestion/renderKeyEntry. Off also clears any weryf selection
  // so the hidden facet can't filter (and it drops from the hash on the next write). Runs before the
  // init applyState() below, so its weryf guard sees the right showAI.
  const aiCb = $("showAI"),
    applyAI = rerender => {
      showAI = aiCb.checked;
      document.body.classList.toggle("hide-ai", !showAI);
      if (!showAI && selections.weryf.size) {
        selections.weryf.clear();
        facetsEl.querySelectorAll('.facet[data-facet="weryf"] .facet-opt input').forEach(i => {
          i.checked = false;
        });
      }
      if (rerender) {
        writeUrl(false);
        refilter();
      }
    };
  aiCb.onchange = () => applyAI(true);
  applyAI(false);

  // "Pokaż zadania przyrodnicze" (default off): the update() gate drops przyroda-tagged
  // questions, body.hide-przyroda hides their leaf in the Temat tree. Off also clears a
  // przyroda topic selection, so the hidden leaf can't keep filtering from the hash.
  const przCb = $("showPrzyroda"),
    applyPrzyroda = rerender => {
      showPrzyroda = przCb.checked;
      document.body.classList.toggle("hide-przyroda", !showPrzyroda);
      if (!showPrzyroda && selections.topic.has("przyroda")) {
        selections.topic.delete("przyroda");
        const inp = facetsEl.querySelector(
          '.facet[data-facet="topic"] .facet-opt input[value="przyroda"]'
        );
        if (inp) {
          inp.checked = false;
        }
        syncTopicParents();
      }
      if (rerender) {
        writeUrl(false);
        refilter();
      }
    };
  przCb.onchange = () => applyPrzyroda(true);
  applyPrzyroda(false);

  // "Rysunki wektorowe" (radio, default vector): vectorPriority sets the default figure format. Changing
  // it clears every per-question pin so all figures snap back to the new default (discarding overrides).
  const applyVector = rerender => {
    vectorPriority = document.querySelector('input[name="figFormat"]:checked').value === "vector";
    if (rerender) {
      svgOverrides.clear();
      writeUrl(false);
      update();
    } // setup call skips this: applyState restores the pins
  };
  for (const r of document.querySelectorAll('input[name="figFormat"]')) {
    r.onchange = () => applyVector(true);
  }
  applyVector(false);

  // settings popup: toggle on the gear, close on outside click or Escape
  settingsBtn.onclick = e => {
    e.stopPropagation();
    settingsPop.hidden = !settingsPop.hidden;
  };
  settingsClose.onclick = () => {
    settingsPop.hidden = true;
  };
  document.addEventListener("click", e => {
    if (!settingsPop.hidden && !e.target.closest(".settings")) {
      settingsPop.hidden = true;
    }
    if (
      !infotip.hidden &&
      !e.target.closest(".info-i, .mmark, .tmark, .dmark") &&
      !e.target.closest(".infotip")
    ) {
      hideInfotip();
    }
    if (noteFor !== null && !e.target.closest("#notePop, .prognote")) {
      closeNotePop(); // outside click = save + close (chip clicks are handled in openNotePop)
    }

    // phone drawer: backdrop clicks target <body> = outside the sidebar → close
    // (the Filtry toggle itself never lands here — its handler stops propagation)
    if (!e.target.closest(".sidebar")) {
      document.body.classList.remove("drawer-open");
    }
  });
  addEventListener("keydown", e => {
    if (e.key === "Escape") {
      settingsPop.hidden = true;
      hideInfotip();
      closeNotePop(); // save + close, same as an outside click
      document.body.classList.remove("drawer-open");
    }
  });
}

// Favicon mark: derived from the current sheet title (markFromTitle) when the "Marker"
// setting is on AND the title is shown on screen (the metaTitle toggle) — a hidden title
// gives no visual anchor for what the mark means. Called from setTitle() and on settings
// changes; falls back to the plain favicon file when off or markless.
function applyMarker() {
  const mark =
    $("showMarker").checked && $("metaTitle").checked
      ? markFromTitle(computeTitle(lastMatched, lastUseInc))
      : "";
  document.querySelector('link[rel="icon"]').href = mark
    ? `data:image/svg+xml,${encodeURIComponent(faviconWithMarker(mark))}`
    : "favicon.svg";
}

function wireTitle() {
  // Sheet title: click to edit inline (contentEditable). Enter/blur commits, Escape cancels.
  // An edited (non-empty) title becomes the sticky override; clearing it reverts to auto.
  sheetTitle.addEventListener("click", () => {
    // no editing on phones: the only cancel path is Escape, which mobile keyboards don't have
    if (sheetTitle.isContentEditable || isPhone()) {
      return;
    }
    sheetTitle.contentEditable = "true";
    sheetTitle.focus();
    getSelection().selectAllChildren(sheetTitle);
  });
  sheetTitle.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();

      // Enter on a focused, not-yet-editing title starts the edit (the keyboard path into
      // click-to-edit, phone guard included); during an edit it commits
      if (sheetTitle.isContentEditable) {
        sheetTitle.blur();
      } else {
        sheetTitle.click();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      sheetTitle.dataset.cancel = "1";
      sheetTitle.blur();
    }
  });
  sheetTitle.addEventListener("blur", () => {
    sheetTitle.contentEditable = "false";
    if (sheetTitle.dataset.cancel) {
      delete sheetTitle.dataset.cancel;
      setTitle();
      return;
    } // discard edits
    titleOverride = sheetTitle.textContent.trim() || null; // textContent → HTML stripped; empty → back to auto
    writeUrl(false);
    setTitle(); // reflect the committed/auto title (no re-render needed — title depends only on lastMatched)
  });
}

function init(data) {
  DATA = data;

  // init() runs synchronously through applyState(), so the browser first paints after the
  // whole UI is ready — the fade starts from a fully built page (or the error message below)
  const splash = $("splash");
  splash.classList.add("hide");
  setTimeout(() => splash.remove(), 400);
  if (!DATA.length) {
    setsummary.textContent = "Brak danych — uruchom: node build.mjs";
    return;
  }
  const scratch = document.createElement("textarea"); // reused entity decoder
  for (const q of DATA) {
    // plain-text of prompt + choices for the free-text search (tags stripped, lowercased)
    scratch.innerHTML = (
      q.prompt_html +
      " " +
      (q.choices || []).map(c => c.html).join(" ")
    ).replace(/<[^>]+>/g, " ");
    q._search = foldDiacritics(scratch.value.replace(/\s+/g, " ").trim().toLowerCase());
    byHash[q.hash] = q;
  }
  INDEX = buildIndexFromData();
  rebuildProgressIndex(); // re-derive the Postęp slice with all three buckets seeded
  universe = new Set(Object.keys(byHash));
  buildFacetUI();
  syncNoteFacetRows(); // the Notatka rows in use: buildFacetUI made them all
  topicSearchEl = facetsEl.querySelector(".topic-search");
  topicCountEl = facetsEl.querySelector(".topic-count");

  wireFacets();
  wireSearch();
  wireIdSuggest();
  addEventListener("popstate", applyState);
  wirePagers();
  wireQlist();
  wireToolbar();
  wireSettings(); // before applyState, so its weryf guard sees the restored showAI
  wireTitle();
  wireStats();
  wireNotePop();

  applyState(); // restore filters from the URL hash (empty hash => same as a bare update())
}

loadData().then(init);
