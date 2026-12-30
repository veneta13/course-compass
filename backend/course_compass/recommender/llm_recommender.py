"""Two recommenders that leave the choice to the LLM, to compare with our scoring (see compare.py).

The app doesn't use them.

    one_shot   One prompt with the title of every course and the student's profile.
    shortlist  Embeddings find the 30 courses closest to the student's text; the
               LLM then picks from those, with their descriptions.
"""
from __future__ import annotations

import asyncio
import difflib
import random
import re
from typing import Annotated

import numpy as np
from pydantic import BaseModel, Field, ValidationError

from .llm import OllamaLLM
from .models import Item, Student
from .service import exclusion

PICKS = 10
SHORTLIST_SIZE = 30
SHORTLIST_DESCRIPTION = 300  # characters per course
# Context sizes in tokens. Ollama cuts longer prompts without a warning; all
# 520 titles of Master Informatics need about 13,000.
ONE_SHOT_CONTEXT = 18_000
SHORTLIST_CONTEXT = 8_192
# Limits for the answer: small models sometimes repeat themselves without end.
MAX_TITLE = 160  # characters; the longest title has 139
MAX_ANSWER = 1_500  # tokens
# How similar an answer must be to a title to count as that course.
SAME_TITLE = 0.85

LEVEL_TEXT = {"not_important": "not important", "important": "important", "top": "top priority"}
TERM_TEXT = {"interest": "their interests", "format": "how the course is taught and graded",
             "readiness": "having the background the course expects", "grades": "good grades",
             "workload": "low workload", "rating": "good student reviews"}


class Picks(BaseModel):
    titles: list[Annotated[str, Field(max_length=MAX_TITLE)]] = Field(min_length=PICKS, max_length=PICKS)


SYSTEM_PROMPT = f"""You recommend university courses for next semester. Pick the {PICKS} courses from the list that fit the student best, best one first.

Rules:
- Answer with the course titles exactly as they are in the list, each at most once.
- Never pick a course the student has already passed.
- If the student wants courses in English, never pick a course that isn't taught in English.
- Respect what the student writes about topics, exams, projects, math and programming.

Courses:
"""


def course_line(item: Item, *, details: bool = False) -> str:
    """'- Machine Learning (IN2064, EN, Written exam)', with details also the times and the description."""
    facts = [item.module_code, "/".join(item.languages) or None, item.assessment]
    if details:
        facts += [f"{s['day']} {s['start']}-{s['end']}" for s in item.slots]
    line = f"- {item.title} ({', '.join(f for f in facts if f)})"
    if details and item.description:
        line += f"\n{' '.join(item.description.split())[:SHORTLIST_DESCRIPTION]}"
    return line


def student_text(profile: dict, *, times: bool = False) -> str:
    """The profile as the LLM reads it. Fixed commitments only if the list has course times (`times`)."""
    passed = [c["name"] + (f" ({c['grade']})" if c.get("grade") else "") for c in profile.get("completed_courses") or []]
    priorities = [f"{TERM_TEXT[t]}: {LEVEL_TEXT[level]}" for t, level in (profile.get("priorities") or {}).items()
                  if t in TERM_TEXT and level in LEVEL_TEXT]
    busy = [f"{c['label']} {c['day']} {c['start']}-{c['end']}" for c in profile.get("commitments") or []]
    lines = [
        f"The student writes: {(profile.get('interest_text') or '').strip() or '(nothing)'}",
        f"Already passed, with grades (1.0 is best): {', '.join(passed) or 'nothing yet'}",
        f"Skills: {', '.join(profile.get('skills') or []) or 'none given'}",
        "Wants only courses taught in English." if profile.get("language_pref") == "english" else "Any language is fine.",
    ]
    if priorities:
        lines.append(f"What matters to them: {'; '.join(priorities)}")
    if busy and times:
        lines.append(f"Busy every week, no course at these times: {', '.join(busy)}")
    return "\n".join(lines)


def _key(title: str) -> str:
    return re.sub(r"[^a-z0-9äöüß+]+", " ", title.lower()).strip()


def find_course(answer: str, items: list[Item]) -> Item | None:
    """The course the LLM means, or None if it isn't in the list.

    Small models often copy more of the line than the title, or change it, so
    this is generous: the title, a similar one, a title inside the answer, or
    else the module code.
    """
    line = answer.strip().removeprefix("- ")
    titles = {_key(i.title): i for i in reversed(items)}
    for text in (line, line.rsplit(" (", 1)[0]):
        if _key(text) in titles:
            return titles[_key(text)]
    if close := difflib.get_close_matches(_key(line.rsplit(" (", 1)[0]), titles, n=1, cutoff=SAME_TITLE):
        return titles[close[0]]
    inside = [t for t in titles if " " in t and f" {t} " in f" {_key(line)} "]
    if inside:
        return titles[max(inside, key=len)]
    words = set(re.findall(r"\w+", line))
    by_code = [i for i in items if i.module_code in words]
    return by_code[0] if len(by_code) == 1 else None


def ask(items: list[Item], profile: dict, llm: OllamaLLM, *, details: bool = False, shuffled: bool = False) -> dict:
    """The LLM's picks as items, plus the titles that aren't in the list and the number of repeated ones."""
    if shuffled:
        items = random.Random(1).sample(items, len(items))
    courses = "\n".join(course_line(item, details=details) for item in items)
    # The course list comes first: it is the same for every student of a
    # degree, so Ollama can reuse its work on it.
    try:
        titles = llm.extract(SYSTEM_PROMPT + courses, student_text(profile, times=details), Picks,
                             num_ctx=SHORTLIST_CONTEXT if details else ONE_SHOT_CONTEXT, num_predict=MAX_ANSWER).titles
    except ValidationError:  # cut off at MAX_ANSWER
        titles = []
    chosen, unknown, repeated = [], [], 0
    for title in titles:
        item = find_course(title, items)
        if item is None:
            unknown.append(title)
        elif item in chosen:
            repeated += 1
        else:
            chosen.append(item)
    return {"picks": chosen, "unknown": unknown, "repeated": repeated}


async def one_shot(items: list[Item], profile: dict, llm: OllamaLLM, *, shuffled: bool = False) -> dict:
    return await asyncio.to_thread(ask, items, profile, llm, shuffled=shuffled)


async def shortlist(items: list[Item], profile: dict, student: Student, llm: OllamaLLM, *,
                    shuffled: bool = False) -> dict:
    """`student` is only needed for the hard filters, which our code applies before the LLM sees a course."""
    allowed = [i for i in items if i.embedding is not None and exclusion(i, student) is None]
    query = (profile.get("interest_text") or "").strip() or ", ".join(
        [c["name"] for c in profile.get("completed_courses") or []] + (profile.get("skills") or []))
    vector = (await asyncio.to_thread(llm.embed, [query]))[0]
    closest = np.argsort(-(np.vstack([i.embedding for i in allowed]) @ vector), kind="stable")[:SHORTLIST_SIZE]
    return await asyncio.to_thread(ask, [allowed[k] for k in closest], profile, llm,
                                   details=True, shuffled=shuffled)
