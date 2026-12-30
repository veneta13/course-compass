"""Settings for the recommender.

The weights and thresholds are starting points. Tune them with test profiles
rather than by feel.
"""
import os

from dotenv import load_dotenv

load_dotenv()

# Ollama models, overridable in .env. qwen2.5:3b runs well on 8 GB of RAM;
# llama3.1:8b categorizes a bit better but needs 16 GB to be usable.
EMBED_MODEL = os.getenv("REC_EMBED_MODEL", "bge-m3")
CHAT_MODEL = os.getenv("REC_CHAT_MODEL", "qwen2.5:3b")
OLLAMA_HOST = os.getenv("OLLAMA_HOST")  # None means http://localhost:11434

# The terms of the score and their default weights (they add up to 1).
# Workload and rating are out of the score: only 16 of 605 Master Informatics
# courses have student reviews, mostly one each. Give them a weight again once
# there is enough data, and show them in the "What matters most?" control.
TERMS = ("interest", "format", "readiness", "grades", "workload", "rating")
DEFAULT_WEIGHTS = {
    "interest": 0.55,
    "format": 0.20,
    "readiness": 0.15,
    "grades": 0.10,
    "workload": 0.0,
    "rating": 0.0,
}

# From this interest score on, a course is on topic. Below it, the whole score
# shrinks in proportion, so a course on another subject can't make up for that
# with its exam format or grades.
ON_TOPIC = 0.75

# A student's priority for a term multiplies its default weight.
PRIORITY_LEVELS = ("not_important", "normal", "important", "top")
PRIORITY_MULTIPLIERS = {"not_important": 0.0, "normal": 1.0, "important": 2.0, "top": 5.0}

# Priorities come from the "What matters most?" control. qwen2.5:3b misreads
# them in free text (e.g. "interest: not important" for a text full of topics),
# so its reading is ignored. A bigger model could turn this back on.
PRIORITIES_FROM_TEXT = os.getenv("REC_PRIORITIES_FROM_TEXT", "false").lower() == "true"

# Value used when a course has no data for a term, so missing data neither
# helps nor hurts.
NEUTRAL = 0.5

# Subtracted from the score when a course clashes with a fixed commitment.
CLASH_PENALTY = 0.15

# A module code shared by at least this many courses is an umbrella module,
# such as IN2106 (Master's practical course) or IN2107 (Master's seminar).
# Each of its courses is recommended on its own.
UMBRELLA_MIN_COURSES = 6

# Umbrella modules whose places are assigned through the TUM matching system.
MATCHING_MODULES = {"IN0012", "IN0014", "IN2106", "IN2107"}

# Similarity at which a passed module or skill covers a prerequisite topic when
# the rules in matching.py don't decide it (cosine similarity of bge-m3
# embeddings). On six test students, 0.75 to 0.78 gave the fewest mistakes.
PREREQ_MATCH_THRESHOLD = 0.75

# Courses with a shorter description can't be compared with the student's
# interests (a bare title like "German as a Foreign Language" matches
# anything containing "language"), so they get the median interest.
MIN_DESCRIPTION_FOR_INTEREST = 100

# TUMonline descriptions shorter than this are completed with the text from
# the module handbook.
SHORT_DESCRIPTION = 300

# Readiness per prerequisite topic. A module passed with 1.0 counts 1 and with
# 4.0 counts 0.5, in a straight line between them. A skill or a module without
# a grade counts 1, a topic that isn't covered counts 0.
READINESS_MET = 1.0
READINESS_BARELY_PASSED = 0.5
READINESS_MISSING = 0.0
# From this grade on, the student is told to refresh the topic.
WEAK_GRADE = 3.5

# Grade statistics: use the latest endterm exams, and pull small exams
# toward the average of all courses as if they had this many extra students.
RECENT_EXAMS = 4
GRADE_PRIOR_STUDENTS = 30

# Ratings: pull the average toward the overall mean as if there were this
# many extra ratings (Bayesian average).
RATING_PRIOR_COUNT = 5

# Workload score per review category.
WORKLOAD_SCORES = {"light": 1.0, "medium": 0.6, "heavy": 0.2}

# Weekly time slots: an appointment must repeat at least this often.
MIN_WEEKLY_REPEATS = 3

# Curriculum version IDs per degree key. Copied from DEGREES in
# stale/scrapers/tumonline.py: keep the two in sync.
DEGREE_CURRICULA = {
    "bachelor-informatics": ["5440", "5371", "4998", "4748", "4591", "4283", "1304"],
    "master-informatics": ["5217", "4731", "4594", "4271", "2612"],
    "master-dea": ["4733", "4567"],
    "master-information-systems": ["4997", "404", "4368", "4716", "4734", "4918", "5013"],
    "master-mathematics": ["5244", "4852", "4407"],
    "bachelor-information-systems": ["5441", "4999", "4750"],
    "bachelor-games-engineering": ["5218", "4749"],
    "master-games-engineering": ["5219", "4732"],
    "bachelor-bioinformatics": ["5028", "4638", "4359", "403"],
    "master-rci": ["5271", "5120", "4827"],
    "master-cse": ["5001", "4637", "4286", "4022"],
}
