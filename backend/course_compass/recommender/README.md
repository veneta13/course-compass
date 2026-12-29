# Recommender

Ranks the courses of a degree for one student and explains each result. The LLM turns text into structured data; a fixed
formula does the ranking, so the same profile always gets the same ranking.

## Set it up

You need the database from [Getting started](../../../README.md#getting-started) (the restored dump is enough) and
Ollama.

1. **Install Ollama and the two models:**

   ```bash
   brew install ollama && brew services start ollama     # macOS
   curl -fsSL https://ollama.com/install.sh | sh         # Linux
   ollama pull bge-m3          # embeddings, 1.2 GB
   ollama pull qwen2.5:3b      # reads text, 1.9 GB
   ```

2. **Load the prepared data.** `database/dumps/recommender.sql.gz` contains the recommender's tables for the shared
   course dump: embeddings for all 868 items of the ten degrees, and course categories for Master Informatics.

   ```bash
   gunzip -c database/dumps/recommender.sql.gz | psql -q -d course_compass > /dev/null
   ```

   Use your database's name instead of `course_compass`. Loading it again replaces the tables. If `psql` reports
   `invalid command \restrict`, it's older than August 2025; the data still loads.

   **Or prepare the data yourself**, which is needed after a new import:

   ```bash
   python -m course_compass.recommender build                                  # items, ~10 s, no Ollama needed
   python -m course_compass.recommender enrich --embeddings-only               # all courses, ~3 min
   python -m course_compass.recommender enrich --degree master-informatics     # categories, ~9 s per course
   ```

   `build` creates the tables `rec_items` and `rec_item_degrees`. Categorizing all ~520 Master Informatics courses takes
   about 75 minutes on an M1 MacBook Air. You can stop it and start it again: courses that are done are skipped. Without
   the categories, interest matching works, but the prerequisite check and the format preferences don't.

3. **Try it:**

   ```bash
   python -m course_compass.recommender try --degree master-informatics \
       --interests "I want to learn about NLP and large language models, ideally with a project"
   python -m course_compass.recommender try --degree master-informatics --priority grades=top
   python -m course_compass.recommender try --degree master-informatics --transcript my_courses.json --english
   ```

   `--transcript` takes a JSON list of completed courses in the `completed_courses` format
   of [frontend-api.md](../../../docs/frontend-api.md). `--json` prints the full response.

After each import, run `build` and `enrich` again; both keep the work for courses that haven't changed. Then update the
shared file, so the others can load it instead:

```bash
pg_dump --clean --if-exists --no-owner --no-privileges -t rec_items -t rec_item_degrees course_compass \
    | gzip -9 > database/dumps/recommender.sql.gz
```

### Models

| Setting in `.env` | Default                  | Used for                                                                                         |
|-------------------|--------------------------|--------------------------------------------------------------------------------------------------|
| `REC_EMBED_MODEL` | `bge-m3`                 | Embeddings of course descriptions, interests and transcript modules. Handles German and English. |
| `REC_CHAT_MODEL`  | `qwen2.5:3b`             | Reading the student's text and categorizing courses                                              |
| `OLLAMA_HOST`     | `http://localhost:11434` | Where Ollama runs                                                                                |

On a machine with 16 GB of RAM or more, `REC_CHAT_MODEL=llama3.1:8b` gives somewhat better categories. With 8 GB it
doesn't fit into GPU memory and runs at under 1 word per second.

### When something goes wrong

| Message or symptom                            | What to do                                                                                                                    |
|-----------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| `Ollama isn't running`                        | `brew services start ollama` (macOS), start the Ollama app (Windows), or `ollama serve`                                       |
| `The Ollama model '…' isn't downloaded`       | `ollama pull <model>`                                                                                                         |
| `No courses for degree '…'`                   | Run `build`, and check that `DATABASE_URL` points at the database with the courses                                            |
| The first answer for a new text takes 10–30 s | Expected: the model reads the text once, then it's cached. A running `enrich` makes it slower, because requests wait in line. |

## Use it from an endpoint

```python
from course_compass.recommender import recommend, match_course, profile_insights, UnknownDegree, UnknownCourse

await recommend(pool, profile, "master-informatics")                  # POST /api/recommendations
await match_course(pool, "951006995", profile, "master-informatics")  # POST /api/courses/{course_id}/match
await profile_insights(profile)                                       # POST /api/profile/insights
```

- `pool` is the asyncpg pool from `course_compass.live.database`.
- `profile` is the `ProfilePayload` from [frontend-api.md](../../../docs/frontend-api.md). Its
  `"priorities": {"grades": "top"}` (levels: `not_important`, `normal`, `important`, `top`) come from the "What matters
  most?" control; a term that isn't listed is `normal`.
- The degree is a key such as `master-informatics`; all keys are in `config.DEGREE_CURRICULA`. The frontend sends it as
  `degree_id`.
- The results have the JSON shapes of frontend-api.md, plus `item_id`, `module_code`, `tumonline_course_ids` and
  `score_details` (each term's score and weight).
- The API turns `UnknownDegree` and `UnknownCourse` into 404 responses, and `LLMUnavailable` into 503.

`course_id` in a result is the item's main TUMonline course (usually the lecture), the same ID the catalog and course
pages use. `item_id` is the recommender's own ID: the module code (`IN2390`), or for a single course of an umbrella
module the umbrella code plus its TUMonline ID (`IN2107-950945730`).

## How it works

1. **Items.** A module's lecture and exercise are one item. A module code that many unrelated courses share (IN2106,
   IN2107, …) is an umbrella; each of its courses is its own item.
2. **Student.** The LLM reads the free text: topics and format preferences. The transcript gives passed modules and
   grades. Priorities come from the "What matters most?" control.
3. **Filters.** Removes modules already passed, and courses not taught in English if the student asked for English only.
4. **Score.** Four terms from 0 to 1, combined as a weighted average:

   | Term      | Measures                                                                                       | Default weight |
   |-----------|------------------------------------------------------------------------------------------------|----------------|
   | interest  | best match between a student topic and the course description (embeddings)                     | 0.55           |
   | format    | share of stated preferences the course meets: project vs. exam, math, programming              | 0.20           |
   | readiness | prerequisite topics covered by passed modules (grade 1.0 counts 1, 4.0 counts 0.5) or skills (1) | 0.15           |
   | grades    | pass rate and average grade of the last endterm exams, small exams pulled to the average       | 0.10           |

   The student's priorities multiply the weights: not important ×0, normal ×1, important ×2, top priority ×5. A term the
   student gave no input for (e.g. no transcript) gets weight 0. A course without data for a term gets the neutral 0.5;
   for interest, a course without a description gets the median. If everything is marked not important, the default
   weights are used.

   A course on another subject can't make up for that with its exam format or grades: below an interest of 0.75, the
   whole score shrinks in proportion (0.75 → ×1, 0.375 → ×0.5). This doesn't apply if the student named no interests or
   marked them not important. A clash with a fixed commitment subtracts 0.15.
5. **Explanation.** Reasons and cautions come from rules, so they always match the numbers.
6. **Semester plan.** Picks courses from the top of the list that don't clash, up to the ECTS target.

All weights and thresholds are in [config.py](config.py).

### Prerequisites

The LLM reads up to six prerequisite topics from a course description. [matching.py](matching.py) decides whether a
passed module or skill covers a topic:

1. A topic that names a programming language needs that language: only Java covers "Java".
2. Any language or programming module covers general programming: Python covers "coding experience".
3. The same words count: the skill PyTorch covers "Deep Learning Frameworks (PyTorch, …)".
4. Other names for the same subject count: Git covers "version control", "Betriebssysteme" covers "operating systems".
   If a common name isn't recognized, add it to `SYNONYMS`.
5. Anything else needs a similarity of 0.75. It compares core names, so "Basic knowledge of statistics" counts as
   "statistics".

If several modules or skills cover a topic, the best one counts, so adding one never lowers the readiness.

As a check, the topics of two made-up students were judged by hand before the rules ran on them: 31 of 904 were wrong,
compared with 128 when only the similarity of the full names decided.

The database stores the embeddings of the topics' core names. After a change to `core_name`, compute them again (about a
minute) and update the shared file as described under [Set it up](#set-it-up):

```bash
psql -d course_compass -c "UPDATE rec_items SET prereq_embeddings = NULL"
python -m course_compass.recommender enrich --degree master-informatics
```

## Comparison with a plain LLM

[llm_recommender.py](llm_recommender.py) has two recommenders that leave the choice to the LLM. The app doesn't use them;
they show what our scoring adds:

- **One-shot:** one prompt with the title of every course and the student's profile.
- **Shortlist + LLM:** embeddings find the 30 courses closest to the student's text, and the LLM picks from those with
  their descriptions.

[compare.py](compare.py) runs both and our recommender on the 50 test profiles in `tests/data`. It needs Ollama and
takes a while; an interrupted run continues where it stopped. Results: [docs/llm-comparison](../../../docs/llm-comparison/README.md).

```bash
python -m course_compass.recommender.compare
```

## Current limits

| Topic                     | Status                                                                                                                                                                                                                                              |
|---------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Semesters                 | Only the newest semester in the database (Winter 2026/27 in the dump). `build --semester <id>` picks another one.                                                                                                                                   |
| ECTS and assessment types | Both come from the module handbook (`course_module_ects` and `course_module_exams`, joined in `COURSES_SQL` in [items.py](items.py)). 488 of the 520 Master Informatics items have an official exam type; for the others the format term uses the LLM's reading of the description. |
| Workload and rating       | Not part of the score. Only 16 of the 605 Master Informatics courses have student reviews, mostly one each, so a score would rest on single opinions. The code is still there: give both a weight in `DEFAULT_WEIGHTS` once there is enough data, and let `build` read `reviews`. The API fills `rating` and `workload` in the response from `reviews`, so the cards still show them. |
| Priorities from the text  | Switched off: the 3B model misread them, e.g. "interest: not important" for "I am interested in databases and distributed systems". The "What matters most?" control sets them instead. With a bigger model, `REC_PRIORITIES_FROM_TEXT=true` reads them from the text again, and the control overrides that reading. |
| Speed                     | Reading a new text takes 10–30 s on an M1 MacBook Air with `qwen2.5:3b`.                                                                                                                                                                            |

## Notes for the frontend

- `review_summary` is always `null` for now; the frontend handles that.
- `ects` is `null` for courses whose module isn't in the handbook, and `workload` until reviews report it.
- `profile_insights` calls the LLM for every new text. Asking only when the student has finished typing (a button, or
  when the text field loses focus) avoids a queue of half-typed texts.

## Tests

```bash
pytest
```
