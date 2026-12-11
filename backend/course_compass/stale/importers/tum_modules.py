"""Import module credits (ECTS) and exam types from the TUM module handbook into PostgreSQL.
    python -m course_compass.stale.importers.tum_modules [--modules PATH]
"""
import argparse
import asyncio
import json
from pathlib import Path

from course_compass.live.database import close_db_pool, init_db_pool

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


async def save(modules: list[dict]) -> tuple[int, int, int]:
    """Write everything in one transaction, so a failed run changes nothing."""
    exam_types = {m["module_code"]: module_exam_type(m.get("exam"), m.get("exam_en")) for m in modules}
    exam_types = {code: label for code, label in exam_types.items() if label}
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
            with_ects = await connection.fetchval("SELECT COUNT(*) FROM course_catalog WHERE ects IS NOT NULL")
            with_exam = await connection.fetchval(
                "SELECT COUNT(*) FROM course_catalog WHERE examination_method IS NOT NULL")
            total = await connection.fetchval("SELECT COUNT(*) FROM course_catalog")
    finally:
        await close_db_pool()
    return with_ects, with_exam, total


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Import TUM module credits and exam types into PostgreSQL.")
    parser.add_argument("--modules", type=Path, default=DEFAULT_MODULES,
                        help=f"modules.jsonl written by the scraper (default: {DEFAULT_MODULES})")
    args = parser.parse_args(argv)

    modules = read_modules(args.modules)
    if not modules:
        raise RuntimeError(f"No modules found in {args.modules}.")
    with_ects, with_exam, total = asyncio.run(save(modules))
    print(f"Saved {len(modules)} modules. {with_ects} of {total} courses now have ECTS, {with_exam} an exam type.")


if __name__ == "__main__":
    main()
