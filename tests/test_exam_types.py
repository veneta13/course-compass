"""Reading the exam type from the module handbook (stale/importers/exam_types.py)."""
import pytest

from course_compass.recommender.items import assessment_label
from course_compass.stale.importers.exam_types import exam_type, module_exam_type


@pytest.mark.parametrize("text, expected", [
    # Sentences from the handbook, shortened
    ("Die Prüfungsleistung wird in Form einer 90-minütigen Klausur erbracht.", "Written exam"),
    ("The assessment is by means of a written exam of 90 minutes.", "Written exam"),
    ("Students are assessed by means of a written 120 - 180 minutes exam consisting of exercises.", "Written exam"),
    ("The examination is taken in oral form (20 minutes).", "Oral exam"),
    ("<p>Es findet eine m&uuml;ndliche Pr&uuml;fung von etwa 40 Minuten Dauer statt.</p>", "Oral exam"),
    ("Type of Assessment: project work (10-20 pages) per student", "Project work"),
    ("Project work (pass/fail): including presentation (30 min) and written report.", "Project work"),
    ("Type of examination: Scientific paper (consisting of a written part (7-14 pages) and a talk)", "Coursework"),
    ("Die Prüfungsleistungen werden in Form von (Portfolio-) Prüfungsaufgaben erbracht.", "Coursework"),
    ("The module is assessed through an oral exam and a project component.", "Oral exam and project work"),
    ("Depending on course size either oral exam (20 min.) or 60 min. written exam.", "Written exam or oral exam"),
    ("Siehe englischsprachige Modulbeschreibung", None),
    ("", None),
    (None, None),
])
def test_exam_type(text, expected):
    assert exam_type(text) == expected


def test_heading_beats_words_in_the_description():
    assert exam_type("Prüfungsart: Klausur (75 Minuten) Die Prüfungsleistung behandelt Projektszenarien.") == "Written exam"
    assert exam_type("Prüfungsart: mündlich Einzelgespräche überprüfen Kenntnisse in Projektphasen.") == "Oral exam"


def test_content_of_the_exam_is_not_a_second_part():
    text = "The exam is a written test of 90 minutes. Small projects and reports are discussed in the questions."
    assert exam_type(text) == "Written exam"


def test_later_sentence_counts_when_it_gives_a_share_of_the_grade():
    start = "Written test of 60 minutes at the end of the course."
    assert exam_type(f"{start} The projects count 50% of the final grade.") == "Written exam and project work"
    assert exam_type(f"{start} At least 75% of the homework gives a grade bonus.") == "Written exam"


def test_ungraded_and_optional_parts_are_ignored():
    assert exam_type("Eine Klausur (Prüfungsleistung) und eine Übungsleistung (Studienleistung).") == "Written exam"
    assert exam_type("The assessment is a final exam (75min) and optional bonus project work.") == "Written exam"
    assert exam_type("A written test of 90 minutes. In case of few participants, an oral exam.") == "Written exam"


def test_german_text_first_then_english():
    assert module_exam_type("Klausur, 90 Minuten", "Oral exam") == "Written exam"
    assert module_exam_type("Siehe englische Beschreibung", "Oral exam, 20 minutes") == "Oral exam"


@pytest.mark.parametrize("label, kind", [
    ("Written exam", "written_exam"), ("Oral exam", "oral_exam"), ("Project work", "project"),
    ("Coursework", "coursework"), ("Written exam or oral exam", "mixed"), ("Oral exam and project work", "mixed"),
])
def test_recommender_understands_every_label(label, kind):
    assert assessment_label(label) == kind
