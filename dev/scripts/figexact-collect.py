#!/usr/bin/env python3
"""Collect an exact-figure run into data/figexact/ and browser/figures/exact/.

Reads the run dir written by figexact-prepare.py and filled by figexact.workflow.mjs. An agent
counts as done when wynik-<N>.json parses and has one valid record per figure of every question
in its in-<N>.json. Missing or invalid agents are listed — rerun just those (workflow arg `only`)
and collect again. An exact overlay is kept only if it exists, has the redraw's
width/height/viewBox, has no full-size white background and no black left in it; otherwise the
record stays but loses its overlay (reported). Valid overlays are copied to
browser/figures/exact/ and every record is merged into data/figexact/<data file>.json. Then run
`cd browser && node build.mjs`.

    python3 dev/scripts/figexact-collect.py --dir dev/work/figexact/full
"""
import argparse
import json
import re
import shutil
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OCENY = {"dokladny", "ukrywa", "falsz", "nieokreslony", "nie-dotyczy"}
KEEP = ("rysunek", "ocena", "rodzaj", "notatka", "wlasnosci")


def header(svg):
    tag = re.search(r"<svg[^>]*>", svg)
    attr = lambda k: (re.search(rf'\b{k}="([^"]+)"', tag.group(0)) or [None, None])[1] if tag else None
    return attr("width"), attr("height"), attr("viewBox")


def overlay_problem(path, fig):
    if not path or not Path(path).exists():
        return "missing file"
    svg = Path(path).read_text()
    ref = (ROOT / "browser/figures/svg" / fig.replace(".png", ".svg")).read_text()
    if header(svg) != header(ref):
        return "size/viewBox differs from the redraw"
    w, h, _ = header(ref)
    if re.search(rf'<rect[^>]*width="{w}"[^>]*height="{h}"[^>]*fill="(#fff|#ffffff|white)"', svg):
        return "white background left in"
    if re.search(r'"(#000|#000000|black)"', svg):
        return "black left in"
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", type=Path, required=True)
    ap.add_argument("--partial", action="store_true", help="merge the complete agents even if some are missing")
    a = ap.parse_args()

    done, bad, dropped = [], [], []
    for inp in sorted(a.dir.glob("in-*.json"), key=lambda p: int(p.stem[3:])):
        n = int(inp.stem[3:])
        want = {(q["id"], Path(f["png"]).name) for q in json.loads(inp.read_text()) for f in q["rysunki"]}
        try:
            recs = json.loads((a.dir / f"wynik-{n}.json").read_text())
            got = {(r["id"], Path(r["rysunek"]).name): r for r in recs if r.get("ocena") in OCENY}
        except (OSError, ValueError, KeyError, TypeError):
            got = {}
        if set(got) != want:
            bad.append(n)
            continue
        for (qid, fig), r in got.items():
            rec = {k: r[k] for k in KEEP if k in r} | {"rysunek": fig}
            exact = None
            if r.get("dokladny"):
                why = overlay_problem(r["dokladny"], fig)
                if why:
                    dropped.append(f"{qid} {fig}: {why}")
                else:
                    exact = r["dokladny"]
            done.append((qid, rec, exact))
    print(f"{a.dir.name}: {len(done)} figure records from complete agents")
    if bad:
        print(f"missing or invalid agents: {bad}\n  rerun the workflow with args.only = {json.dumps(bad)}")
        if not a.partial:
            raise SystemExit(1)
    for d in dropped:
        print(f"overlay dropped — {d}")

    per_file = defaultdict(lambda: defaultdict(list))
    for qid, rec, exact in done:
        per_file[qid.rsplit("_q", 1)[0]][qid].append(rec)
        if exact:
            shutil.copy(exact, ROOT / "browser/figures/exact" / Path(exact).name)
    for stem, entries in per_file.items():
        f = ROOT / "data/figexact" / f"{stem}.json"
        merged = json.loads(f.read_text()) if f.exists() else {}
        merged.update(entries)
        f.write_text(json.dumps(merged, ensure_ascii=False, indent=1, sort_keys=True) + "\n")
    print(Counter(r["ocena"] for _, r, _ in done), f"overlays: {sum(1 for *_, e in done if e)}")
    print("next: cd browser && node build.mjs")


if __name__ == "__main__":
    main()
