"""Compare our recommender with the two LLM recommenders on test profiles.

    python -m course_compass.recommender.compare [--degree D] [--limit N] [--out FILE]

Every approach recommends 10 courses to each profile. The results are kept in
the --out file (one per chat model), so an interrupted run continues where it
stopped; delete the file to start over. The table at the end is also written
next to it as Markdown.

What is measured, over the 10 recommended courses:
    found     share of the profile's expected modules that are among them.
              Only modules offered this semester that the student may still take
              count; umbrella codes such as IN2107 say nothing about a single course.
    mistakes  courses already passed, not taught in English although the student
              wants that, or at the same time as a fixed commitment, plus picks
              that aren't in the list or are repeated.
    same      share of the 10 that stay when the LLM gets the same courses in
              another order (--shuffled profiles; the order shouldn't matter).
"""
from __future__ import annotations

import argparse
import asyncio
import csv
import json
import time
from pathlib import Path

import asyncpg

from course_compass.live.database import DATABASE_URL

from . import config
from .llm import OllamaLLM
from .llm_recommender import PICKS, one_shot, shortlist
from .models import Item, Student
from .profile import build_student
from .scoring import clashing_commitments
from .service import evaluate, exclusion, load_items

DEFAULT_PROFILES = Path("tests/data/recommender_test_profiles.csv")
OUT_DIR = Path("docs/llm-comparison")
APPROACHES = {"scoring": "Our recommender", "shortlist": "Shortlist + LLM", "one_shot": "One-shot LLM"}


def read_profiles(path: Path) -> list[dict]:
    with path.open(encoding="utf-8-sig", newline="") as f:
        return [{"id": r["user_id"], "degree": r["degree_id"], "profile": json.loads(r["request_json"])["profile"],
                 "expected": json.loads(r["expected_relevant_modules"] or "[]")} for r in csv.DictReader(f)]


def expected_items(codes: list[str], items: list[Item], student: Student) -> list[str]:
    """Item IDs of the expected modules that can be recommended at all."""
    by_id = {i.item_id: i for i in items}
    found = [by_id[c] for c in dict.fromkeys(codes) if c in by_id]
    return [i.item_id for i in found if not i.is_umbrella and exclusion(i, student) is None]


def broken_rules(item: Item, student: Student) -> list[str]:
    broken = []
    if set(item.passed_codes) & student.passed_codes:
        broken.append("already passed")
    if student.english_only and item.languages and "EN" not in item.languages:
        broken.append("not in English")
    if clashing_commitments(item.slots, student.commitments):
        broken.append("clash")
    return broken


async def picks(approach: str, items: list[Item], profile: dict, student: Student, llm: OllamaLLM,
                shuffled: bool = False) -> dict:
    """{"picks": [item], "unknown": [title], "repeated": n} of one approach."""
    if approach == "one_shot":
        return await one_shot(items, profile, llm, shuffled=shuffled)
    if approach == "shortlist":
        return await shortlist(items, profile, student, llm, shuffled=shuffled)
    # Reads the profile again, so the time includes it like for a real request.
    student = await build_student(profile, llm)
    ranked = [ev for ev in evaluate(items, student) if exclusion(ev.item, student) is None]
    return {"picks": [ev.item for ev in ranked[:PICKS]], "unknown": [], "repeated": 0}


async def run(approach: str, items: list[Item], case: dict, student: Student, llm: OllamaLLM,
              shuffled: bool = False) -> dict:
    start = time.perf_counter()
    result = await picks(approach, items, case["profile"], student, llm, shuffled)
    return {
        "seconds": round(time.perf_counter() - start, 1),
        "picks": [{"item_id": i.item_id, "title": i.title, "broken": broken_rules(i, student)} for i in result["picks"]],
        "unknown": result["unknown"],
        "repeated": result["repeated"],
        "expected": expected_items(case["expected"], items, student),
    }


def summarize(results: dict, approach: str) -> dict:
    runs = [r[approach] for r in results.values() if approach in r]
    ids = [{p["item_id"] for p in r["picks"]} for r in runs]
    with_expected = [(r, chosen) for r, chosen in zip(runs, ids) if r["expected"]]
    found = [len(chosen & set(r["expected"])) / len(r["expected"]) for r, chosen in with_expected]
    # Unknown and repeated picks are missing in "picks".
    mistakes = [PICKS - sum(not p["broken"] for p in r["picks"]) for r in runs]
    again = [len({p["item_id"] for p in r[approach]["picks"]} & {p["item_id"] for p in r[f"{approach}_shuffled"]["picks"]})
             / PICKS for r in results.values() if approach in r and f"{approach}_shuffled" in r]
    seconds = sorted(r["seconds"] for r in runs)

    def mean(values):
        return sum(values) / len(values) if values else None

    return {
        "profiles": len(runs), "with_expected": len(found), "found": mean(found),
        "any_found": mean([f > 0 for f in found]), "mistakes": mean(mistakes),
        "same": mean(again), "shuffled": len(again),
        "seconds": seconds[len(seconds) // 2] if seconds else None,
        "different_courses": len(set().union(*ids)) if ids else 0,
    }


def table(results: dict, model: str) -> str:
    rows = {name: summarize(results, key) for key, name in APPROACHES.items() if any(key in r for r in results.values())}

    def percent(value):
        return "-" if value is None else f"{100 * value:.0f}%"

    lines = [
        ("Expected modules in the top 10", lambda s: percent(s["found"])),
        ("Profiles with at least one expected module", lambda s: percent(s["any_found"])),
        ("Mistakes per 10 recommendations", lambda s: f"{s['mistakes']:.1f}"),
        ("Same courses when the list is in another order", lambda s: percent(s["same"])),
        ("Different courses recommended overall", lambda s: str(s["different_courses"])),
        ("Seconds per request (median)", lambda s: f"{s['seconds']:.0f}"),
    ]
    first = next(iter(rows.values()))
    return "\n".join([
        f"| | {' | '.join(rows)} |", f"|---|{'---|' * len(rows)}",
        *(f"| {label} | {' | '.join(value(s) for s in rows.values())} |" for label, value in lines), "",
        f"{first['profiles']} test profiles, {first['with_expected']} of them with expected modules offered this semester. "
        f"The order test used {max(s['shuffled'] for s in rows.values())} profiles. Model: {model}.",
    ])


async def main(argv=None) -> None:
    parser = argparse.ArgumentParser(prog="python -m course_compass.recommender.compare",
                                     description="Compare our recommender with two LLM recommenders.")
    parser.add_argument("--profiles", type=Path, default=DEFAULT_PROFILES)
    parser.add_argument("--out", type=Path, default=OUT_DIR / f"{config.CHAT_MODEL.replace(':', '-')}.json",
                        help="Results file (default: docs/llm-comparison/<chat model>.json)")
    parser.add_argument("--degree", help="Only profiles of this degree, e.g. master-informatics")
    parser.add_argument("--limit", type=int, help="At most this many profiles")
    parser.add_argument("--shuffled", type=int, default=5,
                        help="Profiles that also run with the course list in another order (default: 5)")
    parser.add_argument("--approach", action="append", choices=APPROACHES, help="Only this approach (repeatable)")
    args = parser.parse_args(argv)

    results = json.loads(args.out.read_text(encoding="utf-8")) if args.out.exists() else {}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    llm = OllamaLLM()
    cases = [c for c in read_profiles(args.profiles) if args.degree in (None, c["degree"])]
    conn = await asyncpg.connect(DATABASE_URL)
    try:
        offered = {d: await load_items(conn, d) for d in {c["degree"] for c in cases}
                   if await conn.fetchval("SELECT EXISTS (SELECT 1 FROM rec_item_degrees WHERE degree = $1)", d)}
    finally:
        await conn.close()
    cases = [c for c in cases if c["degree"] in offered][:args.limit]
    shuffled_ids = {c["id"] for c in cases[:args.shuffled]}

    # One approach at a time and degree by degree, so Ollama keeps the course list in memory.
    for approach in args.approach or APPROACHES:
        # Our scoring doesn't depend on the order, so only the LLM approaches are tested for it.
        for variant in (approach,) if approach == "scoring" else (approach, f"{approach}_shuffled"):
            for case in sorted(cases, key=lambda c: c["degree"]):
                done = results.setdefault(case["id"], {})
                if variant in done or (variant != approach and case["id"] not in shuffled_ids):
                    continue
                items = sorted(offered[case["degree"]], key=lambda i: i.title)
                # Without the LLM: only the facts the rules need.
                student = await build_student(case["profile"], None)
                done[variant] = await run(approach, items, case, student, llm, shuffled=variant != approach)
                args.out.write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
                print(f"{case['id']} {variant}: {done[variant]['seconds']} s", flush=True)

    text = table(results, config.CHAT_MODEL)
    args.out.with_suffix(".md").write_text(text + "\n", encoding="utf-8")
    print(f"\n{text}")


if __name__ == "__main__":
    asyncio.run(main())
