"""Command-line coordination of the TUMonline client and database importer."""
from __future__ import annotations

import argparse
import json
import logging
import os
import sys

import psycopg
import requests
from dotenv import load_dotenv

from .importers import tumonline as store
from .scrapers.tumonline import (DEGREES, Api, ApiError, fetch_listings, fetch_resource,
                                print_degrees, semester_to_term_id)

LOG = logging.getLogger("tumonline")


def harvest(api: Api, db: psycopg.Connection, semester_id: int,
            course_limit: int | None = None, curriculum_ids: list[str] | None = None,
            course_types: set[str] | None = None) -> dict:
    batch = fetch_listings(api, semester_id, course_limit, curriculum_ids, course_types)
    pending = store.save_listings(db, semester_id, batch.courses, batch.degrees)
    successful = dict.fromkeys(store.RESOURCES, 0)
    failures = 0
    blocked: set[str] = set()
    skipped = 0
    for count, (cid, resources) in enumerate(pending.items(), 1):
        for name in resources:
            if name in blocked:
                skipped += 1
                continue
            try:
                payload = fetch_resource(api, cid, name)
                store.save_resource(db, cid, semester_id, name, payload)
                successful[name] += 1
            except (ApiError, ValueError, TypeError) as exc:
                store.save_error(db, cid, name, exc)
                failures += 1
                if isinstance(exc, ApiError) and exc.status_code in (401, 403):
                    blocked.add(name)
                LOG.warning("Course %s %s unavailable: %s", cid, name, exc)
        if count % 25 == 0 or count == len(pending):
            LOG.info("Processed %s/%s courses", count, len(pending))

    # Curriculum totals can count the same offering more than once.
    reported = list(batch.totals.values())
    return {
        "semester_id": semester_id,
        "requested_course_limit": course_limit,
        "listings_retrieved": len(batch.courses),
        "api_reported_listings": sum(reported) if None not in reported else None,
        "totals_by_curriculum": batch.totals,
        "new_resource_requests_completed": sum(successful.values()),
        "resource_updates": successful,
        "restricted_resources": sorted(blocked),
        "skipped_restricted": skipped,
        "recorded_fetch_errors": failures,
    }


def prompt_semester_id() -> int:
    """Every execution requires a fresh, positive semester ID."""
    while True:
        try:
            answer = input("Enter TUMonline semester ID: ").strip()
        except EOFError as exc:
            raise ValueError("An interactive terminal is required to enter a semester ID") from exc
        try:
            semester_id = int(answer)
        except ValueError:
            semester_id = 0
        if semester_id > 0:
            return semester_id
        print("Please enter a positive numeric semester ID (for example 207).")


def prompt_course_limit() -> int | None:
    """Ask for a positive maximum, or allow Enter to import the entire semester."""
    while True:
        try:
            answer = input("How many courses to import? (Enter for all): ").strip()
        except EOFError as exc:
            raise ValueError("An interactive terminal is required to choose a course count") from exc
        if not answer:
            return None
        try:
            limit = int(answer)
        except ValueError:
            limit = 0
        if limit > 0:
            return limit
        print("Please enter a positive whole number (for example 3000), or press Enter for all.")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Import TUMonline courses into PostgreSQL, optionally filtered by degree and semester")
    sub = parser.add_subparsers(dest="command")

    degrees = sub.add_parser("degrees", help="Search curriculum version IDs (no database write)")
    degrees.add_argument("--search", help="Substring of the German or English degree name")
    degrees.add_argument("--semester", default="WS26/27", help="Semester to list curricula for")

    courses = sub.add_parser("courses", help="Import selected courses into PostgreSQL")
    courses.add_argument("--degree", action="append", choices=DEGREES.keys(),
                         help="Degree to import (repeatable)")
    courses.add_argument("--curriculum", action="append", type=int,
                         help="Curriculum version ID (repeatable; see 'degrees')")
    courses.add_argument("--semester", action="append", required=True,
                         help="WS26/27, SS26 or term ID 207 (repeatable)")
    courses.add_argument("--types", help="Comma-separated course types, e.g. VO,VI; default all")
    courses.add_argument("--limit", type=int, help="Maximum distinct courses per semester; default all")

    repair = sub.add_parser("repair", help="Preview missing fields recoverable from stored JSON")
    repair.add_argument("--semester", required=True, help="One semester, e.g. WS26/27 or 207")
    repair.add_argument("--apply", action="store_true", help="Fill NULL metadata fields in the selected semester")

    return parser.parse_args(argv)


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    args = parse_args()
    try:
        if args.command == "degrees":
            with requests.Session() as session:
                session.headers.update({"Accept": "application/json"})
                print_degrees(Api(session), args.semester, args.search)
            return 0

        load_dotenv()
        database_url = os.environ.get("DATABASE_URL")
        if not database_url:
            raise ValueError("Set DATABASE_URL in the environment or .env for imports and repairs.")
        if args.command == "repair":
            term = semester_to_term_id(args.semester)
            with psycopg.connect(database_url, autocommit=True) as db:
                store.check_schema(db)
                print(json.dumps(store.repair_metadata(db, term, apply=args.apply), indent=2))
            return 0

        if args.command == "courses":
            semester_ids = list(dict.fromkeys(semester_to_term_id(s) for s in args.semester))
            curriculum_ids = [str(c) for c in args.curriculum or []]
            for degree in args.degree or []:
                curriculum_ids.extend(DEGREES[degree])
            curriculum_ids = list(dict.fromkeys(curriculum_ids))
            course_limit = args.limit
            if course_limit is not None and course_limit <= 0:
                raise ValueError("--limit must be a positive integer")
            course_types = ({t.strip().upper() for t in args.types.split(",") if t.strip()}
                            if args.types else None)
            if args.types and not course_types:
                raise ValueError("--types must specify at least one course type")
        else:
            # Preserve the original behavior when started without a subcommand.
            semester_ids = [prompt_semester_id()]
            course_limit = prompt_course_limit()
            curriculum_ids = []
            course_types = None

        with psycopg.connect(database_url, autocommit=True) as db:
            store.check_schema(db)
            with requests.Session() as session:
                session.headers.update({
                    "Accept": "application/json",
                    "User-Agent": "TUMonlinePublicCourseArchive/1.0 (educational catalog importer)",
                })
                api = Api(session)
                results = [harvest(api, db, semester_id, course_limit,
                                   curriculum_ids or None, course_types)
                           for semester_id in semester_ids]
        print("\nPostgreSQL import summary:")
        for result in results:
            print(json.dumps(result, ensure_ascii=False, indent=2))
        return 2 if any(r["recorded_fetch_errors"] or not r["listings_retrieved"] for r in results) else 0
    except (ApiError, ValueError, psycopg.Error) as exc:
        LOG.error("Import failed: %s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
