"use strict";

// Run: node browser/difficulty.test.cjs   (exits 0 on success)
const assert = require("node:assert");
const {
  papers,
  questionScale,
  grid,
  byWoj,
  topicRows,
  leafRows,
  progressByLevel,
  levelCounts,
  rankAmong
} = require("./difficulty.js");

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
assert.strictEqual(a.weight, 4); // points of the judged questions only
assert.strictEqual(a.points, 5);
assert.deepStrictEqual(
  a.qs.map(q => q.number),
  [1, 2, 3]
); // sorted by question number
assert.deepStrictEqual(a.levels, [1, 0, 0, 0, 1]);
assert.strictEqual(ps.find(p => p.key === "d.pdf").w, null); // nothing judged

// --- questionScale: a logit's share of strictly easier judged questions, like trud_pct
const scale = questionScale(qs); // judged logits -2, 2, 0, 1
assert.strictEqual(scale(-5), 0);
assert.strictEqual(scale(0), 0.25);
assert.strictEqual(scale(0.5), 0.5);
assert.strictEqual(scale(9), 1);
assert.strictEqual(questionScale([])(0), 0.5);

// --- grid: one stage, judged papers only
const g = grid(ps, "wojewodzki");
assert.deepStrictEqual(g.wojs, ["opolskie", "slaskie"]);
assert.deepStrictEqual(g.years, ["2020/2021", "2021/2022"]);
assert.strictEqual(g.cells.get("slaskie|2020/2021")[0].key, "a.pdf");
assert.strictEqual(rankAmong(1, [1, 0, 1]), 0.5); // a (w=1) vs b=0, c=1: one of two others easier
assert.strictEqual(grid(ps, "szkolny").cells.size, 0); // d has no judged questions…
assert.deepStrictEqual(grid(ps, "szkolny").wojs, ["opolskie", "slaskie"]); // …but the shape stays

// a narrowed grid keeps the reference shape: rows/columns of the whole reference
// (empty slots stay)
const narrowed = grid([a], "wojewodzki", ps);
assert.deepStrictEqual(narrowed.wojs, ["opolskie", "slaskie"]);
assert.deepStrictEqual(narrowed.years, ["2020/2021", "2021/2022"]);
assert.strictEqual(narrowed.cells.size, 1);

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

// one average over all the voivodeship's questions, points-weighted: a 1-question paper at
// logit 3 and a 3-point paper at 0 give (3 + 3·0) / 4, not the mean of papers 1.5; the
// other stage's paper is left out
const st = [
  Q("x1", 1, 1, 3, 0.9, { woj: "X" }),
  Q("x2", 1, 3, 0, 0.5, { woj: "X" }),
  Q("x3", 1, 1, 9, 0.99, { woj: "X", stage: "szkolny" }),
  Q("y1", 1, 1, 1, 0.7, { woj: "Y" })
];
const [x, y] = byWoj(papers(st), "wojewodzki", "2020/2021", "2020/2021").sort((p, q) =>
  p.woj < q.woj ? -1 : 1
);
assert.strictEqual(x.w, 3 / 4);
assert.strictEqual(x.n, 2);
assert.deepStrictEqual([x.place, x.pct, y.place, y.pct], [2, 0, 1, 1]);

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

// --- leafRows: one row per topic with judged questions, hardest first
assert.deepStrictEqual(
  leafRows(tq, ["trójkąty", "koła", "ułamki"]).map(r => [r.topic, r.n]),
  [
    ["trójkąty", 1],
    ["ułamki", 2]
  ]
);

// --- progressByLevel: unjudged questions are skipped
const pr = progressByLevel(tq, q => (q.number === 1 ? "zrob" : "nie"));
assert.deepStrictEqual(pr[4], { level: 5, zrob: 1, blad: 0, nie: 0 });
assert.deepStrictEqual(pr[0], { level: 1, zrob: 0, blad: 0, nie: 1 });

assert.deepStrictEqual(levelCounts([]), [0, 0, 0, 0, 0]);
assert.strictEqual(rankAmong(5, [5]), 0.5); // a lone paper is "average", not 0%

console.log("difficulty.test.cjs: all assertions passed");
