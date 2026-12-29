"""Fetch module credits (ECTS), exam and content descriptions from the TUM module handbook.
    python -m course_compass.stale.scrapers.tum_modules [--out PATH] [--delay SECONDS]
"""
from __future__ import annotations

import argparse
import asyncio
import json
import logging
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from course_compass.live.database import close_db_pool, init_db_pool

API = "https://api.srv.nat.tum.de/api/v1/mhb/module/"
USER_AGENT = "course-compass-scraper/0.1 (university database project)"
DEFAULT_OUT = Path("database/scraped/tum_modules/modules.jsonl")
TIMEOUT_SECONDS = 90

LOG = logging.getLogger("tum_modules")


async def module_codes() -> list[str]:
    pool = await init_db_pool(min_size=1, max_size=1)
    try:
        rows = await pool.fetch("SELECT DISTINCT module_code FROM course_module_codes ORDER BY module_code")
    finally:
        await close_db_pool()
    return [r["module_code"] for r in rows]


def is_complete(line: dict) -> bool:
    """False for modules fetched before the exam or the content was kept; they are fetched again."""
    return not line["found"] or ("exam" in line and "content" in line)


def fetched_codes(path: Path) -> set[str]:
    if not path.exists():
        return set()
    with path.open(encoding="utf-8") as f:
        lines = [json.loads(line) for line in f if line.strip()]
    return {line["module_code"] for line in lines if is_complete(line)}


def fetch_module(code: str, retries: int = 4) -> dict | None:
    """The module's JSON, or None if the handbook doesn't know the code."""
    url = API + urllib.parse.quote(code)
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                return json.load(response)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code != 429 and e.code < 500:
                raise
            error: Exception = e
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            error = e
        backoff = 2 ** attempt
        LOG.warning("%s failed (%s), retry %d/%d in %ds", url, error, attempt, retries, backoff)
        time.sleep(backoff)
    raise RuntimeError(f"giving up on {url}")


def record(code: str, module: dict | None) -> dict:
    if module is None:
        return {"module_code": code, "found": False}
    return {
        "module_code": code,
        "found": True,
        "title": module.get("module_title"),
        "title_en": module.get("module_title_en"),
        "credits": module.get("module_credits"),
        "exam": module.get("module_exam"),
        "exam_en": module.get("module_exam_en"),
        "content": module.get("module_content"),
        "content_en": module.get("module_content_en"),
        "outcome": module.get("module_outcome"),
        "outcome_en": module.get("module_outcome_en"),
        "precondition": module.get("module_precondition"),
        "precondition_en": module.get("module_precondition_en"),
    }


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Fetch module credits, exam and content descriptions from the TUM module handbook.")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help=f"JSON lines file (default: {DEFAULT_OUT})")
    parser.add_argument("--delay", type=float, default=1.0, help="seconds between requests (default: 1)")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    done = fetched_codes(args.out)
    todo = [code for code in asyncio.run(module_codes()) if code not in done]
    LOG.info("%d module codes to fetch, %d already in %s", len(todo), len(done), args.out)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("a", encoding="utf-8") as out:
        for i, code in enumerate(todo, 1):
            try:
                line = record(code, fetch_module(code))
            except Exception as e:  # skipped now, retried on the next run
                LOG.warning("%s: %s", code, e)
                continue
            out.write(json.dumps(line, ensure_ascii=False) + "\n")
            out.flush()
            if i % 50 == 0:
                LOG.info("%d / %d", i, len(todo))
            time.sleep(args.delay)
    LOG.info("Done. Load the file with: python -m course_compass.stale.importers.tum_modules")


if __name__ == "__main__":
    main()
