import asyncio

import pytest

from course_compass.recommender.compare import broken_rules, expected_items, summarize, table
from course_compass.recommender.llm_recommender import (
    SHORTLIST_SIZE, Picks, course_line, find_course, one_shot, shortlist, student_text,
)
from course_compass.recommender.models import Student
from helpers import make_item, unit

MONDAY = [{"day": "Mon", "start": "10:00", "end": "12:00"}]
JOB = {"label": "Job", "day": "Mon", "start": "08:00", "end": "17:00"}


class FakeLLM:
    """Answers with the given titles and remembers what it was asked."""

    def __init__(self, titles):
        self.titles = titles

    def embed(self, texts):
        return [unit(1, 0) for _ in texts]

    def extract(self, system, user, schema, **options):
        self.system, self.user = system, user
        return Picks.model_construct(titles=self.titles)


def test_course_line():
    item = make_item("IN2064", title="Machine Learning", assessment="Written exam", slots=MONDAY)
    assert course_line(item) == "- Machine Learning (IN2064, EN, Written exam)"
    assert course_line(item, details=True) == "- Machine Learning (IN2064, EN, Written exam, Mon 10:00-12:00)\nA course."


def test_student_text_mentions_commitments_only_with_course_times():
    profile = {"interest_text": "Databases", "language_pref": "english", "priorities": {"grades": "top"},
               "completed_courses": [{"name": "Algorithms", "grade": 1.3}], "commitments": [JOB]}
    text = student_text(profile)
    assert "Databases" in text and "Algorithms (1.3)" in text and "good grades: top priority" in text
    assert "Job" not in text
    assert "Job Mon 08:00-17:00" in student_text(profile, times=True)


def test_find_course():
    ml, db = make_item("IN2064", title="Machine Learning"), make_item("IN0008", title="Fundamentals of Databases")
    assert find_course("machine learning", [db, ml]) is ml
    assert find_course("- Machine Learning (IN2064, EN, Written exam)", [db, ml]) is ml
    assert find_course("Fundamentals of Database", [db, ml]) is db
    assert find_course("Master Seminar: Machine Learning (EN)", [db, ml]) is ml
    assert find_course("Data Systems (IN0008, EN) (IN0008)", [db, ml]) is db
    assert find_course("Quantum Cooking (IN9999)", [db, ml]) is None


def test_one_shot_counts_unknown_and_repeated_titles():
    items = [make_item("IN1", title="Algorithms"), make_item("IN2", title="Databases")]
    result = asyncio.run(one_shot(items, {}, FakeLLM(["Databases", "Quantum Cooking", "Databases", "Algorithms"])))
    assert [item.item_id for item in result["picks"]] == ["IN2", "IN1"]
    assert (result["unknown"], result["repeated"]) == (["Quantum Cooking"], 1)


def test_shortlist_has_only_allowed_and_closest_courses():
    close = [make_item(f"IN{n}", title=f"Close {n}", embedding=unit(1, n / 1000)) for n in range(SHORTLIST_SIZE)]
    far = make_item("FAR", title="Far away", embedding=unit(0, 1))
    passed = make_item("PASSED", title="Passed", embedding=unit(1, 0))
    llm = FakeLLM(["Close 0", "Far away"])
    result = asyncio.run(shortlist([far, passed, *close], {"interest_text": "x"}, Student(passed_codes={"PASSED"}), llm))
    assert "Far away" not in llm.system and "Passed" not in llm.system
    assert [i.item_id for i in result["picks"]] == ["IN0"] and result["unknown"] == ["Far away"]


def test_broken_rules():
    student = Student(passed_codes={"IN1"}, english_only=True, commitments=[JOB])
    assert broken_rules(make_item("IN1", languages=["DE"], slots=MONDAY), student) == ["already passed", "not in English", "clash"]
    assert broken_rules(make_item("IN2"), student) == []


def test_expected_items_skip_what_cant_be_recommended():
    items = [make_item("IN1"), make_item("IN2"), make_item("IN3", languages=["DE"])]
    student = Student(passed_codes={"IN2"}, english_only=True)
    assert expected_items(["IN1", "IN1", "IN2", "IN3", "IN2107"], items, student) == ["IN1"]


def _run(ids, expected, **extra):
    picks = [{"item_id": i, "title": i, "broken": []} for i in ids]
    return {"seconds": 10, "picks": picks, "unknown": [], "repeated": 0, "expected": expected} | extra


def test_summary():
    ten = [f"IN{n}" for n in range(10)]
    results = {
        "a": {"scoring": _run(ten, ["IN1", "IN99"]), "scoring_shuffled": _run(ten[:5] + ["X"], [])},
        "b": {"scoring": _run(ten[:9], [], unknown=["Made up"])},
    }
    s = summarize(results, "scoring")
    assert (s["profiles"], s["with_expected"], s["shuffled"], s["different_courses"]) == (2, 1, 1, 10)
    assert (s["found"], s["any_found"], s["mistakes"], s["same"]) == pytest.approx((0.5, 1.0, 0.5, 0.5))
    assert "| Expected modules in the top 10 | 50% |" in table(results, "test-model")


def test_shuffled_gives_the_llm_the_same_courses_in_another_order():
    items = [make_item(f"IN{n}", title=f"Course {n}") for n in range(20)]
    llm = FakeLLM(["Course 3"])
    prompts = []
    for shuffled in (False, True):
        asyncio.run(one_shot(items, {}, llm, shuffled=shuffled))
        prompts.append([line for line in llm.system.splitlines() if line.startswith("- Course ")])
    assert prompts[0] != prompts[1] and sorted(prompts[0]) == sorted(prompts[1])
