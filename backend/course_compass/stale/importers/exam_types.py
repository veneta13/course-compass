"""Read the exam type from the module handbook's exam description.

The handbook describes exams in German or English sentences, e.g. "Die
Prüfungsleistung wird in Form einer 90-minütigen Klausur erbracht". A heading
such as "Prüfungsart: Klausur" decides, else the first sentence that names a
form of examination. The sentences after it describe the exam's content and
often mention projects or reports as well, so they only count when they give a
share of the grade ("the project counts 50%").
"""
from __future__ import annotations

import html
import re
import unicodedata

# Between "written" and "exam": lengths and adjectives, but not "report and oral".
_FILL = r"(?:[\s(]+(?:\d[\d\s–-]*|min\w*\.?|graded|final|end-?term|module|closed|book|online|\w+-minute)[),]?)*[\s-]+"
_EXAM = r"(?:exam|examination|test)s?\b"

FORMS = {
    "Written exam": re.compile(
        rf"klausur|schriftliche\w*{_FILL}(?:\w*prüfung|test)|in schriftlicher form|prüfung (?:ist|erfolgt) schriftlich"
        rf"|\bwritten{_FILL}{_EXAM}|\b{_EXAM}[^.;]{{0,40}}\bin written form|\bwritten form\b[^.;]{{0,40}}\b{_EXAM}"
        rf"|(?<!oral )\b\d+[\s-]*min(?:ute)?s?[\s-]+(?:final )?{_EXAM}|\bexam takes \d+\s*min"
        rf"|(?<!oral )\b(?:final )?exam \((?:written, )?\d+\s*min|exam is written|multiple[- ]choice"
        rf"|\bwritten(?: \([^)]*\))? or oral\b", re.I),
    "Oral exam": re.compile(
        rf"mündliche\w*\s+(?:\w+\s+)?\w*prüfung|(?:ist|erfolgt|wird) mündlich|in mündlicher form|, mündlich\b"
        rf"|\boral{_FILL}{_EXAM}|\boral (?:group |individual )?{_EXAM}|\bin oral form|\bexamined orally"
        rf"|exam is oral|\bwritten(?: \([^)]*\))? or oral\b", re.I),
    "Project work": re.compile(
        r"projekt(?!management)|\bproject(?:s|work)?\b(?! management)|labor(?:leistung|arbeit|praktikum)"
        r"|\blab(?:oratory)? (?:work|performance|assignment)", re.I),
    "Coursework": re.compile(
        r"übungsleistung|(?:bewertete|benotete)\w* übung|hausaufgabe|hausarbeit|seminararbeit|ausarbeitung|bericht"
        r"|präsentation|vortr[aä]g|referat|essay|portfolio|poster|protokoll|reflexion|exercise work"
        r"|(?:graded|evaluated|supervised) exercise|homework|assignment|presentation|\btalk\b|\breports?\b|\bpaper\b"
        r"|practical tasks?|learning (?:journal|diary|summary)|coursework", re.I),
}
# Says coursework only when the sentence names nothing else: exams consist of exercises too.
_WEAK_COURSEWORK = re.compile(r"aufgaben\b|\bexercises?\b|fallstudie|case study|reflection|participation", re.I)
# "Prüfungsart: mündlich Einzelgespräche mit ...": the words up to the next sentence.
_HEADING = re.compile(
    r"(?:prüfungsart|type of (?:assessment|exam(?:ination)?))\s*:?\s*(.{4,80}?)"
    r"(?=$|\.\s|\s(?:Die|Das|Der|In|Im|The|This|Students|Different|Phases|Einzel\w+|One-on-one)\s)", re.I | re.S)
# Parts of a sentence that don't decide the grade, or only apply to small groups.
_IGNORED = re.compile(
    r"\boptional|\bbonus|freiwillig|voluntar|notenverbesserung|in case of|\bif (?:the |there |fewer|less|only)"
    r"|bei (?:geringer|kleiner|weniger|wenigen)|\bfalls\b|\bsofern\b", re.I)
_UNGRADED = re.compile(r"studienleistung|not graded|ungraded|unbenotet|nicht benotet|pass/fail requirement", re.I)
_ABBREVIATIONS = re.compile(r"\b(min|ca|bzw|inkl|incl|approx|max|etc|nr|vgl|z\.\s?b|d\.\s?h|e\.g|i\.e)\.", re.I)

_PERCENT = re.compile(r"\d\s*(?:%|percent|prozent)", re.I)
_GRADE = re.compile(r"\bgrade|note\b|gewicht|weight", re.I)
_NOT_A_SHARE = re.compile(r"bonus|at least|mindestens|bestanden|up to|bis zu|\b100\s*%", re.I)


def _sentences(text: str) -> list[str]:
    plain = re.sub(r"<[^>]+>", " ", unicodedata.normalize("NFC", html.unescape(text)))
    plain = re.sub(r"\s+", " ", _ABBREVIATIONS.sub(r"\1", plain)).strip()
    return re.split(r"(?<=[.!?])\s+", plain) if plain else []


def _forms(sentence: str) -> list[str]:
    found = [name for name, pattern in FORMS.items() if pattern.search(sentence)]
    # A project usually ends with a report or presentation, which doesn't make it a mix.
    if "Project work" in found and "Coursework" in found:
        found.remove("Coursework")
    return found or (["Coursework"] if _WEAK_COURSEWORK.search(sentence) else [])


def _graded_part(sentence: str) -> str:
    """The sentence without ungraded or optional parts and special rules for small groups."""
    ungraded = _UNGRADED.search(sentence)
    if ungraded:
        # "eine Klausur (Prüfungsleistung) und eine Übungsleistung (Studienleistung)"
        before = re.split(r"\s(?:und|sowie|and)\s", sentence[:ungraded.start()])
        sentence = " ".join(before[:-1])
    return _IGNORED.split(sentence)[0]


def _heading_forms(text: str) -> list[str]:
    heading = _HEADING.search(text)
    if not heading:
        return []
    short = heading.group(1)
    found = _forms(short)
    for name, word in (("Oral exam", r"^(?:mündlich|oral)\b"), ("Written exam", r"^(?:schriftlich|written)$")):
        if re.search(word, short, re.I) and name not in found:
            found.insert(0, name)
    return found


def _is_exam(form: str) -> bool:
    return form in ("Written exam", "Oral exam")


def _second_part(sentences: list[str], found: list[str]) -> list[str]:
    """The project or coursework next to an exam (or the other way round), if it has a share of the grade."""
    if len({_is_exam(f) for f in found}) == 2:
        return []
    for sentence in sentences:
        shares = len(_PERCENT.findall(sentence))
        if _NOT_A_SHARE.search(sentence) or not (shares >= 2 or shares and _GRADE.search(sentence)):
            continue
        other = [f for f in _forms(_graded_part(sentence)) if _is_exam(f) != _is_exam(found[0])]
        if other:
            return other[:1]
    return []


def exam_type(text: str | None) -> str | None:
    """'Written exam', 'Oral exam', 'Project work', 'Coursework' or a mix such as
    'Oral exam and project work'. None when the text doesn't say.

    Coursework is everything else graded during the semester: papers,
    presentations, exercises and portfolios.
    """
    sentences = _sentences(text or "")
    if not sentences:
        return None
    sentence, found = sentences[0], _heading_forms(sentences[0])
    if not found:
        candidates = ((s, _forms(s)) for s in [_graded_part(s) for s in sentences] + sentences)
        sentence, found = next(((s, forms) for s, forms in candidates if forms), ("", []))
    if not found:
        return None
    either = " or " if re.search(r"\b(?:oder|or|either)\b", sentence) else " and "
    parts = [either.join(found)] + _second_part(sentences, found)
    parts.sort(key=lambda part: "exam" not in part)  # the exam first
    return " and ".join(parts).capitalize()


def module_exam_type(exam: str | None, exam_en: str | None) -> str | None:
    """The exam type of a module. The German text is the official one, so it goes first."""
    return exam_type(exam) or exam_type(exam_en)
