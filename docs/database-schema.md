# Database schema

The tables are defined in [schema.sql](../backend/course_compass/live/schema.sql) and [accounts.sql](../backend/course_compass/live/accounts.sql), which `python -m course_compass.live.setup_db` applies, and in [recommender/schema.sql](../backend/course_compass/recommender/schema.sql), which `python -m course_compass.recommender build` applies. To create them, follow [Getting started](../README.md#getting-started).

The data comes from sources that don't share ids. TUMonline courses are the centre; TUM Info exams and tum-rating reviews are kept in their own tables and linked to courses by module code.

```mermaid
erDiagram
    SEMESTERS ||--o{ COURSES : "has"
    COURSES ||--o{ COURSE_TEXTS : "described by"
    COURSES ||--o{ COURSE_DEGREES : "listed in"
    COURSES ||--o| COURSE_MODULE_ECTS : "credits from handbook"
    TUM_MODULES ||..o{ COURSE_MODULE_ECTS : "via module code"
    COURSES ||--o| COURSE_MODULE_EXAMS : "exam type from handbook"
    COURSES ||--o{ REVIEWS : "has"
    COURSES ||--o{ GRADE_DISTRIBUTION_UPLOADS : "has"
    COURSES ||--o{ COURSE_TUM_INFO_MATCHES : "linked to"
    TUM_INFO_COURSES ||--o{ COURSE_TUM_INFO_MATCHES : "linked to"
    TUM_INFO_COURSES ||--o{ TUM_INFO_GRADE_DISTRIBUTIONS : "has exams"
    TUM_INFO_GRADE_DISTRIBUTIONS ||--o{ TUM_INFO_GRADE_COUNTS : "contains"
    TUM_RATING_COURSES ||--o{ TUM_RATING_COURSE_CODES : "has"
    TUM_RATING_COURSES ||--o{ TUM_RATING_REVIEWS : "has"
    TUM_RATING_REVIEWS |o--o| REVIEWS : "copied to"

    SEMESTERS {
        bigint semester_id PK "TUMonline term id: 207 is WS2026"
        text semester_key
        text label
        jsonb raw_json
    }

    COURSES {
        bigint course_id PK "TUMonline course id"
        bigint semester_id FK
        text number "Module code, e.g. IN2361"
        text title "Also title_de, title_en"
        float ects "Often NULL, see course_module_ects"
        text course_type
        text lecturers
        text languages "e.g. EN, DE"
        text examination_method
        jsonb listing_json "Also detail_json, curriculum_json, groups_json"
    }

    COURSE_TEXTS {
        bigint course_id PK, FK
        text field PK "courseContent, courseObjective, previousKnowledge"
        text language PK "en or de"
        text value
    }

    COURSE_DEGREES {
        bigint course_id PK, FK
        text degree PK "e.g. master-informatics"
    }

    TUM_MODULES {
        text module_code PK
        text title
        text title_en
        float credits
    }

    COURSE_MODULE_ECTS {
        bigint course_id PK, FK
        float ects
    }

    COURSE_MODULE_EXAMS {
        bigint course_id PK, FK
        text exam_type "e.g. Written exam"
    }

    REVIEWS {
        serial review_id PK
        bigint course_id FK
        text review_text
        smallint rating "1 to 5"
        text workload "light, medium or heavy"
        text semester "e.g. WS2025"
        text tum_rating_review_id FK "Set on copies of tum-rating reviews"
        timestamptz created_at
    }

    GRADE_DISTRIBUTION_UPLOADS {
        bigint upload_id PK
        bigint course_id FK
        text semester
        text exam_type "endterm or retake"
        bytea image
        text status "pending, accepted or rejected"
    }

    TUM_INFO_COURSES {
        text course_code PK "Module code, e.g. IN2227"
        text course_name
    }

    COURSE_TUM_INFO_MATCHES {
        bigint course_id PK, FK
        text course_code PK, FK
        text status "candidate, verified or rejected"
    }

    TUM_INFO_GRADE_DISTRIBUTIONS {
        bigint distribution_id PK
        text course_code FK
        int year
        text semester "e.g. WS2023"
        text exam_type "endterm or retake"
        int no_show_count
        int ungraded_passed
        int ungraded_failed
    }

    TUM_INFO_GRADE_COUNTS {
        bigint distribution_id PK, FK
        numeric grade PK "1.0 to 5.0"
        int student_count
    }

    TUM_RATING_COURSES {
        text rating_course_id PK
        text name
        numeric interesting_average
        numeric easy_average
        int votes_number
    }

    TUM_RATING_COURSE_CODES {
        text rating_course_id PK, FK
        text module_code PK
    }

    TUM_RATING_REVIEWS {
        text review_id PK
        text rating_course_id FK
        numeric interesting_rating "0.5 to 5"
        numeric easy_rating "0.5 to 5"
        text comment
        text semester
    }
```

`fetch_errors` (scraper errors per course and resource) is left out of the diagram.

## Views

| View | Contents |
|---|---|
| `course_catalog` | `courses` with ECTS and exam type filled in from `course_module_ects` and `course_module_exams`, the texts from `course_texts` (`content_en`, `content_de`, `objectives_en`, `prerequisites_en`) and the module handbook's texts (`handbook_content`, `handbook_prerequisites`). The API reads courses from here. |
| `course_module_codes` | Each course's module codes: the module designations in its curriculum plus codes in its title such as `(IN2361)` |
| `tum_info_grade_distribution_bands` | Grade counts in bands and averages per exam; see [Grade distributions](grade-distributions.md#reading-grade-bands-and-averages) |
| `tum_info_candidate_course_matches` | Possible links between `courses` and `tum_info_courses` by module code |
| `tum_rating_candidate_course_matches` | Possible links between `courses` and tum-rating courses by module code |

## Courses, ECTS and exam types

`courses` holds one row per TUMonline course and semester, filled by the [TUMonline scraper](../backend/course_compass/stale/scrapers/README.md). TUMonline puts ECTS on modules, not courses, so `courses.ects` is often empty. `python -m course_compass.stale.importers.tum_modules` loads the module handbook into `tum_modules` and rebuilds `course_module_ects`: a course gets the credits of its module codes when they all agree. `course_catalog` uses `courses.ects` first and the handbook value otherwise.

The same importer fills `course_module_exams` the same way, because `courses.examination_method` is empty in TUMonline. [exam_types.py](../backend/course_compass/stale/importers/exam_types.py) reads the type from the handbook's exam description: `Written exam`, `Oral exam`, `Project work`, `Coursework` (papers, presentations, exercises, portfolios) or a mix such as `Oral exam and project work`.

It also fills `course_module_texts` with the handbook's content, learning outcomes and prerequisites, in English if available. Umbrella modules shared by 6 or more courses (e.g. IN2107, the Master's seminar) are left out, because their text says nothing about the single course. The API and the recommender use this text when TUMonline has no description, or one under 300 characters.

## Reviews and contributions

`reviews` is what the app shows and what `POST /api/courses/{course_id}/reviews` writes. The tum-rating importer also copies reviews of matched courses into it (see [below](#tum-rating-reviews)); those rows have `tum_rating_review_id` set and are replaced on every import.

`grade_distribution_uploads` keeps screenshots of grade statistics that students upload. They stay `pending` until someone reads the counts into the TUM Info tables and sets them to `accepted` or `rejected`.

## User data

Student profiles and semester plans are in [accounts.sql](../backend/course_compass/live/accounts.sql), in a separate `accounts` schema in the same database. `setup_db` creates them. The plan has a foreign key to `courses`, which needs both in one database. The separate schema lets you back up and restore the user data on its own (see [README](../README.md#user-data)).

```mermaid
erDiagram
    USERS ||--o{ USER_DOCUMENTS : "uploaded"
    USERS ||--o{ USER_COMPLETED_COURSES : "passed"
    USERS ||--o{ USER_SKILLS : "has"
    USERS ||--o{ USER_COMMITMENTS : "is busy at"
    USERS ||--o{ USER_PLAN_COURSES : "plans"
    USERS ||--o{ USER_PRIORITIES : "cares about"
    USER_DOCUMENTS |o--o{ USER_COMPLETED_COURSES : "read from"
    USER_DOCUMENTS |o--o{ USER_SKILLS : "read from"
    COURSES ||--o{ USER_PLAN_COURSES : "planned in"
```

| Table | Contents |
|---|---|
| `accounts.users` | One row per student: username (unique, ignoring case), profile fields and recommendation preferences. `password_hash` is an scrypt hash (see [auth.py](../backend/course_compass/api/auth.py)); `NULL` means the account can't log in until a password is set. |
| `accounts.user_documents` | Uploaded transcripts and CVs: file name, size, kind and what the reader found. The PDF isn't kept. |
| `accounts.user_completed_courses` | Passed modules with ECTS and grade (1.0 to 5.0). `module_id` is a module code or course id, not a foreign key, because transcripts list modules that may not be in `courses`. |
| `accounts.user_skills` | Skills, unique per user ignoring case |
| `accounts.user_commitments` | Weekly fixed slots: day, start and end time |
| `accounts.user_plan_courses` | Courses in the semester plan, in order, with a foreign key to `courses` |
| `accounts.user_priorities` | "What matters most?": a level (`not_important`, `important` or `top`) per score term of the recommender. A term without a row is `normal`. |
| `accounts.sessions` | Login sessions: the SHA-256 of the cookie token, the user and when it expires (30 days). Logging out deletes the row. |

Courses and skills read from a document reference it, so deleting the document deletes them. Deleting a user deletes all of their rows.

## tum-rating reviews

Student reviews from [tum-rating.de](https://tum-rating.de) live in their own tables, because tum-rating rates older offerings whose TUMonline course ids aren't in `courses`:

| Table / view | Contents |
|---|---|
| `tum_rating_courses` | One row per tum-rating course, with its average "how interesting" and "how easy" ratings |
| `tum_rating_course_codes` | Module codes from the course name, e.g. `IN2354` |
| `tum_rating_reviews` | One row per review: both ratings (0.5 to 5), comment, semester taken (`WS2023`) and dates |
| `tum_rating_candidate_course_matches` | Possible links to `courses`: the module code is the course number or appears in its title |

Usernames and user ids from tum-rating are not stored. `python -m course_compass.stale.importers.tum_rating_reviews` fills the tables and can be run again; it updates existing rows.

Reviews are copied into `reviews`, so the app shows them. Each tum-rating course goes to one of our courses: its only match, or else its only lecture; umbrella codes such as IN2106 that match many courses are skipped. In the copy, the "how interesting" rating, rounded, becomes the 1–5 rating, and the "how easy" rating becomes the workload (4 or more is `light`, 2.5 or more `medium`, otherwise `heavy`). Only reviews with a comment and both ratings are copied.

## Recommender

`python -m course_compass.recommender build` creates and fills these from `courses`, `course_texts`, `course_degrees`, `course_module_ects`, `course_module_exams` and the TUM Info grades. Run it again after each import. See [Recommender](../backend/course_compass/recommender/README.md).

| Table | Contents |
|---|---|
| `rec_items` | One row per recommendable item: a module (lecture and exercise together), or one course of an umbrella module such as IN2107. Holds the texts, weekly slots, grade stats, and the embedding and LLM attributes that `enrich` adds |
| `rec_item_degrees` | Which degrees an item counts toward, and in which areas |

`rec_items` also has `rating_average`, `rating_count` and `reported_workload` columns, but `build` doesn't fill them from `reviews` yet.
