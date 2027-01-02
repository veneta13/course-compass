# Course Compass

Course Compass keeps information about TUM courses in a PostgreSQL database: course details, degree programs, semester offerings, student reviews and exam grades.

## Getting started

You need Python 3.10 or newer and a running PostgreSQL server. The frontend also needs Node.js, and the recommender and the transcript reader need [Ollama](#recommender).

**Quick setup:** `python setup_dev.py` does every step below: the virtual environment, `.env`, the database with the recommender data, the Ollama models and `npm install`. Run it again after a pull to bring everything up to date. `python setup_dev.py --reset-db` also reloads the course dump and keeps profiles and plans. `--help` lists the options for skipping steps. The manual steps follow.

1. Create a virtual environment and install the project:

   ```
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -e '.[dev]'
   ```

   `[dev]` adds pytest. Run the tests with `pytest`.

2. Copy `.env.example` to `.env` and set your database connection in `DATABASE_URL`.

3. Fill the database. Either restore the shared dump, or create the tables and import the data yourself.

   **Restore the dump (quickest).** `database/dumps/tum_courses_with_grades.dump` contains the TUMonline courses of winter semester 2026/27 for ten degree programs, plus the TUM Info grade statistics, the tum-rating.de student reviews and the module ECTS. Restore it into a new, empty database:

   ```
   createdb course_compass
   pg_restore --no-owner --no-privileges -d course_compass database/dumps/tum_courses_with_grades.dump
   ```

   The exam types and the module handbook descriptions aren't in the dump. Add them once, also after updating from an older version:

   ```
   python -m course_compass.live.setup_db
   python -m course_compass.stale.importers.tum_modules
   ```

   If you already have a `course_compass` database from before 23 November, it has an older schema. Restore into a database with a new name instead, and use that name in `DATABASE_URL`.

   **Or create the tables and import yourself.**

   ```
   python -m course_compass.live.setup_db
   ```

   Then run the imports below. Running `setup_db` again is safe: it adds new tables and indexes and updates views, but doesn't change tables that already exist.

## Importing data

Run the imports after the setup steps above, from the repository root. Set `DATABASE_URL` for TUMonline imports.
The existing `course_compass.stale.scrapers.tumonline` command remains available. To preview missing TUMonline
fields recoverable from saved JSON without contacting TUMonline, run
`python -m course_compass.stale.sync_tumonline repair --semester 207`. See the scraper documentation for details.

| Data | Command | Details |
|---|---|---|
| TUMonline courses | `python -m course_compass.stale.sync_tumonline courses --degree master-informatics --semester WS26/27` | [Docs](backend/course_compass/stale/scrapers/README.md) |
| Grade distributions | `python -m course_compass.stale.importers.grade_distributions` | [Docs](docs/grade-distributions.md) |
| tum-rating reviews | `python -m course_compass.stale.importers.tum_rating_reviews` | Reads `database/scraped/tum_rating/details.jsonl` from `python -m course_compass.stale.scrapers.tum_rating --only-rated`; see [Database schema](docs/database-schema.md#tum-rating-reviews). Also copies the reviews of matched courses into `reviews`. |
| Module ECTS, exam types and descriptions | `python -m course_compass.stale.importers.tum_modules` | Reads `database/scraped/tum_modules/modules.jsonl` from `python -m course_compass.stale.scrapers.tum_modules` (the TUM module handbook; TUMonline puts these on modules, not courses). Run it after importing courses, then rebuild the recommender. |

## Backend API

The frontend talks to a FastAPI app in `backend`. It needs the database from [Getting started](#getting-started); restoring `database/dumps/tum_courses_with_grades.dump` is enough.

1. Install the project with the extra for reading transcripts:

   ```
   pip install -e ".[documents]"
   ```

2. Add the review, upload and user tables to the database. This is safe to run again:

   ```
   python -m course_compass.live.setup_db
   ```

3. Start the API on port 8000:

   ```
   uvicorn course_compass.api.app:app --reload --port 8000
   ```

The backend stores each student's profile and plan in the database, behind a login. Create an account on the login page, or give an existing account (such as `student` from `accounts.dump`) a password:

```
python -m course_compass.api.auth set-password student
```

Run `python -m course_compass.live.setup_db` once after updating, so new tables such as `accounts.sessions` and `accounts.user_priorities` exist. Behind HTTPS, set `COURSE_COMPASS_SECURE_COOKIES=true` in `.env`.

Uploading a transcript or CV also needs Ollama with `llama3.1:8b`; see [Transcript & CV Reader](#transcript--cv-reader). Recommendations need the [recommender](#recommender) set up and answer `503` while Ollama isn't running. [Frontend API contract](docs/frontend-api.md) lists every route.

## Frontend

The web user interface is built with React, Vite, and Tailwind CSS.

Install the dependencies once:

```bash
cd frontend
npm install
```

Then start it in one of two modes:

| Command | Data | Use it for |
|---|---|---|
| `npm run dev` | The FastAPI backend at `http://localhost:8000`, through the Vite proxy at `/api` | Real use and backend development |
| `npm run demo` | Invented courses and a sample student from `frontend/src/demo` | Presentations and UI work without a backend |

Demo mode shows a "Demo mode" banner and keeps its saved state separate from normal runs. A normal build doesn't include any demo data.

To create a production build, run `npm run build`, or `npm run build:demo` for a demo build.

Every request the frontend makes, with the JSON it expects, is listed in [Frontend API contract](docs/frontend-api.md).

## Project structure

```
docs/                   Documentation
frontend/               React + Vite + Tailwind CSS web interface
    src/api/            The only place that talks to the backend
    src/demo/           Demo fixtures and mock backend (npm run demo)
    src/pages/          One component per screen
backend/course_compass/
    api/                FastAPI app the frontend talks to, plus the transcript reader
    live/               The database the app uses now
        database.py     Database connection pool
        schema.sql      Tables, indexes and views
        accounts.sql    User data: profiles and plans (schema accounts)
        setup_db.py     Creates the database and applies the schema
    stale/              Run once to fill the database
        scrapers/       Fetch data from TUMonline, tum-rating and the module handbook
        importers/      Load scraped or downloaded data into the database
    recommender/        Ranks and explains courses for a student
database/
    dumps/              pg_dump files to restore the database
    scraped/            Raw scraper output that the importers read
```

See [Database schema](docs/database-schema.md) for how the tables relate to each other.

## User data

Profiles and plans are in the `accounts` schema of the same database; see [Database schema](docs/database-schema.md#user-data). Restoring a course dump into a new database doesn't bring them along. To keep them, dump them first and restore them after `setup_db`:

```
pg_dump --data-only -n accounts -Fc -f accounts.dump course_compass
pg_restore --data-only -d course_compass_new accounts.dump
```

## Recommender

The recommender ranks the courses of a degree for one student profile and explains each result. It uses two local models through Ollama.

1. Install Ollama and download the models (about 3 GB):

   ```bash
   brew install ollama && brew services start ollama     # macOS
   curl -fsSL https://ollama.com/install.sh | sh         # Linux
   ollama pull bge-m3
   ollama pull qwen2.5:3b
   ```

2. Load the recommender's prepared data. It belongs to the shared course dump from [Getting started](#getting-started):

   ```bash
   gunzip -c database/dumps/recommender.sql.gz | psql -q -d course_compass > /dev/null
   ```

   After a new import, prepare the data yourself instead:

   ```bash
   python -m course_compass.recommender build                                # ~10 s, no Ollama needed
   python -m course_compass.recommender enrich --embeddings-only             # ~3 min
   python -m course_compass.recommender enrich --degree master-informatics   # ~75 min, can be stopped and resumed
   ```

3. Try it in the terminal:

   ```bash
   python -m course_compass.recommender try --degree master-informatics --interests "NLP and large language models"
   ```

How to call it from an endpoint, how the score works, which models to use on which machine, and what data it still waits for: [Recommender](backend/course_compass/recommender/README.md).

## Transcript & CV Reader

Local API that extracts structured information from academic transcripts and CVs using Ollama.

## Setup

```bash
# 1. Install Ollama and pull a model
curl -fsSL https://ollama.com/install.sh | sh
ollama pull llama3.1:8b

# 2. Create virtual environment
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[documents]"

# 3. Run the API
uvicorn course_compass.api.transcript_reader:app --reload
```

Then open http://127.0.0.1:8000/ to upload a PDF.
