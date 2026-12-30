# Our recommender compared with a plain LLM

Could we have asked an LLM instead of building a scoring? We gave 46 test profiles to three recommenders, each
recommending 10 courses:

- **Our recommender:** rules, embeddings and a weighted score. The LLM only reads the student's text.
- **Shortlist + LLM:** embeddings find the 30 courses closest to the student's text, and the LLM picks 10 from them.
- **One-shot LLM:** one prompt with the titles of all courses of the degree and the profile. The LLM picks 10.

All three use the same data and the same local model, qwen2.5:3b.

## Results

| | Our recommender | Shortlist + LLM | One-shot LLM |
|---|---|---|---|
| Expected modules in the top 10 | 62% | 33% | 26% |
| Profiles with at least one expected module | 73% | 45% | 36% |
| Mistakes per 10 recommendations | 0.3 | 1.8 | 3.7 |
| Same courses when the list is in another order | does not depend on it | 54% | 2% |
| Seconds per request (median, MacBook with M1 and 8 GB) | 7 | 34 | 19 |

Picking 10 courses at random would find about 4% of the expected modules.

We had looked at 22 of the profiles while tuning our ranking. On the other 24, the picture is the same: 75% for our
recommender, 34% for the shortlist and 31% for the one-shot LLM.

## What we saw

- **The one-shot LLM copies the start of the list.** 75% of its picks come from the first 10% of the alphabetical list
  ("Advanced ..."), whatever the student writes. With the list in another order it recommends other courses.
- **It breaks rules and repeats itself.** Over all profiles it recommended 15 courses the student had already passed and
  13 that aren't taught in English although the student wanted that. 38 picks aren't in the list and 75 are repeated.
  For one student, six of the ten were the same invented course, "Advanced Database Management".
- **A shortlist helps, but our scoring is still better.** With only 30 courses, already filtered by our rules, the LLM
  makes about half as many mistakes. It still ignores course times and repeats courses.
- **An LLM can get stuck.** One request repeated itself for an hour until we limited the length of the answer.
- **Reasons are not reliable.** In a first trial we also asked the LLM for a reason per course. Often it described
  another course than the one it had picked. The reasons of our recommender come from the score itself.

## Limits

- qwen2.5:3b is a small model, chosen because it runs on a laptop with 8 GB. A larger model would probably do better.
- The expected modules were chosen by topic. A fitting course that isn't on the list counts as not found, and only 33
  profiles have expected modules that are offered this semester.
- The one-shot prompt has no course times, because it would get too long. 34 of its mistakes are clashes with the
  student's fixed commitments, which it couldn't know. Without clashes it makes 3.1 mistakes per 10 recommendations, the
  shortlist 1.2 and our recommender none.
- The clashes of our recommender are on purpose: it ranks such courses lower and shows a warning instead of hiding them.
- The order test used 5 profiles. A repeated run can differ slightly: 3 of 34 repeated requests gave another list.

## Run it again

```bash
python -m course_compass.recommender.compare
```

This takes about an hour on a laptop. To try a larger model, set `REC_CHAT_MODEL`, e.g. `REC_CHAT_MODEL=llama3.1:8b`.
Every model gets its own files here: `<model>.json` with every recommendation and `<model>.md` with the table.
