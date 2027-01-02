"""TUMonline HTTP client and listing selection. The original CLI forwards to sync_tumonline."""

# retrieves data from tumonline (but does not store it yet in the db)
# data retrieved: all matching course listings for the selected semester, degree, and course type
# returns a structured object -> see @dataclass

from __future__ import annotations

from dataclasses import dataclass
import logging
import re
import sys
import time
from typing import Any, Mapping
from urllib.parse import urlencode

import requests
from requests.exceptions import RequestException

from course_compass.stale.tumonline_fields import obj, text


BASE = "https://campus.tum.de/tumonline"
REST_BASE = BASE + "/ee/rest/"
COURSES = "slc.tm.cp/student/courses"

# each degree program has multiple "versions" due to SPO changes
DEGREES = {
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

# reverse mapping to save the curriculum degrees mapping into db later
CURRICULUM_DEGREES = {}

for degree, curriculum_ids in DEGREES.items():
    for curriculum_id in curriculum_ids:
        CURRICULUM_DEGREES.setdefault(
            curriculum_id, set()
        ).add(degree)

LOG = logging.getLogger("tumonline")


class ApiError(Exception):
    """An API or transport failure, optionally with a concrete HTTP status."""

    def __init__(self, message: str, status_code: int | None = None):
        super().__init__(message)
        self.status_code = status_code


class Api:
    """Anonymous, rate-limited CAMPUSonline JSON client using requests.Session."""

    def __init__(self, client: requests.Session, delay: float = 0.8,
                 rest_base_url: str = REST_BASE):
        self.client = client
        self.delay = delay
        self.rest_base_url = rest_base_url.rstrip("/") + "/"
        self.last_request = 0.0

    def get(self, endpoint: str, params: Mapping[str, Any] | None = None) -> dict:
        for attempt in range(5):
            remaining = self.delay - (time.monotonic() - self.last_request)
            if remaining > 0:
                time.sleep(remaining)
            self.last_request = time.monotonic()
            url = self.rest_base_url + endpoint.lstrip("/")
            if params:
                # TUMonline's course filter uses literal '$' and ';'.
                url += "?" + urlencode(params, safe="$;=,")
            try:
                response = self.client.get(url, timeout=(10, 45),
                                           allow_redirects=True)
            except RequestException as exc:
                if attempt == 4:
                    raise ApiError(f"Network error at {endpoint}: {type(exc).__name__}: {exc}") from exc
                wait_s = min(45.0, 2.0 ** attempt * 3.0)
                LOG.warning("Network error at %s; retrying after %.1fs", endpoint, wait_s)
                time.sleep(wait_s)
                continue

            status = response.status_code
            if status in (401, 403):
                raise ApiError(f"HTTP {status} at {endpoint}: anonymous access not permitted", status)
            if status == 404:
                raise ApiError(f"HTTP 404 at {endpoint}: endpoint may not be enabled at TUM", status)
            if status in (429, 500, 502, 503, 504):
                if attempt == 4:
                    raise ApiError(f"HTTP {status} at {endpoint} after retries", status)
                wait_s = min(45.0, 2.0 ** attempt * 3.0)
                retry_after = response.headers.get("Retry-After", "")
                if retry_after.isdigit():
                    wait_s = max(wait_s, min(90.0, float(retry_after)))
                LOG.warning("HTTP %s at %s; retrying after %.1fs", status, endpoint, wait_s)
                time.sleep(wait_s)
                continue
            if not 200 <= status < 300:
                raise ApiError(f"HTTP {status} at {endpoint}", status)
            try:
                data = response.json()
            except ValueError as exc:
                ct = response.headers.get("Content-Type", "unknown")
                raise ApiError(
                    f"Expected JSON at {endpoint}, received {ct}. "
                    "An anonymous endpoint may return an HTML login page or XML; "
                    "check the endpoint and public API documentation."
                ) from exc
            if not isinstance(data, dict):
                raise ApiError(f"Unexpected non-object JSON at {endpoint}")
            return data
        raise AssertionError("Unreachable")


# TUMonline skips semester IDs 201 and 202.
def semester_to_term_id(semester: str) -> int:
    semester = semester.strip().upper()
    if semester.isdecimal() and len(semester) == 3:
        term_id = int(semester)
    else:
        match = re.fullmatch(r"(WS|SS|W|S)?\s*(\d{2}|\d{4})(?:/\d{2})?\s*(W|S)?", semester)
        if match is None or (match.group(1) is None) == (match.group(3) is None):
            raise ValueError(f"Invalid semester '{semester}'; use WS26/27, SS26 or term ID 207")
        season = (match.group(1) or match.group(3))[0]
        year = int(match.group(2)) % 100 + 2000
        raw_id = 199 + 2 * (year - 2023) if season == "W" else 198 + 2 * (year - 2023)
        term_id = raw_id + 2 if raw_id > 200 else raw_id
    if term_id <= 0 or term_id in (201, 202):
        raise ValueError(f"Invalid TUMonline semester ID: {term_id}")
    return term_id


def fetch_curriculum_versions(api: Api, term_id: int) -> list[dict]:
    data = api.get(f"slc.cm.cs.student/curricula/{term_id}", {"$language": "en"})
    resources = data.get("resource")
    if not isinstance(resources, list):
        raise ApiError("Curriculum response has no 'resource' array")
    versions = []
    for resource in resources:
        version = obj(obj(resource).get("content")).get("cmCurriculumVersionDto")
        if not isinstance(version, dict):
            continue
        versions.append({
            "id": str(version["id"]),
            "name_de": text(version.get("name"), "de") or "",
            "name_en": text(version.get("name"), "en") or "",
            "valid_from": version.get("validFrom"),
            "valid_until": version.get("validUntil"),
        })
    return versions

# retrieves degree programs (curriculum versions) from the API, filters them by name
# and then prints them in a sorted list
def print_degrees(api: Api, semester: str, search: str | None) -> None:
    versions = fetch_curriculum_versions(api, semester_to_term_id(semester))
    if search:
        needle = search.lower()
        versions = [v for v in versions
                    if needle in v["name_de"].lower() or needle in v["name_en"].lower()]
    for v in sorted(versions, key=lambda v: (v["name_de"], v["valid_from"] or "")):
        print(f'{v["id"]:>6}  {v["name_de"]}  (valid {v["valid_from"]} - {v["valid_until"] or "now"})')
    print(f"{len(versions)} curriculum versions", file=sys.stderr)


@dataclass
class Listings:
    courses: dict[int, dict]
    degrees: dict[int, set[str]]
    totals: dict[str, int | None]


def fetch_listings(api: Api, semester_id: int, course_limit: int | None = None,
                   curriculum_ids: list[str] | None = None,
                   course_types: set[str] | None = None) -> Listings:
    """Finish and check pagination across all selected curricula before any writes."""
    if course_limit is not None and course_limit <= 0:
        raise ValueError("course_limit must be positive")
    curriculum_ids = curriculum_ids or None
    page_size = 100
    totals: dict[str, int | None] = {}
    listings: dict[int, dict] = {}
    degrees: dict[int, set[str]] = {}
    listing_ids = listings.keys()

    for curriculum_id in (curriculum_ids or [None]):
        skip = 0
        page_count = 0
        expected_count = None
        seen_in_curriculum: set[int] = set()

        while True:
            if (
                curriculum_ids is None
                and course_limit is not None
                and len(listing_ids) >= course_limit
            ):
                break
            # A filtered page may include duplicates across curricula or types
            # we are not selecting, so retrieve full pages for those searches.
            batch_size = (page_size if curriculum_id is not None or course_types else
                          min(page_size, course_limit - len(listing_ids))
                          if course_limit is not None else page_size)
            course_filter = (f"curriculumVersionId-eq={curriculum_id};termId-eq={semester_id};"
                             if curriculum_id is not None else f"termId-eq={semester_id}")
            params: dict[str, Any] = {
                "$filter": course_filter, "$top": batch_size, "$skip": skip,
            }
            if curriculum_id is not None:
                params["$orderBy"] = "title=ascnf"
            listing = api.get(COURSES, params)
            rows = listing.get("courses")
            if not isinstance(rows, list):
                raise ApiError("Course-list response has no 'courses' array")
            if len(rows) > batch_size:
                LOG.warning("API returned %s courses despite $top=%s; keeping the first %s",
                            len(rows), batch_size, batch_size)
                rows = rows[:batch_size]
            total = listing.get("totalCount")
            if total is not None:
                try:
                    expected_count = int(total)
                except (TypeError, ValueError) as exc:
                    raise ApiError("Invalid totalCount in course listing") from exc

            page_ids: set[int] = set()
            new_rows: list[dict] = []
            matched_ids: set[int] = set()
            for item in rows:
                if not isinstance(item, dict) or item.get("id") is None:
                    raise ApiError("Course listing contained an invalid record")
                try:
                    cid = int(item["id"])
                except (TypeError, ValueError) as exc:
                    raise ApiError("Course listing contained an invalid course ID") from exc
                if cid in seen_in_curriculum or cid in page_ids:
                    raise ApiError(f"Duplicate course ID {cid}; pagination may be broken")
                page_ids.add(cid)
                actual_semester = obj(item.get("semesterDto")).get("id")
                if actual_semester is not None and int(actual_semester) != semester_id:
                    raise ApiError("Server did not apply the semester filter correctly")
                if course_types and obj(item.get("courseTypeDto")).get("key") not in course_types:
                    continue
                if cid in listing_ids:
                    matched_ids.add(cid)
                    continue
                if course_limit is None or len(listing_ids) + len(new_rows) < course_limit:
                    new_rows.append(item)
                    matched_ids.add(cid)

            for item in new_rows:
                listings[int(item["id"])] = item
            if curriculum_id is not None:
                for cid in matched_ids:
                    degrees.setdefault(cid, set()).update(CURRICULUM_DEGREES.get(str(curriculum_id), set()))

            seen_in_curriculum.update(page_ids)
            page_count += 1
            skip += len(rows)
            LOG.info("Curriculum %s, page %s: %s listings; %s distinct selected%s",
                     curriculum_id if curriculum_id is not None else "all",
                     page_count, len(rows), len(listing_ids),
                     f"; {expected_count} reported in this curriculum" if expected_count is not None else "")
            if not rows or (expected_count is not None and skip >= expected_count):
                break
            if (
                curriculum_ids is None
                and course_limit is not None
                and len(listing_ids) >= course_limit
            ):
                break
            if expected_count is None and len(rows) < batch_size:
                break

        totals[str(curriculum_id or "all")] = expected_count
        if expected_count is not None:
            limited = curriculum_id is None and course_limit is not None and len(listing_ids) >= course_limit
            if skip < expected_count and not limited:
                raise ApiError(f"Incomplete listing for curriculum {curriculum_id}: "
                               f"received {skip} of {expected_count} courses")
        if (
            curriculum_ids is None
            and course_limit is not None
            and len(listing_ids) >= course_limit
        ):
            break

    if not listing_ids and not curriculum_ids and not course_types:
        raise ApiError(f"No courses found for semester ID {semester_id}; check the ID")
    if not listing_ids:
        LOG.warning("No matching courses in semester %s", semester_id)
    return Listings(listings, degrees, totals)


def fetch_resource(api: Api, course_id: int, resource: str) -> dict:
    if resource == "detail":
        return api.get(f"{COURSES}/{course_id}")
    if resource == "curriculum":
        return api.get(f"slc.cm.curriculumposition/positions/{course_id}/course/allCurriculumPositions")
    if resource != "groups":
        raise ValueError(f"Unknown resource {resource}")

    base = "slc.tm.cp/student/courseGroups"
    data = api.get(f"{base}/firstGroups/{course_id}")
    groups = data.get("courseGroupDtos")
    if not isinstance(groups, list):
        raise ApiError(f"Invalid groups for {course_id}")
    total = data.get("totalCount")
    if total is not None and int(total) > len(groups):
        more = api.get(f"{base}/remainingGroups/{course_id}").get("courseGroupDtos")
        if not isinstance(more, list):
            raise ApiError(f"Invalid remaining groups for {course_id}")
        data = {**data, "courseGroupDtos": groups + more}
    return data


if __name__ == "__main__":
    from course_compass.stale.sync_tumonline import main

    sys.exit(main())
