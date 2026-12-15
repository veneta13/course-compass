import asyncio

import pytest

from course_compass.recommender import config, profile
from course_compass.recommender.profile import Understanding, build_student, insights, learning_style


def test_nothing_mentioned_means_all_normal():
    assert Understanding().priority_levels() == {t: "normal" for t in config.TERMS}


def test_only_cares_about_grades():
    levels = Understanding(only_cares_about="good_grades", not_important=["subjects"]).priority_levels()
    assert levels["grades"] == "top"
    assert all(level == "not_important" for t, level in levels.items() if t != "grades")


def test_mentioned_aspects_get_their_level():
    levels = Understanding(most_important=["low_workload"], also_important=["good_grades"],
                           not_important=["student_reviews"]).priority_levels()
    assert levels == {"interest": "normal", "format": "normal", "readiness": "normal",
                      "grades": "important", "workload": "top", "rating": "not_important"}


def test_learning_style_needs_enough_grades():
    hands = [{"exam_style": "project", "grade": 1.3}, {"exam_style": "seminar", "grade": 1.0}]
    written = [{"exam_style": "written", "grade": 2.3}, {"exam_style": "written", "grade": 2.0}]
    style = learning_style(hands + written)
    assert style["prefers_hands_on"] is True
    assert learning_style(hands) is None


@pytest.fixture
def text_says_grades_matter_most(monkeypatch):
    """The LLM's reading of the text, without calling Ollama."""
    monkeypatch.setattr(profile, "understand", lambda text, llm: Understanding(most_important=["good_grades"]))


def student_for(payload):
    return asyncio.run(build_student(payload, llm=object(), embed=False))


def test_priorities_come_from_the_control(text_says_grades_matter_most):
    student = student_for({"interest_text": "Good grades matter most.", "priorities": {"workload": "top"}})
    assert student.priorities == {t: "normal" for t in config.TERMS} | {"workload": "top"}


def test_text_priorities_can_be_switched_back_on(text_says_grades_matter_most, monkeypatch):
    monkeypatch.setattr(config, "PRIORITIES_FROM_TEXT", True)
    student = student_for({"interest_text": "Good grades matter most.", "priorities": {"workload": "top"}})
    assert student.priorities["grades"] == "top"
    assert student.priorities["workload"] == "top"


def test_unknown_priorities_are_ignored():
    student = student_for({"priorities": {"grades": "very", "fun": "top"}})
    assert student.priorities == {t: "normal" for t in config.TERMS}


def test_control_priorities_are_not_shown_as_understood(text_says_grades_matter_most):
    payload = {"interest_text": "Good grades matter most.", "priorities": {"grades": "top"}}
    assert not any("priority" in c.lower() for c in insights(student_for(payload), payload)["constraints"])
