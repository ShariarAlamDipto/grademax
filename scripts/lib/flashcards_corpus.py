"""Build the flashcard corpus: one row per mark-scheme item of every new-spec question.

Joins the copy-checker staging of a subject:
  copy_checker/units.json        question parts, marks, PDF paths and SHA-256s
  copy_checker/reads/<paper>.json typed rubric items (points, accept, reject, numeric, ecf)
  copy_checker/review_reads/<paper>.txt  the question text of each part
with the live `pages` rows (read only) for the question id and the chapter tags.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class CorpusConfig:
    code: str
    copy_checker_dir: Path
    first_year: int          # first exam year of the current specification


UNIT_HEADER = re.compile(r"^=== UNIT (\S+) \| Q(\d+) \| unit (\S+) \((.*)\) \| (\d+) marks")


def question_texts(review_txt: str) -> dict[tuple[int, str], str]:
    """(question, unit key) -> the text between '--- QUESTION TEXT' and '--- SCHEME ITEMS'."""
    out: dict[tuple[int, str], str] = {}
    key = None
    buf: list[str] = []
    mode = None
    for line in review_txt.splitlines():
        m = UNIT_HEADER.match(line)
        if m:
            if key and buf:
                out[key] = "\n".join(buf).strip()
            key, buf, mode = (int(m.group(2)), m.group(3)), [], None
            continue
        if line.startswith("--- QUESTION TEXT"):
            mode = "q"
            continue
        if line.startswith("--- ") or line.startswith("##### "):
            mode = None
            continue
        if mode == "q":
            buf.append(line)
    if key and buf:
        out[key] = "\n".join(buf).strip()
    return out


def _load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def build_corpus(cfg: CorpusConfig, live_rows: list[dict]) -> tuple[list[dict], list[str]]:
    """Return (rows, problems). `live_rows` are pages rows with id, paper_id,
    question_number and topics."""
    units = _load(cfg.copy_checker_dir / "units.json")["questions"]
    live = {(r["paper_id"], str(r["question_number"])): r for r in live_rows}
    rows: list[dict] = []
    problems: list[str] = []
    papers = sorted({q["paper"] for q in units if int(q["paper"][:4]) >= cfg.first_year})
    for paper in papers:
        read_path = cfg.copy_checker_dir / "reads" / f"{paper}.json"
        if not read_path.exists():
            problems.append(f"{paper}: no rubric read (skipped)")
            continue
        reads = {(r["question"], r["unit"]): r for r in _load(read_path)["reads"]}
        review = cfg.copy_checker_dir / "review_reads" / f"{paper}.txt"
        texts = question_texts(review.read_text(encoding="utf-8")) if review.exists() else {}
        for q in (q for q in units if q["paper"] == paper):
            page = live.get((q["paper_id"], str(q["question"])))
            if page is None:
                problems.append(f"{paper} Q{q['question']}: no live pages row")
            for unit in q["units"]:
                read = reads.get((q["question"], unit["key"]))
                if read is None:
                    problems.append(f"{paper} Q{q['question']}{unit['key']}: no read")
                    continue
                if (read["qp_sha256"], read["ms_sha256"]) != (q["qp_sha256"], q["ms_sha256"]):
                    problems.append(f"{paper} Q{q['question']}{unit['key']}: read is stale (hash)")
                    continue
                for i, item in enumerate(read["items"]):
                    if item["marks"] == 0 and not item["points"]:
                        continue  # 0-mark stub
                    sub = f"({item['sub']})" if item.get("sub") else ""
                    rows.append({
                        "item_id": f"{paper}|{q['question']}|{unit['key']}|{i}",
                        "paper": paper, "question": q["question"], "unit": unit["key"],
                        "label": f"{unit['label']}{sub}", "page_id": page["id"] if page else None,
                        "live_topics": page.get("topics") if page else None,
                        "qp_sha256": q["qp_sha256"], "ms_sha256": q["ms_sha256"],
                        "qp": q["qp"], "ms": q["ms"],
                        "question_text": texts.get((q["question"], unit["key"]), ""),
                        "read_reason": read.get("reason", ""),
                        "marks": item["marks"], "kind": item["kind"], "choose": item.get("choose"),
                        "groups": item.get("groups"), "rules": item.get("rules"),
                        "points": item["points"],
                    })
    return rows, problems
