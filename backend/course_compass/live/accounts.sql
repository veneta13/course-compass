-- ============================================================================
-- USER DATA
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS accounts;

CREATE TABLE IF NOT EXISTS accounts.users
(
    user_id
    BIGINT
    GENERATED
    BY
    DEFAULT AS
    IDENTITY
    PRIMARY
    KEY,
    username
    TEXT
    NOT
    NULL
    CHECK
(
    username
    ~
    '^[A-Za-z0-9_.-]{3,40}$'
),
    password_hash TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    profile_saved_at TIMESTAMPTZ,

    first_name TEXT NOT NULL DEFAULT '',
    last_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    github_user TEXT NOT NULL DEFAULT '',
    degree_program TEXT NOT NULL DEFAULT 'M.Sc. Informatics',
    faculty TEXT NOT NULL DEFAULT '',
    current_semester SMALLINT NOT NULL DEFAULT 1 CHECK
(
    current_semester
    BETWEEN
    1
    AND
    30
),
    target_graduation TEXT NOT NULL DEFAULT '',
    degree_ects SMALLINT NOT NULL DEFAULT 120 CHECK
(
    degree_ects >
    0
),
    specialization TEXT NOT NULL DEFAULT '',
    preferred_language TEXT NOT NULL DEFAULT 'English & German',
    time_commitment TEXT NOT NULL DEFAULT 'Full-time Study (0h external work)',

    -- Recommendation inputs
    interest_text TEXT NOT NULL DEFAULT '',
    target_ects SMALLINT CHECK
(
    target_ects >
    0
),
    language_pref TEXT NOT NULL DEFAULT 'any' CHECK
(
    language_pref
    IN
(
    'any',
    'english'
))
    );

ALTER TABLE accounts.users ADD COLUMN IF NOT EXISTS github_user TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS users_username_key ON accounts.users (lower (username));

-- Transcript and CV
CREATE TABLE IF NOT EXISTS accounts.user_documents
(
    user_id
    BIGINT
    NOT
    NULL
    REFERENCES
    accounts
    .
    users
(
    user_id
) ON DELETE CASCADE,
    document_key TEXT NOT NULL,
    file_name TEXT NOT NULL,
    size_bytes INTEGER CHECK
(
    size_bytes
    >=
    0
),
    kind TEXT CHECK
(
    kind
    IN
(
    'transcript',
    'cv'
)),
    description TEXT,
    PRIMARY KEY
(
    user_id,
    document_key
)
    );

-- Courses the student passed
CREATE TABLE IF NOT EXISTS accounts.user_completed_courses
(
    user_id
    BIGINT
    NOT
    NULL
    REFERENCES
    accounts
    .
    users
(
    user_id
) ON DELETE CASCADE,
    module_id TEXT NOT NULL,
    name TEXT NOT NULL,
    ects NUMERIC
(
    4,
    1
) NOT NULL DEFAULT 0 CHECK
(
    ects
    >=
    0
),
    grade NUMERIC
(
    2,
    1
) CHECK
(
    grade
    BETWEEN
    1.0
    AND
    5.0
),
    semester TEXT,
    course_type TEXT,
    exam_style TEXT,
    source_document TEXT,
    position SMALLINT NOT NULL,
    PRIMARY KEY
(
    user_id,
    module_id
),
    FOREIGN KEY
(
    user_id,
    source_document
)
    REFERENCES accounts.user_documents
(
    user_id,
    document_key
) ON DELETE CASCADE
    );

CREATE TABLE IF NOT EXISTS accounts.user_skills
(
    user_id
    BIGINT
    NOT
    NULL
    REFERENCES
    accounts
    .
    users
(
    user_id
) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK
(
    btrim
(
    name
) <> ''),
    level TEXT,
    source_document TEXT,
    position SMALLINT NOT NULL,
    PRIMARY KEY
(
    user_id,
    name
),
    FOREIGN KEY
(
    user_id,
    source_document
)
    REFERENCES accounts.user_documents
(
    user_id,
    document_key
) ON DELETE CASCADE
    );

CREATE UNIQUE INDEX IF NOT EXISTS user_skills_name_key ON accounts.user_skills (user_id, lower (name));

-- Weekly fixed slots (job, sports)
CREATE TABLE IF NOT EXISTS accounts.user_commitments
(
    commitment_id
    BIGINT
    GENERATED
    BY
    DEFAULT AS
    IDENTITY
    PRIMARY
    KEY,
    user_id
    BIGINT
    NOT
    NULL
    REFERENCES
    accounts
    .
    users
(
    user_id
) ON DELETE CASCADE,
    label TEXT NOT NULL CHECK
(
    btrim
(
    label
) <> ''),
    day TEXT NOT NULL CHECK
(
    day
    IN
(
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun'
)),
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    CHECK
(
    end_time >
    start_time
)
    );

CREATE INDEX IF NOT EXISTS user_commitments_user_idx ON accounts.user_commitments (user_id);

-- "What matters most?": how much each part of the recommender's score counts.
-- Only levels other than "normal" are stored; a missing term is "normal".
CREATE TABLE IF NOT EXISTS accounts.user_priorities
(
    user_id BIGINT NOT NULL REFERENCES accounts.users (user_id) ON DELETE CASCADE,
    term TEXT NOT NULL CHECK (term IN ('interest', 'format', 'readiness', 'grades', 'workload', 'rating')),
    level TEXT NOT NULL CHECK (level IN ('not_important', 'important', 'top')),
    PRIMARY KEY (user_id, term)
);

-- Courses in the student's semester plan.
CREATE TABLE IF NOT EXISTS accounts.user_plan_courses
(
    user_id
    BIGINT
    NOT
    NULL
    REFERENCES
    accounts
    .
    users
(
    user_id
) ON DELETE CASCADE,
    course_id BIGINT NOT NULL REFERENCES public.courses
(
    course_id
) ON DELETE CASCADE,
    position SMALLINT NOT NULL,
    added_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY
(
    user_id,
    course_id
)
    );

CREATE INDEX IF NOT EXISTS user_plan_courses_course_idx ON accounts.user_plan_courses (course_id);

-- Login sessions. The cookie holds a random token; only its SHA-256 is stored,
-- so a leaked table can't be used to log in.
CREATE TABLE IF NOT EXISTS accounts.sessions
(
    token_hash
    TEXT
    PRIMARY
    KEY,
    user_id
    BIGINT
    NOT
    NULL
    REFERENCES
    accounts
    .
    users
(
    user_id
) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL
    );

CREATE INDEX IF NOT EXISTS sessions_user_idx ON accounts.sessions (user_id);
