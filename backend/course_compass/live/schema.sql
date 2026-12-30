-- ============================================================================
-- PART 1: GENERAL TUM COURSE DB
-- ============================================================================
-- 22/11: modified to be consistent with the scraper script
CREATE TABLE IF NOT EXISTS semesters
(
    semester_id
    BIGINT
    PRIMARY
    KEY,
    semester_key
    TEXT,
    label
    TEXT,
    start_date
    TEXT,
    end_date
    TEXT,
    raw_json
    JSONB
    NOT
    NULL
);

CREATE TABLE IF NOT EXISTS courses
(
    course_id
    BIGINT
    PRIMARY
    KEY,
    semester_id
    BIGINT
    NOT
    NULL
    REFERENCES
    semesters
(
    semester_id
),
    number TEXT,
    title TEXT,
    title_de TEXT,
    title_en TEXT,
    ects DOUBLE PRECISION,
    course_type TEXT,
    organisation TEXT,
    lecturers TEXT,
    languages TEXT,
    sws TEXT,
    examination_method TEXT,
    registration_info TEXT,
    listing_json JSONB NOT NULL,
    detail_json JSONB,
    curriculum_json JSONB,
    groups_json JSONB,
    detail_fetched_at TIMESTAMPTZ,
    curricula_fetched_at TIMESTAMPTZ,
    groups_fetched_at TIMESTAMPTZ
    );

CREATE INDEX IF NOT EXISTS courses_semester_idx ON courses(semester_id);
CREATE INDEX IF NOT EXISTS courses_title_idx ON courses(title);

-- detailed course description in multiple languages
-- instead of adding more columns on the main table
CREATE TABLE IF NOT EXISTS course_texts
(
    course_id
    BIGINT
    NOT
    NULL
    REFERENCES
    courses
(
    course_id
) ON DELETE CASCADE,
    field TEXT NOT NULL,
    language TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY
(
    course_id,
    field,
    language
)
    );

-- record fetch errors while scraping courses
CREATE TABLE IF NOT EXISTS fetch_errors
(
    course_id
    BIGINT
    NOT
    NULL,
    resource
    TEXT
    NOT
    NULL,
    error
    TEXT
    NOT
    NULL,
    last_seen
    TIMESTAMPTZ
    NOT
    NULL,
    PRIMARY
    KEY
(
    course_id,
    resource
)
    );

CREATE TABLE IF NOT EXISTS tum_modules
(
    module_code
    TEXT
    PRIMARY
    KEY,
    title
    TEXT,
    title_en
    TEXT,
    credits
    DOUBLE
    PRECISION
    CHECK
(
    credits
    >=
    0
)
    );

-- Module codes of each course: the module nodes of its curriculum positions,
-- plus codes written in its title such as "(IN2361)".
CREATE
OR REPLACE VIEW course_module_codes AS
SELECT c.course_id, upper(btrim(d #>> '{}')) AS module_code
FROM courses AS c,
     jsonb_path_query(c.curriculum_json, 'strict $.**.designation') AS d
WHERE upper(btrim(d #>> '{}')) ~ '^[A-Z]{2,4}[0-9]{4,7}[A-Z]?$'
UNION
SELECT c.course_id, m[1]
FROM courses AS c,
     regexp_matches(concat_ws(' ', c.title, c.title_en, c.title_de), '\m([A-Z]{2,4}[0-9]{4,7}[A-Z]?)\M', 'g') AS m;

CREATE TABLE IF NOT EXISTS course_module_ects
(
    course_id
    BIGINT
    PRIMARY
    KEY
    REFERENCES
    courses
(
    course_id
) ON DELETE CASCADE,
    ects DOUBLE PRECISION NOT NULL
    );

-- Exam type from the module handbook, e.g. 'Written exam' or 'Oral exam and project work'
CREATE TABLE IF NOT EXISTS course_module_exams
(
    course_id BIGINT PRIMARY KEY REFERENCES courses (course_id) ON DELETE CASCADE,
    exam_type TEXT NOT NULL
);

-- Content and prerequisites from the module handbook, for courses TUMonline says little about.
CREATE TABLE IF NOT EXISTS course_module_texts
(
    course_id BIGINT PRIMARY KEY REFERENCES courses (course_id) ON DELETE CASCADE,
    content TEXT,
    prerequisites TEXT
);

CREATE
OR REPLACE VIEW course_catalog AS
SELECT c.course_id,
       c.semester_id,
       c.number,
       c.title,
       c.title_de,
       c.title_en,
       COALESCE(c.ects, e.ects)  AS ects,
       c.course_type,
       c.organisation,
       c.lecturers,
       c.languages,
       c.sws,
       COALESCE(c.examination_method, x.exam_type) AS examination_method,
       c.registration_info,
       (SELECT t.value
        FROM course_texts t
        WHERE t.course_id = c.course_id
          AND t.field = 'courseContent'
          AND t.language = 'en') AS content_en,
       (SELECT t.value
        FROM course_texts t
        WHERE t.course_id = c.course_id
          AND t.field = 'courseContent'
          AND t.language = 'de') AS content_de,
       (SELECT t.value
        FROM course_texts t
        WHERE t.course_id = c.course_id
          AND t.field = 'courseObjective'
          AND t.language = 'en') AS objectives_en,
       (SELECT t.value
        FROM course_texts t
        WHERE t.course_id = c.course_id
          AND t.field = 'previousKnowledge'
          AND t.language = 'en') AS prerequisites_en,
       c.detail_fetched_at,
       h.content                AS handbook_content,
       h.prerequisites          AS handbook_prerequisites
FROM courses c
         LEFT JOIN course_module_ects e ON e.course_id = c.course_id
         LEFT JOIN course_module_exams x ON x.course_id = c.course_id
         LEFT JOIN course_module_texts h ON h.course_id = c.course_id;

CREATE TABLE IF NOT EXISTS course_degrees
(
    course_id
    BIGINT
    NOT
    NULL
    REFERENCES
    courses
(
    course_id
) ON DELETE CASCADE,
    degree TEXT NOT NULL,
    PRIMARY KEY
(
    course_id,
    degree
)
    );

CREATE INDEX IF NOT EXISTS course_degrees_degree_idx ON course_degrees(degree);

-- ============================================================================
-- PART 2: TUM INFO EXAM STATISTICS
-- ============================================================================
-- 22/11: modified to be consistent with the tum info scraper script
-- since it's not easy to map courses directly (different format received from tum info),
-- we create a separate table and try to map them
CREATE TABLE IF NOT EXISTS tum_info_courses
(
    course_code
    TEXT
    PRIMARY
    KEY,
    course_name
    TEXT
    NOT
    NULL
);

CREATE TABLE IF NOT EXISTS tum_info_grade_distributions
(
    distribution_id
    BIGINT
    GENERATED
    BY
    DEFAULT AS
    IDENTITY
    PRIMARY
    KEY,
    course_code
    TEXT
    NOT
    NULL
    REFERENCES
    tum_info_courses
(
    course_code
) ON DELETE CASCADE,
    year INTEGER NOT NULL CHECK
(
    year
    BETWEEN
    1900
    AND
    2100
),
    semester TEXT NOT NULL,
    exam_type TEXT NOT NULL CHECK
(
    exam_type
    IN
(
    'endterm',
    'retake'
)),
    -- TUM Info uses grade 6.0 for no-shows, 7.0 for ungraded passes,
    -- and 8.0 for ungraded failures; none belongs in a grade average.
    no_show_count INTEGER NOT NULL DEFAULT 0 CHECK
(
    no_show_count
    >=
    0
),
    ungraded_passed INTEGER NOT NULL DEFAULT 0 CHECK
(
    ungraded_passed
    >=
    0
),
    ungraded_failed INTEGER NOT NULL DEFAULT 0 CHECK
(
    ungraded_failed
    >=
    0
),
    CONSTRAINT uq_tum_info_course_exam
    UNIQUE
(
    course_code,
    year,
    semester,
    exam_type
)
    );

CREATE TABLE IF NOT EXISTS tum_info_grade_counts
(
    distribution_id
    BIGINT
    NOT
    NULL
    REFERENCES
    tum_info_grade_distributions
(
    distribution_id
)
    ON DELETE CASCADE,
    grade NUMERIC
(
    2,
    1
) NOT NULL CHECK
(
    grade
    BETWEEN
    1.0
    AND
    5.0
),
    student_count INTEGER NOT NULL CHECK
(
    student_count >
    0
),
    PRIMARY KEY
(
    distribution_id,
    grade
)
    );

CREATE INDEX IF NOT EXISTS idx_tum_info_grades_course_code
    ON tum_info_grade_distributions(course_code);

-- Averages use only numerical grades. A course with no numerical grades
-- has NULL averages. Grades 6.0, 7.0 and 8.0 are kept as separate counts.
CREATE
OR REPLACE VIEW tum_info_grade_distribution_bands AS
SELECT d.distribution_id,
       d.course_code,
       d.year,
       d.semester,
       d.exam_type,
       COALESCE(SUM(g.student_count) FILTER(WHERE g.grade <= 1.5), 0)::INTEGER
        AS very_good, COALESCE(SUM(g.student_count) FILTER
                                                    (WHERE g.grade > 1.5 AND g.grade <= 2.5),
                               0)::INTEGER AS good, COALESCE(SUM(g.student_count) FILTER
                                                                                  (WHERE g.grade > 2.5 AND g.grade <= 3.5),
                                                             0)::INTEGER AS satisfactory, COALESCE(SUM(g.student_count)
                                                                                                   FILTER
                                                                                                   (WHERE g.grade > 3.5 AND g.grade <= 4.0),
                                                                                                   0)::INTEGER AS sufficient, COALESCE(SUM(g.student_count) FILTER(WHERE g.grade > 4.0), 0)::INTEGER
        AS failed, d.no_show_count,
       d.ungraded_passed,
       d.ungraded_failed,
       ROUND(
               SUM(g.grade * g.student_count) /
               NULLIF(SUM(g.student_count), 0), 2
       ) AS average_grade,
       ROUND(
               SUM(g.grade * g.student_count) FILTER (WHERE g.grade <= 4.0) /
        NULLIF(SUM(g.student_count) FILTER (WHERE g.grade <= 4.0), 0), 2
       ) AS average_passed
FROM tum_info_grade_distributions AS d
         LEFT JOIN tum_info_grade_counts AS g
                   ON g.distribution_id = d.distribution_id
GROUP BY d.distribution_id;

-- view for POSSIBLE matches, not verified equivalences. This view does not write back
-- to courses or claim that a course offering and an exam are the same entity.
CREATE
OR REPLACE VIEW tum_info_candidate_course_matches AS
SELECT c.course_id,
       c.semester_id,
       c.number AS tumonline_number,
       t.course_code,
       t.course_name
FROM courses AS c
         JOIN tum_info_courses AS t
              ON UPPER(BTRIM(c.number)) = UPPER(BTRIM(t.course_code));

-- Links between separate TUMonline and TUM Info course records.
-- Exact course-code matches are only candidates until manually verified.
CREATE TABLE IF NOT EXISTS course_tum_info_matches
(
    course_id
    BIGINT
    NOT
    NULL
    REFERENCES
    courses
(
    course_id
) ON DELETE CASCADE,
    course_code TEXT NOT NULL
    REFERENCES tum_info_courses
(
    course_code
) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'candidate'
    CHECK
(
    status
    IN
(
    'candidate',
    'verified',
    'rejected'
)),
    PRIMARY KEY
(
    course_id,
    course_code
)
    );

CREATE INDEX IF NOT EXISTS course_tum_info_matches_code_idx
    ON course_tum_info_matches(course_code);

-- ============================================================================
-- PART 2b: TUM-RATING STUDENT REVIEWS
-- ============================================================================
-- Reviews scraped from tum-rating.de (scrapers/tum_rating.py) and imported by
-- importers/tum_rating_reviews.py. tum-rating rates older offerings, so its
-- TUMonline course ids don't match ours; like TUM Info, the courses get their
-- own table and are linked to ours through module codes.
CREATE TABLE IF NOT EXISTS tum_rating_courses
(
    rating_course_id
    TEXT
    PRIMARY
    KEY,    -- tum-rating's own id
    tumonline_course_id
    BIGINT, -- the rated offering, usually an older semester
    course_number
    TEXT,
    name
    TEXT
    NOT
    NULL,
    professor
    TEXT,
    other_lecturers
    TEXT[]
    NOT
    NULL
    DEFAULT
    '{}',
    offered_in_semesters
    TEXT[]
    NOT
    NULL
    DEFAULT
    '{}',   -- e.g. {SS2024, WS2024}
    -- tum-rating's averages; NULL while the course has no votes.
    interesting_average
    NUMERIC
(
    3,
    2
) CHECK
(
    interesting_average
    BETWEEN
    0
    AND
    5
),
    easy_average NUMERIC
(
    3,
    2
) CHECK
(
    easy_average
    BETWEEN
    0
    AND
    5
),
    votes_number INTEGER NOT NULL DEFAULT 0 CHECK
(
    votes_number
    >=
    0
)
    );

-- Module codes written in the tum-rating course name, e.g. "(IN2354)".
CREATE TABLE IF NOT EXISTS tum_rating_course_codes
(
    rating_course_id
    TEXT
    NOT
    NULL
    REFERENCES
    tum_rating_courses
(
    rating_course_id
) ON DELETE CASCADE,
    module_code TEXT NOT NULL,
    PRIMARY KEY
(
    rating_course_id,
    module_code
)
    );

CREATE INDEX IF NOT EXISTS tum_rating_course_codes_code_idx
    ON tum_rating_course_codes(module_code);

-- Ratings go from 0.5 to 5 in steps of 0.5.
CREATE TABLE IF NOT EXISTS tum_rating_reviews
(
    review_id
    TEXT
    PRIMARY
    KEY, -- tum-rating's own id
    rating_course_id
    TEXT
    NOT
    NULL
    REFERENCES
    tum_rating_courses
(
    rating_course_id
) ON DELETE CASCADE,
    interesting_rating NUMERIC
(
    2,
    1
) CHECK
(
    interesting_rating
    BETWEEN
    0
    AND
    5
),
    easy_rating NUMERIC
(
    2,
    1
) CHECK
(
    easy_rating
    BETWEEN
    0
    AND
    5
),
    comment TEXT,
    semester TEXT, -- semester taken, e.g. WS2023
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ
    );

CREATE INDEX IF NOT EXISTS tum_rating_reviews_course_idx
    ON tum_rating_reviews(rating_course_id);

-- POSSIBLE matches between our courses and tum-rating courses: the module code
-- is the course number or appears in the title. Not verified equivalences.
CREATE
OR REPLACE VIEW tum_rating_candidate_course_matches AS
SELECT DISTINCT c.course_id,
                c.semester_id,
                k.rating_course_id,
                k.module_code
FROM tum_rating_course_codes AS k
         JOIN courses AS c
              ON UPPER(BTRIM(c.number)) = k.module_code
                  OR concat_ws(' ', c.title, c.title_en, c.title_de) ~ ('\m' || k.module_code || '\M');

-- ============================================================================
-- PART 3: WIP (since the review system is still in progress)
-- ============================================================================
CREATE TABLE IF NOT EXISTS reviews
(
    review_id
    SERIAL
    PRIMARY
    KEY,
    course_id
    BIGINT
    NOT
    NULL
    REFERENCES
    courses
(
    course_id
) ON DELETE CASCADE,
    review_text TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                             );

-- Added for the review form in the frontend. ADD COLUMN IF NOT EXISTS lets
-- setup_db upgrade databases that already have the table.
ALTER TABLE reviews
    ADD COLUMN IF NOT EXISTS rating SMALLINT CHECK (rating BETWEEN 1 AND 5);
ALTER TABLE reviews
    ADD COLUMN IF NOT EXISTS workload TEXT CHECK (workload IN ('light', 'medium', 'heavy'));
ALTER TABLE reviews
    ADD COLUMN IF NOT EXISTS semester TEXT;

-- Set on reviews copied from tum-rating.de by importers/tum_rating_reviews.py,
-- which replaces those copies on every run.
ALTER TABLE reviews
    ADD COLUMN IF NOT EXISTS tum_rating_review_id TEXT
    REFERENCES tum_rating_reviews(review_id) ON
DELETE
CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS reviews_tum_rating_review_idx
    ON reviews(tum_rating_review_id);

CREATE INDEX IF NOT EXISTS idx_reviews_course_id ON reviews(course_id);

-- Screenshots of official grade statistics uploaded by students. Someone (or a
-- later OCR step) reads the counts and adds them to the grade tables, then
-- sets the status to 'accepted' or 'rejected'.
CREATE TABLE IF NOT EXISTS grade_distribution_uploads
(
    upload_id
    BIGINT
    GENERATED
    BY
    DEFAULT AS
    IDENTITY
    PRIMARY
    KEY,
    course_id
    BIGINT
    NOT
    NULL
    REFERENCES
    courses
(
    course_id
) ON DELETE CASCADE,
    semester TEXT NOT NULL,
    exam_type TEXT NOT NULL CHECK
(
    exam_type
    IN
(
    'endterm',
    'retake'
)),
    file_name TEXT,
    content_type TEXT NOT NULL,
    image BYTEA NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK
(
    status
    IN
(
    'pending',
    'accepted',
    'rejected'
)),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
