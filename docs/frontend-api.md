# Frontend API contract

The React frontend talks to the backend only through [`frontend/src/api/client.js`](../frontend/src/api/client.js). This page lists every endpoint it calls and the JSON it expects. The FastAPI routes should match it, so the frontend works without changes.

- **Routes and HTTP calls:** [`frontend/src/api/http.js`](../frontend/src/api/http.js) (`httpApi`)
- **Backend:** [`../backend`](../backend/course_compass/api/app.py) serves these routes from the database.
- **Demo implementation:** [`frontend/src/demo/mockApi.js`](../frontend/src/demo/mockApi.js) returns the same shapes from invented fixtures (`npm run demo`).

## What the backend serves today

| Endpoint | Status |
|---|---|
| Courses, course details, grade statistics | Served from the TUMonline and TUM Info tables |
| Reviews, grade-statistics uploads | Saved in `reviews` and `grade_distribution_uploads` |
| Transcript and CV upload | Uses [transcript_reader.py](../backend/course_compass/api/transcript_reader.py) and Ollama |
| Accounts and logging in | Username and password, with a session cookie ([auth.py](../backend/course_compass/api/auth.py)) |
| The logged-in user's profile and plan | Saved in the `accounts` tables ([Database schema](database-schema.md#user-data)) |
| Recommendations, course match, profile insights | Computed by the [recommender](../backend/course_compass/recommender/README.md). They need Ollama running and `python -m course_compass.recommender build` and `enrich` run once; without Ollama they return `503`. Rating and workload come from the `reviews` table. |

## Conventions

- All routes are served under `/api`. In development, Vite forwards `/api/*` to `http://localhost:8000`. Set `API_PROXY_TARGET` to use another address, or `VITE_API_URL` to call a backend directly, which then needs CORS.
- JSON fields use `snake_case`, matching [schema.sql](../backend/course_compass/live/schema.sql).
- Semesters use the database codes: `WS2026` is the winter semester 2026/27 and `SS2025` is the summer semester 2025.
- Times are `HH:MM` strings. Days are `Mon`, `Tue`, `Wed`, `Thu`, `Fri`, `Sat`, `Sun`.
- Errors use FastAPI's format, `{"detail": "message"}`, with a 4xx or 5xx status. The frontend shows `detail` to the user. Request bodies that fail validation get `422` with FastAPI's list of errors in `detail`.
- `course_id` is the TUMonline course ID as a string, such as `"950945730"`. The module code, such as `IN2361`, is in `module_code`.
- The degree is a key from the TUMonline importer, such as `master-informatics`.

## Endpoints

| Function | Method and path | Request | Response |
|---|---|---|---|
| `listCourses` | `GET /api/courses?semester=WS2026&degree_id=master-informatics` | | `CourseSummary[]` |
| `getCourse` | `GET /api/courses/{course_id}` | | `CourseDetail` |
| `findModuleCourses` | `GET /api/module-courses?codes=IN2064,IN2346` | | `{ "IN2064": "950942367" }`: the current course of each module code that has one (used to link completed courses) |
| `getRecommendations` | `POST /api/recommendations` | `{ "profile": ProfilePayload, "degree_id": "master-informatics" }` | `RecommendationResponse` |
| `getCourseMatch` | `POST /api/courses/{course_id}/match` | `{ "profile": ProfilePayload, "degree_id": "master-informatics" }` | `Recommendation` |
| `getProfileInsights` | `POST /api/profile/insights` | `{ "profile": ProfilePayload }` | `ProfileInsights` |
| `uploadDocument` | `POST /api/profile/documents` | multipart: `file` (PDF) | `ParsedDocument` |
| `submitReview` | `POST /api/courses/{course_id}/reviews` | `ReviewIn` | `201`, `Review` |
| `uploadGradeDistribution` | `POST /api/courses/{course_id}/grade-distributions/uploads` | multipart: `file` (PNG/JPG/WEBP), `semester`, `exam_type` | `201`, `GradeUpload` |
| `signUp` | `POST /api/auth/signup` | `{ "username": "ada.l", "password": "…" }` | `201`, `{ "username": "ada.l" }`, sets the session cookie |
| `logIn` | `POST /api/auth/login` | `{ "username": "ada.l", "password": "…" }` | `{ "username": "ada.l" }`, sets the session cookie |
| `logOut` | `POST /api/auth/logout` | | `204`, clears the session cookie |
| `getUserData` | `GET /api/me` | | `UserData` |
| `saveProfile` | `PUT /api/me/profile` | `SavedProfile` | `204`, no body |
| `savePlan` | `PUT /api/me/plan` | `{ "course_ids": ["950945730"] }` | `{ "course_ids": [...] }` |

`saveProfile` and `savePlan` replace what is stored. The frontend calls them about 600 ms after the last change. `savePlan` drops repeated ids, keeps the order, and answers `422` if a course doesn't exist. These three aren't in demo mode, which keeps the profile and plan in localStorage. In demo mode, logging in accepts any username and password and always shows the sample student.

`getProfileInsights` is called each time the student pauses typing, after about 400 ms, so it should respond quickly.

`degree_id` in the recommender requests defaults to `master-informatics`. The backend also serves `GET /api/health`, which answers `{"status": "ok"}` when the database is reachable; the frontend doesn't call it.

### Errors by route

| Route | Status and reason |
|---|---|
| `listCourses` | `400` for a semester that isn't a code like `WS2026` |
| `getCourse`, `submitReview`, `uploadGradeDistribution` | `404` for an unknown course |
| `uploadDocument` | `422` for a non-PDF or empty file, `413` over 10 MB, `400` for a PDF without text (a scan), `502` when the reader's answer can't be parsed, `503` when `pdfplumber` or `ollama` isn't installed |
| `uploadGradeDistribution` | `422` for another image type or an empty file, `413` over 5 MB |
| `getRecommendations`, `getCourseMatch` | `404` for an unknown degree or course, `503` when Ollama isn't running |
| `getProfileInsights` | `503` when Ollama isn't running |
| `getUserData`, `saveProfile`, `savePlan` | `401` without a valid session (the frontend then shows the login page), `503` when the `accounts` tables are missing (run `setup_db`) |
| `signUp` | `422` for a username that isn't 3 to 40 letters, digits, `.`, `_` or `-`, or a password under 8 characters; `409` when the username is taken (ignoring case) |
| `logIn` | `401` for a wrong username or password (the same message for both) |

## Shapes

### CourseSummary

```json
{
  "course_id": "950945730",
  "module_code": "IN2361",
  "course_name": "Natural Language Processing",
  "ects": 6,
  "course_type": "Lecture + exercise",
  "language": "English",
  "assessment_type": "Written exam",
  "exam_style": "written",
  "workload": "medium",
  "module_description": "…",
  "topics": ["nlp", "transformers"],
  "degree_groups": ["Machine Learning and Analytics"],
  "offering": {
    "schedule": [{ "day": "Mon", "start": "10:00", "end": "12:00", "room": "MI HS 1" }],
    "group_options": [],
    "sessions": [],
    "sessions_total": 0,
    "period": { "start": "2026-10-13", "end": "2027-02-03" },
    "room": "MI HS 1",
    "lecturer": "…"
  },
  "grade_summary": GradeSummary,
  "rating": { "average": 4.3, "count": 112 },
  "review_summary": { "positive": "…", "negative": "…", "oneLiner": "…" }
}
```

- `exam_style` is one of `written`, `oral`, `project` or `seminar`. It is `null` for a mix of exam types and for coursework outside a seminar.
- Any field except `course_id`, `course_name`, `offering`, `grade_summary` and `rating` can be `null`.
- `ects` comes from TUMonline, or else from the TUM module handbook (`course_module_ects`). It is `null` when the course's module isn't in the handbook.
- `assessment_type` comes from the TUM module handbook (`course_module_exams`), e.g. `Written exam`, `Coursework` or `Oral exam and project work`. `exam_style` is derived from it.
- `module_description` comes from TUMonline. If it is missing or shorter than 300 characters, the text from the module handbook (`course_module_texts`) is added or used instead.
- `workload` is `light`, `medium` or `heavy`: the answer most reviews give (the lighter one on a tie), or `null` before any review says. It is independent of `ects`.
- `offering` is built from the TUMonline appointments (`courses.groups_json`, see `api/timetable.py`). Cancelled dates are left out.
  - `schedule`: weekly slots that repeat at least 3 times, each with its `room`. Only these are used for clash checks.
  - `group_options`: `[{group, slots}]`, weekly slots of groups the student picks one of (e.g. tutorials).
  - `sessions`: up to 12 dates that don't repeat weekly (block courses, kick-offs): `{date, day, start, end, room, note, group}`. `sessions_total` counts all of them.
  - `period`: `{start, end}` dates of the first and last appointment, or `null`.
  - `room`: the most used room. All of these are empty or `null` when TUMonline has no dates for the course.
- `topics` and `degree_groups` are empty lists for now.
- `rating.average` is `null` when there are no ratings.
- `review_summary` is the LLM summary of the reviews. It can be `null`, and `oneLiner` is optional.

### GradeSummary

These numbers combine the end-term exams in the `tum_info_grade_distribution_bands` view, linked to the course by module code through `tum_info_candidate_course_matches` and `course_tum_info_matches`. Matches marked as rejected are left out. Retakes are left out so students aren't counted twice.

```json
{
  "bands": { "very_good": 80, "good": 87, "satisfactory": 26, "sufficient": 5, "failed": 15 },
  "total_students": 213,
  "semester_count": 4,
  "average_grade": 2.04,
  "pass_rate": 0.93
}
```

`average_grade` and `pass_rate` are `null` when there is no data. `pass_rate` is a value from 0 to 1.

### CourseDetail

A `CourseSummary` with these extra fields:

```json
{
  "prerequisites": [{ "name": "Linear algebra", "recommended_only": false }],
  "prerequisites_text": "Linear algebra and probability theory.",
  "team_size": "3 to 4 students",
  "applications_close": "2026-10-19",
  "distributions": [{ "semester": "WS2024", "year": 2024, "exam_type": "endterm", "grade_counts": { "1.0": 12, "1.3": 20 }, "grade5x": 25 }],
  "reviews": [Review]
}
```

- `prerequisites` is a structured list. The backend returns `[]` for now and puts the free text from TUMonline, or else from the module handbook, in `prerequisites_text`, which the course page shows instead.
- `team_size` and `applications_close` are always `null` for now.
- `distributions` lists every TUM Info exam linked to the course, oldest first. `grade5x` is the number of no-shows (`no_show_count` in the database).

### ProfilePayload

The frontend sends this. It is built in [`payload.js`](../frontend/src/api/payload.js).

```json
{
  "interest_text": "I want to go deeper into NLP …",
  "target_ects": 24,
  "language_pref": "any",
  "completed_courses": [{ "module_id": "MA0911", "name": "Probability and Statistics", "ects": 6, "grade": 1.3, "semester": "WS2022", "course_type": "Lecture + exercise", "exam_style": "written" }],
  "skills": ["Python", "SQL"],
  "commitments": [{ "label": "Part-time job", "day": "Fri", "start": "09:00", "end": "17:00" }],
  "priorities": { "grades": "top", "format": "important" }
}
```

`language_pref` is `any` or `english`. `grade` may be `null`. `commitments` are the student's fixed weekly slots: the recommender should rank courses that clash with them lower and add a caution.

`priorities` comes from the "What matters most?" control. Keys are the score terms `interest`, `format`, `readiness`, `grades`, `workload` and `rating`; levels are `not_important`, `normal`, `important` and `top`. A term that isn't listed is `normal`. `workload` and `rating` are accepted but have no effect, because they aren't part of the score for now. The recommender doesn't read priorities from `interest_text`.

### UserData and SavedProfile

`GET /api/me` returns the current user's saved data. `profile` is a `SavedProfile`, the same shape `PUT /api/me/profile` takes. [`payload.js`](../frontend/src/api/payload.js) converts it to and from the frontend's profile.

```json
{
  "username": "student",
  "saved": true,
  "profile": {
    "first_name": "Ada", "last_name": "Lovelace", "email": "ada@tum.de",
    "degree_program": "M.Sc. Informatics", "faculty": "", "current_semester": 2,
    "target_graduation": "SS2028", "degree_ects": 120, "specialization": "",
    "preferred_language": "English & German", "time_commitment": "Full-time Study (0h external work)",
    "interest_text": "I want to go deeper into NLP …", "target_ects": 30, "language_pref": "any",
    "documents": [{ "id": "transcript.pdf-48213-1764841234567", "name": "transcript.pdf", "size": 48213, "kind": "transcript", "description": "Read 12 modules, 72 ECTS, 12 with grades" }],
    "completed_courses": [{ "module_id": "IN2064", "name": "Machine Learning", "ects": 8, "grade": 1.3, "semester": null, "course_type": null, "exam_style": null, "source": "transcript.pdf-48213-1764841234567" }],
    "skills": [{ "name": "Python", "level": null, "source": null }],
    "commitments": [{ "id": "7", "label": "Part-time job", "day": "Fri", "start": "09:00", "end": "17:00" }],
    "priorities": { "grades": "top" }
  },
  "plan": ["950945730"]
}
```

- `saved` is `false` until the profile is saved once. The frontend then moves over what the browser saved before profiles were stored in the backend.
- `source` is the `id` of the document a course or skill was read from, or `null` if the student added it. It must be one of `documents`.
- `grade` is between 1.0 and 5.0 or `null`. Module ids and skill names (ignoring case) appear once.
- `priorities` takes the same keys and levels as in `ProfilePayload`. Levels other than `normal` are stored.
- Commitment `id`s are set by the backend and ignored when saving.

### RecommendationResponse and Recommendation

```json
{
  "total_offered": 214,
  "passed_constraints": 31,
  "summary": "Ranked for your interest in NLP, …",
  "results": [Recommendation],
  "combination": {
    "title": "LLMs in Practice + NLP + Probabilistic Models for Language",
    "course_ids": ["IN2106-LLM", "IN2361", "IN2107-PML"],
    "ects": 21,
    "target_ects": 24,
    "clashes": 0,
    "note": "3 ECTS under your target and only one heavy course, …"
  }
}
```

`results` are sorted best match first.

```json
{
  "course": CourseSummary,
  "match": 91,
  "reasons": [{ "title": "It covers what you asked for", "short": "One sentence for the card", "text": "Full explanation", "sources": ["your interests", "module description"] }],
  "cautions": [{ "level": "high", "title": "Written exam only", "text": "…" }],
  "prerequisites": [{ "name": "Linear algebra", "status": "weak", "detail": "Passed with 2.7; …" }],
  "blocked_by": ["Part-time job"]
}
```

- `match` is a percentage from 0 to 100.
- `level` is `high`, `medium` or `low`. Cautions are sorted high first.
- `status` is `met`, `weak`, `recommended` or `missing`.
- `blocked_by` lists the labels of commitments the course clashes with.

### ProfileInsights

This feeds the "What we understood so far" card.

```json
{
  "interests": ["large language models", "NLP"],
  "constraints": ["Prefers project work", "Limited weekly time"],
  "strong": ["Probability and Statistics", "Python"],
  "gaps": ["Linear Algebra grade: 2.7"],
  "learning_style": { "hands_on_average": 1.4, "written_average": 2.0, "prefers_hands_on": true }
}
```

`learning_style` is `null` when the transcript doesn't have enough grades. `constraints` lists what was read from the text, not the priorities set in the control.

### ParsedDocument

This is the result of reading a transcript or CV. The backend extracts the text with pdfplumber and lets Ollama read it ([transcript_reader.py](../backend/course_compass/api/transcript_reader.py)).

```json
{
  "kind": "transcript",
  "modules": [{ "module_id": "MA0911", "name": "Probability and Statistics", "ects": 6, "grade": 1.3, "semester": "WS2022", "course_type": "Lecture + exercise", "exam_style": "written" }],
  "skills": [],
  "interests": ["statistics"]
}
```

- `kind` is `transcript` or `cv`. A CV usually returns `skills` and no `modules`.
- A module without a code gets a placeholder `module_id` such as `transcript-3`.
- Failed attempts are left out, and a module listed twice appears once.
- `grade` is `null` for pass/fail results. `semester`, `course_type` and `exam_style` are `null`, because the reader doesn't extract them yet.
- `interests` lists what the reader picked up. The frontend doesn't use it yet.

### Reviews

`ReviewIn`:

```json
{ "rating": 4, "workload": "medium", "semester": "WS2025", "review_text": "…" }
```

- `rating` is a whole number from 1 to 5.
- `workload` is `light`, `medium`, `heavy` or `null`.
- `semester` is a code like `WS2025`, or `null`.
- `review_text` has 20 to 5000 characters.

`Review` is the saved `ReviewIn` plus `review_id`, `course_id` and `created_at` (`YYYY-MM-DD`).

`reviews` has `rating`, `workload` and `semester` columns for this, added by [schema.sql](../backend/course_compass/live/schema.sql). Run `python -m course_compass.live.setup_db` once to add them to an existing database.

The course's `reviews` also include reviews copied from tum-rating.de, newest first; see [Database schema](database-schema.md#tum-rating-reviews).

### GradeUpload

Students upload a screenshot of the official grade statistics instead of typing the numbers in. The backend stores the image in `grade_distribution_uploads` and responds immediately. Reading the counts and adding them to `tum_info_grade_distributions` and `tum_info_grade_counts` can happen later, after a check. `semester` must be a code like `WS2025` and `exam_type` is `endterm` or `retake`.

```json
{ "upload_id": 17, "course_id": "950945730", "file_name": "stats.png", "semester": "WS2025", "exam_type": "endterm", "status": "pending", "created_at": "2026-11-19T10:00:00Z" }
```

`status` is `pending`, `accepted` or `rejected`.
