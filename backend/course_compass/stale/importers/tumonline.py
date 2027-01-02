"""Database writes for TUMonline. All HTTP work happens outside these transactions."""

# centralized importing data to the db

from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone

import psycopg
from psycopg.types.json import Jsonb

from ..tumonline_fields import (Metadata, get_sws, iter_langdata, number_value, obj,
                                parse_detail, pg_text, resolve_metadata, text)

RESOURCES = ("detail", "curriculum", "groups")


def check_schema(db: psycopg.Connection) -> None:
    """Check the target before the first network call. Schema changes belong to live.setup_db."""
    try:
        db.execute("""
            SELECT s.raw_json, c.listing_json, c.detail_json, c.curriculum_json, c.groups_json,
                   c.detail_fetched_at, c.curricula_fetched_at, c.groups_fetched_at,
                   c.organisation, c.lecturers, c.languages, c.examination_method,
                   t.field, t.language, t.value, d.degree, f.resource, f.error, f.last_seen
            FROM semesters s, courses c, course_texts t, course_degrees d, fetch_errors f
            LIMIT 0
        """)
    except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedColumn) as exc:
        raise ValueError(f"TUMonline schema incomplete. Run python -m course_compass.live.setup_db. {exc}") from exc


def _write_metadata(db, cid: int, stored: Metadata, resolved: Metadata) -> None:
    """The only writer for columns shared by listings and details."""
    if stored != resolved:
        db.execute("""
            UPDATE courses SET organisation=%s, lecturers=%s, languages=%s, examination_method=%s
            WHERE course_id=%s
        """, (*resolved, cid))


def _save_listing(db, cid: int, term: int, item: dict) -> list[str]:
    if int(item["id"]) != cid or int(obj(item.get("semesterDto")).get("id", term)) != term:
        raise ValueError(f"Listing does not match course {cid} in semester {term}")
    title = item.get("courseTitle")
    tp = obj(item.get("courseTypeDto"))
    try:
        ects = float(item["ectsCredits"]) if item.get("ectsCredits") is not None else None
    except (TypeError, ValueError):
        ects = None

    # RETURNING reads the cache while the upsert holds the row lock. An ID that
    # already belongs to a different term must never silently move with its links.
    row = db.execute("""
        INSERT INTO courses (course_id, semester_id, number, title, title_de, title_en,
                             ects, course_type, sws, registration_info, listing_json)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        ON CONFLICT (course_id) DO UPDATE SET
            number=excluded.number, title=excluded.title,
            title_de=excluded.title_de, title_en=excluded.title_en,
            ects=COALESCE(excluded.ects, courses.ects), course_type=excluded.course_type, sws=excluded.sws,
            registration_info=excluded.registration_info, listing_json=excluded.listing_json
        WHERE courses.semester_id=excluded.semester_id
        RETURNING detail_json, organisation, lecturers, languages, examination_method,
                  detail_fetched_at, curricula_fetched_at, groups_fetched_at
    """, (cid, term, pg_text(number_value(item)), pg_text(text(title)), pg_text(text(title, "de")),
          pg_text(text(title, "en")), ects, pg_text(text(tp.get("courseTypeName")) or tp.get("key")),
          get_sws(item), pg_text(item.get("registrationInfo")), Jsonb(item))).fetchone()
    if row is None:
        raise ValueError(f"Course {cid} already exists in another semester. Refusing to move it to {term}")
    cached = parse_detail(row[0], cid, term)["cpCourseDto"] if row[0] is not None else {}
    stored = Metadata(*row[1:5])
    _write_metadata(db, cid, stored, resolve_metadata(item, cached, stored))
    return [name for name, stamp in zip(RESOURCES, row[5:]) if stamp is None]


def save_listings(db, term: int, courses: dict[int, dict], degrees: dict[int, set[str]]) -> dict[int, list[str]]:
    """Commit a validated selection and its observed memberships together. Never prune on absence."""
    pending = {}
    if not courses:
        return pending
    with db.transaction():
        db.execute("""
            INSERT INTO semesters (semester_id, label, raw_json) VALUES (%s, %s, %s)
            ON CONFLICT (semester_id) DO NOTHING
        """, (term, f"Semester {term}", Jsonb({"id": term})))
        for cid in sorted(courses):
            pending[cid] = _save_listing(db, cid, term, courses[cid])
            for degree in sorted(degrees.get(cid, ())):
                db.execute("""
                    INSERT INTO course_degrees (course_id, degree) VALUES (%s, %s)
                    ON CONFLICT (course_id, degree) DO NOTHING
                """, (cid, degree))
    return pending


def _save_detail(db, cid: int, term: int, payload: dict, now: datetime) -> None:
    detail = parse_detail(payload, cid, term)
    row = db.execute("""
        UPDATE courses SET detail_json=%s, detail_fetched_at=%s
        WHERE course_id=%s AND semester_id=%s
        RETURNING listing_json, organisation, lecturers, languages, examination_method
    """, (Jsonb(payload), now, cid, term)).fetchone()
    if row is None:
        raise ValueError(f"Missing course {cid} in semester {term}")
    stored = Metadata(*row[1:])
    _write_metadata(db, cid, stored, resolve_metadata(row[0], detail["cpCourseDto"], stored))
    description = detail.get("cpCourseDescriptionDto")
    if description is None:
        return  # An omitted description must not clear existing translations.
    if not isinstance(description, dict):
        raise ValueError(f"Invalid description for {cid}")
    # Detail responses can contain only some fields or languages. Absence and
    # empty strings do not establish that the source removed a translation.
    for path, lang, value in iter_langdata("", description):
        if not value.strip():
            continue
        db.execute("""
            INSERT INTO course_texts (course_id, field, language, value)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (course_id, field, language) DO UPDATE SET value=excluded.value
        """, (cid, path, lang, value))


def _check_groups(payload: dict, cid: int) -> None:
    groups = payload.get("courseGroupDtos")
    if not isinstance(groups, list):
        raise ValueError(f"Invalid group list for {cid}")
    total = payload.get("totalCount")
    if total is not None and int(total) != len(groups):
        raise ValueError(f"Incomplete groups for {cid}")
    seen = set()
    for group in groups:
        gid = obj(group).get("id")
        if gid is None or str(gid) in seen or str(group.get("courseId", cid)) != str(cid):
            raise ValueError(f"Missing, duplicate or mismatched group for {cid}")
        seen.add(str(gid))


def save_resource(db, cid: int, term: int, name: str, payload: dict) -> None:
    """A successful resource write, timestamp and error cleanup are one transaction."""
    now = datetime.now(timezone.utc)
    with db.transaction():
        if name == "detail":
            _save_detail(db, cid, term, payload, now)
        elif name == "curriculum":
            if not isinstance(payload.get("resource"), list):
                raise ValueError(f"Invalid curriculum for {cid}")
            result = db.execute("""
                UPDATE courses SET curriculum_json=%s, curricula_fetched_at=%s
                WHERE course_id=%s AND semester_id=%s
            """, (Jsonb(payload), now, cid, term))
            if result.rowcount != 1:
                raise ValueError(f"Missing course {cid} in semester {term}")
        elif name == "groups":
            _check_groups(payload, cid)
            result = db.execute("""
                UPDATE courses SET groups_json=%s, groups_fetched_at=%s
                WHERE course_id=%s AND semester_id=%s
            """, (Jsonb(payload), now, cid, term))
            if result.rowcount != 1:
                raise ValueError(f"Missing course {cid} in semester {term}")
        else:
            raise ValueError(f"Unsupported resource {name}")
        db.execute("DELETE FROM fetch_errors WHERE course_id=%s AND resource=%s", (cid, name))


def save_error(db, cid: int, name: str, error: Exception) -> None:
    db.execute("""
        INSERT INTO fetch_errors (course_id, resource, error, last_seen) VALUES (%s, %s, %s, %s)
        ON CONFLICT (course_id, resource) DO UPDATE SET error=excluded.error, last_seen=excluded.last_seen
    """, (cid, name, str(error), datetime.now(timezone.utc)))


def repair_metadata(db, term: int, *, apply: bool = False) -> dict:
    """Preview or fill only NULL metadata, exclusively from this semester's saved responses."""
    statement = """
        SELECT course_id, listing_json, detail_json, organisation, lecturers, languages, examination_method
        FROM courses WHERE semester_id=%s AND detail_json IS NOT NULL
          AND (organisation IS NULL OR lecturers IS NULL OR languages IS NULL OR examination_method IS NULL)
        ORDER BY course_id
    """
    changed = Counter()
    affected = 0
    with db.transaction():
        rows = db.execute(statement + (" FOR UPDATE" if apply else ""), (term,))
        for cid, listing, payload, *fields in rows:
            course = parse_detail(payload, cid, term)["cpCourseDto"]
            stored = Metadata(*fields)
            resolved = resolve_metadata(listing, course, stored)
            new = Metadata(*(old if old is not None else val for old, val in zip(stored, resolved)))
            if new != stored:
                affected += 1
                changed.update(k for k in Metadata._fields if getattr(new, k) != getattr(stored, k))
                if apply:
                    _write_metadata(db, cid, stored, new)
    return {"semester_id": term, "apply": apply, "affected_courses": affected, "fields": dict(changed)}
