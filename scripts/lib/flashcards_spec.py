"""Parse a Pearson International GCSE science specification into numbered statements.

Shared by the per-subject flashcard scripts (scripts/flashcards_<subject>.py).
Input is the PyMuPDF text of the specification PDF. Each statement starts on a line
"<topic>.<n>" or "<topic>.<n>P <text>" and runs until the next statement, a sub-topic
heading "(x)" followed by its name, or the end of the content section.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

STATEMENT = re.compile(r"^(\d)\.(\d{1,2})(P?)(?:\s+(.*))?$")
SUBTOPIC = re.compile(r"^\(([a-z])\)$")
NOISE = (
    re.compile(r"^Pearson Edexcel International GCSE"),
    re.compile(r"^Specification\s+[–-]\s+Issue"),
    re.compile(r"^Students should:?$"),
    re.compile(r"^\d{1,3}$"),  # page numbers and stray equation digits
    re.compile(r"^The following sub-topics are covered"),
)
KNOW_AND_USE = re.compile(r"\bknow and use the (?:relationship|equation)", re.I)
USE_GIVEN = re.compile(r"^use the (?:relationship|equation)", re.I)


@dataclass(frozen=True)
class Statement:
    ref: str
    topic: str
    subtopic: str | None
    subtopic_name: str | None
    text: str
    know_and_use: bool
    use_given_equation: bool
    physics_only: bool

    def as_dict(self) -> dict:
        return dict(self.__dict__)


def _is_noise(line: str) -> bool:
    return any(p.search(line) for p in NOISE)


def _clean(parts: list[str]) -> str:
    text = " ".join(parts).replace("•", "; ")
    text = re.sub(r"\s+", " ", text)
    return re.sub(r"\s*;\s*", "; ", text).strip(" ;")


def _content_lines(text: str, start_marker: str, end_marker: str) -> list[str]:
    lines = [l.strip() for l in text.splitlines()]
    try:
        start = next(i for i, l in enumerate(lines) if l == start_marker)
        end = next(i for i, l in enumerate(lines) if i > start and end_marker in l)
    except StopIteration as exc:
        raise ValueError(f"spec markers not found: {start_marker!r} .. {end_marker!r}") from exc
    # Back up to include the "(a)" heading that precedes the first statement.
    while start > 0 and not SUBTOPIC.match(lines[start - 1]):
        start -= 1
        if start < 1 or STATEMENT.match(lines[start]):
            break
    return [l for l in lines[start - 1:end] if l and not _is_noise(l)]


def parse_statements(text: str, *, start_marker: str, end_marker: str,
                     topics: dict[str, str]) -> list[Statement]:
    """Statements between the line equal to `start_marker` (e.g. '1.1') and the first
    later line containing `end_marker`. `topics` maps topic number -> title."""
    lines = _content_lines(text, start_marker, end_marker)
    titles = set(topics.values())
    out: list[Statement] = []
    current: dict | None = None
    sub: tuple[str, str] | None = None   # (letter, name) of the sub-topic in force
    pending_letter: str | None = None

    def flush() -> None:
        if current:
            txt = _clean(current["parts"])
            out.append(Statement(
                ref=current["ref"], topic=current["topic"],
                subtopic=current["sub"][0] if current["sub"] else None,
                subtopic_name=current["sub"][1] if current["sub"] else None,
                text=txt, know_and_use=bool(KNOW_AND_USE.search(txt)),
                use_given_equation=bool(USE_GIVEN.search(txt)), physics_only=current["p"]))

    for line in lines:
        sm = SUBTOPIC.match(line)
        if sm:
            flush()
            current = None
            pending_letter = sm.group(1)
            continue
        if pending_letter is not None:
            sub = (pending_letter, line)   # the name line after "(a)"
            pending_letter = None
            continue
        m = STATEMENT.match(line)
        if m:
            flush()
            topic = m.group(1)
            if topic not in topics:
                raise ValueError(f"unknown topic {topic} in line {line!r}")
            current = {"ref": f"{topic}.{m.group(2)}{m.group(3)}", "topic": topic, "sub": sub,
                       "p": m.group(3) == "P", "parts": [m.group(4) or ""]}
            continue
        if current is not None and line not in titles and not re.fullmatch(r"\d", line):
            current["parts"].append(line)
    flush()
    return out


def check_statements(stmts: list[Statement]) -> list[str]:
    """Refs unique and consecutive within each topic; no empty text."""
    problems: list[str] = []
    seen: set[str] = set()
    by_topic: dict[str, list[int]] = {}
    for s in stmts:
        if s.ref in seen:
            problems.append(f"duplicate {s.ref}")
        seen.add(s.ref)
        if len(s.text) < 8:
            problems.append(f"{s.ref}: text too short {s.text!r}")
        by_topic.setdefault(s.topic, []).append(int(s.ref.split(".")[1].rstrip("P")))
    for topic, nums in by_topic.items():
        if nums != list(range(1, len(nums) + 1)):
            problems.append(f"topic {topic}: statement numbers not consecutive {nums}")
    return problems
