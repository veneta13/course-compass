"""Reading and saving a student's profile and semester plan (accounts.* tables,
see live/accounts.sql). JSON shapes are in docs/frontend-api.md (UserData)."""
from __future__ import annotations

from datetime import time
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

Day = Literal["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
# The recommender's score terms and priority levels (recommender/config.py).
PriorityTerm = Literal["interest", "format", "readiness", "grades", "workload", "rating"]
PriorityLevel = Literal["not_important", "normal", "important", "top"]
TimeOfDay = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
Text = Field(default="", max_length=200)
LongText = Field(default="", max_length=5000)


# --------------------------------------------------------------------------
# Shapes
# --------------------------------------------------------------------------

class Document(BaseModel):
    id: str = Field(min_length=1, max_length=300)
    name: str = Field(min_length=1, max_length=300)
    size: int | None = Field(default=None, ge=0)
    kind: Literal["transcript", "cv"] | None = None
    description: str | None = Field(default=None, max_length=500)


class CompletedCourse(BaseModel):
    module_id: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=300)
    ects: float = Field(default=0, ge=0, le=999)
    grade: float | None = Field(default=None, ge=1.0, le=5.0)
    semester: str | None = Field(default=None, max_length=50)
    course_type: str | None = Field(default=None, max_length=100)
    exam_style: str | None = Field(default=None, max_length=100)
    source: str | None = None  # Document.id it was read from

    @field_validator("grade")
    @classmethod
    def one_decimal(cls, grade):
        return None if grade is None else round(grade, 1)


class Skill(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    level: str | None = Field(default=None, max_length=50)
    source: str | None = None  # Document.id it was read from

    @field_validator("name")
    @classmethod
    def strip(cls, name):
        if not name.strip():
            raise ValueError("Skill names can't be empty.")
        return name.strip()


class Commitment(BaseModel):
    id: str | None = None  # set when read; ignored when saving
    label: str = Field(min_length=1, max_length=100)
    day: Day
    start: str = TimeOfDay
    end: str = TimeOfDay

    @model_validator(mode="after")
    def ends_after_start(self):
        if self.end <= self.start:
            raise ValueError("A commitment must end after it starts.")
        return self


class Profile(BaseModel):
    first_name: str = Text
    last_name: str = Text
    email: str = Text
    github_user: str = Text
    # Defaults match accounts.users, since PUT replaces the whole profile.
    degree_program: str = Field(default="M.Sc. Informatics", max_length=200)
    faculty: str = Text
    current_semester: int = Field(default=1, ge=1, le=30)
    target_graduation: str = Text
    degree_ects: int = Field(default=120, ge=1, le=999)
    specialization: str = Text
    preferred_language: str = Field(default="English & German", max_length=200)
    time_commitment: str = Field(default="Full-time Study (0h external work)", max_length=200)
    interest_text: str = LongText
    target_ects: int | None = Field(default=None, ge=1, le=999)
    language_pref: Literal["any", "english"] = "any"
    documents: list[Document] = Field(default_factory=list, max_length=50)
    completed_courses: list[CompletedCourse] = Field(default_factory=list, max_length=500)
    skills: list[Skill] = Field(default_factory=list, max_length=500)
    commitments: list[Commitment] = Field(default_factory=list, max_length=100)
    # "What matters most?": a term that isn't listed is "normal".
    priorities: dict[PriorityTerm, PriorityLevel] = Field(default_factory=dict)

    @model_validator(mode="after")
    def consistent(self):
        _no_duplicates([d.id for d in self.documents], "document")
        _no_duplicates([c.module_id for c in self.completed_courses], "completed course")
        _no_duplicates([s.name.lower() for s in self.skills], "skill")
        document_ids = {d.id for d in self.documents}
        for item in [*self.completed_courses, *self.skills]:
            if item.source is not None and item.source not in document_ids:
                raise ValueError(f"'{item.source}' is not one of the profile's documents.")
        return self


class PlanIn(BaseModel):
    course_ids: list[str] = Field(max_length=200)


def _no_duplicates(values: list[str], what: str) -> None:
    seen = set()
    for value in values:
        if value in seen:
            raise ValueError(f"The {what} '{value}' is listed twice.")
        seen.add(value)


# --------------------------------------------------------------------------
# SQL
# --------------------------------------------------------------------------

PROFILE_COLUMNS = [
    "first_name", "last_name", "email", "github_user", "degree_program", "faculty", "current_semester",
    "target_graduation", "degree_ects", "specialization", "preferred_language",
    "time_commitment", "interest_text", "target_ects", "language_pref",
]

USER_SQL = f"""
SELECT username, profile_saved_at, {", ".join(PROFILE_COLUMNS)}
FROM accounts.users WHERE user_id = $1
"""

DOCUMENTS_SQL = """
SELECT document_key, file_name, size_bytes, kind, description
FROM accounts.user_documents WHERE user_id = $1 ORDER BY document_key
"""

COMPLETED_SQL = """
SELECT module_id, name, ects, grade, semester, course_type, exam_style, source_document
FROM accounts.user_completed_courses WHERE user_id = $1 ORDER BY position
"""

SKILLS_SQL = """
SELECT name, level, source_document
FROM accounts.user_skills WHERE user_id = $1 ORDER BY position
"""

COMMITMENTS_SQL = """
SELECT commitment_id, label, day, start_time, end_time
FROM accounts.user_commitments WHERE user_id = $1 ORDER BY commitment_id
"""

PRIORITIES_SQL = """
SELECT term, level FROM accounts.user_priorities WHERE user_id = $1 ORDER BY term
"""

PLAN_SQL = """
SELECT course_id FROM accounts.user_plan_courses WHERE user_id = $1 ORDER BY position
"""

UPDATE_USER_SQL = f"""
UPDATE accounts.users
SET {", ".join(f"{c} = ${i + 2}" for i, c in enumerate(PROFILE_COLUMNS))},
    profile_saved_at = CURRENT_TIMESTAMP
WHERE user_id = $1
"""

# Children first: completed courses and skills reference documents.
CLEAR_PROFILE_SQL = [
    "DELETE FROM accounts.user_completed_courses WHERE user_id = $1",
    "DELETE FROM accounts.user_skills WHERE user_id = $1",
    "DELETE FROM accounts.user_commitments WHERE user_id = $1",
    "DELETE FROM accounts.user_priorities WHERE user_id = $1",
    "DELETE FROM accounts.user_documents WHERE user_id = $1",
]

INSERT_DOCUMENT_SQL = """
INSERT INTO accounts.user_documents (user_id, document_key, file_name, size_bytes, kind, description)
VALUES ($1, $2, $3, $4, $5, $6)
"""

INSERT_COMPLETED_SQL = """
INSERT INTO accounts.user_completed_courses
    (user_id, module_id, name, ects, grade, semester, course_type, exam_style, source_document, position)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
"""

INSERT_SKILL_SQL = """
INSERT INTO accounts.user_skills (user_id, name, level, source_document, position)
VALUES ($1, $2, $3, $4, $5)
"""

INSERT_COMMITMENT_SQL = """
INSERT INTO accounts.user_commitments (user_id, label, day, start_time, end_time)
VALUES ($1, $2, $3, $4, $5)
"""

INSERT_PRIORITY_SQL = """
INSERT INTO accounts.user_priorities (user_id, term, level) VALUES ($1, $2, $3)
"""

EXISTING_COURSES_SQL = "SELECT course_id FROM courses WHERE course_id = ANY($1::bigint[])"

# Keeps added_at for courses that stay in the plan.
REMOVE_FROM_PLAN_SQL = """
DELETE FROM accounts.user_plan_courses
WHERE user_id = $1 AND NOT (course_id = ANY($2::bigint[]))
"""

UPSERT_PLAN_SQL = """
INSERT INTO accounts.user_plan_courses (user_id, course_id, position)
SELECT $1, course_id, position::smallint
FROM unnest($2::bigint[]) WITH ORDINALITY AS t(course_id, position)
ON CONFLICT (user_id, course_id) DO UPDATE SET position = EXCLUDED.position
"""


# --------------------------------------------------------------------------
# Reading and saving
# --------------------------------------------------------------------------

def _hhmm(value: time) -> str:
    return value.strftime("%H:%M")


def _time(value: str) -> time:
    hours, minutes = value.split(":")
    return time(int(hours), int(minutes))


def _float(value):
    return None if value is None else float(value)


async def load_user_data(db, user_id: int) -> dict:
    """UserData: the username, profile and plan of one user."""
    async with db.acquire() as conn:
        user = await conn.fetchrow(USER_SQL, user_id)
        documents = await conn.fetch(DOCUMENTS_SQL, user_id)
        completed = await conn.fetch(COMPLETED_SQL, user_id)
        skills = await conn.fetch(SKILLS_SQL, user_id)
        commitments = await conn.fetch(COMMITMENTS_SQL, user_id)
        priorities = await conn.fetch(PRIORITIES_SQL, user_id)
        plan = await conn.fetch(PLAN_SQL, user_id)
    profile = Profile(
        **{c: user[c] for c in PROFILE_COLUMNS},
        documents=[
            Document(id=d["document_key"], name=d["file_name"], size=d["size_bytes"],
                     kind=d["kind"], description=d["description"])
            for d in documents
        ],
        completed_courses=[
            CompletedCourse(module_id=c["module_id"], name=c["name"], ects=float(c["ects"]),
                            grade=_float(c["grade"]), semester=c["semester"], course_type=c["course_type"],
                            exam_style=c["exam_style"], source=c["source_document"])
            for c in completed
        ],
        skills=[Skill(name=s["name"], level=s["level"], source=s["source_document"]) for s in skills],
        commitments=[
            Commitment(id=str(c["commitment_id"]), label=c["label"], day=c["day"],
                       start=_hhmm(c["start_time"]), end=_hhmm(c["end_time"]))
            for c in commitments
        ],
        priorities={p["term"]: p["level"] for p in priorities},
    )
    return {
        "username": user["username"],
        "saved": user["profile_saved_at"] is not None,
        "profile": profile.model_dump(),
        "plan": [str(p["course_id"]) for p in plan],
    }


async def save_profile(db, user_id: int, profile: Profile) -> None:
    """Replaces the stored profile with `profile`, all or nothing."""
    async with db.acquire() as conn, conn.transaction():
        await conn.execute(UPDATE_USER_SQL, user_id, *(getattr(profile, c) for c in PROFILE_COLUMNS))
        for sql in CLEAR_PROFILE_SQL:
            await conn.execute(sql, user_id)
        await conn.executemany(INSERT_DOCUMENT_SQL, [
            (user_id, d.id, d.name, d.size, d.kind, d.description) for d in profile.documents
        ])
        await conn.executemany(INSERT_COMPLETED_SQL, [
            (user_id, c.module_id, c.name, c.ects, c.grade, c.semester, c.course_type, c.exam_style, c.source, i)
            for i, c in enumerate(profile.completed_courses)
        ])
        await conn.executemany(INSERT_SKILL_SQL, [
            (user_id, s.name, s.level, s.source, i) for i, s in enumerate(profile.skills)
        ])
        await conn.executemany(INSERT_COMMITMENT_SQL, [
            (user_id, c.label, c.day, _time(c.start), _time(c.end)) for c in profile.commitments
        ])
        # "normal" is the default, so only the other levels are stored.
        await conn.executemany(INSERT_PRIORITY_SQL, [
            (user_id, term, level) for term, level in profile.priorities.items() if level != "normal"
        ])


async def save_plan(db, user_id: int, course_ids: list[str]) -> list[str]:
    """Replaces the plan with `course_ids`, in that order. Unknown courses are a 422."""
    ids = list(dict.fromkeys(course_ids))  # drop repeats, keep order
    bad = [cid for cid in ids if not cid.isdecimal()]
    async with db.acquire() as conn, conn.transaction():
        numeric = [int(cid) for cid in ids if cid.isdecimal()]
        found = {r["course_id"] for r in await conn.fetch(EXISTING_COURSES_SQL, numeric)}
        bad += [str(cid) for cid in numeric if cid not in found]
        if bad:
            raise HTTPException(422, f"These courses don't exist: {', '.join(bad)}.")
        await conn.execute(REMOVE_FROM_PLAN_SQL, user_id, numeric)
        await conn.execute(UPSERT_PLAN_SQL, user_id, numeric)
    return [str(cid) for cid in numeric]
