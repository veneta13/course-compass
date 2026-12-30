from course_compass.stale.importers.tum_modules import module_texts, plain_text
from course_compass.stale.scrapers.tum_modules import is_complete, record


def test_module_texts_prefer_english():
    module = {"content": "Datenbanken", "content_en": "Databases", "outcome": "SQL schreiben", "outcome_en": " ",
              "precondition": None, "precondition_en": "Programming"}
    assert module_texts(module) == ("Databases\n\nSQL schreiben", "Programming")


def test_plain_text_drops_html():
    assert plain_text("<p>1. Waves<br /> 1.1 Light &amp; sound</p>\r\n<p>2. Optics</p>") == "1. Waves\n1.1 Light & sound\n\n2. Optics"
    assert plain_text("time complexity O(n) if a < b") == "time complexity O(n) if a < b"


def test_module_without_texts():
    assert module_texts({"content": None, "content_en": ""}) == (None, None)


def test_modules_without_content_are_fetched_again():
    assert not is_complete({"module_code": "IN0008", "found": True, "exam": "Klausur"})
    assert is_complete(record("IN0008", {"module_exam": "Klausur"}))
    assert is_complete(record("XX0000", None))
