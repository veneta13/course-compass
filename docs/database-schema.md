# Database schema

The tables are defined in [schema.sql](../backend/course_compass/live/schema.sql). To create them, follow [Getting started](../README.md#getting-started).

```mermaid
erDiagram
    COURSES ||--o{ REVIEWS : "has"
    COURSES ||--o{ GRADE_DISTRIBUTIONS : "records"
    GRADE_DISTRIBUTIONS ||--o{ GRADE_COUNTS : "contains"
    COURSES ||--o{ DEGREE_COURSES : "categorized in"
    DEGREES ||--o{ DEGREE_COURSES : "contains"
    COURSES ||--|| COURSE_SEMESTER : "specifies"
    COURSES ||--o{ COURSE_OFFERINGS : "offered in"

    COURSES {
        varchar course_id PK "Unique course identifier"
        varchar course_name "Course title"
        text module_description "Course contents and syllabus"
        int ects "Credit points"
        varchar course_type "e.g., Practical Course, Seminar"
        varchar language "e.g., English, German"
        varchar assessment_type "e.g., Project, Exam"
        text prerequisites "Recommended background"
    }

    DEGREES {
        varchar degree_id PK "Unique degree program code"
        varchar degree_name "Full degree title"
    }

    REVIEWS {
        serial review_id PK "Unique review identifier"
        varchar course_id FK "References courses(course_id)"
        text review_text "Student feedback text"
        smallint rating "1 to 5"
        text workload "light, medium or heavy"
        text semester "e.g., WS2025"
        timestamp created_at "Submission timestamp"
    }

    GRADE_DISTRIBUTIONS {
        serial distribution_id PK "Unique distribution identifier"
        varchar course_id FK "References courses(course_id)"
        int year "Academic year"
        varchar semester "e.g., WS2023, SS2024"
        varchar exam_type "endterm or retake"
        int grade5x "Count of no-shows (5.0 X)"
        int ungraded_passed "Count of passes without a grade"
        int ungraded_failed "Count of fails without a grade"
    }

    GRADE_COUNTS {
        int distribution_id PK, FK "References grade_distributions(distribution_id)"
        numeric grade PK "Grade from 1.0 to 5.0 in steps of 0.1"
        int student_count "Number of students with this grade"
    }

    DEGREE_COURSES {
        varchar course_id PK, FK "References courses(course_id)"
        varchar degree_id PK, FK "References degrees(degree_id)"
        varchar degree_group PK "Curriculum group/module area"
    }

    COURSE_SEMESTER {
        varchar course_id PK, FK "References courses(course_id)"
        boolean offered_winter "Available in winter semester"
        boolean offered_summer "Available in summer semester"
    }

    COURSE_OFFERINGS {
        serial offering_id PK "Unique offering identifier"
        varchar course_id FK "References courses(course_id)"
        int year "Academic year"
        varchar semester "e.g., WS2024, SS2025"
        varchar schedule "Timetable slot (e.g., Tue 14:00-18:00)"
        varchar room "Lecture hall or lab room"
        varchar lecturer "Instructor or professor"
        boolean is_current "Active semester offering flag"
    }
```

The diagram shows tables only. The `grade_distribution_bands` view is described in [Grade distributions](grade-distributions.md#reading-grade-bands-and-averages).

## User data

Student profiles and semester plans are in [accounts.sql](../backend/course_compass/live/accounts.sql), in a separate `accounts` schema in the same database. `setup_db` creates them. The plan has a foreign key to `courses`, which needs both in one database. The separate schema lets you back up and restore the user data on its own (see [README](../README.md#user-data)).

```mermaid
erDiagram
    USERS ||--o{ USER_DOCUMENTS : "uploaded"
    USERS ||--o{ USER_COMPLETED_COURSES : "passed"
    USERS ||--o{ USER_SKILLS : "has"
    USERS ||--o{ USER_COMMITMENTS : "is busy at"
    USERS ||--o{ USER_PLAN_COURSES : "plans"
    USER_DOCUMENTS |o--o{ USER_COMPLETED_COURSES : "read from"
    USER_DOCUMENTS |o--o{ USER_SKILLS : "read from"
    COURSES ||--o{ USER_PLAN_COURSES : "planned in"
```

| Table | Contents |
|---|---|
| `accounts.users` | One row per student: username (unique, ignoring case), profile fields and recommendation preferences. `password_hash` is unused until logging in is added. |
| `accounts.user_documents` | Uploaded transcripts and CVs: file name, size, kind and what the reader found. The PDF isn't kept. |
| `accounts.user_completed_courses` | Passed modules with ECTS and grade (1.0 to 5.0). `module_id` is a module code or course id, not a foreign key, because transcripts list modules that may not be in `courses`. |
| `accounts.user_skills` | Skills, unique per user ignoring case |
| `accounts.user_commitments` | Weekly fixed slots: day, start and end time |
| `accounts.user_plan_courses` | Courses in the semester plan, in order, with a foreign key to `courses` |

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
