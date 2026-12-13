"""Does a passed module or a skill cover a prerequisite topic?

Similar names alone don't answer that. To the embedding model, "Java" looks
like "Machine Learning", but "coding experience" doesn't look like "Python".
So words decide the clear cases, and similarity decides the rest:

1. A topic that names a programming language needs that language.
2. Any programming language or programming module covers general programming.
3. The same words count, such as "operating systems" in a longer module title.
4. Other names for the same subject count (SYNONYMS).
5. Anything else needs a similarity of at least PREREQ_MATCH_THRESHOLD.

The similarity compares core names: "Basic knowledge of statistics" is about
"statistics". The database stores the embeddings of the topics' core names, so
they have to be computed again after a change to core_name (see README.md).
"""
from __future__ import annotations

import re
from functools import lru_cache

from . import config
from .items import CODE_GROUP_RE

# --------------------------------------------------------------------------
# Core names
# --------------------------------------------------------------------------

# Words around the subject that don't change it, in English and German.
_ADJECTIVE = r"(?:basic|fundamental|foundational|good|strong|prior|solid(?! mechanics| state))"
_NOUN = (r"(?:basics|fundamentals|foundations?|principles|introduction|knowledge|understanding|comprehension|concepts"
         r"|techniques|skills|experiences?|proficien(?:t|cy)|einführung|grundlagen|grundkenntnisse|kenntnisse)")
_PREPOSITION = r"(?:of|in|into|to|on|with|about|the|der|die|das)"
LEADING_FILLER_RE = re.compile(rf"^(?:{_ADJECTIVE}\s+|{_NOUN}(?:\s*:\s*|(?:\s+{_PREPOSITION})+\s+))+")
# "user experience" and "soft skills" are subjects of their own.
TRAILING_FILLER_RE = re.compile(
    r"(?:[\s:,\-–]+(?:basics|fundamentals|principles|concepts|techniques|(?<!soft )skills|(?<!user )experience|knowledge"
    r"|proficiency|grundlagen|grundkenntnisse|kenntnisse))+$")
# Who it's for: "Analysis for Informatics", "Physik für Elektroingenieure".
AUDIENCE_RE = re.compile(
    r"\s(?:for|für) (?:\w*informati|computer scien|(?:\w+ )?\w*(?:engineer|ingenieur)|business admin|betriebswirt"
    r"|students|studierende).*")

ABBREVIATIONS = {
    "ai": "artificial intelligence", "ki": "künstliche intelligenz", "ml": "machine learning", "dl": "deep learning",
    "nlp": "natural language processing", "llm": "large language model", "llms": "large language models",
    "cnn": "convolutional neural network", "cnns": "convolutional neural networks",
}
ABBREVIATION_RE = re.compile(rf"\b({'|'.join(ABBREVIATIONS)})\b")

WORD_RE = re.compile(r"[^\W_]+(?:\+\+|#)?")  # also keeps "c++" and "c#" together


@lru_cache(maxsize=8192)
def core_name(name: str) -> str:
    """The subject itself: 'Basic knowledge of statistics' -> 'statistics'."""
    full = CODE_GROUP_RE.sub("", name).replace("_", " ").lower().strip()
    full = ABBREVIATION_RE.sub(lambda m: ABBREVIATIONS[m[1]], full)
    core = TRAILING_FILLER_RE.sub("", LEADING_FILLER_RE.sub("", AUDIENCE_RE.sub("", full))).strip(" :,.-–")
    return core or full


@lru_cache(maxsize=8192)
def _words(name: str) -> tuple[str, ...]:
    return tuple(WORD_RE.findall(core_name(name)))


# --------------------------------------------------------------------------
# Programming
# --------------------------------------------------------------------------

LANGUAGES = {"python", "java", "c", "c++", "c#", "javascript", "typescript", "go", "rust", "kotlin", "swift", "scala",
             "haskell", "ocaml", "php", "ruby", "julia", "r", "matlab"}
OBJECT_ORIENTED = {"python", "java", "c++", "c#", "typescript", "kotlin", "swift", "scala", "ruby"}
OTHER_SPELLINGS = {"python3": "python", "golang": "go"}
# Also a letter or an ordinary word: "Programming in C" names a language, "Vitamin C" doesn't.
UNCLEAR = {"c", "r", "go"}

PROGRAMMING_RE = re.compile(r"programm(?:ing|ier)|\bcoding\b")
OBJECT_ORIENTED_RE = re.compile(r"\bobje[ck]t[- ]?orient|\boop\b|\boo[- ]programm")
GENERAL_PROGRAMMING = {"programming", "coding", "programmieren", "programmierung"}


@lru_cache(maxsize=8192)
def languages(name: str) -> frozenset[str]:
    """The programming languages that a topic, module or skill names."""
    words = WORD_RE.findall(name.lower())
    found = frozenset(OTHER_SPELLINGS.get(w, w) for w in words if OTHER_SPELLINGS.get(w, w) in LANGUAGES)
    clear = any(w in OTHER_SPELLINGS or w in LANGUAGES - UNCLEAR for w in words)
    if clear or PROGRAMMING_RE.search(name.lower()) or core_name(name) in UNCLEAR:
        return found
    return frozenset()


@lru_cache(maxsize=8192)
def _known_languages(name: str) -> frozenset[str]:
    """The languages someone knows who has this module or skill: C++ includes C."""
    named = languages(name)
    return named | {"c"} if "c++" in named else named


def _covers_programming(topic: str, name: str) -> bool:
    words, known = _words(topic), _known_languages(name)
    if words and GENERAL_PROGRAMMING.issuperset(words):
        return bool(known or PROGRAMMING_RE.search(name.lower()))
    return bool(known & OBJECT_ORIENTED and OBJECT_ORIENTED_RE.search(topic.lower()))


# --------------------------------------------------------------------------
# Words and synonyms
# --------------------------------------------------------------------------

# Two names for the same subject: the whole topic | a part of the module or skill.
# Most rows are for German transcripts and CVs. Rows are only needed when the
# similarity isn't enough: it already knows that "Robotik" is robotics.
SYNONYMS = [(re.compile(topic), re.compile(name)) for topic, name in (
    (r"(differential )?calculus|analysis", r"calculus|^analysis\b(?! of)|höhere mathematik"),
    (r"math(ematics|ematik)?", r"mathemati|linear algebra|lineare algebra|^analysis\b(?! of)"),
    (r"(discrete )?probability( theory)?|wahrscheinlichkeitstheorie", r"probability|wahrscheinlichkeit|stochasti"),
    (r"discrete (structures|mathematics)", r"discrete (structures|mathematics)|diskrete (strukturen|mathematik)"),
    (r"numerics|numerical (methods|programming)", r"numeri(cal|k|sche)"),
    (r"computer science|core computer science|informati(cs|k)( 1)?",
     r"(introduction to|einführung in die) (informatics|informatik|computer science)"),
    (r"theoretical (informatics|computer science)|automata theory|formal languages",
     r"theory of computation|theoretical (informatics|computer science)|theoretische informatik"),
    (r"algorithms|algorithm (design|analysis)|analysis of algorithms", r"algorithm"),
    (r"computer (architectures?|organization)", r"computer (architecture|organization)|rechnerarchitektur"),
    (r"(\(unix\) )?operating systems( and system software)?", r"operating system|betriebssystem"),
    (r"distributed systems", r"verteilte systeme"),
    (r"(computer )?network(s|ing)( course)?|rechnernetze", r"computer network|rechnernetz|kommunikationsnetz"),
    (r"databases?( systems)?|relational data ?bases", r"data ?bases?\b|datenbank|\bsql\b"),
    (r"version control", r"\bgit(hub|lab)?\b"),
    (r"(linear |automatic )?control( theory| engineering| systems)?", r"regelungstechnik|regelungssysteme"),
    (r"information systems", r"wirtschaftsinformatik"),
    (r"business( administration)?", r"business administration|betriebswirtschaft|\bbwl\b"),
    (r"english( language)?( fluency| communication)?", r"\benglis(h|ch)\b"),
    (r"german( language)?", r"\bdeutsch\b"),
)]


@lru_cache(maxsize=8192)
def _topic_subjects(topic: str) -> frozenset[int]:
    return frozenset(i for i, (whole, _) in enumerate(SYNONYMS) if whole.fullmatch(core_name(topic)))


@lru_cache(maxsize=8192)
def _name_subjects(name: str) -> frozenset[int]:
    return frozenset(i for i, (_, part) in enumerate(SYNONYMS) if part.search(name.lower()))


def _contains(outer: tuple[str, ...], inner: tuple[str, ...]) -> bool:
    """True if the inner words appear next to each other in the outer ones."""
    n = len(inner)
    return n > 0 and any(outer[i:i + n] == inner for i in range(len(outer) - n + 1))


def _same_words(topic: str, name: str, is_skill: bool) -> bool:
    wanted, words = _words(topic), _words(name)
    # A single word isn't enough inside a longer title: "Neural Networks" doesn't cover "networks".
    if len(wanted) > 1 and _contains(words, wanted):
        return True
    # The skill "PyTorch" covers "deep learning frameworks (PyTorch, Keras)",
    # and "German (native)" covers "German language".
    return is_skill and (_contains(wanted, words) or _contains(wanted, _words(name.split("(")[0])))


# --------------------------------------------------------------------------

def covers(topic: str, name: str, similarity: float, *, is_skill: bool = False) -> bool:
    """True if a module or skill with this name covers the topic. similarity compares their core names."""
    needed = languages(topic)
    if needed:
        return bool(needed & _known_languages(name))
    return (similarity >= config.PREREQ_MATCH_THRESHOLD
            or _covers_programming(topic, name)
            or _same_words(topic, name, is_skill)
            or bool(_topic_subjects(topic) & _name_subjects(name)))
