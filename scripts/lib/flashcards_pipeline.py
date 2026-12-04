"""Step runner shared by the per-subject flashcard scripts.

Each subject script (scripts/flashcards_<subject>.py) holds a SubjectConfig and calls
run_step(). Outputs live in data/analysis/live_rebuild/<code>/flashcards/.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field, replace
from pathlib import Path

from lib.flashcards_corpus import CorpusConfig, build_corpus
from lib.flashcards_spec import check_statements, parse_statements


@dataclass(frozen=True)
class SubjectConfig:
    code: str
    name: str
    spec_pdf: Path
    spec_start: str
    spec_end: str
    topics: dict[str, str]
    rebuild_dir: Path
    first_year: int
    text_overrides: dict[str, str] = field(default_factory=dict)

    @property
    def out_dir(self) -> Path:
        return self.rebuild_dir / "flashcards"


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def read_json(path: Path):
    if not path.exists():
        raise SystemExit(f"missing {path}; run the earlier step first")
    return json.loads(path.read_text(encoding="utf-8"))


def step_spec(cfg: SubjectConfig) -> int:
    import hashlib

    import fitz  # PyMuPDF

    raw = cfg.spec_pdf.read_bytes()
    if not raw.startswith(b"%PDF"):
        raise SystemExit(f"{cfg.spec_pdf} is not a PDF")
    with fitz.open(cfg.spec_pdf) as doc:
        text = "\n".join(page.get_text() for page in doc)
    stmts = parse_statements(text, start_marker=cfg.spec_start, end_marker=cfg.spec_end,
                             topics=cfg.topics)
    unknown = set(cfg.text_overrides) - {s.ref for s in stmts}
    if unknown:
        raise SystemExit(f"text_overrides for unknown statements: {sorted(unknown)}")
    stmts = [replace(s, text=cfg.text_overrides[s.ref]) if s.ref in cfg.text_overrides else s
             for s in stmts]
    problems = check_statements(stmts)
    for p in problems:
        print("PROBLEM", p)
    write_json(cfg.out_dir / "spec_statements.json", {
        "code": cfg.code, "spec_pdf": cfg.spec_pdf.name,
        "spec_sha256": hashlib.sha256(raw).hexdigest(), "topics": cfg.topics,
        "statements": [s.as_dict() for s in stmts],
    })
    per_topic = {t: sum(s.topic == t for s in stmts) for t in cfg.topics}
    print(f"{len(stmts)} statements {per_topic}; know-and-use {sum(s.know_and_use for s in stmts)}; "
          f"physics-only {sum(s.physics_only for s in stmts)}")
    return 1 if problems else 0


def _live_question_rows(code: str) -> list[dict]:
    """Read-only: every live question row of the subject (id, paper_id, number, topics)."""
    from lib.live_paper_sources import fetch_rows, subject_id, supabase_client

    sb = supabase_client()
    sid = subject_id(sb, code)
    ids = [p["id"] for p in fetch_rows(lambda o: sb.table("papers").select("id")
                                        .eq("subject_id", sid).range(o, o + 999))]
    rows: list[dict] = []
    for i in range(0, len(ids), 50):
        part = ids[i:i + 50]
        rows += fetch_rows(lambda o, part=part: sb.table("pages")
                           .select("id,paper_id,question_number,topics")
                           .in_("paper_id", part).eq("is_question", True).range(o, o + 999))
    return rows


def step_corpus(cfg: SubjectConfig) -> int:
    live = _live_question_rows(cfg.code)
    rows, problems = build_corpus(CorpusConfig(cfg.code, cfg.rebuild_dir / "copy_checker",
                                               cfg.first_year), live)
    for p in problems:
        print("NOTE", p)
    write_json(cfg.out_dir / "corpus.json", {"code": cfg.code, "first_year": cfg.first_year,
                                             "items": rows, "notes": problems})
    papers = len({r["paper"] for r in rows})
    questions = len({(r["paper"], r["question"]) for r in rows})
    print(f"corpus: {len(rows)} items, {questions} questions, {papers} papers, "
          f"{sum(r['page_id'] is None for r in rows)} without a live page id")
    return 0


def run_step(cfg: SubjectConfig, step: str, *, topic: str | None = None) -> int:
    if step == "spec":
        return step_spec(cfg)
    if step == "corpus":
        return step_corpus(cfg)
    from lib import flashcards_steps  # later steps: mapping, clustering, cards, audit, preview

    return flashcards_steps.run(cfg, step, topic=topic)
