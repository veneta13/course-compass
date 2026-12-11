import json

import pytest

from course_compass.api.documents import to_parsed_document


def course(name, code=None, grade=None, credits=None):
    return {"name": name, "code": code, "grade": grade, "credits": credits}


def test_transcript_modules_reach_the_profile():
    result = to_parsed_document("transcript", {
        "taken_courses": [course("Grundlagen: Datenbanken", "IN0008", "1,3", "6 ECTS"), course("Ingenieurpraxis")],
        "interests": ["databases"],
    })
    assert result["kind"] == "transcript" and result["interests"] == ["databases"]
    first, second = result["modules"]
    assert (first["module_id"], first["name"], first["grade"], first["ects"]) == ("IN0008", "Grundlagen: Datenbanken", 1.3, 6.0)
    assert (second["module_id"], second["grade"], second["ects"]) == ("transcript-2", None, 0)


def test_failed_and_repeated_modules():
    result = to_parsed_document("transcript", {"taken_courses": [
        course("Analysis", "MA0902", "5,0", 8), course("Analysis", "MA0902", "3,3", 8),
        course("Analysis", "MA0902", "3,3", 8), course("Physics", "PH0001", "4.7", 6)]})
    assert [(m["module_id"], m["grade"]) for m in result["modules"]] == [("MA0902", 3.3)]


def test_the_reader_is_asked_for_the_fields_we_read():
    pytest.importorskip("pdfplumber")  # only installed with the "documents" extra
    from course_compass.api.transcript_reader import build_prompt

    prompt = build_prompt("", "transcript")
    template = json.loads(prompt[prompt.index("{"):prompt.rindex("}") + 1])
    assert set(template["taken_courses"][0]) == {"name", "code", "grade", "credits"}
    assert {"skills", "interests"} <= set(template)
