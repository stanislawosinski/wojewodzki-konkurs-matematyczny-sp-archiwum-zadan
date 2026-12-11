#!/usr/bin/env node
import { createHash } from "node:crypto";

// Preprocess ../data/questions/*.json into per-stage shards for the browser app:
//   data.<stage>.js    - script-tag loadable (file:// protocol)
//   data.<stage>.json  - fetch()-able (http/https)
// Usage: node build.mjs   (cwd doesn't matter)
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// the browser fetches the .json files over http(s); gzip size ≈ what goes over the wire
const gz = s =>
  `${(s.length / 1024).toFixed(0)} KB (${(gzipSync(s).length / 1024).toFixed(0)} KB gzip)`;

const here = fileURLToPath(new URL(".", import.meta.url));
const dataDir = fileURLToPath(new URL("../data/questions/", import.meta.url));
const STAGES = ["szkolny", "rejonowy", "wojewodzki"];

const byStage = Object.fromEntries(STAGES.map(s => [s, []]));
const seenId = new Map(),
  seenHash = new Map();

// data/categories.json is the single source of truth: it validates every question's tags
// (below) AND drives the browser's topic sidebar via the emitted catalog.js (near the shard writes).
const CATEGORIES = JSON.parse(
  readFileSync(fileURLToPath(new URL("../data/categories.json", import.meta.url)), "utf8")
).categories;
const LEAVES = new Set(CATEGORIES.flatMap(c => c.leaves.map(l => l.name))); // catches typos in exact-match tags
const badTopics = [];

// questions flagged in suspected_key_errors.tsv get `suspect: true` + `suspect_reason` + `suspect_verdict`.
// col 0 = sha1(id)[:8] hash; col 3 = English maintainer note; col 4 = reason_pl (Polish text the browser
// shows; blank → generic badge); col 5 = verdict (KEY_WRONG / KEY_CORRECT / SOLUTION_WRONG) driving the
// badge label & colour. File lives in data/.
const suspects = new Map(
  readFileSync(fileURLToPath(new URL("../data/suspected_key_errors.tsv", import.meta.url)), "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map(l => l.split("\t"))
    .map(c => [c[0], { reason: c[4], verdict: c[5] }])
);

// data/mental/<data file>.json: the "W pamięci" campaign's sidecars, {id: {level, hint}} for the
// questions an Opus pass judged solvable without pencil and paper — one sidecar per data file,
// flagged questions only. Merged here into `mental`/`mental_hint` per question; the browser's
// pamiec facet and the 🧠/💡 marker read them. Missing dir → the facet is simply empty.
const mental = {};
const badMental = [];
try {
  const mentalDir = fileURLToPath(new URL("../data/mental/", import.meta.url));
  for (const f of readdirSync(mentalDir).filter(f => f.endsWith(".json"))) {
    for (const [id, v] of Object.entries(JSON.parse(readFileSync(mentalDir + f, "utf8")))) {
      if (v.level !== "wprost" && v.level !== "pomysl") {
        badMental.push(`${f} ${id}: "${v.level}"`);
        continue;
      }
      mental[id] = v;
    }
  }
} catch {
  /* no mental sidecars yet */
}
// data/traps/<data file>.json: the "Haczyki" campaign's sidecars, {id: {sila, types, note}} for
// questions with a reading/condition trap of strength 2 or 3 (see data/traps/README.md). Merged
// here into `trap_sila`/`trap_types`/`trap_note`. Missing dir → no trap fields.
const traps = {};
const trapFiles = new Set(); // judged papers: their unflagged questions get trap_sila 0
const badTraps = [];
try {
  const trapsDir = fileURLToPath(new URL("../data/traps/", import.meta.url));
  for (const f of readdirSync(trapsDir).filter(f => f.endsWith(".json"))) {
    trapFiles.add(f);
    for (const [id, v] of Object.entries(JSON.parse(readFileSync(trapsDir + f, "utf8")))) {
      if (v.sila !== 2 && v.sila !== 3) {
        badTraps.push(`${f} ${id}: sila ${v.sila}`);
        continue;
      }
      traps[id] = v;
    }
  }
} catch {
  /* no trap sidecars yet */
}
if (badTraps.length) {
  console.error(`invalid "Haczyki" strength(s) — expected 2/3:\n  ${badTraps.join("\n  ")}`);
  process.exit(1);
}
if (badMental.length) {
  console.error(
    `unknown "W pamięci" level(s) — expected wprost/pomysl:\n  ${badMental.join("\n  ")}`
  );
  process.exit(1);
}

// data/time/<data file>.json: the time-estimate campaign's sidecars, {id: {min}} — a coarse
// focused-work bucket (1/2/5/10/20 minutes) per question, every question judged (see
// data/time/README.md). Merged here into `est_min`; the browser shows a "≈N min" chip and
// sums the estimate over the current view. Missing dir → the field is simply absent.
const estMin = {};
const badTime = [];
try {
  const timeDir = fileURLToPath(new URL("../data/time/", import.meta.url));
  for (const f of readdirSync(timeDir).filter(f => f.endsWith(".json"))) {
    for (const [id, v] of Object.entries(JSON.parse(readFileSync(timeDir + f, "utf8")))) {
      if (![1, 2, 5, 10, 20].includes(v.min)) {
        badTime.push(`${f} ${id}: ${JSON.stringify(v.min)}`);
        continue;
      }
      estMin[id] = v.min;
    }
  }
} catch {
  /* no time sidecars yet */
}
// data/difficulty/<data file>.json: the "Trudność" comparative-judgement sidecars,
// {id: {logit, pct, pct_etap, n[, cale, czesci]}} for the questions judged so far (see
// data/difficulty/README.md; written by dev/scripts/difficulty-fit.py — panel.json and rankings/
// are its inputs, not sidecars). Merged here into `trud`, `trud_pct`, `trud_pct_etap`, `trud_n`
// and, for tasks judged part by part, `trud_cale`, `trud_czesci`.
const difficulty = {};
try {
  const diffDir = fileURLToPath(new URL("../data/difficulty/", import.meta.url));
  for (const f of readdirSync(diffDir).filter(f => f.endsWith(".json") && f !== "panel.json")) {
    Object.assign(difficulty, JSON.parse(readFileSync(diffDir + f, "utf8")));
  }
} catch {
  /* no difficulty sidecars yet */
}

// data/figexact/<data file>.json: the exact-figure pass (data/figexact/README.md), per question a
// list of per-figure judgements {rysunek, ocena, rodzaj, notatka}. Only figures that also have a
// drawn exact overlay in figures/exact/ reach the shard: `figexact` lists them and `fx_note` joins
// their notes — the app reveals them for demonstration only, never by default.
let exactSvgs = new Set();
try {
  exactSvgs = new Set(readdirSync(fileURLToPath(new URL("figures/exact/", import.meta.url))));
} catch {
  /* no exact overlays yet */
}
const figExact = {};
try {
  const fxDir = fileURLToPath(new URL("../data/figexact/", import.meta.url));
  for (const f of readdirSync(fxDir).filter(f => f.endsWith(".json"))) {
    for (const [id, figs] of Object.entries(JSON.parse(readFileSync(fxDir + f, "utf8")))) {
      const drawn = figs.filter(x => exactSvgs.has(x.rysunek.replace(/\.png$/, ".svg")));
      if (drawn.length) {
        figExact[id] = {
          figs: drawn.map(x => x.rysunek),
          note: drawn.map(x => x.notatka).join(" ")
        };
      }
    }
  }
} catch {
  /* no figexact sidecars yet */
}

if (badTime.length) {
  console.error(`bad "min" bucket(s) — expected 1/2/5/10/20:\n  ${badTime.join("\n  ")}`);
  process.exit(1);
}

// data/solutions/<data file>.json: the AI-solutions campaign's sidecars, {id: {html, check}} for
// keyed questions the organiser left without a derivation — one sidecar per data file. Merged here
// into `sol_ai`; `check` is the campaign's own validation (dev/scripts/check-solutions.mjs) and
// stays out of the shards. An entry that would shadow a real derivation is dropped, not printed.
const solutions = {};
try {
  const solDir = fileURLToPath(new URL("../data/solutions/", import.meta.url));
  for (const f of readdirSync(solDir).filter(f => f.endsWith(".json"))) {
    for (const [id, v] of Object.entries(JSON.parse(readFileSync(solDir + f, "utf8")))) {
      solutions[id] = v.html;
    }
  }
} catch {
  /* no solution sidecars yet */
}

// figures/hidpi.json maps each figure re-rendered at 400 dpi (dev/scripts/figcrop.py hidpi)
// to its [w, h] in CSS px. The app puts those on the <img> so a 400 dpi figure lays out at
// the same size as a 200 dpi one instead of at its natural, doubled size.
let hidpi = {};
try {
  hidpi = JSON.parse(
    readFileSync(fileURLToPath(new URL("figures/hidpi.json", import.meta.url)), "utf8")
  );
} catch {
  /* no re-rendered figures yet */
}

// figures/svg/<name>.svg is a vector redraw of figures/<name>.png. Only some figures have one;
// the app offers a per-question bitmap↔vector toggle for the questions that do.
let svgs = new Set();
try {
  svgs = new Set(readdirSync(fileURLToPath(new URL("figures/svg/", import.meta.url))));
} catch {
  /* no redrawn figures yet */
}
const svgOf = f => f.replace(/\.png$/, ".svg");

for (const f of readdirSync(dataDir)
  .filter(f => f.endsWith(".json"))
  .sort()) {
  const t = JSON.parse(readFileSync(dataDir + f, "utf8"));
  if (!byStage[t.stage]) {
    console.error(`${f}: unknown stage "${t.stage}"`);
    process.exit(1);
  }
  for (const q of t.questions) {
    const hash = createHash("sha1").update(q.id).digest("hex").slice(0, 8);
    if (seenId.has(q.id)) {
      console.error(`duplicate id ${q.id} (${f}, ${seenId.get(q.id)})`);
      process.exit(1);
    }
    if (seenHash.has(hash)) {
      console.error(`hash collision ${hash}: ${q.id} vs ${seenHash.get(hash)} — lengthen the hash`);
      process.exit(1);
    }
    seenId.set(q.id, f);
    seenHash.set(hash, q.id);
    for (const tag of q.topics || []) {
      if (!LEAVES.has(tag)) {
        badTopics.push(`${q.id}: "${tag}"`);
      }
    }
    const figsvg = (q.figures || []).filter(f => svgs.has(svgOf(f)));
    byStage[t.stage].push({
      id: q.id,
      hash,
      number: q.number,
      page: q.page,
      type: q.type,
      points: q.points,
      ...(q.annulled ? { annulled: true } : {}), // only the rare annulled ones carry the flag
      ...(suspects.has(hash)
        ? {
            suspect: true,
            ...(suspects.get(hash).reason && { suspect_reason: suspects.get(hash).reason }),
            ...(suspects.get(hash).verdict && { suspect_verdict: suspects.get(hash).verdict })
          }
        : {}), // flagged in suspected_key_errors.tsv
      ...(mental[q.id] ? { mental: mental[q.id].level, mental_hint: mental[q.id].hint } : {}), // judged solvable in your head (data/mental sidecars)
      ...(traps[q.id]
        ? {
            trap_sila: traps[q.id].sila,
            trap_types: traps[q.id].types,
            trap_note: traps[q.id].note
          }
        : trapFiles.has(f)
          ? { trap_sila: 0 }
          : {}), // reading/condition trap (data/traps sidecars); 0 = judged, no trap
      ...(estMin[q.id] ? { est_min: estMin[q.id] } : {}), // focused-work time bucket (data/time sidecars)
      ...(difficulty[q.id]
        ? {
            trud: difficulty[q.id].logit,
            trud_pct: difficulty[q.id].pct,
            trud_pct_etap: difficulty[q.id].pct_etap,
            trud_n: difficulty[q.id].n,
            ...(difficulty[q.id].czesci
              ? { trud_cale: difficulty[q.id].cale, trud_czesci: difficulty[q.id].czesci }
              : {}) // judged part by part: trud is the parts' mean, trud_cale the whole task
          }
        : {}), // judged difficulty, 0 = reference-panel mean (data/difficulty sidecars)
      ...(solutions[q.id] && !q.answer?.solution_html && !q.answer?.model?.solution_html
        ? { sol_ai: solutions[q.id] }
        : {}), // AI-written derivation where no other one exists (data/solutions sidecars)
      topics: q.topics,
      prompt_html: q.prompt_html,
      choices: q.choices,
      figures: q.figures,
      answer: q.answer,
      ...((q.figures || []).some(f => hidpi[f])
        ? { figdim: Object.fromEntries(q.figures.filter(f => hidpi[f]).map(f => [f, hidpi[f]])) }
        : {}),
      ...(figsvg.length ? { figsvg } : {}),
      ...(figExact[q.id] ? { figexact: figExact[q.id].figs, fx_note: figExact[q.id].note } : {}),
      source_file: t.source_file,
      school_year: t.school_year,
      wojewodztwo: t.wojewodztwo,
      stage: t.stage,
      school_type: t.school_type,
      competition: t.competition
    });
  }
}

if (badTopics.length) {
  console.error(
    `unknown topic tag(s) not in categories.json — fix the tag or add the leaf:\n  ${badTopics.join("\n  ")}`
  );
  process.exit(1);
}

// Cross-corpus duplicate detection: the same question returns across years, stages and
// voivodeships, so clusters are computed over all stages at once (the browser loads all
// three shards, cross-stage hashes resolve). Two deterministic keys over normalized
// prompt+choices text (choices sorted, so a reshuffled answer list still matches; prompts
// ≤60 chars skipped — short boilerplate would cluster unrelated questions):
//   exact key       → `dup`, the ×N chip (the same question reprinted)
//   digit-blind key → `sim`, the ~N chip (the same problem with different numbers)
// Figure-bearing questions (incl. inline <img> in prompt/choices) are excluded from both:
// the text can match while the figure differs (the śląskie grid puzzles). Precision over
// recall — verified figure pairs and rewordings come in via data/dups/near-dups.tsv below.
// Every member gets the full cluster (self included, corpus order); singletons get nothing.
const dupText = h =>
  (h || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-zA-Z#0-9]+;/g, " ")
    .toLowerCase()
    .replace(/[^a-ząćęłńóśźż0-9,.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const allQ = STAGES.flatMap(s => byStage[s]);
const qById = new Map(allQ.map(q => [q.id, q]));

// data/dups/near-dups.tsv: eyeballed/LLM-judged verdicts for similar pairs the text keys
// can't decide — figure pairs and rewordings (see data/dups/README.md). SAME pairs merge
// into `dup`, VARIANT into `sim`; DIFFERENT rows just record that the pair was checked.
const verdictPairs = { SAME: [], VARIANT: [], DIFFERENT: [] };
for (const l of readFileSync(
  fileURLToPath(new URL("../data/dups/near-dups.tsv", import.meta.url)),
  "utf8"
)
  .trim()
  .split("\n")
  .slice(1)) {
  const [a, b, verdict] = l.split("\t");
  if (!verdictPairs[verdict] || !qById.has(a) || !qById.has(b)) {
    console.error(`near-dups.tsv: bad row "${a}\t${b}\t${verdict}"`);
    process.exit(1);
  }
  verdictPairs[verdict].push([a, b]);
}

const dupClusters = new Map();
const simClusters = new Map();
for (const q of allQ) {
  if (
    (q.figures || []).length ||
    `${q.prompt_html}|${JSON.stringify(q.choices)}`.includes("figures/")
  ) {
    continue;
  }
  const p = dupText(q.prompt_html);
  if (p.length <= 60) {
    continue;
  }
  const k = `${p}|${(q.choices || [])
    .map(c => dupText(c.html))
    .sort()
    .join("|")}`;
  if (!dupClusters.has(k)) {
    dupClusters.set(k, []);
  }
  dupClusters.get(k).push(q);
  const sk = k.replace(/[0-9]+/g, "#");
  if (!simClusters.has(sk)) {
    simClusters.set(sk, []);
  }
  simClusters.get(sk).push({ q, k });
}

// Key clusters and verdict pairs merge via union-find: one SAME pair can attach a figure
// question to an existing text cluster, and every member must carry the full merged cluster.
const markClusters = (groups, pairs, field) => {
  const parent = new Map();
  const find = x => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const join = (a, b) => {
    if (!parent.has(a)) {
      parent.set(a, a);
    }
    if (!parent.has(b)) {
      parent.set(b, b);
    }
    parent.set(find(a), find(b));
  };
  for (const g of groups) {
    for (let i = 1; i < g.length; i++) {
      join(g[0].id, g[i].id);
    }
  }
  for (const [a, b] of pairs) {
    join(a, b);
  }

  // allQ is corpus order, so cluster members land in corpus order
  const comps = new Map();
  for (const q of allQ) {
    if (!parent.has(q.id)) {
      continue;
    }
    const r = find(q.id);
    if (!comps.has(r)) {
      comps.set(r, []);
    }
    comps.get(r).push(q);
  }
  let c = 0;
  let n = 0;
  for (const members of comps.values()) {
    if (members.length < 2) {
      continue;
    }
    c++;
    n += members.length;
    for (const q of members) {
      q[field] = members.map(m => m.hash);
    }
  }
  return `${c} clusters / ${n} questions`;
};

console.log(`duplicates: ${markClusters([...dupClusters.values()], verdictPairs.SAME, "dup")}`);

// a digit-blind cluster whose members all share one exact key is just the duplicate cluster
// again — only clusters mixing at least two exact keys are genuine variants
const simGroups = [...simClusters.values()]
  .filter(g => new Set(g.map(m => m.k)).size > 1)
  .map(g => g.map(m => m.q));
console.log(`variants: ${markClusters(simGroups, verdictPairs.VARIANT, "sim")}`);

// catalog.js: category -> ordered leaves for the browser's topic sidebar. A <script>, not fetch(), so
// it works under file:// too. Strip a trailing "(przekrojowe)"-style note so it doesn't clutter the header.
const catalog = CATEGORIES.map(c => [
  c.name.replace(/\s*\([^)]*\)$/, ""),
  c.leaves.map(l => l.name)
]);

// leaf -> desc, feeding the ⓘ info popovers on the topic sidebar (only leaves that have a desc)
const topicDesc = {};
for (const c of CATEGORIES) {
  for (const l of c.leaves) {
    if (l.desc) {
      topicDesc[l.name] = l.desc;
    }
  }
}
writeFileSync(
  `${here}catalog.js`,
  `window.CATALOG = ${JSON.stringify(catalog)};\n` +
    `window.TOPIC_DESC = ${JSON.stringify(topicDesc)};\n`
);

let total = 0;
for (const s of STAGES) {
  const qs = byStage[s];
  const jsPath = `${here}data.${s}.js`,
    jsonPath = `${here}data.${s}.json`;
  if (!qs.length) {
    rmSync(jsPath, { force: true });
    rmSync(jsonPath, { force: true });
    continue;
  }
  const json = JSON.stringify(qs);
  writeFileSync(jsonPath, json);
  writeFileSync(jsPath, `window.DATA = window.DATA || [];\nwindow.DATA.push(...${json});\n`);
  console.log(`${s}: ${qs.length} questions, ${gz(json)} (.json), + .js shard`);
  total += qs.length;
}
console.log(`total: ${total} questions`);
