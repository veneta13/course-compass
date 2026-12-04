"""Validation of saved profiles (api/user_data.py). No database needed."""
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from course_compass.api import current_user
from course_compass.api.user_data import Profile


def profile(**overrides):
    values = dict(
        first_name="Ada",
        documents=[{"id": "t.pdf-1", "name": "t.pdf", "kind": "transcript"}],
        completed_courses=[{"module_id": "IN2064", "name": "ML", "ects": 8, "grade": 1.3, "source": "t.pdf-1"}],
        skills=[{"name": "Python", "source": "t.pdf-1"}],
        commitments=[{"label": "Job", "day": "Mon", "start": "09:00", "end": "13:00"}],
    )
    values.update(overrides)
    return Profile(**values)


def test_valid_profile():
    p = profile()
    assert p.completed_courses[0].grade == 1.3
    assert p.language_pref == "any"


def test_grade_is_rounded_to_one_decimal():
    p = profile(completed_courses=[{"module_id": "X", "name": "X", "grade": 1.33}])
    assert p.completed_courses[0].grade == 1.3


@pytest.mark.parametrize("grade", [0.7, 5.1])
def test_grade_out_of_range(grade):
    with pytest.raises(ValidationError):
        profile(completed_courses=[{"module_id": "X", "name": "X", "grade": grade}])


def test_source_must_be_a_document():
    with pytest.raises(ValidationError, match="not one of the profile's documents"):
        profile(documents=[])


def test_skills_are_unique_ignoring_case():
    with pytest.raises(ValidationError, match="listed twice"):
        profile(skills=[{"name": "Python"}, {"name": " python "}])


def test_completed_courses_are_unique():
    course = {"module_id": "IN2064", "name": "ML"}
    with pytest.raises(ValidationError, match="listed twice"):
        profile(completed_courses=[course, course])


@pytest.mark.parametrize("start, end", [("13:00", "09:00"), ("09:00", "09:00"), ("9:00", "13:00"), ("24:00", "25:00")])
def test_bad_commitment_times(start, end):
    with pytest.raises(ValidationError):
        profile(commitments=[{"label": "Job", "day": "Mon", "start": start, "end": end}])


def test_unknown_language_pref():
    with pytest.raises(ValidationError):
        profile(language_pref="french")


def test_configured_username(monkeypatch):
    monkeypatch.setenv("COURSE_COMPASS_USER", "  ada.l ")
    assert current_user.configured_username() == "ada.l"
    monkeypatch.delenv("COURSE_COMPASS_USER")
    assert current_user.configured_username() == current_user.DEFAULT_USERNAME
    monkeypatch.setenv("COURSE_COMPASS_USER", "no spaces allowed")
    with pytest.raises(HTTPException):
        current_user.configured_username()
