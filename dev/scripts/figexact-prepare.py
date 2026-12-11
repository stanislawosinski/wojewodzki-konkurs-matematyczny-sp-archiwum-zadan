#!/usr/bin/env python3
"""Prepare an exact-figure run: plane-geometry figure questions not judged yet, 5 per agent.

Picks questions from the built shards (browser/data.*.json — run `node build.mjs` first) whose
every figure has a vector redraw (browser/figures/svg/) and that carry a plane-geometry topic,
skipping those already in data/figexact/. Writes into dev/work/figexact/<name>/ (gitignored):

    in-<N>.json   agent N's questions: id, text, choices, key, solution, trap note, and per figure
                  the original PNG, the redraw SVG and the path for an exact overlay (exact/)

Then run dev/scripts/figexact.workflow.mjs {dir, agents} and dev/scripts/figexact-collect.py.
See data/figexact/README.md.

    python3 dev/scripts/figexact-prepare.py --name full
"""
import argparse
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("prep", Path(__file__).with_name("difficulty-prepare.py"))
prep = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prep)
PER_AGENT = 5


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--name", required=True)
    ap.add_argument("--limit", type=int)
    a = ap.parse_args()

    cats = json.loads((ROOT / "data/categories.json").read_text())["categories"]
    plane = {leaf["name"] for g in cats if g["name"] == "Geometria płaska" for leaf in g["leaves"]}
    done = set()
    for f in (ROOT / "data/figexact").glob("*.json"):
        done |= set(json.loads(f.read_text()))
    traps = {}
    for f in (ROOT / "data/traps").glob("*.json"):
        traps.update({k: v["note"] for k, v in json.loads(f.read_text()).items()})

    pool = []
    for st in prep.STAGES:
        for q in json.loads((ROOT / f"browser/data.{st}.json").read_text()):
            if (q.get("figsvg") and len(q["figsvg"]) == len(q["figures"]) and q["id"] not in done
                    and plane & set(q.get("topics") or [])):
                pool.append(q)
    pool.sort(key=lambda q: q["id"])
    if a.limit:
        pool = pool[: a.limit]

    out = ROOT / "dev/work/figexact" / a.name
    (out / "exact").mkdir(parents=True, exist_ok=True)
    for n in range(0, len(pool), PER_AGENT):
        items = []
        for q in pool[n:n + PER_AGENT]:
            ans = q.get("answer") or {}
            key = ans.get("correct") if ans.get("correct") is not None else (ans.get("model") or {}).get("answer")
            items.append({
                "id": q["id"],
                "tresc": prep.to_text(q["prompt_html"]),
                "odpowiedzi": " | ".join(f"{c.get('label')}: {prep.to_text(c.get('html'))}" for c in (q.get("choices") or [])),
                "klucz": str(key),
                "rozwiazanie": prep.to_text(ans.get("solution_html") or q.get("sol_ai") or "")[:2000],
                "haczyk": traps.get(q["id"]),
                "rysunki": [{"png": str(ROOT / "browser/figures" / f),
                             "svg": str(ROOT / "browser/figures/svg" / f.replace(".png", ".svg")),
                             "dokladny": str(out / "exact" / f.replace(".png", ".svg"))} for f in q["figures"]],
            })
        (out / f"in-{n // PER_AGENT + 1}.json").write_text(json.dumps(items, ensure_ascii=False, indent=1))
    agents = (len(pool) + PER_AGENT - 1) // PER_AGENT
    print(f"{a.name}: {len(pool)} questions, {agents} agents -> {out}")
    print(f"workflow args: {json.dumps({'dir': str(out), 'agents': agents})}")


if __name__ == "__main__":
    main()
