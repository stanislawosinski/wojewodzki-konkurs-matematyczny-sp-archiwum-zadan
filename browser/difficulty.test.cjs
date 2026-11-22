"use strict";

// Run: node browser/difficulty.test.cjs   (exits 0 on success)
const assert = require("node:assert");
const { papers, grid, byWoj, topicRows, progressByLevel, levelCounts, rankAmong } =
  require("./difficulty.js");

const Q = (file, n, pts, trud, pct, extra = {}) => ({
  source_file: file,
  number: n,
  points: pts,
  trud,
  trud_pct: pct,
  wojewodztwo: extra.woj || "slaskie",
  school_year: extra.year || "2020/2021",
  stage: extra.stage || "wojewodzki",
  school_type: "podstawowa",
  topics: extra.topics || [],
  ...extra
});

// --- papers: points-weighted mean logit; unjudged questions count in size, not difficulty
const qs = [
  Q("a.pdf", 2, 1, -2, 0.1),
  Q("a.pdf", 1, 3, 2, 0.9),
  Q("a.pdf", 3, 1, null, null), // annulled
  Q("b.pdf", 1, 1, 0, 0.5, { woj: "opolskie" }),
  Q("c.pdf", 1, 1, 1, 0.7, { year: "2021/2022" }),
  Q("d.pdf", 1, 1, null, null, { stage: "szkolny" })
];
const ps = papers(qs);
const a = ps.find(p => p.key === "a.pdf");
assert.strictEqual(a.w, (3 * 2 + 1 * -2) / 4); // 1: the 3-point question outweighs the 1-pointer
assert.strictEqual(a.points, 5);
assert.deepStrictEqual(
  a.qs.map(q => q.number),
  [1, 2, 3]
); // sorted by question number
assert.deepStrictEqual(a.levels, [1, 0, 0, 0, 1]);
assert.strictEqual(ps.find(p => p.key === "d.pdf").w, null); // nothing judged

// --- grid: one stage, judged papers only; t centred on the grid's own mean, clamped to ±1
const g = grid(ps, "wojewodzki");
assert.deepStrictEqual(g.wojs, ["opolskie", "slaskie"]);
assert.deepStrictEqual(g.years, ["2020/2021", "2021/2022"]);
assert.strictEqual(g.cells.get("slaskie|2020/2021")[0].key, "a.pdf");
assert.ok(g.t(1) > 0 && g.t(0) < 0 && g.t(100) === 1 && g.t(-100) === -1);
assert.strictEqual(g.rank(1), 0.5); // a (w=1) vs b=0, c=1: one of two others easier
assert.strictEqual(grid(ps, "szkolny").wojs.length, 0); // d has no judged questions

// a narrowed grid keeps the reference scale: alone, a would be "average" (t 0, rank 0.5)
const narrowed = grid([a], "wojewodzki", ps);
assert.deepStrictEqual(narrowed.wojs, ["slaskie"]);
assert.strictEqual(narrowed.rank(a.w), g.rank(a.w));
assert.strictEqual(narrowed.t(a.w), g.t(a.w));

// --- byWoj: year range inclusive; place 1 = hardest; a narrowed set keeps the bank's places
assert.deepStrictEqual(
  byWoj([ps.find(p => p.key === "b.pdf")], "wojewodzki", "2020/2021", "2020/2021", ps).map(r => [
    r.woj,
    r.place
  ]),
  [["opolskie", 2]]
);
const rows = byWoj(ps, "wojewodzki", "2020/2021", "2020/2021");
assert.deepStrictEqual(rows.map(r => [r.woj, r.n, r.place]).sort(), [
  ["opolskie", 1, 2],
  ["slaskie", 1, 1]
]);

// --- topicRows: per category, a question in two categories counts in both, hardest first
const cat = [
  ["Geometria", ["trójkąty", "koła"]],
  ["Liczby", ["ułamki"]]
];
const tq = [
  Q("x", 1, 1, 1, 0.9, { topics: ["trójkąty", "ułamki"] }),
  Q("x", 2, 1, -1, 0.1, { topics: ["ułamki"] }),
  Q("x", 3, 1, null, null, { topics: ["koła"] })
];
assert.deepStrictEqual(
  topicRows(tq, cat).map(r => [r.cat, r.n]),
  [
    ["Geometria", 1],
    ["Liczby", 2]
  ]
);

// --- progressByLevel: unjudged questions are skipped
const pr = progressByLevel(tq, q => (q.number === 1 ? "zrob" : "nie"));
assert.deepStrictEqual(pr[4], { level: 5, zrob: 1, blad: 0, nie: 0 });
assert.deepStrictEqual(pr[0], { level: 1, zrob: 0, blad: 0, nie: 1 });

assert.deepStrictEqual(levelCounts([]), [0, 0, 0, 0, 0]);
assert.strictEqual(rankAmong(5, [5]), 0.5); // a lone paper is "average", not 0%

console.log("difficulty.test.cjs: all assertions passed");
