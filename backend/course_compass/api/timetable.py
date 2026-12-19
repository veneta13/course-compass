from __future__ import annotations

import json
from collections import Counter, defaultdict
from typing import Iterable

from ..recommender import config
from ..recommender.items import ALTERNATIVE_GROUP_TYPES, TYPE_NAMES, WEEKDAYS, sort_slots

MAX_SESSIONS = 12


def _load(groups_json) -> dict:
    if isinstance(groups_json, str):
        return json.loads(groups_json)
    return groups_json or {}


def _clean(text: str | None) -> str | None:
    text = " ".join((text or "").split())
    return text or None


def _appointments(groups_json) -> list[dict]:
    """Confirmed appointments, once each, tagged with their group.

    An appointment shared by all groups (interGroupFlag 'J') is listed under
    every group; it is kept once, with group None.
    """
    groups = [g for g in _load(groups_json).get("courseGroupDtos", []) if g.get("appointmentDtos")]
    seen: set = set()
    out = []
    for group in groups:
        for app in group["appointmentDtos"]:
            if app.get("appointmentStatusType") == "CANCELLED" or app.get("id") in seen:
                continue
            seen.add(app.get("id"))
            start = (app.get("timestampFrom") or {}).get("value") or ""
            end = (app.get("timestampTo") or {}).get("value") or ""
            if len(start) < 16:
                continue
            shared = len(groups) == 1 or app.get("interGroupFlag") == "J"
            out.append({
                "date": start[:10],
                "day": WEEKDAYS.get((app.get("weekday") or {}).get("key")),
                "start": start[11:16],
                "end": end[11:16] or None,
                "room": _clean(app.get("resourceName")),
                "note": _clean(app.get("comment")),
                "group": None if shared else _clean(group.get("name")),
            })
    return out


def _most_common(values: Iterable) -> str | None:
    counts = Counter(v for v in values if v)
    return counts.most_common(1)[0][0] if counts else None


def _weekly(apps: list[dict]) -> tuple[list[dict], list[dict]]:
    """(weekly slots with their room, appointments that aren't part of one)."""
    by_slot: dict = defaultdict(list)
    for app in apps:
        if app["day"] and app["end"]:
            by_slot[(app["day"], app["start"], app["end"])].append(app)
    weekly = {key: group for key, group in by_slot.items() if len(group) >= config.MIN_WEEKLY_REPEATS}
    slots = sort_slots({"day": d, "start": s, "end": e} for d, s, e in weekly)
    for slot in slots:
        slot["room"] = _most_common(a["room"] for a in weekly[(slot["day"], slot["start"], slot["end"])])
    in_slot = {id(a) for group in weekly.values() for a in group}
    return slots, [a for a in apps if id(a) not in in_slot]


def _session(app: dict) -> dict:
    return {k: app[k] for k in ("date", "day", "start", "end", "room", "note", "group")}


def course_offering(rows: Iterable[tuple[str | None, object]], lecturer: str | None) -> dict:
    """Offering of a course made of one or more TUMonline courses.

    `rows` are (course_type, groups_json) pairs, e.g. a lecture and its exercise.
    """
    schedule: list[dict] = []
    options: list[dict] = []
    loose: list[dict] = []
    group_loose: list[dict] = []  # one-off dates of single groups
    all_apps: list[dict] = []

    for course_type, groups_json in rows:
        apps = _appointments(groups_json)
        all_apps += apps
        alternative = course_type in ALTERNATIVE_GROUP_TYPES
        type_name = TYPE_NAMES.get(course_type or "", course_type)

        shared_slots, shared_rest = _weekly([a for a in apps if a["group"] is None])
        loose += shared_rest
        if alternative and shared_slots:
            # A single tutorial group is still a separate, optional appointment.
            options.append({"group": type_name, "slots": shared_slots})
        else:
            schedule += shared_slots

        by_group: dict = defaultdict(list)
        for app in apps:
            if app["group"] is not None:
                by_group[app["group"]].append(app)
        for name, group_apps in by_group.items():
            slots, rest = _weekly(group_apps)
            if slots:
                options.append({"group": name, "slots": slots})
            else:
                group_loose += rest

    if not schedule and not options and not loose:
        loose = group_loose
    loose.sort(key=lambda a: (a["date"], a["start"]))
    sessions, seen = [], set()
    for app in loose:
        key = (app["date"], app["start"], app["end"], app["room"], app["group"])
        if key not in seen:
            seen.add(key)
            sessions.append(_session(app))

    dates = sorted(a["date"] for a in all_apps)
    rooms = [s["room"] for s in schedule] or [a["room"] for a in all_apps]
    return {
        "schedule": sorted(schedule, key=lambda s: (list(WEEKDAYS.values()).index(s["day"]), s["start"])),
        "group_options": options,
        "sessions": sessions[:MAX_SESSIONS],
        "sessions_total": len(sessions),
        "period": {"start": dates[0], "end": dates[-1]} if dates else None,
        "room": _most_common(rooms),
        "lecturer": lecturer,
    }
