"""Publish the merged decks as one JSON file the website reads (src/data/flashcards/<code>.json).

Reads the live `pages` and `papers` rows (read only, never writes) so every linked question
carries its real R2 question / mark-scheme URLs and the fields the Test Builder basket needs.
Card content keeps only what the page shows: no item ids, hashes or local paths.
"""
from __future__ import annotations

import hashlib
import json
from datetime import date
from pathlib import Path

from lib.flashcards_pipeline import SubjectConfig, read_json

ROOT = Path(__file__).resolve().parents[2]
EXCERPT_CHARS = 160


def _live_rows(code: str, page_ids: set[str]) -> tuple[str, dict, dict]:
    from lib.live_paper_sources import fetch_rows, subject_id, supabase_client

    sb = supabase_client()
    sid = subject_id(sb, code)
    pages: dict[str, dict] = {}
    ids = sorted(page_ids)
    for i in range(0, len(ids), 100):
        part = ids[i:i + 100]
        for row in fetch_rows(lambda o, part=part: sb.table("pages").select(
                "id,paper_id,question_number,qp_page_url,ms_page_url,difficulty,topics,has_diagram,text_excerpt")
                .in_("id", part).range(o, o + 999)):
            pages[row["id"]] = row
    paper_ids = sorted({p["paper_id"] for p in pages.values()})
    papers: dict[str, dict] = {}
    for i in range(0, len(paper_ids), 100):
        part = paper_ids[i:i + 100]
        for row in fetch_rows(lambda o, part=part: sb.table("papers").select("id,year,season,paper_number")
                              .in_("id", part).range(o, o + 999)):
            papers[row["id"]] = row
    return sid, pages, papers


def _slim_card(card: dict) -> dict:
    out = {
        "id": card["id"], "kind": card.get("kind", "card"), "tier": card.get("tier"),
        "specRef": card.get("spec_ref"), "specText": card.get("spec_text", ""), "marks": card["marks"],
        "front": card["front"], "answerKind": card.get("answer_kind", "points"), "choose": card.get("choose"),
        "back": [{k: v for k, v in (("text", p["text"]), ("marks", p["marks"]), ("label", p.get("label"))) if v is not None}
                 for p in card["back"]],
        "accept": card.get("accept") or [], "reject": card.get("reject") or [],
        "examined": card.get("examined", 0),
        "questions": [{"pageId": q["page_id"], "paperKey": q["paper"], "label": q["label"]} for q in card["questions"]],
    }
    if card.get("symbol"):
        out["symbol"] = card["symbol"]
    return out


def publish(cfg: SubjectConfig, *, out_dir: Path | None = None) -> int:
    topics, page_ids, sittings = [], set(), 0
    for number, name in cfg.topics.items():
        path = cfg.out_dir / f"cards_t{number}.json"
        if not path.exists():
            raise SystemExit(f"topic {number} has no merged cards; run merge-cards first")
        audit = read_json(cfg.out_dir / f"audit_t{number}.json")
        if audit["failures"]:
            raise SystemExit(f"topic {number} audit has {len(audit['failures'])} failures; fix them first")
        merged = read_json(path)
        sittings = max(sittings, read_json(cfg.out_dir / f"clusters_t{number}.json")["sittings_total"])
        cards = [_slim_card(c) for c in merged["cards"]]
        paper = [_slim_card(c) for c in merged.get("paper_cards", [])]
        for c in cards + paper:
            page_ids |= {q["pageId"] for q in c["questions"]}
        topics.append({"number": number, "name": name, "cards": cards, "paperCards": paper})

    sid, pages, papers = _live_rows(cfg.code, page_ids)
    missing = sorted(page_ids - set(pages))
    if missing:
        raise SystemExit(f"{len(missing)} linked questions are not live pages rows, e.g. {missing[:3]}")
    questions = {}
    for pid, row in pages.items():
        paper = papers.get(row["paper_id"]) or {}
        if not row.get("qp_page_url"):
            raise SystemExit(f"live page {pid} has no question PDF")
        questions[pid] = {
            "paperId": row["paper_id"], "questionNumber": str(row["question_number"]),
            "qpPageUrl": row["qp_page_url"], "msPageUrl": row.get("ms_page_url"),
            "difficulty": row.get("difficulty") or "medium", "topics": row.get("topics") or [],
            "hasDiagram": bool(row.get("has_diagram")),
            "textExcerpt": (row.get("text_excerpt") or "")[:EXCERPT_CHARS],
            "year": paper.get("year"), "season": paper.get("season"), "paper": paper.get("paper_number"),
        }
    body = {"code": cfg.code, "name": cfg.name, "subjectId": sid, "sittings": sittings,
            "topics": topics, "questions": questions}
    digest = hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()[:12]
    deck = {"version": f"{date.today().isoformat()}-{digest}", **body}
    target = (out_dir or ROOT / "src" / "data" / "flashcards") / f"{cfg.code}.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(deck, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    n_cards = sum(len(t["cards"]) for t in topics)
    n_paper = sum(len(t["paperCards"]) for t in topics)
    print(f"wrote {target} ({target.stat().st_size // 1024} KB): {n_cards} cards, {n_paper} with-the-paper, "
          f"{len(questions)} linked questions, version {deck['version']}")
    return 0
