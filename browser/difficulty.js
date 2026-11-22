"use strict";

// Pure aggregation behind the "Statystyki" window, no DOM. UMD: window.Difficulty in the
// browser, module.exports in node (difficulty.test.cjs). Inputs are question objects as the
// shards carry them: trud (logit), trud_pct (share of the bank that is easier), points,
// source_file (one paper per PDF), wojewodztwo, school_year, stage, school_type, topics.
// A question without trud is unjudged (annulled / keyless): it counts towards a paper's size
// but never towards its difficulty.
((root, factory) => {
  const api = factory(
    typeof module !== "undefined" && module.exports ? require("./facets.js") : root.Facets
  );
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.Difficulty = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, Facets => {
  "use strict";

  const judged = q => q.trud != null;
  const mean = xs => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const sd = xs => {
    const m = mean(xs);
    return Math.sqrt(mean(xs.map(x => (x - m) ** 2)));
  };

  // counts per level 1..5 (index 0..4) over the judged questions
  function levelCounts(qs) {
    const c = [0, 0, 0, 0, 0];
    for (const q of qs) {
      const l = Facets.difficultyLevel(q.trud_pct);
      if (l) {
        c[l - 1]++;
      }
    }
    return c;
  }

  // One entry per paper (source_file). The paper's difficulty `w` is the points-weighted mean
  // logit of its judged questions: a plain mean would let the many 1-point closed questions
  // of old, long papers outvote the few open ones that decide the result. null = none judged.
  function papers(qs) {
    const by = new Map();
    for (const q of qs) {
      let p = by.get(q.source_file);
      if (!p) {
        p = {
          key: q.source_file,
          woj: q.wojewodztwo,
          year: q.school_year,
          stage: q.stage,
          school: q.school_type,
          qs: []
        };
        by.set(q.source_file, p);
      }
      p.qs.push(q);
    }
    for (const p of by.values()) {
      const js = p.qs.filter(judged);
      const wsum = js.reduce((s, q) => s + (q.points || 1), 0);
      p.w = js.length ? js.reduce((s, q) => s + (q.points || 1) * q.trud, 0) / wsum : null;
      p.points = p.qs.reduce((s, q) => s + (q.points || 0), 0);
      p.levels = levelCounts(p.qs);
      p.qs.sort((a, b) => a.number - b.number);
    }
    return [...by.values()];
  }

  // share of `others` strictly easier than w (0..1) — the "harder than X% of papers" figure
  const rankAmong = (w, others) =>
    others.length > 1 ? others.filter(x => x < w).length / (others.length - 1) : 0.5;

  // Colour position of a value on a diverging scale centred on the mean of `ws`: -1 = much
  // easier, 0 = average, +1 = much harder (clamped at two standard deviations).
  function scaler(ws) {
    const m = mean(ws),
      s = sd(ws) || 1;
    return w => Math.max(-1, Math.min(1, (w - m) / (2 * s)));
  }

  // The woj × year grid for one stage. cells: "woj|year" -> [paper, ...] (two papers share a
  // cell when a year had a primary and a gimnazjum paper, or two dates). Colour and rank are
  // measured against `refPs` — the caller passes the whole bank, so a paper keeps its colour
  // while the filters narrow the grid around it.
  function grid(ps, stage, refPs = ps) {
    const sp = ps.filter(p => p.stage === stage && p.w != null);
    const ws = refPs.filter(p => p.stage === stage && p.w != null).map(p => p.w);
    const cells = new Map();
    for (const p of sp) {
      const k = `${p.woj}|${p.year}`;
      cells.set(k, [...(cells.get(k) || []), p]);
    }
    return {
      wojs: [...new Set(sp.map(p => p.woj))].sort(),
      years: [...new Set(sp.map(p => p.year))].sort(),
      cells,
      t: scaler(ws),
      rank: w => rankAmong(w, ws)
    };
  }

  // Per-voivodeship mean paper difficulty for one stage over a year range (inclusive, school
  // years compare as strings). Restricting the years matters: the bank covers 2 voivodeships
  // in 2009/10 but 15–16 from 2019/20, so an all-years mean would compare different eras.
  // Colour and place are measured against the voivodeship means of `refPs` (the whole bank,
  // from the caller) over the same years, like the grid.
  function byWoj(ps, stage, fromYear, toYear, refPs = ps) {
    const meansOf = list => {
      const out = new Map();
      for (const p of list) {
        if (p.stage === stage && p.w != null && p.year >= fromYear && p.year <= toYear) {
          out.set(p.woj, [...(out.get(p.woj) || []), p]);
        }
      }
      return [...out].map(([woj, l]) => ({ woj, n: l.length, w: mean(l.map(p => p.w)) }));
    };
    const rows = meansOf(ps);
    const ws = meansOf(refPs).map(r => r.w);
    const t = scaler(ws);
    for (const r of rows) {
      r.t = t(r.w);
      r.place = ws.filter(x => x > r.w).length + 1; // 1 = hardest
    }
    return rows;
  }

  // One row per catalog category: level distribution and mean percentile of its judged
  // questions, hardest first. A question tagged in two categories counts in both.
  function topicRows(qs, catalog) {
    const catOf = new Map();
    for (const [cat, leaves] of catalog) {
      for (const l of leaves) {
        catOf.set(l, cat);
      }
    }
    const by = new Map();
    for (const q of qs.filter(judged)) {
      for (const cat of new Set((q.topics || []).map(t => catOf.get(t)).filter(Boolean))) {
        by.set(cat, [...(by.get(cat) || []), q]);
      }
    }
    return [...by]
      .map(([cat, list]) => ({
        cat,
        n: list.length,
        levels: levelCounts(list),
        pct: mean(list.map(q => q.trud_pct))
      }))
      .sort((a, b) => b.pct - a.pct);
  }

  // ✓/✗/unmarked per level, from the caller's status function (Facets.progressStatus bound to
  // the device's marks) — the "Postępy" view
  function progressByLevel(qs, statusOf) {
    const rows = [1, 2, 3, 4, 5].map(level => ({ level, zrob: 0, blad: 0, nie: 0 }));
    for (const q of qs) {
      const l = Facets.difficultyLevel(q.trud_pct);
      if (l) {
        rows[l - 1][statusOf(q)]++;
      }
    }
    return rows;
  }

  return { papers, grid, byWoj, topicRows, progressByLevel, levelCounts, rankAmong };
});
