"""Pure TUMonline response parsers. Shared by the HTTP and persistence layers."""

# for parsing and attribute resolution
# resolves conflicts and overwritten details

from __future__ import annotations

import json
from typing import Any, Iterable, NamedTuple


def obj(x: Any) -> dict:
    return x if isinstance(x, dict) else {}


def text(value: Any, lang: str | None = None) -> str | None:
    """Extract one language from the CAMPUSonline langdata DTO."""
    # if already a string, no need to reformat
    if isinstance(value, str):
        return value or None
    if not isinstance(value, dict):
        return None
    # extract list of translations
    translations = obj(value.get("translations")).get("translation", [])
    if isinstance(translations, dict):
        translations = [translations]
    # find the language
    if lang:
        for tr in translations or []:
            if isinstance(tr, dict) and tr.get("lang", "").lower() == lang:
                return tr.get("value") or None
    # return to default value if language unavailable
    return value.get("value") or None


def number_value(course: dict) -> str | None:
    cn = course.get("courseNumber")
    if isinstance(cn, dict):
        return cn.get("courseNumber") or cn.get("databaseValue")
    return str(cn) if cn is not None else None


def get_sws(course: dict) -> str | None:
    # SWS stored in courseNormConfigs
    # SST = SWS, ECTS indicates total workload
    configs = course.get("courseNormConfigs") or []
    for config in configs:
        if isinstance(config, dict) and config.get("key") == "SST":
            return str(config.get("value", "")) or None
    return None


def get_lecturers(course: dict) -> str | None:
    names = []
    for item in course.get("lectureships") or []:
        iden = obj(obj(item).get("identityLibDto"))
        name = " ".join(filter(None, [iden.get("firstName"), iden.get("lastName")])).strip()
        if name and name not in names:
            names.append(name)
    return "; ".join(names) or None


def get_languages(course: dict) -> str | None:
    values = []
    for item in course.get("courseLanguageDtos") or []:
        lang = obj(obj(item).get("languageDto"))
        label = lang.get("key") or text(lang.get("name"))
        if label and label not in values:
            values.append(str(label))
    return ", ".join(values) or None


def pg_text(value: Any) -> str | None:
    """Flatten irregular fields to PostgreSQL TEXT-compatible values.

    Preserve nested objects as JSON strings; store full records separately as JSONB.
    """
    if value is None:
        return None
    if isinstance(value, (dict, list, tuple)):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return str(value)


def iter_langdata(prefix: str, value: Any) -> Iterable[tuple[str, str, str]]:
    if isinstance(value, dict):
        tr = obj(value.get("translations")).get("translation", [])
        if isinstance(tr, dict):
            tr = [tr]
        # Translation values are sometimes HTML; preserve their original content.
        if tr or value.get("coType") == "model-core.lib.model.langdata":
            found = False
            for entry in tr or []:
                if isinstance(entry, dict) and entry.get("value") is not None:
                    found = True
                    yield (prefix, str(entry.get("lang") or "und"), str(entry["value"]))
            if not found and value.get("value") is not None:
                yield (prefix, "und", str(value["value"]))
            return
        for key, sub in value.items():
            if key not in ("translations", "coType"):
                yield from iter_langdata(f"{prefix}.{key}" if prefix else key, sub)


class Metadata(NamedTuple):
    organisation: str | None
    lecturers: str | None
    languages: str | None
    examination_method: str | None


def metadata(course: dict) -> Metadata:
    org = obj(course.get("organisationResponsibleDto"))
    return Metadata(
        pg_text(text(org.get("name")) or org.get("identificationName")),
        get_lecturers(course),
        get_languages(course),
        pg_text(text(course.get("examinationMethodName"))),
    )


def resolve_metadata(listing: dict, detail_course: dict, stored: Metadata) -> Metadata:
    """An omitted value is not a request to delete a previously recorded value."""
    return Metadata(*(d or l or old for d, l, old in zip(metadata(detail_course), metadata(listing), stored)))


def parse_detail(payload: dict, course_id: int, semester_id: int) -> dict:
    resources = obj(payload).get("resource")
    if not isinstance(resources, list) or not resources:
        raise ValueError(f"Missing detail resource for {course_id}")
    detail = obj(obj(obj(resources[0]).get("content")).get("cpCourseDetailDto"))
    course = obj(detail.get("cpCourseDto"))
    if str(course.get("id")) != str(course_id):
        raise ValueError(f"Missing or mismatched course ID for detail {course_id}")
    term = obj(course.get("semesterDto")).get("id")
    if term is not None and str(term) != str(semester_id):
        raise ValueError(f"Detail {course_id} belongs to semester {term}, expected {semester_id}")
    return detail
