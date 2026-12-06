# Grade distributions

Exam results come from the [TUM Info API](https://mykolamor.github.io/tum_info/api/description) and are stored in the `tum_info_courses`, `tum_info_grade_distributions` and `tum_info_grade_counts` tables. TUM Info names courses by module code, not by TUMonline course id, so they are linked to `courses` separately (see [Linking exams to courses](#linking-exams-to-courses)).

## Running the import

After [setting up the project](../README.md#getting-started), run:

```
python -m course_compass.stale.importers.grade_distributions
```

The import reads `courses.json` with a single request. You can run it again at any time: it updates existing rows and adds new ones, and an exam removed from the API stays in the table. If a run fails, nothing is saved.

Import the TUMonline courses first, so the exams can be linked to them. Running the grade import again later adds links for courses imported since.

## How results are stored

- **Courses:** each exam belongs to a row in `tum_info_courses`, keyed by `course_code`, the TUM module number such as `IN2227`. A new code gets a row with its name. Existing rows aren't changed.
- **Semesters:** winter semesters use the year they start in, so the API's `2023WS` (WS 2023/24) is stored as year `2023` and semester `WS2023`.
- **One row per exam:** each course, semester and exam type (`endterm` or `retake`) gets its own row in `tum_info_grade_distributions`, so a student who sat both exams appears in both rows. An exam with no results gets no row.

| `grade` in the API | Stored as |
|---|---|
| `1.0` to `5.0`, including in-between grades such as `1.4` | A row in `tum_info_grade_counts`, unchanged |
| `6.0` (no-show) | `no_show_count` |
| `7.0` (passed without a grade), `8.0` (failed without a grade) | `ungraded_passed`, `ungraded_failed` |

An unknown grade or semester stops the import with an error, so no data is lost silently.

## Linking exams to courses

| Table / view | Contents |
|---|---|
| `tum_info_candidate_course_matches` (view) | Possible links: the TUMonline course number equals the TUM Info code. Always up to date, never verified |
| `course_tum_info_matches` | Stored links, each `candidate`, `verified` or `rejected`. The import adds a `candidate` when the course number equals the code or the English title contains it, and leaves existing rows alone |

The API uses every link from both that isn't marked `rejected`. To drop a wrong match, set its status:

```sql
INSERT INTO course_tum_info_matches (course_id, course_code, status)
VALUES (950945730, 'IN2227', 'rejected')
ON CONFLICT (course_id, course_code) DO UPDATE SET status = 'rejected';
```

## Reading grade bands and averages

For charts, query the `tum_info_grade_distribution_bands` view. It adds up `tum_info_grade_counts` for each exam:

| Column | Grades included |
|---|---|
| `very_good` | 1.0 to 1.5 |
| `good` | 1.6 to 2.5 |
| `satisfactory` | 2.6 to 3.5 |
| `sufficient` | 3.6 to 4.0 |
| `failed` | 4.1 to 5.0 |
| `average_grade` | 1.0 to 5.0 |
| `average_passed` | 1.0 to 4.0 |

The view also has `no_show_count`, `ungraded_passed` and `ungraded_failed`. Averages leave them out, and are `NULL` for an exam with no real grades.

```sql
SELECT year, semester, exam_type, very_good, good, satisfactory, sufficient, failed,
       average_grade, average_passed
FROM tum_info_grade_distribution_bands
WHERE course_code = 'IN2227'
ORDER BY year, semester, exam_type;
```
