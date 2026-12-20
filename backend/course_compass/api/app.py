"""The backend the React frontend talks to. Routes and JSON shapes follow
docs/frontend-api.md.

Run it from the project root:

    uvicorn course_compass.api.app:app --reload --port 8000

The frontend dev server (npm run dev) forwards /api/* to port 8000.
"""
from __future__ import annotations

from contextlib import asynccontextmanager, contextmanager
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from .. import recommender
from ..live import database
from ..recommender.llm import LLMUnavailable
from . import auth, queries, shapes, timetable, user_data
from .auth import current_user_id
from .documents import read_document
from .semesters import term_id
import httpx
from bs4 import BeautifulSoup
MAX_PDF_BYTES = 10 * 1024 * 1024
MAX_IMAGE_BYTES = 5 * 1024 * 1024
IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp"}

_scrape_cache: dict[str, str | None] = {}

async def scrape_chair_description(course_code: str, course_name: str) -> str | None:
    """Fetch extra description text from TUM pages. Only returns text that mentions the course code."""
    if not course_code:
        return None
    if course_code in _scrape_cache:
        return _scrape_cache[course_code]

    async with httpx.AsyncClient(timeout=12.0, follow_redirects=True) as client:
        query = f"{course_code} site:tum.de"
        url = await find_chair_page_url(client, query)
        if not url:
            _scrape_cache[course_code] = None
            return None

        try:
            resp = await client.get(url)
            if resp.status_code != 200:
                _scrape_cache[course_code] = None
                return None

            soup = BeautifulSoup(resp.text, "html.parser")
            # Prefer main content areas, fall back to body
            content = soup.select_one("main, article, .content, #content") or soup.body
            if not content:
                _scrape_cache[course_code] = None
                return None

            text = content.get_text(separator="\n", strip=True)
            # Only keep the text if it actually mentions the course code
            if course_code.lower() not in text.lower():
                _scrape_cache[course_code] = None
                return None

            # Limit length and cache
            result = text[:2000]
            _scrape_cache[course_code] = result
            return result
        except Exception:
            _scrape_cache[course_code] = None
            return None


async def find_chair_page_url(client: httpx.AsyncClient, query: str) -> str | None:
    """Return a usable TUM page for the course. Currently uses known catalog roots."""
    course_code = query.split()[0].strip()
    if not course_code:
        return None

    candidates = [
        "https://www.in.tum.de/en/current-students/masters-programs/informatics/module-catalog.html",
        "https://campus.tum.de/tumonline/WBMODHB.wbShowMHBReadOnly?pKnotenNr=1",
    ]

    for url in candidates:
        try:
            resp = await client.get(url, timeout=8.0, follow_redirects=True)
            if resp.status_code == 200:
                return str(resp.url)
        except Exception:
            continue
    return None


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.pool = await database.init_db_pool(min_size=1, max_size=10)
    yield
    await database.close_db_pool()


app = FastAPI(title="Course Compass API", version="0.1", lifespan=lifespan)


def pool(request: Request):
    return request.app.state.pool


def parse_course_id(course_id: str) -> int:
    if not course_id.isdecimal():
        raise HTTPException(404, "Course not found.")
    return int(course_id)


async def summaries(db, rows) -> list[dict]:
    """CourseSummary for each catalog row, with grade stats and ratings."""
    ids = [r["course_id"] for r in rows]
    grades = {r["course_id"]: r for r in await db.fetch(queries.GRADE_SUMMARY_SQL, ids)}
    ratings = {r["course_id"]: r for r in await db.fetch(queries.RATINGS_SQL, ids)}
    return [shapes.course_summary(r, grades.get(r["course_id"]), ratings.get(r["course_id"])) for r in rows]


# --------------------------------------------------------------------------
# Courses
# --------------------------------------------------------------------------

@app.get("/api/health")
async def health(request: Request):
    await pool(request).fetchval("SELECT 1")
    return {"status": "ok"}


@app.get("/api/courses")
async def list_courses(request: Request, semester: str, degree_id: str):
    try:
        term = term_id(semester)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    db = pool(request)
    rows = await db.fetch(queries.COURSES_SQL, term, degree_id)
    return await summaries(db, rows)


@app.get("/api/module-courses")
async def module_courses(request: Request, codes: str = ""):
    """{module code: course_id} for the codes that have a course in the catalog, e.g. ?codes=IN2064,IN2346."""
    wanted = [c.strip().upper() for c in codes.split(",") if c.strip()][:200]
    if not wanted:
        return {}
    rows = await pool(request).fetch(queries.MODULE_COURSES_SQL, wanted)
    return {r["code"]: r["course_id"] for r in rows}


@app.get("/api/courses/{course_id}")
async def get_course(request: Request, course_id: str):
    cid = parse_course_id(course_id)
    db = pool(request)
    row = await db.fetchrow(queries.COURSE_SQL, cid)
    if row is None:
        raise HTTPException(404, "Course not found.")
    [summary] = await summaries(db, [row])
    distributions = await db.fetch(queries.DISTRIBUTIONS_SQL, cid)
    reviews = await db.fetch(queries.REVIEWS_SQL, cid)

    # Enrich description if it's missing or very short
    description = summary.get("description") or row.get("description_en") or ""
    if len(description.strip()) < 80:
        extra = await scrape_chair_description(
            row.get("course_code") or "",
            row.get("name_en") or row.get("name") or ""
        )
        if extra:
            description = (description + "\n\n" + extra).strip() if description else extra

    return {
        **summary,
        "description": description,          # now possibly enriched
        "prerequisites": [],
        "prerequisites_text": row["prerequisites_en"],
        "team_size": None,
        "applications_close": None,
        "distributions": [
            {"semester": d["semester"], "year": d["year"], "exam_type": d["exam_type"],
             "grade_counts": _json(d["grade_counts"]), "grade5x": d["grade5x"]}
            for d in distributions
        ],
        "reviews": [shapes.review(r) for r in reviews],
    }


def _json(value):
    """asyncpg returns JSONB as a string unless a codec is registered."""
    import json
    return json.loads(value) if isinstance(value, str) else value


# --------------------------------------------------------------------------
# Contributions
# --------------------------------------------------------------------------

SemesterCode = Field(pattern=r"^(WS|SS)\d{4}$")


class ReviewIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    workload: Literal["light", "medium", "heavy"] | None = None
    semester: str | None = SemesterCode
    review_text: str = Field(min_length=20, max_length=5000)


@app.post("/api/courses/{course_id}/reviews", status_code=201)
async def submit_review(request: Request, course_id: str, review: ReviewIn):
    cid = parse_course_id(course_id)
    db = pool(request)
    if await db.fetchval("SELECT 1 FROM courses WHERE course_id = $1", cid) is None:
        raise HTTPException(404, "Course not found.")
    row = await db.fetchrow(queries.INSERT_REVIEW_SQL, cid, review.rating, review.workload,
                            review.semester, review.review_text.strip())
    return shapes.review(row)


@app.post("/api/courses/{course_id}/grade-distributions/uploads", status_code=201)
async def upload_grade_distribution(
    request: Request,
    course_id: str,
    file: UploadFile = File(...),
    semester: str = Form(..., pattern=r"^(WS|SS)\d{4}$"),
    exam_type: Literal["endterm", "retake"] = Form(...),
):
    cid = parse_course_id(course_id)
    if file.content_type not in IMAGE_TYPES:
        raise HTTPException(422, "Please upload a PNG, JPG or WEBP image.")
    content = await file.read()
    if not content:
        raise HTTPException(422, "The file is empty.")
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "The image is larger than 5 MB.")
    db = pool(request)
    if await db.fetchval("SELECT 1 FROM courses WHERE course_id = $1", cid) is None:
        raise HTTPException(404, "Course not found.")
    row = await db.fetchrow(queries.INSERT_GRADE_UPLOAD_SQL, cid, semester, exam_type,
                            file.filename, file.content_type, content)
    return {**dict(row), "course_id": str(row["course_id"]), "created_at": row["created_at"].isoformat()}


# --------------------------------------------------------------------------
# Profile
# --------------------------------------------------------------------------

@app.post("/api/profile/documents")
async def upload_document(file: UploadFile = File(...)):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(422, "Only PDF files are supported.")
    content = await file.read()
    if not content:
        raise HTTPException(422, "The file is empty.")
    if len(content) > MAX_PDF_BYTES:
        raise HTTPException(413, "The file is larger than 10 MB.")
    # The reader calls Ollama synchronously, so keep it off the event loop.
    return await run_in_threadpool(read_document, content)


# --------------------------------------------------------------------------
# Accounts: sign up, log in, log out (see auth.py)
# --------------------------------------------------------------------------

@app.post("/api/auth/signup", status_code=201)
async def sign_up(request: Request, response: Response, credentials: auth.Credentials):
    return await auth.sign_up(pool(request), response, credentials)


@app.post("/api/auth/login")
async def log_in(request: Request, response: Response, credentials: auth.Credentials):
    return await auth.log_in(pool(request), response, credentials)


@app.post("/api/auth/logout", status_code=204)
async def log_out(request: Request, response: Response):
    await auth.end_session(pool(request), request, response)


# --------------------------------------------------------------------------
# The logged-in user's saved data (accounts.* tables); 401 without a session
# --------------------------------------------------------------------------

@app.get("/api/me")
async def get_me(request: Request, user_id: int = Depends(current_user_id)):
    return await user_data.load_user_data(pool(request), user_id)


@app.put("/api/me/profile", status_code=204)
async def put_profile(request: Request, profile: user_data.Profile, user_id: int = Depends(current_user_id)):
    await user_data.save_profile(pool(request), user_id, profile)


@app.put("/api/me/plan")
async def put_plan(request: Request, body: user_data.PlanIn, user_id: int = Depends(current_user_id)):
    return {"course_ids": await user_data.save_plan(pool(request), user_id, body.course_ids)}


# --------------------------------------------------------------------------
# Recommender
# --------------------------------------------------------------------------

class ProfileIn(BaseModel):
    profile: dict
    degree_id: str = "master-informatics"


@contextmanager
def recommender_errors():
    try:
        yield
    except LLMUnavailable as e:
        raise HTTPException(503, str(e)) from e
    except (recommender.UnknownDegree, recommender.UnknownCourse) as e:
        raise HTTPException(404, str(e)) from e


async def add_review_data(db, courses: list[dict]) -> None:
    """The recommender doesn't read the reviews table yet, so take rating and workload from there."""
    rows = await db.fetch(queries.RATINGS_SQL, [int(c["course_id"]) for c in courses])
    by_course = {str(r["course_id"]): r for r in rows}
    for course in courses:
        row = by_course.get(course["course_id"])
        course["rating"] = shapes.rating(row)
        course["workload"] = row["workload"] if row else None


async def add_offerings(db, courses: list[dict]) -> None:
    """Times and rooms from the TUMonline appointments of all courses of each item.

    The recommender only keeps weekly slots; this adds rooms, tutorial groups and one-off dates.
    """
    ids = {int(i) for c in courses for i in c.get("tumonline_course_ids") or [c["course_id"]]}
    rows = {r["course_id"]: r for r in await db.fetch(queries.GROUPS_SQL, list(ids))}
    for course in courses:
        own = [rows[int(i)] for i in course.get("tumonline_course_ids") or [course["course_id"]] if int(i) in rows]
        if own:
            course["offering"] = timetable.course_offering(
                [(r["course_type"], r["groups_json"]) for r in own], course["offering"].get("lecturer"))


@app.post("/api/recommendations")
async def recommendations(request: Request, body: ProfileIn):
    db = pool(request)
    with recommender_errors():
        response = await recommender.recommend(db, body.profile, body.degree_id)
    courses = [r["course"] for r in response["results"]]
    await add_review_data(db, courses)
    await add_offerings(db, courses)
    return response


@app.post("/api/courses/{course_id}/match")
async def course_match(request: Request, course_id: str, body: ProfileIn):
    db = pool(request)
    with recommender_errors():
        result = await recommender.match_course(db, course_id, body.profile, body.degree_id)
    await add_review_data(db, [result["course"]])
    await add_offerings(db, [result["course"]])
    return result


@app.post("/api/profile/insights")
async def profile_insights(body: ProfileIn):
    with recommender_errors():
        return await recommender.profile_insights(body.profile)
