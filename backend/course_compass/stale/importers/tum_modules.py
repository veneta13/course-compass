"""Import module credits (ECTS), exam types and descriptions from the TUM module handbook into PostgreSQL.
    python -m course_compass.stale.importers.tum_modules [--modules PATH]
"""
import argparse
import asyncio
import html
import json
import re
from pathlib import Path

from course_compass.live.database import close_db_pool, init_db_pool
from course_compass.recommender.config import UMBRELLA_MIN_COURSES

from .exam_types import module_exam_type

DEFAULT_MODULES = Path("database/scraped/tum_modules/modules.jsonl")

UPSERT_MODULE = """
    INSERT INTO tum_modules (module_code, title, title_en, credits)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (module_code) DO UPDATE SET
        title = EXCLUDED.title,
        title_en = EXCLUDED.title_en,
        credits = EXCLUDED.credits
"""
REBUILD_COURSE_ECTS = """
    INSERT INTO course_module_ects (course_id, ects)
    SELECT k.course_id, MIN(m.credits)
    FROM course_module_codes AS k
    JOIN tum_modules AS m USING (module_code)
    WHERE m.credits > 0
    GROUP BY k.course_id
    HAVING MIN(m.credits) = MAX(m.credits)
"""
# Like the ECTS: only when all module codes of a course agree.
REBUILD_COURSE_EXAMS = """
    INSERT INTO course_module_exams (course_id, exam_type)
    SELECT k.course_id, MIN(m.exam_type)
    FROM course_module_codes AS k
    JOIN unnest($1::text[], $2::text[]) AS m(module_code, exam_type) USING (module_code)
    GROUP BY k.course_id
    HAVING MIN(m.exam_type) = MAX(m.exam_type)
"""
# Umbrella modules (e.g. IN2107, the Master's seminar) are left out: their text
# says nothing about the single course. Of several modules, the most widely
# shared one counts, like in the recommender.
REBUILD_COURSE_TEXTS = """
    INSERT INTO course_module_texts (course_id, content, prerequisites)
    SELECT DISTINCT ON (k.course_id) k.course_id, m.content, m.prerequisites
    FROM (SELECT course_id, module_code, COUNT(*) OVER (PARTITION BY module_code) AS courses
          FROM course_module_codes) AS k
    JOIN unnest($1::text[], $2::text[], $3::text[]) AS m(module_code, content, prerequisites) USING (module_code)
    WHERE k.courses < $4
    ORDER BY k.course_id, k.courses DESC, k.module_code
"""


def read_modules(path: Path) -> list[dict]:
    """Modules the handbook knows. A code fetched twice keeps its last copy."""
    modules: dict[str, dict] = {}
    with path.open(encoding="utf-8") as f:
        for line in f:
            if line.strip():
                module = json.loads(line)
                modules[module["module_code"]] = module
    return [m for m in modules.values() if m["found"]]


def credits(value) -> float | None:
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def plain_text(text: str | None) -> str:
    """Without the HTML tags some modules have, and with at most one empty line in a row."""
    text = re.sub(r"<li[^>]*>", "\n- ", text or "")
    text = html.unescape(re.sub(r"</?(?:p|br|div|ul|ol|li|h\d)\b[^>]*>", "\n", text))
    text = re.sub(r"</?(?:b|i|u|em|strong|span|a|sub|sup|font)\b[^>]*>", "", text)
    text = re.sub(r"[ \t\xa0]+", " ", text.replace("\r\n", "\n").replace("\r", "\n"))
    text = re.sub(r" ?\n ?", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def english_or_german(module: dict, field: str) -> str | None:
    return plain_text(module.get(f"{field}_en")) or plain_text(module.get(field)) or None


def module_texts(module: dict) -> tuple[str | None, str | None]:
    """(content with learning outcomes, prerequisites)"""
    content = [english_or_german(module, field) for field in ("content", "outcome")]
    return "\n\n".join(t for t in content if t) or None, english_or_german(module, "precondition")


async def save(modules: list[dict]) -> tuple[int, int, int, int]:
    """Write everything in one transaction, so a failed run changes nothing."""
    exam_types = {m["module_code"]: module_exam_type(m.get("exam"), m.get("exam_en")) for m in modules}
    exam_types = {code: label for code, label in exam_types.items() if label}
    texts = [(m["module_code"], *module_texts(m)) for m in modules]
    texts = [t for t in texts if t[1] or t[2]]
    pool = await init_db_pool(min_size=1, max_size=1)
    try:
        async with pool.acquire() as connection, connection.transaction():
            await connection.executemany(
                UPSERT_MODULE,
                [(m["module_code"], m.get("title"), m.get("title_en"), credits(m.get("credits"))) for m in modules],
            )
            await connection.execute("DELETE FROM course_module_ects")
            await connection.execute(REBUILD_COURSE_ECTS)
            await connection.execute("DELETE FROM course_module_exams")
            await connection.execute(REBUILD_COURSE_EXAMS, list(exam_types), list(exam_types.values()))
            await connection.execute("DELETE FROM course_module_texts")
            await connection.execute(REBUILD_COURSE_TEXTS, *([t[i] for t in texts] for i in range(3)),
                                     UMBRELLA_MIN_COURSES)
            with_text = await connection.fetchval("SELECT COUNT(content) FROM course_module_texts")
            with_ects = await connection.fetchval("SELECT COUNT(*) FROM course_catalog WHERE ects IS NOT NULL")
            with_exam = await connection.fetchval(
                "SELECT COUNT(*) FROM course_catalog WHERE examination_method IS NOT NULL")
            total = await connection.fetchval("SELECT COUNT(*) FROM course_catalog")
    finally:
        await close_db_pool()
    return with_ects, with_exam, with_text, total


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Import TUM module credits, exam types and descriptions into PostgreSQL.")
    parser.add_argument("--modules", type=Path, default=DEFAULT_MODULES,
                        help=f"modules.jsonl written by the scraper (default: {DEFAULT_MODULES})")
    args = parser.parse_args(argv)

    modules = read_modules(args.modules)
    if not modules:
        raise RuntimeError(f"No modules found in {args.modules}.")
    with_ects, with_exam, with_text, total = asyncio.run(save(modules))
    print(f"Saved {len(modules)} modules. {with_ects} of {total} courses now have ECTS, {with_exam} an exam type "
          f"and {with_text} a handbook description.")


if __name__ == "__main__":
    main()
