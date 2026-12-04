"""Import tum-rating.de student reviews into PostgreSQL.

Reads the course details that course_compass.stale.scrapers.tum_rating saved to
database/scraped/tum_rating/details.jsonl, so this makes no web requests. Run
course_compass.live.setup_db first. Running the import again updates the existing
rows instead of adding new ones.

Reviews of courses that match one of ours by module code are also copied into
`reviews`, the table the app shows: the "how interesting" rating becomes the
1-5 rating and the "how easy" rating becomes the workload.

    python -m course_compass.stale.importers.tum_rating_reviews [--details PATH]
"""
import argparse
import asyncio
import json
import re
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from pathlib import Path

from course_compass.live.database import close_db_pool, init_db_pool

DEFAULT_DETAILS = Path("database/scraped/tum_rating/details.jsonl")

# Module codes such as IN2354, CIT433027 or CIT4230002.
MODULE_CODE_RE = re.compile(r"\b[A-Z]{2,4}\d{4,7}[A-Z]?\b")
# tum-rating writes semesters as "2024 S" or "2023 W".
SEMESTER_RE = re.compile(r"(\d{4})\s*([SW])")

UPSERT_COURSE = """
    INSERT INTO tum_rating_courses
        (rating_course_id, tumonline_course_id, course_number, name, professor,
         other_lecturers, offered_in_semesters, interesting_average, easy_average, votes_number)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    ON CONFLICT (rating_course_id) DO UPDATE SET
        tumonline_course_id = EXCLUDED.tumonline_course_id,
        course_number = EXCLUDED.course_number,
        name = EXCLUDED.name,
        professor = EXCLUDED.professor,
        other_lecturers = EXCLUDED.other_lecturers,
        offered_in_semesters = EXCLUDED.offered_in_semesters,
        interesting_average = EXCLUDED.interesting_average,
        easy_average = EXCLUDED.easy_average,
        votes_number = EXCLUDED.votes_number
"""
DELETE_CODES = "DELETE FROM tum_rating_course_codes WHERE rating_course_id = $1"
INSERT_CODE = """
    INSERT INTO tum_rating_course_codes (rating_course_id, module_code)
    VALUES ($1, $2)
"""
UPSERT_REVIEW = """
    INSERT INTO tum_rating_reviews
        (review_id, rating_course_id, interesting_rating, easy_rating, comment,
         semester, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT (review_id) DO UPDATE SET
        rating_course_id = EXCLUDED.rating_course_id,
        interesting_rating = EXCLUDED.interesting_rating,
        easy_rating = EXCLUDED.easy_rating,
        comment = EXCLUDED.comment,
        semester = EXCLUDED.semester,
        created_at = EXCLUDED.created_at,
        updated_at = EXCLUDED.updated_at
"""
# The copies in the app's reviews table are rebuilt on every run.
DELETE_APP_REVIEW_COPIES = "DELETE FROM reviews WHERE tum_rating_review_id IS NOT NULL"

# Each tum-rating course goes to one of our courses: its only match, or else its
# single lecture. Umbrella codes such as IN2106 (shared by every practical
# course) match many courses and no single lecture, so those are skipped.
COPY_TO_APP_REVIEWS = """
    WITH candidates AS (
        SELECT DISTINCT m.rating_course_id, m.course_id, c.course_type LIKE 'Vorlesung%' AS is_lecture
        FROM tum_rating_candidate_course_matches AS m
        JOIN courses AS c USING (course_id)
    ),
    counted AS (
        SELECT *,
               COUNT(*) OVER (PARTITION BY rating_course_id) AS matches,
               COUNT(*) FILTER (WHERE is_lecture) OVER (PARTITION BY rating_course_id) AS lectures
        FROM candidates
    ),
    targets AS (
        SELECT rating_course_id, course_id
        FROM counted
        WHERE matches = 1 OR (is_lecture AND lectures = 1)
    )
    INSERT INTO reviews (course_id, review_text, rating, workload, semester, created_at, tum_rating_review_id)
    SELECT t.course_id,
           r.comment,
           GREATEST(1, ROUND(r.interesting_rating))::SMALLINT,
           CASE WHEN r.easy_rating >= 4 THEN 'light'
                WHEN r.easy_rating >= 2.5 THEN 'medium'
                ELSE 'heavy' END,
           r.semester,
           r.created_at,
           r.review_id
    FROM tum_rating_reviews AS r
    JOIN targets AS t USING (rating_course_id)
    WHERE r.comment IS NOT NULL AND r.interesting_rating IS NOT NULL AND r.easy_rating IS NOT NULL
"""


@dataclass
class Course:
    rating_course_id: str
    tumonline_course_id: int | None
    course_number: str | None
    name: str
    professor: str | None
    other_lecturers: list[str]
    offered_in_semesters: list[str]
    interesting_average: Decimal | None
    easy_average: Decimal | None
    votes_number: int
    module_codes: list[str]


@dataclass
class Review:
    review_id: str
    rating_course_id: str
    interesting_rating: Decimal | None
    easy_rating: Decimal | None
    comment: str | None
    semester: str | None
    created_at: datetime
    updated_at: datetime | None


def parse_semester(value: str | None) -> str | None:
    """Turn tum-rating's "2024 S" into the label used elsewhere: "SS2024"."""
    if not value:
        return None
    match = SEMESTER_RE.fullmatch(value.strip())
    if not match:
        raise ValueError(f"Unknown semester in tum-rating data: {value!r}")
    year, kind = match.groups()
    return f"{kind}S{year}"


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    # Python 3.10 doesn't accept the trailing "Z".
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def rating(value) -> Decimal | None:
    if value is None:
        return None
    result = Decimal(str(value))
    if not 0 <= result <= 5:
        raise ValueError(f"Rating out of range in tum-rating data: {value!r}")
    return result


def module_codes(name: str) -> list[str]:
    return list(dict.fromkeys(MODULE_CODE_RE.findall(name)))


def parse_course(detail: dict) -> Course:
    name = detail["name"].strip()
    votes = detail.get("votesNumber") or 0
    tumonline_id = str(detail.get("courseId") or "")
    return Course(
        rating_course_id=detail["id"],
        tumonline_course_id=int(tumonline_id) if tumonline_id.isdigit() else None,
        course_number=detail.get("courseNumber") or None,
        name=name,
        professor=detail.get("professor") or None,
        other_lecturers=detail.get("otherLecturers") or [],
        offered_in_semesters=[parse_semester(s) for s in detail.get("offeredInSemesters") or []],
        # tum-rating reports 0 for courses without votes; that isn't a rating.
        interesting_average=rating(detail.get("howInterestingRatingAverage")) if votes else None,
        easy_average=rating(detail.get("howEasyRatingAverage")) if votes else None,
        votes_number=votes,
        module_codes=module_codes(name),
    )


def parse_review(item: dict, rating_course_id: str) -> Review:
    comment = (item.get("comment") or "").strip()
    return Review(
        review_id=item["id"],
        rating_course_id=rating_course_id,
        interesting_rating=rating(item.get("howInterestingRating")),
        easy_rating=rating(item.get("howEasyRating")),
        comment=comment or None,
        semester=parse_semester(item.get("semester")),
        created_at=parse_time(item["createdAt"]),
        updated_at=parse_time(item.get("updatedAt")),
    )


def read_details(path: Path) -> list[dict]:
    """Read the scraper's JSON lines. A course fetched twice keeps its last copy."""
    details: dict[str, dict] = {}
    with path.open(encoding="utf-8") as f:
        for line in f:
            if line.strip():
                detail = json.loads(line)
                details[detail["id"]] = detail
    return list(details.values())


def parse_details(details: list[dict]) -> tuple[list[Course], list[Review]]:
    courses, reviews = [], []
    for detail in details:
        course = parse_course(detail)
        courses.append(course)
        reviews.extend(parse_review(r, course.rating_course_id) for r in detail.get("reviews") or [])
    return courses, reviews


async def save(courses: list[Course], reviews: list[Review]) -> tuple[int, int]:
    """Write everything in one transaction, so a failed run changes nothing."""
    pool = await init_db_pool(min_size=1, max_size=1)
    try:
        async with pool.acquire() as connection, connection.transaction():
            await connection.executemany(
                UPSERT_COURSE,
                [
                    (c.rating_course_id, c.tumonline_course_id, c.course_number, c.name,
                     c.professor, c.other_lecturers, c.offered_in_semesters,
                     c.interesting_average, c.easy_average, c.votes_number)
                    for c in courses
                ],
            )
            for c in courses:
                await connection.execute(DELETE_CODES, c.rating_course_id)
            await connection.executemany(
                INSERT_CODE,
                [(c.rating_course_id, code) for c in courses for code in c.module_codes],
            )
            await connection.executemany(
                UPSERT_REVIEW,
                [
                    (r.review_id, r.rating_course_id, r.interesting_rating, r.easy_rating,
                     r.comment, r.semester, r.created_at, r.updated_at)
                    for r in reviews
                ],
            )
            matched = await connection.fetchval(
                """
                SELECT COUNT(DISTINCT r.review_id)
                FROM tum_rating_reviews AS r
                JOIN tum_rating_candidate_course_matches AS m USING (rating_course_id)
                """
            )
            await connection.execute(DELETE_APP_REVIEW_COPIES)
            await connection.execute(COPY_TO_APP_REVIEWS)
            copied = await connection.fetchval("SELECT COUNT(*) FROM reviews WHERE tum_rating_review_id IS NOT NULL")
    finally:
        await close_db_pool()
    return matched, copied


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Import tum-rating.de reviews into PostgreSQL.")
    parser.add_argument("--details", type=Path, default=DEFAULT_DETAILS,
                        help=f"details.jsonl written by the scraper (default: {DEFAULT_DETAILS})")
    args = parser.parse_args(argv)

    details = read_details(args.details)
    courses, reviews = parse_details(details)
    if not reviews:
        raise RuntimeError(f"No reviews found in {args.details}.")
    matched, copied = asyncio.run(save(courses, reviews))
    print(
        f"Saved {len(reviews)} reviews for {len(courses)} tum-rating courses. "
        f"{matched} reviews match at least one course in the database by module code; "
        f"{copied} rows are in the app's reviews table."
    )


if __name__ == "__main__":
    main()
